import { Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { StorageSettings } from "@oneverse/db";
import { decryptSecret, encryptSecret, maskSecret } from "@oneverse/secret-crypto";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { PrismaService } from "../prisma/prisma.service.js";
import { LocalDiskStorageDriver } from "./local-disk-storage.driver.js";
import { whenStored } from "./keep-uploads.js";
import type { ByteRange, ListedObject, ObjectStorageDriver } from "./object-storage-driver.js";
import type { Readable } from "node:stream";
import { S3StorageDriver } from "./s3-storage.driver.js";
import { backedUpKeysSql, isUsedSql, usedKeysSql } from "./stored-files.js";
import { ownStorageDriver } from "./own-storage.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { redis } from "../jobs/redis.js";

/** Where an object is: the server's storage (null), or an organisation's own bucket by its id (issue #206). */
export type StorageLocation = string | null;

export interface StoredObject {
  hash: string;
  sizeBytes: number;
}

export type StorageDriverName = "s3" | "local";
/** Where the active config came from - shown in the admin Storage panel. */
export type StorageConfigSource = "database" | "env" | "none";

export interface StorageConfigSummary {
  source: StorageConfigSource;
  driver: StorageDriverName;
  hasDatabaseConfig: boolean;
  accountId: string | null;
  accessKeyIdMasked: string | null;
  bucket: string | null;
  endpoint: string | null;
}

export interface SaveStorageConfigInput {
  accountId?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  bucket?: string;
  endpoint?: string;
}

const SINGLETON_ID = "singleton";

/**
 * An object stored before what references it is written (every upload, until
 * its request or job is over; a bulk upload's files longer: their rows are
 * made by the Worker, maybe much later on a busy day) is held (hold()) until then (release()), or HELD_S at most:
 * deleteUnreferenced() leaves it alone meanwhile. Without it, removing a
 * file with the same bytes in that time deleted the object the new rows
 * then pointed at.
 */
const HELD_S = 24 * 60 * 60;
const heldKey = (hash: string, location: StorageLocation) => `songverse:storage:held:${location ?? ""}:${hash}`;
/** What deleteUnreferenced() is deleting right now: storing it again waits until that's over (issue #794). */
const deletingKey = (hash: string, location: StorageLocation) => `songverse:storage:deleting:${location ?? ""}:${hash}`;
const DELETING_S = 60;
/** Objects deleteUnreferenced() left because they were held, looked at again by sweepDeferred(): "location|hash". */
const DEFERRED_KEY = "songverse:storage:deferred";

function hasCompleteDbCredentials(
  settings: StorageSettings | null,
): settings is StorageSettings & { r2AccountId: string; r2AccessKeyId: string; r2SecretAccessKeyEnc: string; r2Bucket: string } {
  return !!(settings?.r2AccountId && settings.r2AccessKeyId && settings.r2SecretAccessKeyEnc && settings.r2Bucket);
}

/**
 * Content-addressed object storage (docs/songbooks-and-catalog.md §8):
 * objects are keyed by SHA-256, so re-uploading identical bytes resolves
 * to the same key for free - dedup is a property of the key, not
 * something this service tracks itself.
 *
 * Credentials resolve in this order, freshly on every call rather than
 * cached: admin-managed settings in the database (see StorageSettings),
 * then the R2_* env vars, then local disk. Re-resolving every time (one
 * cheap indexed lookup) instead of caching in memory is deliberate - the
 * API and Worker are separate processes (see Deploy.md), so an in-memory
 * cache in one would go stale the moment an admin updates settings
 * through the other, with no cross-process invalidation to fix it.
 */
@Injectable()
export class StorageService {
  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  private loadDbSettings(): Promise<StorageSettings | null> {
    return this.prisma.client.storageSettings.findUnique({ where: { id: SINGLETON_ID } });
  }

  private async resolveDriver(): Promise<{ driver: ObjectStorageDriver; name: StorageDriverName; source: StorageConfigSource }> {
    const dbSettings = await this.loadDbSettings();
    if (hasCompleteDbCredentials(dbSettings)) {
      const secretAccessKey = decryptSecret(dbSettings.r2SecretAccessKeyEnc, this.config.get<string>("SETTINGS_ENCRYPTION_KEY"));
      return {
        driver: new S3StorageDriver({
          accountId: dbSettings.r2AccountId,
          accessKeyId: dbSettings.r2AccessKeyId,
          secretAccessKey,
          bucket: dbSettings.r2Bucket,
          endpoint: dbSettings.r2Endpoint ?? undefined,
        }),
        name: "s3",
        source: "database",
      };
    }

    const accountId = this.config.get<string>("R2_ACCOUNT_ID");
    const accessKeyId = this.config.get<string>("R2_ACCESS_KEY_ID");
    const secretAccessKey = this.config.get<string>("R2_SECRET_ACCESS_KEY");
    const bucket = this.config.get<string>("R2_BUCKET");
    if (accountId && accessKeyId && secretAccessKey && bucket) {
      return {
        driver: new S3StorageDriver({ accountId, accessKeyId, secretAccessKey, bucket, endpoint: this.config.get<string>("R2_ENDPOINT") }),
        name: "s3",
        source: "env",
      };
    }

    return {
      driver: new LocalDiskStorageDriver(join(process.cwd(), ".data", "attachments")),
      name: "local",
      source: "none",
    };
  }

  /**
   * The driver for `location`: the server's storage (null), or an
   * organisation's own bucket (its id, issue #206). A bucket that fails is
   * marked unreachable for its admins; one that's gone is an error.
   */
  private async driverFor(location: StorageLocation): Promise<ObjectStorageDriver> {
    if (!location) return (await this.resolveDriver()).driver;
    const row = await this.prisma.client.organizationStorage.findUnique({ where: { organizationId: location } });
    if (!row) throw new ServiceUnavailableException("This organisation's own storage isn't set up any more");
    return ownStorageDriver(row, this.config.get<string>("SETTINGS_ENCRYPTION_KEY"));
  }

  /** Runs `work` on `location`'s driver; an organisation's bucket that fails is marked unreachable (issue #206). */
  private async on<T>(location: StorageLocation, work: (driver: ObjectStorageDriver) => Promise<T>): Promise<T> {
    const driver = await this.driverFor(location);
    if (!location) return work(driver);
    try {
      return await work(driver);
    } catch (error) {
      if (!(error instanceof NotFoundException)) await this.markUnreachable(location, error);
      throw error;
    }
  }

  /** Records that an organisation's bucket failed, and why, for its admins. */
  async markUnreachable(organizationId: string, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    await this.prisma.client.organizationStorage
      .updateMany({ where: { organizationId }, data: { reachable: false, lastError: message.slice(0, 500), checkedAt: new Date() } })
      .catch(() => undefined);
  }

  async put(body: Buffer, contentType: string, location: StorageLocation = null): Promise<StoredObject> {
    const hash = createHash("sha256").update(body).digest("hex");
    await this.keep(hash, location);
    await this.on(location, (driver) => driver.putObject(hash, body, contentType));
    return { hash, sizeBytes: body.length };
  }

  /** A file on disk, stored by the hash of its bytes (given: taken as it was written), streamed (issue #351). */
  async putFile(path: string, sha256: string, sizeBytes: number, contentType: string, location: StorageLocation = null): Promise<StoredObject> {
    await this.keep(sha256, location);
    await this.on(location, (driver) => driver.putFile(sha256, path, sizeBytes, contentType));
    return { hash: sha256, sizeBytes };
  }

  /** An upload (issue #780), stored from its temporary file. */
  async putUpload(file: Pick<UploadedDiskFile, "path" | "sha256" | "size">, contentType: string, location: StorageLocation = null): Promise<StoredObject> {
    return this.putFile(file.path, file.sha256, file.size, contentType, location);
  }

  /** What's about to be stored, held until the request or job storing it is over (keepUploads(), issue #794) and any deletion of the same bytes has finished. */
  private async keep(hash: string, location: StorageLocation): Promise<void> {
    await this.hold(hash, location);
    whenStored(() => this.release(hash, location));
    while (await isBeingDeleted(hash, location)) await new Promise((resolve) => setTimeout(resolve, 20));
  }

  async get(hash: string, location: StorageLocation = null): Promise<Buffer> {
    return this.on(location, (driver) => driver.getObject(hash));
  }

  /** The object, or bytes of it, as a stream (issue #33): for downloads, which never load a file whole. */
  async stream(hash: string, range?: ByteRange, location: StorageLocation = null): Promise<Readable> {
    return this.on(location, (driver) => driver.streamObject(hash, range));
  }

  async size(hash: string, location: StorageLocation = null): Promise<number> {
    return this.on(location, (driver) => driver.objectSize(hash));
  }

  async delete(hash: string, location: StorageLocation = null): Promise<void> {
    return this.on(location, (driver) => driver.deleteObject(hash));
  }

  /**
   * Where a song's new files go (issue #206): its team's organisation's own
   * bucket while it's in use and answering, else the server's storage. A file
   * stored elsewhere is moved by the Worker (OwnStorageService.relocate).
   */
  async locationForSong(songVersionId: string): Promise<StorageLocation> {
    const song = await this.prisma.client.songVersion.findFirst({
      where: { id: songVersionId, deletedAt: undefined },
      select: {
        ownerTeam: { select: { organization: { select: { ownStorage: { select: { organizationId: true, state: true, reachable: true } } } } } },
        // An organisation's own song (issue #620) too.
        ownerOrganization: { select: { ownStorage: { select: { organizationId: true, state: true, reachable: true } } } },
      },
    });
    const own = song?.ownerTeam?.organization?.ownStorage ?? song?.ownerOrganization?.ownStorage;
    return own && own.state === "ACTIVE" && own.reachable ? own.organizationId : null;
  }

  /** deleteUnreferenced() for files that were somewhere: each where it was (issue #206). */
  async deleteUnreferencedFiles(files: { storageKey: string; originalStorageKey?: string | null; storedInOrganizationId?: string | null }[]): Promise<void> {
    const byLocation = new Map<StorageLocation, string[]>();
    for (const file of files) {
      const location = file.storedInOrganizationId ?? null;
      byLocation.set(location, [...(byLocation.get(location) ?? []), file.storageKey, ...(file.originalStorageKey ? [file.originalStorageKey] : [])]);
    }
    for (const [location, keys] of byLocation) await this.deleteUnreferenced(keys, location);
  }

  /** Tries an organisation's bucket (issue #206): writes, reads back and deletes a small object; throws why it can't. */
  async tryOwnStorage(driver: ObjectStorageDriver): Promise<void> {
    const body = Buffer.from(`Oneverse checks it can use this bucket: ${new Date().toISOString()}`);
    const hash = createHash("sha256").update(body).digest("hex");
    await driver.putObject(hash, body, "text/plain");
    const back = await driver.getObject(hash);
    await driver.deleteObject(hash);
    if (!back.equals(body)) throw new Error("What was written didn't come back the same");
  }

  /** Which driver/source is actually serving uploads - surfaced in the admin Storage panel. */
  /**
   * Deletes whichever of `hashes` nothing references any more. Objects are
   * content-addressed and shared, so an attachment and an avatar (or two
   * attachments) with identical bytes point at the same object. What's held
   * is looked at again once it no longer is. Gives back what it deleted.
   */
  async deleteUnreferenced(hashes: string[], location: StorageLocation = null): Promise<string[]> {
    const deleted: string[] = [];
    for (const hash of new Set(hashes)) {
      // Its waveform (issue #388) goes once no file anywhere has these bytes.
      if ((await this.prisma.client.attachment.count({ where: { OR: [{ storageKey: hash }, { originalStorageKey: hash }] } })) === 0) {
        await this.prisma.client.audioWaveform.deleteMany({ where: { storageKey: hash } });
      }
      if (await this.isUsed(hash, location)) continue;
      // Said first, then looked at once more: whoever stores the same bytes now either is seen here, or waits and stores them again (issue #794).
      await markDeleting(hash, location);
      try {
        if ((await deferIfHeld(hash, location)) || (await this.isUsed(hash, location))) continue;
        await this.delete(hash, location);
        deleted.push(hash);
      } finally {
        await unmarkDeleting(hash, location);
      }
    }
    return deleted;
  }

  private async isUsed(hash: string, location: StorageLocation): Promise<boolean> {
    // In an organisation's bucket (issue #206), only its files are there.
    if (location) return (await this.prisma.client.attachment.count({ where: { storedInOrganizationId: location, OR: [{ storageKey: hash }, { originalStorageKey: hash }] } })) > 0;
    const [{ used } = { used: true }] = await this.prisma.client.$queryRaw<{ used: boolean }[]>(isUsedSql(hash));
    return used;
  }

  /** Keeps `hash` from deleteUnreferenced() until release() (see HELD_S). Without Redis, it isn't held. */
  async hold(hash: string, location: StorageLocation = null): Promise<void> {
    // Counted: the same bytes may be waiting for more than one row.
    await redis()
      .multi()
      .incr(heldKey(hash, location))
      .expire(heldKey(hash, location), HELD_S)
      .exec()
      .catch(() => undefined);
  }

  /** What hold() kept: deleted now if deleteUnreferenced() was asked to meanwhile and nothing uses it. */
  async release(hash: string, location: StorageLocation = null): Promise<void> {
    try {
      if ((await redis().decr(heldKey(hash, location))) > 0) return;
      await redis().del(heldKey(hash, location));
      if ((await redis().srem(DEFERRED_KEY, `${location ?? ""}|${hash}`)) === 0) return;
      await this.deleteUnreferenced([hash], location);
    } catch {
      // Without Redis, nothing was held.
    }
  }

  /**
   * The objects deleteUnreferenced() left because they were held, checked
   * again once they no longer are: deleted if nothing references them.
   * Run by the Worker with the own-storage tick (every ten minutes).
   */
  async sweepDeferred(): Promise<{ checked: number }> {
    let members: string[];
    try {
      members = await redis().smembers(DEFERRED_KEY);
    } catch {
      return { checked: 0 };
    }
    let checked = 0;
    for (const member of members) {
      const split = member.indexOf("|");
      const location = member.slice(0, split) || null;
      const hash = member.slice(split + 1);
      if (await isHeld(hash, location)) continue;
      await redis().srem(DEFERRED_KEY, member);
      await this.deleteUnreferenced([hash], location);
      checked++;
    }
    return { checked };
  }

  /**
   * Every stored object something references (issue #119): what a backup copies
   * and a restore brings back, from the one list of kinds of file (STORED_FILES).
   * Files in an organisation's own bucket (issue #206) aren't: it keeps those.
   */
  async storedKeys(): Promise<string[]> {
    const rows = await this.prisma.client.$queryRaw<{ key: string }[]>(backedUpKeysSql());
    return rows.map((row) => row.key);
  }

  /** Every object in the server's storage something names (issue #794). */
  async usedKeys(): Promise<Set<string>> {
    return new Set((await this.prisma.client.$queryRaw<{ key: string }[]>(usedKeysSql())).map((row) => row.key));
  }

  /** What's in the server's storage, whatever put it there, and which storage that is (issue #794). */
  async contents(): Promise<{ where: string; objects: AsyncIterable<ListedObject> }> {
    const { driver } = await this.resolveDriver();
    return { where: await this.whichStorage(), objects: driver.listObjects() };
  }

  /** Names the storage in use: another once an admin points it at another bucket. */
  async whichStorage(): Promise<string> {
    const { driver, bucket, endpoint, accountId } = await this.getConfigSummary();
    return JSON.stringify(driver === "local" ? [driver] : bucket ? [driver, bucket, endpoint ?? accountId] : [driver, this.config.get("R2_BUCKET"), this.config.get("R2_ENDPOINT") ?? this.config.get("R2_ACCOUNT_ID")]);
  }

  /** An object put back under its key, from a backup (issue #119): refused unless the bytes are the ones the key names. */
  async restoreObject(hash: string, body: Buffer): Promise<void> {
    if (createHash("sha256").update(body).digest("hex") !== hash) throw new Error(`The backup's copy of ${hash} doesn't match its key`);
    const { driver } = await this.resolveDriver();
    await driver.putObject(hash, body, "application/octet-stream");
  }

  async describe(): Promise<{ driver: StorageDriverName; source: StorageConfigSource }> {
    const { name, source } = await this.resolveDriver();
    return { driver: name, source };
  }

  async getConfigSummary(): Promise<StorageConfigSummary> {
    const dbSettings = await this.loadDbSettings();
    const hasDb = hasCompleteDbCredentials(dbSettings);
    const envComplete = !!(
      this.config.get<string>("R2_ACCOUNT_ID") &&
      this.config.get<string>("R2_ACCESS_KEY_ID") &&
      this.config.get<string>("R2_SECRET_ACCESS_KEY") &&
      this.config.get<string>("R2_BUCKET")
    );
    const source: StorageConfigSource = hasDb ? "database" : envComplete ? "env" : "none";

    return {
      source,
      driver: source === "none" ? "local" : "s3",
      hasDatabaseConfig: hasDb,
      accountId: dbSettings?.r2AccountId ?? null,
      accessKeyIdMasked: dbSettings?.r2AccessKeyId ? maskSecret(dbSettings.r2AccessKeyId) : null,
      bucket: dbSettings?.r2Bucket ?? null,
      endpoint: dbSettings?.r2Endpoint ?? null,
    };
  }

  /**
   * Partial update, like PATCH: a field left `undefined` keeps its
   * current value (so the admin never has to re-enter the secret key
   * just to change the bucket name); an empty string clears it.
   */
  async saveConfig(input: SaveStorageConfigInput): Promise<void> {
    const encryptedSecret =
      input.secretAccessKey !== undefined
        ? encryptSecret(input.secretAccessKey, this.config.get<string>("SETTINGS_ENCRYPTION_KEY"))
        : undefined;

    await this.prisma.client.storageSettings.upsert({
      where: { id: SINGLETON_ID },
      create: {
        id: SINGLETON_ID,
        r2AccountId: input.accountId || null,
        r2AccessKeyId: input.accessKeyId || null,
        r2SecretAccessKeyEnc: encryptedSecret ?? null,
        r2Bucket: input.bucket || null,
        r2Endpoint: input.endpoint || null,
      },
      update: {
        ...(input.accountId !== undefined && { r2AccountId: input.accountId || null }),
        ...(input.accessKeyId !== undefined && { r2AccessKeyId: input.accessKeyId || null }),
        ...(encryptedSecret !== undefined && { r2SecretAccessKeyEnc: encryptedSecret }),
        ...(input.bucket !== undefined && { r2Bucket: input.bucket || null }),
        ...(input.endpoint !== undefined && { r2Endpoint: input.endpoint || null }),
      },
    });
  }

  /**
   * Clears only the R2 fields: the row also holds the default per-user
   * storage limit (see StorageQuotaService), which "revert to env vars"
   * shouldn't touch.
   */
  async clearConfig(): Promise<void> {
    await this.prisma.client.storageSettings.updateMany({
      where: { id: SINGLETON_ID },
      data: { r2AccountId: null, r2AccessKeyId: null, r2SecretAccessKeyEnc: null, r2Bucket: null, r2Endpoint: null },
    });
  }
}

async function isHeld(hash: string, location: StorageLocation): Promise<boolean> {
  try {
    return Number((await redis().get(heldKey(hash, location))) ?? 0) > 0;
  } catch {
    return false;
  }
}

async function isBeingDeleted(hash: string, location: StorageLocation): Promise<boolean> {
  try {
    return Number((await redis().get(deletingKey(hash, location))) ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Counted, as hold() is: two may be deleting the same bytes. */
async function markDeleting(hash: string, location: StorageLocation): Promise<void> {
  await redis()
    .multi()
    .incr(deletingKey(hash, location))
    .expire(deletingKey(hash, location), DELETING_S)
    .exec()
    .catch(() => undefined);
}

async function unmarkDeleting(hash: string, location: StorageLocation): Promise<void> {
  try {
    if ((await redis().decr(deletingKey(hash, location))) <= 0) await redis().del(deletingKey(hash, location));
  } catch {
    // Without Redis, nothing was marked.
  }
}

/** Whether `hash` is held, then kept for sweepDeferred() to look at again. */
async function deferIfHeld(hash: string, location: StorageLocation): Promise<boolean> {
  if (!(await isHeld(hash, location))) return false;
  await redis()
    .sadd(DEFERRED_KEY, `${location ?? ""}|${hash}`)
    .catch(() => undefined);
  return true;
}

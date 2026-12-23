import { ForbiddenException, Injectable, PayloadTooLargeException } from "@nestjs/common";
import type { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import { usedBytesSql } from "./stored-files.js";
import { capabilitiesOf, ownCapabilities, ownTeamStorageLimitMb, teamStorageLimitMb } from "../roles/capabilities.js";

/** Used when no role and no Admin > Storage setting gives a limit. */
export const BUILT_IN_DEFAULT_USER_STORAGE_LIMIT_MB = 50;
export const BUILT_IN_DEFAULT_TEAM_STORAGE_LIMIT_MB = 50;

const BYTES_PER_MB = 1024 * 1024;
const SINGLETON_ID = "singleton";

export interface StorageUsage {
  usedBytes: number;
  /** Null means unlimited (global admins). */
  limitBytes: number | null;
}

/**
 * Storage limits (issue #160). A file on what's a team's - its songs, brands,
 * decks, quizzes, screen templates - counts against the team's pool, whoever
 * uploaded it; the rest against whoever uploaded it. Which kinds count is in
 * STORED_FILES (issue #780). Counted logically: two uploads of the same file each count,
 * even though content-addressed storage keeps one copy. Avatars don't count.
 * The limits come from storage roles (the largest wins), else Admin >
 * Storage's defaults.
 *
 * Global admins aren't limited - they bulk-upload whole published
 * catalogs, which would blow through any cap - nor is what they upload to a
 * team's songs.
 */
@Injectable()
export class StorageQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Resolved fresh on every call, like the rest of Admin > Storage. */
  async getDefaultLimitMb(): Promise<{ limitMb: number; isBuiltIn: boolean }> {
    const configured = (await this.settings())?.defaultUserStorageLimitMb;
    return configured == null
      ? { limitMb: BUILT_IN_DEFAULT_USER_STORAGE_LIMIT_MB, isBuiltIn: true }
      : { limitMb: configured, isBuiltIn: false };
  }

  async getDefaultTeamLimitMb(): Promise<{ limitMb: number; isBuiltIn: boolean }> {
    const configured = (await this.settings())?.defaultTeamStorageLimitMb;
    return configured == null
      ? { limitMb: BUILT_IN_DEFAULT_TEAM_STORAGE_LIMIT_MB, isBuiltIn: true }
      : { limitMb: configured, isBuiltIn: false };
  }

  /** Null resets to the built-in default; undefined leaves it. */
  async setDefaultLimits(limits: { userMb?: number | null; teamMb?: number | null }): Promise<void> {
    const data = {
      ...(limits.userMb !== undefined && { defaultUserStorageLimitMb: limits.userMb }),
      ...(limits.teamMb !== undefined && { defaultTeamStorageLimitMb: limits.teamMb }),
    };
    await this.prisma.client.storageSettings.upsert({ where: { id: SINGLETON_ID }, create: { id: SINGLETON_ID, ...data }, update: data });
  }

  /** What each person stores themselves: everything they added that isn't a team's. */
  async usedBytesByUser(): Promise<Map<string, number>> {
    return this.used("person");
  }

  /** What each team's pool holds: every file on what's the team's, whoever added it. */
  async usedBytesByTeam(): Promise<Map<string, number>> {
    return this.used("team");
  }

  /** From the one list of kinds of file (STORED_FILES), so a new kind counts everywhere at once. */
  private async used(whose: "team" | "person", id?: string): Promise<Map<string, number>> {
    const rows = await this.prisma.client.$queryRaw<{ owner: string; bytes: bigint | number | { toString(): string } | null }[]>(usedBytesSql(whose, id));
    return new Map(rows.map((row) => [row.owner, Number(row.bytes ?? 0)]));
  }

  /** A user's own limit: their largest storage role's, else the default; none for global admins. */
  async userLimitBytes(userId: string, isGlobalAdmin: boolean): Promise<number | null> {
    if (isGlobalAdmin) return null;
    const [{ storageLimitMb }, { limitMb }] = await Promise.all([capabilitiesOf(this.prisma.client, userId), this.getDefaultLimitMb()]);
    return (storageLimitMb ?? limitMb) * BYTES_PER_MB;
  }

  /** A team's pool: its largest storage role's, else the teams' default. */
  async teamLimitBytes(teamId: string): Promise<number> {
    const [own, { limitMb }] = await Promise.all([teamStorageLimitMb(this.prisma.client, teamId), this.getDefaultTeamLimitMb()]);
    return (own ?? limitMb) * BYTES_PER_MB;
  }

  async getUsage(userId: string): Promise<StorageUsage> {
    const [user, used] = await Promise.all([this.prisma.client.user.findUniqueOrThrow({ where: { id: userId }, select: { isGlobalAdmin: true } }), this.used("person", userId)]);
    return { usedBytes: used.get(userId) ?? 0, limitBytes: await this.userLimitBytes(userId, user.isGlobalAdmin) };
  }

  async getTeamUsage(teamId: string): Promise<StorageUsage> {
    const [used, limitBytes] = await Promise.all([this.used("team", teamId), this.teamLimitBytes(teamId)]);
    return { usedBytes: used.get(teamId) ?? 0, limitBytes };
  }

  /**
   * Throws 413 if storing `incomingBytes` more would go over the limit: the
   * song's team's pool when it's a team's song, else the uploader's own.
   */
  async assertCanStore(userId: string, incomingBytes: number, songVersionId?: string): Promise<void> {
    const song = songVersionId
      ? await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { ownerTeamId: true } })
      : null;
    if (song?.ownerTeamId) return this.assertCanStoreForTeam(userId, song.ownerTeamId, incomingBytes);
    const { usedBytes, limitBytes } = await this.getUsage(userId);
    if (limitBytes !== null && usedBytes + incomingBytes > limitBytes) {
      throw new PayloadTooLargeException({
        code: "STORAGE_LIMIT_EXCEEDED",
        message: `This upload would exceed your storage limit (${formatMb(usedBytes)} of ${formatMb(limitBytes)} used).`,
        usedBytes,
        limitBytes,
      });
    }
  }

  /** assertCanStore() for a file on what a team may own (a deck, a quiz, a brand, a screen part): its pool when a team does, else the uploader's own. */
  async assertCanStoreOn(userId: string, { ownerTeamId }: { ownerTeamId: string | null }, incomingBytes: number): Promise<void> {
    return ownerTeamId ? this.assertCanStoreForTeam(userId, ownerTeamId, incomingBytes) : this.assertCanStore(userId, incomingBytes);
  }

  /** Throws 413 if storing `incomingBytes` more in a team's pool would go over its limit - a team's song's file, a team's brand's (issue #279). */
  async assertCanStoreForTeam(userId: string, teamId: string, incomingBytes: number): Promise<void> {
    const uploader = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { isGlobalAdmin: true } });
    if (uploader?.isGlobalAdmin) return;
    return this.assertTeamHasRoom(teamId, incomingBytes);
  }

  /** assertCanStoreForTeam() for a file from someone without an account (issue #526). */
  async assertTeamHasRoom(teamId: string, incomingBytes: number): Promise<void> {
    const { usedBytes, limitBytes } = await this.getTeamUsage(teamId);
    if (usedBytes + incomingBytes > (limitBytes ?? Infinity)) {
      throw new PayloadTooLargeException({
        code: "TEAM_STORAGE_LIMIT_EXCEEDED",
        message: `This upload would exceed the team's storage limit (${formatMb(usedBytes)} of ${formatMb(limitBytes ?? 0)} used).`,
        usedBytes,
        limitBytes,
      });
    }
  }

  /**
   * Throws 413 if a file going into an organisation's own bucket (issue #206)
   * is over the limits its admins set there: the largest file, what the
   * song's team keeps there, what the uploader has put there. Only its own
   * roles' holders keep files there (and its admins, who give them): a role's
   * storage tier, given to the person or to the team, wins, else its
   * defaults - as the server's roles and Admin > Storage's do. Global admins
   * aren't held to them, as with the server's own. `wholeFile: false` when
   * `incomingBytes` is several files (stems), held to the pools only.
   */
  async assertCanStoreInOrganization(organizationId: string, userId: string, incomingBytes: number, songVersionId: string, { wholeFile = true } = {}): Promise<void> {
    const [limits, uploader, song] = await Promise.all([
      this.prisma.client.organizationStorage.findUnique({ where: { organizationId }, select: { teamLimitMb: true, memberLimitMb: true, maxFileMb: true } }),
      this.prisma.client.user.findUnique({ where: { id: userId }, select: { isGlobalAdmin: true } }),
      this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { ownerTeamId: true } }),
    ]);
    if (!limits || uploader?.isGlobalAdmin) return;
    const [own, membership] = await Promise.all([
      ownCapabilities(this.prisma.client, userId, { organizationId }),
      this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId, userId } }, select: { role: true } }),
    ]);
    if (!own.canStoreFiles && membership?.role !== "ADMIN") {
      throw new ForbiddenException("Files on this team's songs are kept in its organisation's own storage: that needs one of the organisation's roles, which its admins give");
    }
    if (wholeFile && limits.maxFileMb != null && incomingBytes > limits.maxFileMb * BYTES_PER_MB) {
      throw new PayloadTooLargeException({
        code: "ORGANIZATION_FILE_TOO_LARGE",
        message: `This file is larger than your organisation allows (${limits.maxFileMb} MB).`,
        limitBytes: limits.maxFileMb * BYTES_PER_MB,
      });
    }
    const used = async (where: Prisma.AttachmentWhereInput) => {
      const sum = await this.prisma.client.attachment.aggregate({ where: { storedInOrganizationId: organizationId, ...where }, _sum: { sizeBytes: true, originalSizeBytes: true } });
      return (sum._sum.sizeBytes ?? 0) + (sum._sum.originalSizeBytes ?? 0);
    };
    const teamLimitMb = song?.ownerTeamId ? ((await ownTeamStorageLimitMb(this.prisma.client, organizationId, song.ownerTeamId)) ?? limits.teamLimitMb) : null;
    if (teamLimitMb != null && song?.ownerTeamId) {
      const usedBytes = await used({ songVersion: { ownerTeamId: song.ownerTeamId } });
      const limitBytes = teamLimitMb * BYTES_PER_MB;
      if (usedBytes + incomingBytes > limitBytes) {
        throw new PayloadTooLargeException({
          code: "TEAM_STORAGE_LIMIT_EXCEEDED",
          message: `This upload would exceed the team's storage limit in your organisation (${formatMb(usedBytes)} of ${formatMb(limitBytes)} used).`,
          usedBytes,
          limitBytes,
        });
      }
    }
    const memberLimitMb = own.storageLimitMb ?? limits.memberLimitMb;
    if (memberLimitMb != null) {
      const usedBytes = await used({ uploadedByUserId: userId });
      const limitBytes = memberLimitMb * BYTES_PER_MB;
      if (usedBytes + incomingBytes > limitBytes) {
        throw new PayloadTooLargeException({
          code: "STORAGE_LIMIT_EXCEEDED",
          message: `This upload would exceed your storage limit in your organisation (${formatMb(usedBytes)} of ${formatMb(limitBytes)} used).`,
          usedBytes,
          limitBytes,
        });
      }
    }
  }

  private settings() {
    return this.prisma.client.storageSettings.findUnique({
      where: { id: SINGLETON_ID },
      select: { defaultUserStorageLimitMb: true, defaultTeamStorageLimitMb: true },
    });
  }
}

function formatMb(bytes: number): string {
  return `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
}


import { randomUUID } from "node:crypto";
import { InjectQueue } from "@nestjs/bullmq";
import { ConflictException, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { UNUSED_AFTER_DAYS, type UnusedFilesReport } from "@oneverse/core";
import type { Queue } from "bullmq";
import { isJobGoing } from "../jobs/job-going.js";
import { UNUSED_FILES_QUEUE } from "../jobs/jobs.constants.js";
import { redis } from "../jobs/redis.js";
import type { ListedObject } from "./object-storage-driver.js";
import { StorageService } from "./storage.service.js";

/** The last report, and the files it's about ("key:bytes"), kept a week: older, it's looked for again. */
const REPORT_KEY = "songverse:storage:unused";
const filesKey = (reportId: string) => `songverse:storage:unused:${reportId}`;
const KEPT_S = 7 * 24 * 60 * 60;
const LARGEST = 10;
const AT_ONCE = 500;

export type UnusedFilesJob = { reportId: string; work: "look" | "delete" };
const jobId = ({ reportId, work }: UnusedFilesJob) => `${work}-${reportId}`;
/** With the storage it's about: once another is in use, it says nothing about that one. */
type Kept = UnusedFilesReport & { where: string | null };

/** A file of ours is named by the hash of its bytes. Anything else in there (a backup's folder, another app's) isn't looked at. */
const isOurs = (key: string) => /^[0-9a-f]{64}$/.test(key);

/**
 * Admin > Storage > Unused files (issue #794): what's in the server's storage
 * and nothing names any more, left behind by a bug or a crash. The Worker
 * makes a report when an admin asks; nothing is deleted until they've read it
 * and say so, and then only what's in it, each file checked again. Files less
 * than UNUSED_AFTER_DAYS old are left out: one may still be on its way.
 */
@Injectable()
export class UnusedFilesService {
  private readonly logger = new Logger(UnusedFilesService.name);

  constructor(
    private readonly storage: StorageService,
    @InjectQueue(UNUSED_FILES_QUEUE) private readonly queue: Queue<UnusedFilesJob>,
  ) {}

  async report(): Promise<UnusedFilesReport | null> {
    const kept = await this.read();
    if (!kept) return null;
    const { where, ...report } = kept;
    // Its Worker stopped halfway: said, rather than working for ever.
    if (isWorking(report) && !(await isJobGoing(this.queue, jobId({ reportId: report.id, work: report.state === "looking" ? "look" : "delete" }), new Date(report.changedAt), (job) => job.reportId === report.id))) return { ...report, state: "stopped" };
    return { ...report, otherStorage: where !== null && where !== (await this.storage.whichStorage()) };
  }

  /** Has the Worker look, unless it's at it. */
  async look(): Promise<void> {
    await this.assertIdle();
    const now = new Date().toISOString();
    const id = randomUUID();
    await this.write({ id, state: "looking", askedAt: now, changedAt: now, where: null, otherStorage: false, checkedFiles: 0, checkedBytes: 0, files: 0, bytes: 0, oldest: null, newest: null, largest: [], deletedFiles: 0, deletedBytes: 0 });
    await this.ask({ reportId: id, work: "look" });
  }

  /** Has the Worker delete what the report an admin read lists. */
  async delete(reportId: string): Promise<void> {
    await this.assertIdle();
    const report = await this.read();
    if (!report || report.id !== reportId || report.state !== "ready") throw new ConflictException({ code: "REPORT_GONE", message: "There's a newer report, or this one is over: look again first" });
    if (report.where !== (await this.storage.whichStorage())) throw new ConflictException({ code: "OTHER_STORAGE", message: "This report is about the storage used before: look again first" });
    await this.write({ ...report, state: "deleting", changedAt: new Date().toISOString() });
    await this.ask({ reportId, work: "delete" });
  }

  /** The Worker's part. */
  async run({ reportId, work }: UnusedFilesJob): Promise<{ files: number } | { skipped: string }> {
    const report = await this.read();
    if (!report || report.id !== reportId) return { skipped: "another report since" };
    try {
      return work === "look" ? await this.find(report) : await this.clear(report);
    } catch (error) {
      await this.write({ ...report, state: "failed", changedAt: new Date().toISOString() });
      throw error;
    }
  }

  private async find(report: Kept): Promise<{ files: number }> {
    const { where, objects } = await this.storage.contents();
    const until = Date.now() - UNUSED_AFTER_DAYS * 24 * 60 * 60 * 1000;
    let [checkedFiles, checkedBytes] = [0, 0];
    const old: ListedObject[] = [];
    for await (const object of objects) {
      if (!isOurs(object.key)) continue;
      checkedFiles++;
      checkedBytes += object.sizeBytes;
      if (object.storedAt.getTime() < until) old.push(object);
    }
    // Read after the listing: what was given a row meanwhile is in use.
    const used = await this.storage.usedKeys();
    const unused = old.filter((object) => !used.has(object.key)).sort((a, b) => b.sizeBytes - a.sizeBytes);
    for (let i = 0; i < unused.length; i += AT_ONCE) await redis().rpush(filesKey(report.id), ...unused.slice(i, i + AT_ONCE).map((object) => `${object.key}:${object.sizeBytes}`));
    await redis().expire(filesKey(report.id), KEPT_S);
    if ((await this.read())?.id !== report.id) return { files: 0 };
    const byDate = unused.map((object) => object.storedAt.toISOString()).sort();
    await this.write({
      ...report,
      state: "ready",
      changedAt: new Date().toISOString(),
      where,
      checkedFiles,
      checkedBytes,
      files: unused.length,
      bytes: unused.reduce((sum, object) => sum + object.sizeBytes, 0),
      oldest: byDate[0] ?? null,
      newest: byDate.at(-1) ?? null,
      largest: unused.slice(0, LARGEST).map((object) => ({ key: object.key, bytes: object.sizeBytes, storedAt: object.storedAt.toISOString() })),
    });
    this.logger.log(`Unused files: ${unused.length} of ${checkedFiles}`);
    return { files: unused.length };
  }

  private async clear(report: Kept): Promise<{ files: number }> {
    let [deletedFiles, deletedBytes] = [0, 0];
    for (let i = 0; i < report.files; i += AT_ONCE) {
      // Another storage chosen while this runs: its files aren't the ones listed.
      if ((await this.storage.whichStorage()) !== report.where) throw new Error("Another storage is in use now");
      const sizes = new Map((await redis().lrange(filesKey(report.id), i, i + AT_ONCE - 1)).map((one) => [one.slice(0, 64), Number(one.slice(65))]));
      for (const key of await this.storage.deleteUnreferenced([...sizes.keys()])) {
        deletedFiles++;
        deletedBytes += sizes.get(key) ?? 0;
      }
    }
    await this.write({ ...report, state: "deleted", changedAt: new Date().toISOString(), deletedFiles, deletedBytes });
    await redis().del(filesKey(report.id));
    this.logger.log(`Unused files: ${deletedFiles} deleted`);
    return { files: deletedFiles };
  }

  private async assertIdle(): Promise<void> {
    const report = await this.report();
    if (report && isWorking(report)) throw new ConflictException("The Worker is still at it");
  }

  private async ask(job: UnusedFilesJob): Promise<void> {
    await this.queue.add(job.work, job, { jobId: jobId(job), attempts: 1, removeOnComplete: true, removeOnFail: true });
  }

  private async read(): Promise<Kept | null> {
    const kept = await redis()
      .get(REPORT_KEY)
      .catch(() => {
        throw new ServiceUnavailableException("Redis isn't answering");
      });
    return kept ? (JSON.parse(kept) as Kept) : null;
  }

  private async write(report: Kept): Promise<void> {
    await redis().set(REPORT_KEY, JSON.stringify(report), "EX", KEPT_S);
  }
}

const isWorking = (report: UnusedFilesReport) => report.state === "looking" || report.state === "deleting";

import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { ForbiddenException, Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { parseSheetReport, readSheetMusic, readSongDocument, SHEET_REPORT_MAX_BYTES, sheetMusicText } from "@oneverse/core";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { keepSheet } from "../attachments/sheet-reports.js";
import { redis } from "../jobs/redis.js";
import { JOB_WORKER_OPTIONS, SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { converterVersion, DemucsError, demucsHealth, downloadDemucsFile, getScore, submitScore, type SonicScore } from "../stem-separation/demucs-client.js";
import { serverOfSeparation, type SeparationServer } from "../stem-separation/sonic-servers.js";
import { keepUploads } from "../storage/keep-uploads.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";

export interface SheetConversionJob {
  conversionId: string;
  /** Shown in Admin > Background jobs. */
  filename?: string;
}

const KEPT = { removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } } as const;
export const CONVERSION_JOB_OPTIONS = { ...KEPT, attempts: 3, backoff: { type: "exponential", delay: 30000 } } as const;
/** A page takes seconds, but it waits behind the server's other jobs: stems can hold it for hours. */
const GIVEN_UP_AFTER_MS = 24 * 60 * 60 * 1000;
export const TOOK_TOO_LONG = "The Sonic server didn't finish it in a day";
/** Sent more than a day ago; one still waiting for its turn (null) isn't. */
export const givenUp = (sentAt: Date | null) => !!sentAt && Date.now() - sentAt.getTime() > GIVEN_UP_AFTER_MS;

/** Sends the next of the songbooks' conversions (issue #1086): asked for when one is over, and every 5 minutes. */
export const FEED = "feed";
export const FEED_JOB_OPTIONS = { removeOnComplete: true, removeOnFail: 50 } as const;
const FEED_EVERY_MS = 5 * 60 * 1000;
/** Of the songbooks' at one server at a time: it converts them one by one, and a song's own PDF or stems wait behind these only. */
const AT_ONCE = 4;
/** Claimed this long ago and still not sent: its job was lost with the process. */
const CLAIM_LOST_AFTER_MS = 60 * 60 * 1000;
/** The server's trouble, not the PDF's: no answer, its key refused, too busy. */
const isAway = (error: unknown) => error instanceof DemucsError && (error.status === undefined || [401, 403, 408, 429, 502, 503, 504].includes(error.status));
/** Asked every 5 seconds the first minute, then every 30. */
const askedAgainIn = (startedAt: Date) => (Date.now() - startedAt.getTime() < 60_000 ? 5000 : 30_000);
const NOT_CONNECTED = "Its Sonic server is no longer connected";
const MAX_SHEET_BYTES = 25 * 1024 * 1024;

/**
 * PDFs made into sheet music in the Worker (issue #1062). `submit` sends one
 * to its Sonic server with the song's chart; `sync` asks where it is, again
 * a little later until it's done, then puts the sheet on the song with the
 * converter's report. A songbook's are sent by `feed`, a few at a time.
 */
@Processor(SHEET_CONVERSION_QUEUE, JOB_WORKER_OPTIONS)
export class SheetConversionProcessor extends WorkerHost {
  private readonly logger = new Logger(SheetConversionProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly songs: SongVersionsService,
    private readonly notifications: NotificationsService,
    @InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  /** What it stores is kept from the clean-up until the job is over (issue #794). */
  process(job: Job<SheetConversionJob>): Promise<unknown> {
    if (job.name === FEED) return this.feed();
    return keepUploads(async () => {
      const conversion = await this.prisma.client.sheetConversion.findUnique({ where: { id: job.data.conversionId } });
      if (!conversion) return { skipped: "gone" };
      const server = await serverOfSeparation(conversion);
      if (!server) return this.fail(conversion.id, NOT_CONNECTED);
      try {
        if (job.name === "submit") return conversion.status === "QUEUED" ? await this.submit(conversion, server) : { skipped: "already sent" };
        return conversion.status === "SUBMITTED" ? await this.sync(conversion, server) : { skipped: "nothing to bring in" };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // A refusal won't change; a server that's away might come back.
        const final = error instanceof DemucsError && error.status !== undefined && error.status < 500;
        if (final || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
          // A songbook's isn't failed by a server that's away: it waits for it again.
          if (conversion.songbookId && isAway(error)) {
            await this.putBack(conversion.id, message);
            return { waiting: message };
          }
          await this.fail(conversion.id, message);
        }
        throw final ? new UnrecoverableError(message) : error;
      }
    });
  }

  private async fail(id: string, error: string) {
    const conversion = await this.prisma.client.sheetConversion.update({ where: { id }, data: { status: "FAILED", error: error.slice(0, 500) } });
    if (conversion.songbookId) await this.feedLater();
    await this.over(conversion, error);
    return { failed: error };
  }

  /** Whoever asked for it is told (issue #1098): of a songbook's, once, when the last of those asked for together is over. */
  private async over({ songVersionId, songbookId, requestedByUserId, sourceFilename, createdAt }: Pick<Conversion, "songVersionId" | "songbookId" | "requestedByUserId" | "sourceFilename" | "createdAt">, error?: string) {
    const client = this.prisma.client;
    if (!songbookId) {
      const song = await client.songVersion.findUnique({ where: { id: songVersionId }, select: { title: true } });
      return this.notifications.taskOver(requestedByUserId, { kind: "SHEET", subject: song?.title ?? sourceFilename, failed: error !== undefined, note: error, url: `/library/${songVersionId}?tab=files` });
    }
    // Asked for together: made at the same moment (SongbookSheetConversionService.start).
    const states = await client.sheetConversion.groupBy({ by: ["status"], where: { songbookId, requestedByUserId, createdAt }, _count: true });
    const count = (status: string) => states.find((one) => one.status === status)?._count ?? 0;
    if (count("QUEUED") + count("SUBMITTED") > 0) return;
    // Two ending at once both see the last one over: said by one.
    const first = await redis().set(`songverse:sheets-over:${songbookId}:${createdAt.getTime()}`, "1", "EX", 24 * 60 * 60, "NX").catch(() => "OK");
    if (first !== "OK") return;
    const songbook = await client.songbook.findUnique({ where: { id: songbookId }, select: { name: true } });
    const counts = { done: count("COMPLETED"), failed: count("FAILED") };
    await this.notifications.taskOver(requestedByUserId, { kind: "SONGBOOK_SHEETS", subject: songbook?.name ?? "", failed: counts.done === 0, counts, url: `/songbooks/${songbookId}` });
  }

  /** Waiting for its turn again, with why; the feed every 5 minutes tries it. */
  private putBack(id: string, error: string) {
    return this.prisma.client.sheetConversion.update({ where: { id }, data: { status: "QUEUED", jobId: null, sentAt: null, error: error.slice(0, 500) } });
  }

  private feedLater() {
    return this.queue.add(FEED, {}, FEED_JOB_OPTIONS);
  }

  /** The songbooks' waiting conversions, the first asked for first, until each server that answers has `AT_ONCE`. */
  private async feed() {
    const client = this.prisma.client;
    await client.sheetConversion.updateMany({ where: { songbookId: { not: null }, status: "QUEUED", sentAt: { lt: new Date(Date.now() - CLAIM_LOST_AFTER_MS) } }, data: { sentAt: null } });
    const waiting = { status: "QUEUED", sentAt: null } as const;
    let sent = 0;
    for (const at of await client.sheetConversion.findMany({ where: waiting, distinct: ["sonicServerId", "ownServer"], select: { sonicServerId: true, ownServer: true } })) {
      const server = await serverOfSeparation(at);
      if (!server) {
        const failed = await client.sheetConversion.updateManyAndReturn({ where: { ...waiting, ...at }, data: { status: "FAILED", error: NOT_CONNECTED } });
        const together = new Map(failed.map((row) => [`${row.songbookId}:${row.createdAt.getTime()}`, row]));
        for (const row of together.values()) await this.over(row, NOT_CONNECTED);
        continue;
      }
      const trouble = await demucsHealth(server).then(
        (health) => (converterVersion(health) ? null : "The Sonic server no longer has its sheet music converter"),
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );
      if (trouble) {
        await client.sheetConversion.updateMany({ where: { ...waiting, ...at }, data: { error: trouble.slice(0, 500) } });
        continue;
      }
      const next = await client.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('sheet-conversions:feed'))`;
        const there = await tx.sheetConversion.count({ where: { ...at, songbookId: { not: null }, status: { in: ["QUEUED", "SUBMITTED"] }, sentAt: { gt: new Date(Date.now() - GIVEN_UP_AFTER_MS) } } });
        const rows = await tx.sheetConversion.findMany({ where: { ...waiting, ...at }, orderBy: [{ createdAt: "asc" }, { sourceFilename: "asc" }], take: Math.max(0, AT_ONCE - there), select: { id: true, sourceFilename: true } });
        await tx.sheetConversion.updateMany({ where: { id: { in: rows.map((row) => row.id) } }, data: { sentAt: new Date(), error: null } });
        return rows;
      });
      for (const { id, sourceFilename } of next) await this.queue.add("submit", { conversionId: id, filename: sourceFilename } satisfies SheetConversionJob, CONVERSION_JOB_OPTIONS);
      if (next.length) await client.sheetConversion.updateMany({ where: { ...waiting, ...at, error: { not: null } }, data: { error: null } });
      sent += next.length;
    }
    return { sent };
  }

  private async submit(conversion: Conversion, server: SeparationServer) {
    const pdf = await this.prisma.client.attachment.findUnique({ where: { id: conversion.sourceAttachmentId } });
    if (!pdf) return this.fail(conversion.id, "The PDF was deleted before it could be sent");
    const score = await submitScore(server, await this.storage.get(pdf.storageKey, pdf.storedInOrganizationId), pdf.filename, await this.chartOf(conversion.songVersionId));
    await this.prisma.client.sheetConversion.update({ where: { id: conversion.id }, data: { status: "SUBMITTED", jobId: score.id, error: null } });
    await this.askLater(conversion, new Date());
    return { jobId: score.id };
  }

  /** The song's words and chords, to correct what's read on a scanned PDF; null without any. */
  private async chartOf(songVersionId: string): Promise<string | null> {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { documentJson: true } });
    try {
      return song && readSongDocument(song.documentJson).sections.length ? await this.songs.exportChordPro(songVersionId) : null;
    } catch {
      return null;
    }
  }

  private askLater(conversion: Conversion, startedAt = conversion.sentAt ?? conversion.createdAt) {
    return this.queue.add("sync", { conversionId: conversion.id, filename: conversion.sourceFilename } satisfies SheetConversionJob, { ...CONVERSION_JOB_OPTIONS, attempts: 8, delay: askedAgainIn(startedAt) });
  }

  private async sync(conversion: Conversion, server: SeparationServer) {
    let score: SonicScore;
    try {
      score = await getScore(server, conversion.jobId!);
    } catch (error) {
      if (error instanceof DemucsError && error.status === 404) return this.fail(conversion.id, "The Sonic server no longer has this conversion");
      throw error;
    }
    if (score.status === "failed") return this.fail(conversion.id, score.error || "The conversion failed at the Sonic server");
    if (score.status !== "completed") {
      if (givenUp(conversion.sentAt)) return this.fail(conversion.id, TOOK_TOO_LONG);
      await this.askLater(conversion);
      return { waiting: score.status };
    }
    return this.bringIn(conversion, server, score);
  }

  private async bringIn(conversion: Conversion, server: SeparationServer, score: SonicScore) {
    const file = async (name: string, max: number) => {
      const found = score.files?.find((each) => each.name === name);
      if (!found) throw new DemucsError(`The Sonic server's answer has no ${name}`);
      return downloadDemucsFile(server, found, "scores", max);
    };
    const [sheet, reportFile] = await Promise.all([file("score.musicxml", MAX_SHEET_BYTES), file("review.json", SHEET_REPORT_MAX_BYTES)]);
    const report = parseSheetReport(reportFile.toString("utf8"));
    if (!report || !readSheetMusic(sheetMusicText(sheet) ?? "")) return this.fail(conversion.id, "The sheet the Sonic server made can't be read");
    // What someone did to a sheet is said by the people here, not by the server.
    delete report.corrected;
    delete report.checked;

    const { songVersionId, requestedByUserId } = conversion;
    const location = await this.storage.locationForSong(songVersionId);
    if (requestedByUserId) {
      try {
        if (location) await this.quota.assertCanStoreInOrganization(location, requestedByUserId, sheet.length, songVersionId);
        else await this.quota.assertCanStore(requestedByUserId, sheet.length, songVersionId);
      } catch (error) {
        return this.fail(conversion.id, error instanceof ForbiddenException ? error.message : "The sheet would go over the storage limit");
      }
    }
    const pdf = await this.prisma.client.attachment.findUnique({ where: { id: conversion.sourceAttachmentId }, select: { visibility: true, visibleToTeamId: true } });
    const mimeType = "application/vnd.recordare.musicxml+xml";
    const { hash, sizeBytes } = await this.storage.put(sheet, mimeType, location);
    const base = conversion.sourceFilename.replace(/\.pdf$/i, "");
    const { unused } = await keepSheet(
      this.prisma.client,
      {
        songVersionId,
        type: "MUSICXML",
        filename: `${base}.musicxml`,
        mimeType,
        storageKey: hash,
        storedInOrganizationId: location,
        sizeBytes,
        uploadedByUserId: requestedByUserId,
        // Seen by whoever sees the PDF; the requester's alone if it's gone.
        visibility: pdf?.visibility ?? "PRIVATE",
        visibleToTeamId: pdf?.visibleToTeamId ?? null,
      },
      report,
      // Beside a sheet someone corrected or checked, never in its place.
      `${base} (${report.converter?.version ?? "new"}).musicxml`,
    );
    await this.storage.deleteUnreferencedFiles(unused);
    await this.prisma.client.sheetConversion.update({ where: { id: conversion.id }, data: { status: "COMPLETED", error: null } });
    if (conversion.songbookId) await this.feedLater();
    await this.over(conversion);
    this.logger.log(`Made sheet music from ${conversion.sourceFilename}`);
    return { bars: report.bars.length };
  }
}

type Conversion = { id: string; songVersionId: string; sourceAttachmentId: string; sourceFilename: string; requestedByUserId: string | null; jobId: string | null; songbookId: string | null; sentAt: Date | null; createdAt: Date };

/** Registers the feed; upsertJobScheduler is idempotent, so every process registering it leaves one. */
@Injectable()
export class SheetConversionScheduler implements OnModuleInit {
  constructor(@InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(FEED, { every: FEED_EVERY_MS }, { name: FEED, opts: FEED_JOB_OPTIONS });
  }
}

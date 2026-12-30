import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { ForbiddenException, Logger } from "@nestjs/common";
import { parseSheetReport, readSheetMusic, readSongDocument, SHEET_REPORT_MAX_BYTES, sheetMusicText } from "@oneverse/core";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { keepSheet } from "../attachments/sheet-reports.js";
import { JOB_WORKER_OPTIONS, SHEET_CONVERSION_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { DemucsError, downloadDemucsFile, getScore, submitScore, type SonicScore } from "../stem-separation/demucs-client.js";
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
export const GIVEN_UP_AFTER_MS = 24 * 60 * 60 * 1000;
export const TOOK_TOO_LONG = "The Sonic server didn't finish it in a day";
/** Asked every 5 seconds the first minute, then every 30. */
const askedAgainIn = (startedAt: Date) => (Date.now() - startedAt.getTime() < 60_000 ? 5000 : 30_000);
const MAX_SHEET_BYTES = 25 * 1024 * 1024;

/**
 * PDFs made into sheet music in the Worker (issue #1062). `submit` sends one
 * to its Sonic server with the song's chart; `sync` asks where it is, again
 * a little later until it's done, then puts the sheet on the song with the
 * converter's report.
 */
@Processor(SHEET_CONVERSION_QUEUE, JOB_WORKER_OPTIONS)
export class SheetConversionProcessor extends WorkerHost {
  private readonly logger = new Logger(SheetConversionProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly songs: SongVersionsService,
    @InjectQueue(SHEET_CONVERSION_QUEUE) private readonly queue: Queue,
  ) {
    super();
  }

  /** What it stores is kept from the clean-up until the job is over (issue #794). */
  process(job: Job<SheetConversionJob>): Promise<unknown> {
    return keepUploads(async () => {
      const conversion = await this.prisma.client.sheetConversion.findUnique({ where: { id: job.data.conversionId } });
      if (!conversion) return { skipped: "gone" };
      const server = await serverOfSeparation(conversion);
      if (!server) return this.fail(conversion.id, "Its Sonic server is no longer connected");
      try {
        if (job.name === "submit") return conversion.status === "QUEUED" ? await this.submit(conversion, server) : { skipped: "already sent" };
        return conversion.status === "SUBMITTED" ? await this.sync(conversion, server) : { skipped: "nothing to bring in" };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // A refusal won't change; a server that's away might come back.
        const final = error instanceof DemucsError && error.status !== undefined && error.status < 500;
        if (final || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await this.fail(conversion.id, message);
        throw final ? new UnrecoverableError(message) : error;
      }
    });
  }

  private async fail(id: string, error: string) {
    await this.prisma.client.sheetConversion.update({ where: { id }, data: { status: "FAILED", error: error.slice(0, 500) } });
    return { failed: error };
  }

  private async submit(conversion: Conversion, server: SeparationServer) {
    const pdf = await this.prisma.client.attachment.findUnique({ where: { id: conversion.sourceAttachmentId } });
    if (!pdf) return this.fail(conversion.id, "The PDF was deleted before it could be sent");
    const score = await submitScore(server, await this.storage.get(pdf.storageKey, pdf.storedInOrganizationId), pdf.filename, await this.chartOf(conversion.songVersionId));
    await this.prisma.client.sheetConversion.update({ where: { id: conversion.id }, data: { status: "SUBMITTED", jobId: score.id, error: null } });
    await this.askLater({ ...conversion, createdAt: new Date() });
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

  private askLater(conversion: Conversion) {
    return this.queue.add("sync", { conversionId: conversion.id, filename: conversion.sourceFilename } satisfies SheetConversionJob, { ...CONVERSION_JOB_OPTIONS, attempts: 8, delay: askedAgainIn(conversion.createdAt) });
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
      if (Date.now() - conversion.createdAt.getTime() > GIVEN_UP_AFTER_MS) return this.fail(conversion.id, TOOK_TOO_LONG);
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
    this.logger.log(`Made sheet music from ${conversion.sourceFilename}`);
    return { bars: report.bars.length };
  }
}

type Conversion = { id: string; songVersionId: string; sourceAttachmentId: string; sourceFilename: string; requestedByUserId: string | null; jobId: string | null; createdAt: Date };

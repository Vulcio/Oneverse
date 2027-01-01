import { Processor, WorkerHost } from "@nestjs/bullmq";
import { decodeSongFile, detectImportFormat, parseSheetReport, type SheetReport } from "@oneverse/core";
import { JOB_WORKER_OPTIONS } from "../jobs/jobs.constants.js";
import { Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongbooksService } from "../songbooks/songbooks.service.js";
import { SongInfoService } from "../song-versions/song-info.js";
import { SongVersionsService } from "../song-versions/song-versions.service.js";
import { StorageService } from "../storage/storage.service.js";
import { keepSheet } from "../attachments/sheet-reports.js";
import { BulkUploadsService } from "./bulk-uploads.service.js";
import { BULK_UPLOAD_QUEUE, CLOSE_BULK_UPLOAD, type BulkUploadJobData, type CloseBulkUploadJob } from "./bulk-upload.types.js";

/**
 * One job per file (see bulk-upload.types.ts for why the payload stays
 * small). Resolving the target SongVersion goes through
 * SongbooksService.ensureEntryForCode() - the exact same lazy-
 * materialization path the interactive "Start" button on a pending
 * catalog entry uses - so a bulk upload against a not-yet-started entry
 * is itself the "start", per docs/songbooks-and-catalog.md §7.
 */
@Processor(BULK_UPLOAD_QUEUE, JOB_WORKER_OPTIONS)
export class BulkUploadProcessor extends WorkerHost {
  private readonly logger = new Logger(BulkUploadProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly songbooksService: SongbooksService,
    private readonly songVersionsService: SongVersionsService,
    private readonly storage: StorageService,
    private readonly songInfo: SongInfoService,
    private readonly uploads: BulkUploadsService,
  ) {
    super();
  }

  async process(job: Job<BulkUploadJobData | CloseBulkUploadJob>): Promise<void> {
    if (job.name === CLOSE_BULK_UPLOAD) {
      const { bulkUploadId, total } = job.data as CloseBulkUploadJob;
      return this.uploads.close(bulkUploadId, total);
    }
    const data = job.data as BulkUploadJobData;
    let added = false;
    try {
      added = await this.bringIn(data);
    } finally {
      if (data.bulkUploadId) await this.uploads.count(data.bulkUploadId, added ? "done" : "failed");
    }
  }

  /** The file put on its song; false when no entry has its number (any more). */
  private async bringIn(data: BulkUploadJobData): Promise<boolean> {
    const { songbookId, entryCode, type, filename, mimeType, storageKey, sizeBytes, reportKey, uploadedByUserId } = data;
    const report = reportKey ? await this.takeReport(reportKey, filename) : null;

    const target = await this.songbooksService.ensureEntryForCode(songbookId, entryCode);
    if (!target) {
      this.logger.warn(`Skipping ${filename}: no entry (existing or catalog-backed) for code ${entryCode}`);
      // Stored for nothing: gone, unless something else has the same bytes.
      await this.storage.release(storageKey);
      await this.storage.deleteUnreferenced([storageKey]);
      return false;
    }

    if (type === "CHORDPRO") {
      // Read as a single file is (issue #438): any encoding, its format guessed; a file that isn't text is only kept.
      const text = decodeSongFile(await this.storage.get(storageKey));
      if (text === null) this.logger.warn(`${filename} isn't text: kept, not read`);
      else await this.songVersionsService.importText(target.songVersionId, text, detectImportFormat(text), uploadedByUserId ?? null);
    }

    const file = { songVersionId: target.songVersionId, type, filename, mimeType, storageKey, sizeBytes, uploadedByUserId: uploadedByUserId ?? null };
    if (type === "MUSICXML") {
      // A converter's sheet replaces the one it made before (issue #1057), unless someone corrected or checked that one.
      const { kept, unused } = await keepSheet(this.prisma.client, file, report);
      if (!kept) this.logger.log(`${filename}: song ${target.songVersionId} keeps the sheet someone corrected or checked`);
      await this.storage.release(storageKey);
      await this.storage.deleteUnreferencedFiles(unused);
    } else {
      // Kept alongside the parsed content, not instead of it - this is the
      // original upload (an export is built from the document on demand),
      // and for PDF it's the only artifact at all.
      await this.prisma.client.attachment.create({ data: file });
      // Referenced now: deleteUnreferenced() may look at it again (BulkUploadService held it).
      await this.storage.release(storageKey);
    }
    // What the song doesn't have yet, from the metadata providers (issue #352): a job of its own, one at a time.
    await this.songInfo.fill(target.songVersionId, uploadedByUserId ?? null);
    return true;
  }

  /** Reads a sheet's report, stored only to get here; null when it can't be read: the sheet comes in without it. */
  private async takeReport(key: string, filename: string): Promise<SheetReport | null> {
    const report = await this.storage.get(key).then((body) => parseSheetReport(body.toString("utf8")), () => null);
    if (!report) this.logger.warn(`The report of ${filename} can't be read: the file is kept without it`);
    await this.storage.release(key);
    await this.storage.deleteUnreferenced([key]);
    return report;
  }
}

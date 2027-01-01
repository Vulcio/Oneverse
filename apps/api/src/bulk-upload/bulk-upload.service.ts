import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { matchFilenamesToEntryCodes, SHEET_REPORT_MAX_BYTES, type BulkUploadFileMatch } from "@oneverse/core";
import type { Queue } from "bullmq";
import { PrismaService } from "../prisma/prisma.service.js";
import { SongbooksService } from "../songbooks/songbooks.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { StorageService } from "../storage/storage.service.js";
import { BulkUploadsService } from "./bulk-uploads.service.js";
import { BULK_UPLOAD_QUEUE, CLOSE_BULK_UPLOAD, type BulkUploadJobData, type CloseBulkUploadJob } from "./bulk-upload.types.js";
import type { BulkUploadTypeValue } from "./dto/bulk-upload-commit.dto.js";

/** How long an upload waits for its next part. */
const NEXT_PART_MS = 15 * 60 * 1000;

export interface BulkUploadCommitResult {
  bulkUploadId: string;
  queued: number;
  skipped: string[];
}

@Injectable()
export class BulkUploadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly songbooksService: SongbooksService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly uploads: BulkUploadsService,
    @InjectQueue(BULK_UPLOAD_QUEUE) private readonly queue: Queue<BulkUploadJobData | CloseBulkUploadJob>,
  ) {}

  async preview(songbookId: string, filenames: string[], type?: BulkUploadTypeValue): Promise<BulkUploadFileMatch[]> {
    const entryCodes = await this.entryCodesForNumberedSongbook(songbookId);
    return matchFilenamesToEntryCodes(filenames, entryCodes, type);
  }

  /**
   * Stores each matched file's bytes synchronously (fast - just a hash
   * and a write) and enqueues one small BullMQ job per file to do the
   * actual materialize/parse/link work in the background. Unmatched or
   * duplicate-matched files are reported back, never guessed at - see
   * the "review step is mandatory" rule in docs/songbooks-and-catalog.md
   * §7. Sent in several parts, they're one upload (issue #1098).
   */
  async commit(
    uploaderId: string,
    songbookId: string,
    type: BulkUploadTypeValue,
    files: UploadedDiskFile[],
    part: { bulkUploadId?: string; more?: boolean } = {},
  ): Promise<BulkUploadCommitResult> {
    const entryCodes = await this.entryCodesForNumberedSongbook(songbookId);
    const matches = matchFilenamesToEntryCodes(
      files.map((file) => file.originalname),
      entryCodes,
      type,
    );
    const matchByFilename = new Map(matches.map((match) => [match.filename, match]));

    // A converter's report goes with its sheet (issue #1057), not as a file of its own.
    const reports = new Map(files.flatMap((file) => {
      const sheet = matchByFilename.get(file.originalname)?.reportFor;
      return sheet && file.size <= SHEET_REPORT_MAX_BYTES ? [[sheet, file] as const] : [];
    }));

    const skipped: string[] = [];
    const accepted: { file: UploadedDiskFile; entryCode: string }[] = [];
    for (const file of files) {
      const match = matchByFilename.get(file.originalname);
      if (match?.status === "REPORT") continue;
      if (!match || match.status !== "MATCHED" || !match.entryCode) {
        skipped.push(file.originalname);
        continue;
      }
      accepted.push({ file, entryCode: match.entryCode });
    }

    // All-or-nothing against the storage limit, checked before anything is stored.
    await this.quota.assertCanStore(
      uploaderId,
      accepted.reduce((total, { file }) => total + file.size, 0),
    );

    // Counted in before the first is queued, so it isn't over before the rest are.
    const upload = await this.uploads.add(uploaderId, songbookId, accepted.length, part.bulkUploadId);
    let queued = 0;
    try {
      for (const { file, entryCode } of accepted) {
        const { hash, sizeBytes } = await this.storage.putUpload(file, file.mimetype);
        // Its row is the Worker's to make: kept until then (BulkUploadProcessor releases it).
        await this.storage.hold(hash);
        const report = reports.get(file.originalname);
        const reportKey = report && (await this.storage.putUpload(report, "application/json")).hash;
        if (reportKey) await this.storage.hold(reportKey);
        await this.queue.add("process-file", {
          songbookId,
          entryCode,
          type,
          filename: file.originalname,
          mimeType: file.mimetype,
          storageKey: hash,
          sizeBytes,
          ...(reportKey && { reportKey }),
          uploadedByUserId: uploaderId,
          bulkUploadId: upload.id,
        } satisfies BulkUploadJobData);
        queued++;
      }
    } catch (error) {
      // What was queued is still in; nothing more comes.
      await this.uploads.notComing(upload.id, accepted.length - queued);
      throw error;
    }
    if (part.more) await this.queue.add(CLOSE_BULK_UPLOAD, { bulkUploadId: upload.id, total: upload.total } satisfies CloseBulkUploadJob, { delay: NEXT_PART_MS });
    else await this.uploads.close(upload.id);
    return { bulkUploadId: upload.id, queued, skipped };
  }

  private async entryCodesForNumberedSongbook(songbookId: string): Promise<string[]> {
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { kind: true },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (songbook.kind !== "NUMBERED") {
      throw new BadRequestException("Bulk upload matches files by number - only supported for NUMBERED songbooks");
    }
    return this.songbooksService.entryCodesFor(songbookId);
  }
}

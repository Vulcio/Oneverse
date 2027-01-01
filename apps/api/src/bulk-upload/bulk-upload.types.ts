import type { BulkUploadTypeValue } from "./dto/bulk-upload-commit.dto.js";

/**
 * BullMQ job payload - deliberately small (references, not bytes). The
 * file itself is already written to object storage by the time this is
 * enqueued (see BulkUploadService.commit()), so the queue only ever
 * carries what's needed to find it again plus enough metadata to create
 * the Attachment row. Keeping raw file bytes out of Redis is what lets
 * this scale to thousands of files per batch.
 */
export interface BulkUploadJobData {
  songbookId: string;
  entryCode: string;
  type: BulkUploadTypeValue;
  filename: string;
  mimeType: string;
  storageKey: string;
  sizeBytes: number;
  /** A sheet's report (issue #1057), stored only until the Worker has read it. */
  reportKey?: string;
  /** Optional only for jobs queued before uploaders were tracked. */
  uploadedByUserId?: string;
  /** The upload it's one of (issue #1098); none for jobs queued before. */
  bulkUploadId?: string;
}

/** An upload whose next part never came (its tab was closed): over with what was sent. */
export interface CloseBulkUploadJob {
  bulkUploadId: string;
  /** How many files were in when this was asked: more since, and it's still being sent. */
  total: number;
}
export const CLOSE_BULK_UPLOAD = "close-abandoned";

export const BULK_UPLOAD_QUEUE = "bulk-upload";

import type { BulkUploadContentType } from "@oneverse/core";
import { showPageTask, taskStarted } from "@oneverse/app/background-tasks";
import { toast } from "@oneverse/ui/components/toast";
import { useSyncExternalStore } from "react";
import { apiClient } from "#/lib/api-client";

/** The API takes so many files, and so many MB, per request (issue #202). */
const BATCH_FILES = 100;
const BATCH_BYTES = 50 * 1024 * 1024;

/** A songbook's upload from this page: how many files are sent, then what came of it. */
interface BulkUploadState {
  sending: { done: number; of: number } | null;
  result: { queued: number; skipped: string[] } | null;
  /** Why it stopped; what was sent before (`result`) is still going in. */
  error: string | null;
}

const NOTHING: BulkUploadState = { sending: null, result: null, error: null };
const uploads = new Map<string, BulkUploadState>();
const listeners = new Map<string, Set<() => void>>();

function set(songbookId: string, state: BulkUploadState) {
  uploads.set(songbookId, state);
  for (const listener of listeners.get(songbookId) ?? []) listener();
}

/** A songbook's upload, kept while one goes to other pages (issue #1098). */
export function useBulkUpload(songbookId: string): BulkUploadState {
  return useSyncExternalStore(
    (listener) => {
      const ours = listeners.get(songbookId) ?? new Set();
      listeners.set(songbookId, ours.add(listener));
      return () => void ours.delete(listener);
    },
    () => uploads.get(songbookId) ?? NOTHING,
    () => NOTHING,
  );
}

export const clearBulkUpload = (songbookId: string) => set(songbookId, NOTHING);

const ask = (event: BeforeUnloadEvent) => event.preventDefault();

/**
 * Sends a songbook's files in parts, on whatever page of the app one goes to;
 * closing the tab asks first. `withReport` gives each file with what's sent
 * beside it; `failed` is the toast's title when it stops and the songbook's
 * page isn't there to say it. Whether all were sent.
 */
export async function startBulkUpload(songbook: { id: string; name: string }, type: BulkUploadContentType, files: File[], withReport: (file: File) => File[], failed: string): Promise<boolean> {
  const batches: File[][] = [];
  for (const file of files) {
    const last = batches.at(-1);
    if (!last || last.length >= BATCH_FILES || last.reduce((total, one) => total + one.size, 0) + file.size > BATCH_BYTES) batches.push([file]);
    else last.push(file);
  }
  const startedAt = new Date().toISOString();
  const result = { queued: 0, skipped: [] as string[] };
  let bulkUploadId: string | undefined;
  let shown = `sending-${songbook.id}`;
  const show = (done: number) => {
    set(songbook.id, { sending: { done, of: files.length }, result: null, error: null });
    showPageTask(shown, { kind: "BULK_UPLOAD", subject: songbook.name, url: `/songbooks/${songbook.id}`, step: "sending", done, total: files.length, startedAt });
  };
  window.addEventListener("beforeunload", ask);
  show(0);
  try {
    let done = 0;
    for (const [index, batch] of batches.entries()) {
      const sent = await apiClient.commitBulkUpload(songbook.id, type, batch.flatMap(withReport), { bulkUploadId, more: index < batches.length - 1 });
      result.queued += sent.queued;
      result.skipped.push(...sent.skipped);
      done += batch.length;
      if (!bulkUploadId) {
        // The server's task from here on: one line for both.
        showPageTask(shown, null);
        shown = bulkUploadId = sent.bulkUploadId;
      }
      show(done);
    }
    set(songbook.id, { sending: null, result, error: null });
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // No more parts: what was sent is told as it ends.
    if (bulkUploadId) void apiClient.commitBulkUpload(songbook.id, type, [], { bulkUploadId }).catch(() => undefined);
    if (!listeners.get(songbook.id)?.size) toast.error(failed, { description: `${songbook.name} · ${message}` });
    set(songbook.id, { sending: null, result: result.queued ? result : null, error: message });
    return false;
  } finally {
    showPageTask(shown, null);
    if (![...uploads.values()].some((upload) => upload.sending)) window.removeEventListener("beforeunload", ask);
    taskStarted();
  }
}

import type { Queue } from "bullmq";

/** How long after it was asked for a job may still be on its way to its queue. */
const ON_ITS_WAY_MS = 60_000;

/**
 * Whether the job something waits for is still to be done or being done
 * (issue #778). False when it's gone: it failed for good, it was cleared, or
 * the queue lost it - so whatever says "working" can say that it stopped.
 * `isIt` finds one queued before jobs had an id of their own.
 */
export async function isJobGoing<T>(queue: Queue<T>, jobId: string, askedAt: Date, isIt: (data: T) => boolean): Promise<boolean> {
  if (Date.now() - askedAt.getTime() < ON_ITS_WAY_MS && !(await queue.getJob(jobId))) return true;
  const state = await queue.getJobState(jobId);
  if (state === "completed" || state === "failed") return false;
  if (state !== "unknown") return true;
  const going = await queue.getJobs(["active", "waiting", "delayed", "prioritized", "paused"]);
  return going.some((job) => job && isIt(job.data as T));
}

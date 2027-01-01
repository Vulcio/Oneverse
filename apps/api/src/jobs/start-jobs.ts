import type { INestApplicationContext } from "@nestjs/common";
import { Logger } from "@nestjs/common";
import type { WorkerHost } from "@nestjs/bullmq";
import { hostname } from "node:os";
import { BulkUploadProcessor } from "../bulk-upload/bulk-upload.processor.js";
import { BackfillsProcessor, LookupsProcessor } from "../lookups/lookups.processor.js";
import { RecordingsProcessor } from "../recordings/recordings.processor.js";
import { StemSeparationProcessor } from "../stem-separation/stem-separation.processor.js";
import { ffmpegVersion } from "../recordings/ffmpeg.js";
import { NotificationsProcessor } from "../notifications/notifications.processor.js";
import { TeamEventsProcessor } from "../team-events/team-events.processor.js";
import { BibleImportProcessor } from "../scriptures/bibles.processor.js";
import { TransferExpiryProcessor } from "../user-management/transfer-expiry.processor.js";
import { LiveSessionsProcessor } from "../sync/live-sessions.js";
import { BackupsProcessor } from "../backups/backups.processor.js";
import { ArchivesProcessor } from "../archives/archives.processor.js";
import { OwnStorageProcessor } from "../own-storage/own-storage.processor.js";
import { SongInfoProcessor } from "../song-versions/song-info.js";
import { WaveformsProcessor } from "../waveforms/waveforms.processor.js";
import { ChartReadingProcessor } from "../chart-reading/chart-reading.processor.js";
import { RegistrationsProcessor } from "../registrations/registrations.processor.js";
import { DecksProcessor } from "../decks/decks.processor.js";
import { MediaProcessor } from "../media/media.processor.js";
import { SheetChartsProcessor } from "../sheet-charts/sheet-charts.processor.js";
import { SheetConversionProcessor } from "../sheet-conversion/sheet-conversion.processor.js";
import { UnusedFilesProcessor } from "../storage/unused-files.processor.js";
import { HEARTBEAT_KEY, settingsKeyCheck } from "./jobs.constants.js";
import { redis } from "./redis.js";
import { serverVersion } from "../common/version.js";
import { reportError } from "../error-reporting/error-reporter.js";

/** Every job processor: a new one needs adding here, or no process runs its jobs. */
const PROCESSORS = [BulkUploadProcessor, TransferExpiryProcessor, LookupsProcessor, BackfillsProcessor, RecordingsProcessor, StemSeparationProcessor, TeamEventsProcessor, NotificationsProcessor, BibleImportProcessor, LiveSessionsProcessor, BackupsProcessor, ArchivesProcessor, OwnStorageProcessor, SongInfoProcessor, WaveformsProcessor, ChartReadingProcessor, RegistrationsProcessor, DecksProcessor, MediaProcessor, UnusedFilesProcessor, SheetConversionProcessor, SheetChartsProcessor];

const logger = new Logger("Jobs");

/**
 * Starts running jobs in this process (issue #92) - the Worker's, or the
 * API's with JOBS_IN_API - and says so in Redis every 15 seconds, for
 * Admin > Metadata > Background jobs. Returns a stop for the heartbeat.
 */
export function startJobs(app: INestApplicationContext, role: "worker" | "api"): () => void {
  const queues: string[] = [];
  for (const processor of PROCESSORS) {
    const host = app.get<WorkerHost>(processor, { strict: false });
    queues.push(host.worker.name);
    // A job that failed for good - its last attempt - is reported (issue #469): its queue and name, not its data.
    host.worker.on("failed", (job, err) => {
      if (job && job.attemptsMade < (job.opts.attempts ?? 1)) return;
      void reportError(err, { source: role === "worker" ? "worker" : "api", where: `${host.worker.name}:${job?.name ?? "?"}`, tags: { queue: host.worker.name } });
    });
    host.worker.run().catch((err: unknown) => logger.error(`${processor.name} stopped: ${err instanceof Error ? err.message : String(err)}`));
  }
  // Whether this process can process recorded takes (issue #127), for Admin.
  let ffmpeg: string | null | undefined;
  const beat = () =>
    redis()
      .set(HEARTBEAT_KEY(role), JSON.stringify({ at: new Date().toISOString(), host: hostname(), pid: process.pid, settingsKey: settingsKeyCheck(), ffmpeg, version: serverVersion().version }), "EX", 60)
      .catch(() => undefined);
  void ffmpegVersion().then((version) => {
    ffmpeg = version;
    if (!version) logger.warn("ffmpeg isn't installed: recorded takes stay as WAV");
    void beat();
  });
  void beat();
  const timer = setInterval(beat, 15000);
  // Named, so a deploy's logs show which queues this process runs.
  logger.log(`Running background jobs in the ${role}: ${queues.join(", ")}`);
  return () => clearInterval(timer);
}

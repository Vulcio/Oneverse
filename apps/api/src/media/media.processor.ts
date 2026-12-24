import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { JOB_WORKER_OPTIONS, MEDIA_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { FfmpegMissingError, measureWaveform, probeVideo, videoFrame } from "../recordings/ffmpeg.js";
import { keepUploads } from "../storage/keep-uploads.js";
import { StorageService } from "../storage/storage.service.js";
import { soundShape } from "./sound-shape.js";

const SWEEP = "sweep";
/** How often what has no preview is looked for: what a job that failed left. */
const SWEEP_EVERY_MS = 5 * 60 * 1000;
/** A small picture's longest side: a tile on a sharp screen. */
const PREVIEW_SIDE = 480;

/** Asks for the previews of what was just added: a sweep a moment from now. One waits at most; a sweep going on finds them too. */
export async function previewsSoon(queue: Queue): Promise<void> {
  await queue.add(SWEEP, {}, { jobId: "previews-soon", delay: 500, removeOnComplete: true, removeOnFail: true }).catch(() => undefined);
}

type Preview = { previewStorageKey?: string; peaks?: number[]; seconds?: number; width?: number; height?: number };

/**
 * Media's previews (issue #910): a small picture of each picture and video,
 * a sound's shape and how long it lasts, so a page of them doesn't load the
 * files. One that can't be read is left without, and not tried again.
 */
@Processor(MEDIA_QUEUE, { ...JOB_WORKER_OPTIONS, lockDuration: 120_000 })
export class MediaProcessor extends WorkerHost {
  private readonly logger = new Logger(MediaProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async process(_job: Job): Promise<{ made: number; unreadable: number }> {
    let made = 0;
    let unreadable = 0;
    // Tried once a sweep: storage that doesn't answer waits for the next.
    const tried: string[] = [];
    for (;;) {
      const row = await this.prisma.client.mediaFile.findFirst({ where: { previewedAt: null, storageKey: { not: null }, id: { notIn: tried } }, orderBy: { createdAt: "desc" }, select: { id: true, kind: true, storageKey: true } });
      if (!row) return { made, unreadable };
      tried.push(row.id);
      const outcome = await keepUploads(() => this.preview({ ...row, storageKey: row.storageKey! }));
      if (outcome === "made") made++;
      else if (outcome === "unreadable") unreadable++;
    }
  }

  private async preview(row: { id: string; kind: string; storageKey: string }): Promise<"made" | "unreadable" | "skipped"> {
    const dir = await mkdtemp(path.join(tmpdir(), "oneverse-media-"));
    try {
      const file = path.join(dir, "file");
      try {
        await pipeline(await this.storage.stream(row.storageKey), createWriteStream(file));
      } catch (error) {
        this.logger.warn(`Preview of ${row.id}: couldn't fetch it (${error instanceof Error ? error.message : String(error)})`);
        return "skipped";
      }
      let preview: Preview = {};
      let read = true;
      try {
        preview = row.kind === "sound" ? await this.ofSound(file) : await this.ofPicture(row.kind === "video" ? await this.frame(file, dir) : { file });
      } catch (error) {
        // Without ffmpeg, nothing can be read: the next sweep tries again (Admin says it's missing).
        if (error instanceof FfmpegMissingError) throw new UnrecoverableError(error.message);
        this.logger.warn(`Preview of ${row.id}: unreadable (${error instanceof Error ? error.message : String(error)})`);
        read = false;
      }
      // Deleted for good meanwhile: nothing to write, its small picture goes.
      const { count } = await this.prisma.client.mediaFile.updateMany({ where: { id: row.id }, data: { ...preview, previewedAt: new Date() } });
      if (count === 0 && preview.previewStorageKey) await this.storage.deleteUnreferenced([preview.previewStorageKey]);
      return read ? "made" : "unreadable";
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  private async ofPicture({ file, ...known }: { file: string } & Preview): Promise<Preview> {
    const { default: sharp } = await import("sharp");
    const small = await sharp(file).autoOrient().resize({ width: PREVIEW_SIDE, height: PREVIEW_SIDE, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
    return { ...known, previewStorageKey: (await this.storage.put(small, "image/webp")).hash };
  }

  /** One of a video's first pictures: not the very first, often black. */
  private async frame(file: string, dir: string) {
    const probe = await probeVideo(file);
    const picture = path.join(dir, "frame.png");
    await videoFrame(file, Math.min(2, (probe.seconds ?? 0) / 4), picture);
    return { file: picture, ...(probe.seconds && { seconds: probe.seconds }), ...(probe.width && probe.height && { width: probe.width, height: probe.height }) };
  }

  private async ofSound(file: string): Promise<Preview> {
    const waveform = await measureWaveform(file);
    return { seconds: waveform.seconds, peaks: soundShape(waveform.peaks) };
  }
}

/** Registers the sweep; upsertJobScheduler is idempotent across the API, the Worker and restarts. */
@Injectable()
export class MediaScheduler implements OnModuleInit {
  constructor(@InjectQueue(MEDIA_QUEUE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(SWEEP, { every: SWEEP_EVERY_MS }, { name: SWEEP, opts: { removeOnComplete: 50, removeOnFail: 50 } });
  }
}

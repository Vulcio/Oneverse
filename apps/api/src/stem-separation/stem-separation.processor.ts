import { InjectQueue, Processor, WorkerHost } from "@nestjs/bullmq";
import { ForbiddenException, Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import { UnrecoverableError, type Job, type Queue } from "bullmq";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { JOB_WORKER_OPTIONS, STEM_SEPARATION_QUEUE, WAVEFORMS_QUEUE } from "../jobs/jobs.constants.js";
import { waveformsSoon } from "../waveforms/waveforms.processor.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { encodeStem, FfmpegMissingError } from "../recordings/ffmpeg.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import { readRecordingAnalysis, readRecordingChords, readSongDocument, type CuePoint, type DetectedDetail } from "@oneverse/core";
import en from "@oneverse/core/i18n/locales/en";
import fr from "@oneverse/core/i18n/locales/fr";
import { detailsWithAnalysis, hintsFor, recordingAnalysisOf, sectionsAgainOf, wordsOfSong } from "./analysis.js";
import { DemucsError, demucsHealth, downloadDemucsFile, getDemucsJob, submitDemucsJob, takesHints, type DemucsAnalysis, type DemucsFile, type DemucsJob } from "./demucs-client.js";
import { serverOfSeparation, type SeparationServer } from "./sonic-servers.js";
import { partOfStem, twoStemsOf } from "./stem-parts.js";
import { keepUploads } from "../storage/keep-uploads.js";

export interface SubmitSeparationJob {
  separationId: string;
  /** Where its webhooks go (the API's address, which the Worker doesn't know), and the secret they're signed with. */
  callbackUrl: string | null;
  /** Shown in Admin > Background jobs. */
  filename?: string;
}
export interface SyncSeparationJob {
  separationId: string;
}

const POLL_SCHEDULER_ID = "poll-stem-separations";
const POLL_EVERY_MS = 2 * 60 * 1000;
/** What the stems of a separation were named before they said their parts (issue #175). */
export const SEPARATED_MULTITRACK_NAME = "Separated (Demucs)";
const NAMES = { en: en.separation.multitrackName, fr: fr.separation.multitrackName };

/** A separation's multitrack, named by its parts in the language of whoever asked for it: "Separated (6 parts)". */
export function separatedName(parts: string, locale: string | null | undefined): string {
  return (NAMES[locale as keyof typeof NAMES] ?? NAMES.en).replace("{{parts}}", parts);
}

/** Whether a multitrack still has the name its separation gave it, in any language - not one someone chose. */
export function isSeparatedName(name: string): boolean {
  if (name === SEPARATED_MULTITRACK_NAME) return true;
  return Object.values(NAMES).some((pattern) => {
    const [before, after] = pattern.split("{{parts}}") as [string, string];
    return name.length > before.length + after.length && name.startsWith(before) && name.endsWith(after) && /^\d+$/.test(name.slice(before.length, name.length - after.length));
  });
}

/**
 * Stem separation in the Worker (issue #63). `submit` sends the recording
 * to the Demucs API; `sync` asks where its job is and brings in what's
 * ready - the fast pass's stems as a new multitrack, then the HQ pass's in
 * their place - called by the API when a signed webhook comes, and every
 * two minutes for every separation not done (webhooks can be lost).
 */
@Processor(STEM_SEPARATION_QUEUE, JOB_WORKER_OPTIONS)
export class StemSeparationProcessor extends WorkerHost {
  private readonly logger = new Logger(StemSeparationProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly notifications: NotificationsService,
    @InjectQueue(STEM_SEPARATION_QUEUE) private readonly queue: Queue,
    @InjectQueue(WAVEFORMS_QUEUE) private readonly waveforms: Queue,
  ) {
    super();
  }

  /** What it stores is kept from the clean-up until the job is over (issue #794). */
  process(job: Job): Promise<unknown> {
    return keepUploads(() => this.handle(job));
  }

  private async handle(job: Job): Promise<unknown> {
    if (job.name === POLL_SCHEDULER_ID) return this.pollAll();
    if (job.name === "submit") return this.submit(job as Job<SubmitSeparationJob>);
    // A song saved (issue #452): its stems separated without words, if it has some now.
    if (job.name === "words-added") {
      const { songVersionId, callbackUrl } = job.data as { songVersionId: string; callbackUrl?: string | null };
      return { wordsAdded: await this.wordsAddedSince(songVersionId, callbackUrl ?? null) };
    }
    if (job.name === "sync") {
      const synced = await this.sync((job.data as SyncSeparationJob).separationId);
      // The stems it brought in (issue #388).
      await waveformsSoon(this.waveforms);
      return synced;
    }
    return { skipped: `unknown job ${job.name}` };
  }

  private async fail(separationId: string, error: string) {
    const before = await this.prisma.client.stemSeparation.findUnique({ where: { id: separationId }, select: { status: true } });
    await this.prisma.client.stemSeparation.update({ where: { id: separationId }, data: { status: "FAILED", error: error.slice(0, 500) } });
    // Its first stems are in, and said: only the finer ones won't come.
    if (before?.status !== "FAST_READY") await this.over(separationId, error);
  }

  /** Whoever asked for it is told (issue #1098); not of an analysis nobody asked for. */
  private async over(separationId: string, error?: string) {
    const separation = await this.prisma.client.stemSeparation.findUnique({ where: { id: separationId }, include: { songVersion: { select: { title: true } } } });
    if (!separation || sectionsAgainOf(separation.hints) === "words") return;
    await this.notifications.taskOver(separation.requestedByUserId, { kind: separation.analysisOnly ? "ANALYSIS" : "STEMS", subject: separation.songVersion.title, failed: error !== undefined, note: error, url: `/library/${separation.songVersionId}?tab=audio` });
  }

  private async submit(job: Job<SubmitSeparationJob>) {
    const separation = await this.prisma.client.stemSeparation.findUnique({ where: { id: job.data.separationId } });
    if (!separation || separation.status !== "QUEUED") return { skipped: "gone or already sent" };
    const source = await this.prisma.client.attachment.findUnique({ where: { id: separation.sourceAttachmentId } });
    if (!source) return this.fail(separation.id, "The recording was deleted before it could be sent");
    // The team's, the organisation's or the instance's (issue #300), chosen when it was started.
    const settings = await serverOfSeparation(separation);
    if (!settings) return this.fail(separation.id, separation.ownServer ? "Its Sonic server was disconnected" : "Stem separation is no longer set up");
    try {
      const parts = separation.parts;
      const fastModel = parts === "6" ? "htdemucs_6s" : settings.fastModel;
      const hqModel = separation.hqRequested ? settings.hqModel : null;
      // The song's words in the order they're sung (issue #450): the server places its sections on the recording's bars.
      const words = await this.wordsOf(separation.songVersionId);
      // Analysed again with what someone said of it (issue #452): only a server that takes hints, or it would separate it.
      const hints = separation.analysisOnly ? readRecordingAnalysis({ hints: separation.hints })?.hints : undefined;
      if (separation.analysisOnly && !takesHints(await demucsHealth(settings))) {
        await this.fail(separation.id, "This Sonic server can't analyse a recording again: it needs version 1.11 or later");
        return { skipped: "server too old" };
      }
      // Its lossless original when one was kept (issue #182): separated from the best copy there is.
      const submitted = await submitDemucsJob(settings, await this.storage.get(source.originalStorageKey ?? source.storageKey, source.storedInOrganizationId), source.originalStorageKey ? source.filename.replace(/\.[a-z0-9]{1,5}$/i, ".flac") : source.filename, source.originalStorageKey ? (source.originalMimeType ?? "audio/flac") : source.mimeType, {
        model: fastModel,
        twoStems: twoStemsOf(parts),
        hq: hqModel ? { model: hqModel } : undefined,
        callbackUrl: job.data.callbackUrl ?? undefined,
        callbackSecret: settings.callbackSecret ?? undefined,
        lyrics: words?.text,
        analysisOnly: separation.analysisOnly,
        hints: hints && { time_signature: hints.timeSignature, bpm: hints.tempo, first_beat: hints.firstBeat },
      });
      // A server started afresh can number its jobs again: an older separation on it holding the same ID lost its job with it.
      await this.prisma.client.$transaction([
        this.prisma.client.stemSeparation.updateMany({
          where: { jobId: submitted.id, sonicServerId: separation.sonicServerId, ownServer: separation.ownServer, id: { not: separation.id } },
          data: { jobId: null, status: "FAILED", error: "The separation server forgot this job" },
        }),
        // The models it's sent with (issue #175): Admin's can change later.
        this.prisma.client.stemSeparation.update({ where: { id: separation.id }, data: { status: "SUBMITTED", jobId: submitted.id, error: null, fastModel, hqModel, sourceFilename: source.filename, lyricsPasses: words?.passes ?? [] } }),
      ]);
      this.logger.log(`Sent ${source.filename} to the Demucs API: job ${submitted.id}`);
      return { jobId: submitted.id };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // A refusal (a bad model, too large) won't change; an unreachable API might.
      const final = error instanceof DemucsError && error.status !== undefined && error.status < 500;
      if (final || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) await this.fail(separation.id, message);
      throw final ? new UnrecoverableError(message) : error;
    }
  }

  /** The song's words for the analysis, and the section each pass sings; null for a song without a chart. */
  private async wordsOf(songVersionId: string) {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { documentJson: true } });
    return wordsOfSong(song?.documentJson);
  }

  private async pollAll() {
    // Each asked of its own server (issue #300); one whose server isn't set up (any more) waits, or fails if it was removed.
    const open = await this.prisma.client.stemSeparation.findMany({ where: { status: { in: ["SUBMITTED", "FAST_READY"] }, jobId: { not: null } }, select: { id: true } });
    for (const { id } of open) await this.queue.add("sync", { separationId: id }, { jobId: `sync-${id}-${Math.floor(Date.now() / POLL_EVERY_MS)}`, removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } });
    const words = await this.wordsAddedSince();
    return { polled: open.length, ...(words && { wordsAdded: words }) };
  }

  /**
   * Stems separated without the song's words, whose song has some now
   * (issue #452): their recording analysed again with them, once, so its
   * sections are the song's - where they're still guesses or missing. As
   * whoever separated it; never twice for the same stems.
   */
  private async wordsAddedSince(songVersionId?: string, callbackUrl: string | null = null): Promise<number> {
    const candidates = await this.prisma.client.stemSeparation.findMany({
      where: { ...(songVersionId && { songVersionId }), analysisOnly: false, status: "COMPLETED", multitrackId: { not: null }, lyricsPasses: { isEmpty: true } },
      include: { songVersion: { select: { documentJson: true, updatedAt: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    let started = 0;
    for (const separation of candidates) {
      if (separation.songVersion.updatedAt <= separation.createdAt || !wordsOfSong(separation.songVersion.documentJson)) continue;
      // Once per stems: a separation of them with words since, or this asked already.
      const since = await this.prisma.client.stemSeparation.count({
        where: { multitrackId: separation.multitrackId, OR: [{ lyricsPasses: { isEmpty: false } }, { analysisOnly: true, hints: { path: ["sections"], equals: "words" } }] },
      });
      if (since > 0) continue;
      const stems = await this.prisma.client.attachment.findMany({ where: { songVersionId: separation.songVersionId, multitrackId: separation.multitrackId!, origin: "SEPARATED" } });
      const stem = stems[0];
      // Sections someone placed stay theirs; its recording deleted, nothing to listen to.
      if (!stem || (stem.cuePoints !== null && !stem.detected.includes("sections"))) continue;
      if (!(await this.prisma.client.attachment.count({ where: { id: separation.sourceAttachmentId } }))) continue;
      // Its server gone, or no longer used for stems (issue #1091).
      if (!(await serverOfSeparation(separation))?.uses.stems) continue;
      const again = await this.prisma.client.stemSeparation.create({
        data: {
          songVersionId: separation.songVersionId,
          sourceAttachmentId: separation.sourceAttachmentId,
          sourceFilename: separation.sourceFilename,
          requestedByUserId: separation.requestedByUserId,
          parts: separation.parts,
          hqRequested: false,
          multitrackId: separation.multitrackId,
          analysisOnly: true,
          hints: { ...hintsFor(stem, {}), sections: "words" },
          sonicServerId: separation.sonicServerId,
          ownServer: separation.ownServer,
        },
      });
      // A team's or an organisation's server's webhooks name it (issue #300); without an address, it's looked for every two minutes.
      const callback = callbackUrl && separation.ownServer && separation.sonicServerId ? `${callbackUrl}/${separation.sonicServerId}` : callbackUrl;
      await this.queue.add("submit", { separationId: again.id, callbackUrl: callback } satisfies SubmitSeparationJob, { attempts: 3, backoff: { type: "exponential", delay: 30000 }, removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } });
      started++;
    }
    return started;
  }

  private async sync(separationId: string) {
    const separation = await this.prisma.client.stemSeparation.findUnique({ where: { id: separationId } });
    if (!separation?.jobId || (separation.status !== "SUBMITTED" && separation.status !== "FAST_READY")) return { skipped: "nothing to bring in" };
    const settings = await serverOfSeparation(separation);
    if (!settings) {
      if (separation.ownServer) return this.fail(separation.id, "Its Sonic server was disconnected");
      return { skipped: "stem separation isn't set up" };
    }
    let job: DemucsJob;
    try {
      job = await getDemucsJob(settings, separation.jobId);
    } catch (error) {
      // Gone from the API (deleted there): nothing more will come.
      if (error instanceof DemucsError && error.status === 404) return this.fail(separation.id, "The job is no longer at the Demucs API");
      throw error;
    }
    if (separation.status === "SUBMITTED") {
      if (separation.analysisOnly && job.fast?.status === "completed") {
        return this.applyAnalysis(separation.id, job.analysis);
      } else if (job.fast?.status === "completed" && job.fast.files?.length) {
        await this.importFast(separation.id, settings, job.fast.files, job.analysis);
      } else if (job.status === "failed" || job.fast?.status === "failed") {
        return this.fail(separation.id, job.error ? `Demucs: ${job.error}` : "The separation failed at the Demucs API");
      } else {
        return { waiting: job.status };
      }
    }
    const now = await this.prisma.client.stemSeparation.findUnique({ where: { id: separation.id } });
    if (now?.status !== "FAST_READY") return { status: now?.status };
    if (job.hq?.status === "completed" && job.hq.files?.length) return this.importHq(separation.id, settings, job.hq.files);
    // The HQ pass failed: the fast stems stay, and it's done.
    if (job.status === "fast_completed" || job.hq?.status === "failed") {
      await this.prisma.client.stemSeparation.update({ where: { id: separation.id }, data: { status: "COMPLETED", error: job.error ? `The high-quality pass failed (${job.error}): the first stems stay` : "The high-quality pass failed: the first stems stay" } });
      return { hq: "failed" };
    }
    return { waiting: job.status };
  }

  /** Each file downloaded, made Opus (as it is, if ffmpeg isn't here), with its part. */
  private async fetchStems(settings: SeparationServer, files: DemucsFile[], parts: string) {
    const dir = await mkdtemp(path.join(tmpdir(), "songverse-stems-"));
    try {
      const out: { part: ReturnType<typeof partOfStem>; body: Buffer; mimeType: string; extension: string }[] = [];
      for (const file of files) {
        const wav = await downloadDemucsFile(settings, file);
        let body = wav;
        let mimeType = "audio/wav";
        let extension = "wav";
        try {
          body = await encodeStem(wav, dir);
          mimeType = "audio/ogg";
          extension = "opus";
        } catch (error) {
          if (!(error instanceof FfmpegMissingError)) throw error;
        }
        out.push({ part: partOfStem(file.name, parts), body, mimeType, extension });
      }
      return out;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  /**
   * The fast pass's stems: a new multitrack beside the recording, timed as
   * it is - or, where the recording has no key, tempo, time signature, first
   * beat or sections, as the server's analysis found them (issue #175),
   * marked detected. Replacing an earlier separation's stems, it takes over
   * that multitrack's sections, who sees it, its set and a name someone gave
   * it; the recordings people made into it move over, its stems go.
   */
  private async importFast(separationId: string, server: SeparationServer, files: DemucsFile[], analysis: DemucsAnalysis | null | undefined) {
    const separation = await this.prisma.client.stemSeparation.findUniqueOrThrow({
      where: { id: separationId },
      include: { requestedBy: { select: { locale: true } }, songVersion: { select: { documentJson: true } } },
    });
    const source = await this.prisma.client.attachment.findUnique({ where: { id: separation.sourceAttachmentId } });
    const stems = await this.fetchStems(server, files, separation.parts);
    const bytes = stems.reduce((sum, stem) => sum + stem.body.length, 0);
    const location = await this.storage.locationForSong(separation.songVersionId);
    if (separation.requestedByUserId) {
      try {
        // The song's team's pool for a team's song (issue #160), else the requester's own;
        // in its organisation's own bucket, the limits its admins set there (issue #206).
        if (location) await this.quota.assertCanStoreInOrganization(location, separation.requestedByUserId, bytes, separation.songVersionId, { wholeFile: false });
        else await this.quota.assertCanStore(separation.requestedByUserId, bytes, separation.songVersionId);
      } catch (error) {
        // Not allowed to keep files in the organisation's own bucket (issue #206): says so; else over a limit.
        return this.fail(separation.id, error instanceof ForbiddenException ? error.message : "The stems would go over the storage limit");
      }
    }
    // The earlier separation's multitrack, if this one replaces it and it's still there.
    const earlier = separation.replacesMultitrackId
      ? await this.prisma.client.attachment.findMany({ where: { songVersionId: separation.songVersionId, multitrackId: separation.replacesMultitrackId } })
      : [];
    const earlierStems = earlier.filter((file) => file.origin === "SEPARATED");
    const earlierFirst = earlierStems[0] ?? earlier[0];
    const multitrackId = `sep-${separation.id}`;
    const name = separatedName(separation.parts, separation.requestedBy?.locale);
    const keptName = earlierFirst?.multitrackName && !isSeparatedName(earlierFirst.multitrackName) ? earlierFirst.multitrackName : null;
    const base = (source?.filename ?? separation.sourceFilename ?? "Recording").replace(/\.[a-z0-9]{1,5}$/i, "");
    let song = null;
    try {
      song = readSongDocument(separation.songVersion.documentJson);
    } catch {
      // A song without a chart: no sections to place.
    }
    const earlierCues = (earlierFirst?.cuePoints as CuePoint[] | null) ?? null;
    const details = detailsWithAnalysis(
      {
        recordingKey: source?.recordingKey ?? null,
        recordingTempo: source?.recordingTempo ?? null,
        recordingTimeSignature: source?.recordingTimeSignature ?? null,
        recordingFirstBeat: source?.recordingFirstBeat ?? null,
        recordingFreeIntro: source?.recordingFreeIntro ?? false,
        recordingBeats: source?.recordingBeats ?? [],
        recordingDownbeats: source?.recordingDownbeats ?? [],
        recordingChords: readRecordingChords(source?.recordingChords),
        // The recording's sections, else those placed on the stems this replaces.
        cuePoints: (source?.cuePoints as CuePoint[] | null) ?? earlierCues,
      },
      analysis,
      song,
      separation.lyricsPasses,
    );
    // Seen by whoever sees the recording it came from (or the stems it replaces); the requester's alone if both are gone.
    const audience = source ?? earlierFirst;
    const stored = [];
    // Where the song keeps its files (an organisation's own bucket, issue #206).
    for (const stem of stems) stored.push({ ...stem, ...(await this.storage.put(stem.body, stem.mimeType, location)) });
    await this.prisma.client.$transaction([
      ...stored.map((stem) =>
        this.prisma.client.attachment.create({
          data: {
            songVersionId: separation.songVersionId,
            type: "AUDIO",
            filename: `${base} - ${stem.part.label}.${stem.extension}`,
            mimeType: stem.mimeType,
            storageKey: stem.hash,
            storedInOrganizationId: location,
            sizeBytes: stem.sizeBytes,
            stemPart: stem.part.stemPart,
            partName: stem.part.partName,
            uploadedByUserId: separation.requestedByUserId,
            visibility: audience?.visibility ?? "PRIVATE",
            visibleToTeamId: audience?.visibleToTeamId ?? null,
            multitrackId,
            multitrackName: keptName ?? name,
            multitrackSetlistId: earlierFirst?.multitrackSetlistId ?? null,
            // The same audio: its key, tempo, time signature, first beat and sections.
            recordingKey: details.recordingKey,
            recordingTempo: details.recordingTempo,
            recordingTimeSignature: details.recordingTimeSignature,
            recordingFirstBeat: details.recordingFirstBeat,
            recordingFreeIntro: details.recordingFreeIntro,
            recordingBeats: details.recordingBeats,
            recordingDownbeats: details.recordingDownbeats,
            recordingChords: details.recordingChords ? (details.recordingChords as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            cuePoints: details.cuePoints?.length ? (details.cuePoints as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
            detected: details.detected,
            recordingAnalysis: (recordingAnalysisOf(analysis) as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
            origin: "SEPARATED",
            // Kept as made (issue #145), until unlocked.
            locked: true,
          },
        }),
      ),
      // The recordings made into the stems this replaces, moved over to these.
      this.prisma.client.attachment.updateMany({
        where: { id: { in: earlier.filter((file) => file.origin !== "SEPARATED").map((file) => file.id) } },
        data: { multitrackId, multitrackName: keptName ?? name },
      }),
      this.prisma.client.attachment.deleteMany({ where: { id: { in: earlierStems.map((file) => file.id) } } }),
      this.prisma.client.stemSeparation.update({
        where: { id: separation.id },
        data: { multitrackId, status: separation.hqRequested ? "FAST_READY" : "COMPLETED", error: null },
      }),
    ]);
    if (earlierStems.length) await this.storage.deleteUnreferencedFiles(earlierStems);
    await this.over(separation.id);
    this.logger.log(`Separated ${base}: ${stems.length} stems (${bytes} bytes)${earlierStems.length ? `, replacing ${earlierStems.length}` : ""}`);
    return { imported: stems.length, replaced: earlierStems.length };
  }

  /**
   * An analysis asked again (issue #452), told what someone said of the
   * recording: written on the stems of its multitrack. What they said is
   * theirs (not detected); what they had confirmed or set stays; the rest -
   * still a guess, or never found - is what it finds now. The beats and bars
   * follow the hints, unless set by hand since.
   */
  private async applyAnalysis(separationId: string, analysis: DemucsAnalysis | null | undefined) {
    const separation = await this.prisma.client.stemSeparation.findUniqueOrThrow({ where: { id: separationId }, include: { songVersion: { select: { documentJson: true } } } });
    const hints = readRecordingAnalysis({ hints: separation.hints })?.hints ?? {};
    // Its sections placed again on request: those on the stems give way (to new ones only).
    const sectionsAsked = sectionsAgainOf(separation.hints) === "asked";
    const stems = await this.prisma.client.attachment.findMany({ where: { songVersionId: separation.songVersionId, multitrackId: separation.multitrackId ?? "-", origin: "SEPARATED" } });
    let song = null;
    try {
      song = readSongDocument(separation.songVersion.documentJson);
    } catch {
      // A song without a chart: no sections to place.
    }
    const check = recordingAnalysisOf(analysis, hints);
    const said = Object.keys(hints).length > 0;
    const updates = stems.map((stem) => {
      const guessed = (detail: DetectedDetail) => stem.detected.includes(detail);
      // A guess can be found again, and what they say now; what someone confirmed or set stays.
      const open = <T>(detail: DetectedDetail, value: T, hinted: boolean) => (hinted || guessed(detail) ? null : value);
      // The beats and bars follow what they said, unless set by hand (no longer detected) and nothing was said.
      const beatsOpen = stem.recordingBeats.length === 0 || guessed("beats") || said;
      const details = detailsWithAnalysis(
        {
          recordingKey: open("key", stem.recordingKey, false),
          // In another time signature, the tempo counts another note: found again.
          recordingTempo: open("tempo", stem.recordingTempo, hints.tempo !== undefined || hints.timeSignature !== undefined),
          recordingTimeSignature: open("timeSignature", stem.recordingTimeSignature, hints.timeSignature !== undefined),
          recordingFirstBeat: open("firstBeat", stem.recordingFirstBeat, hints.firstBeat !== undefined),
          recordingFreeIntro: stem.recordingFreeIntro,
          recordingBeats: beatsOpen ? [] : stem.recordingBeats,
          recordingDownbeats: beatsOpen ? [] : stem.recordingDownbeats,
          recordingChords: guessed("chords") ? null : readRecordingChords(stem.recordingChords),
          cuePoints: guessed("sections") || sectionsAsked ? null : ((stem.cuePoints as CuePoint[] | null) ?? null),
        },
        analysis,
        song,
        separation.lyricsPasses,
      );
      // A guess not found again stays as it was, still a guess.
      const kept: DetectedDetail[] = [];
      const keep = (detail: DetectedDetail, empty: boolean, restore: () => void) => {
        if (guessed(detail) && empty && !details.detected.includes(detail)) {
          restore();
          kept.push(detail);
        }
      };
      keep("key", details.recordingKey === null, () => (details.recordingKey = stem.recordingKey));
      if (!hints.timeSignature) keep("tempo", details.recordingTempo === null, () => (details.recordingTempo = stem.recordingTempo));
      keep("timeSignature", details.recordingTimeSignature === null, () => (details.recordingTimeSignature = stem.recordingTimeSignature));
      keep("firstBeat", details.recordingFirstBeat === null, () => (details.recordingFirstBeat = stem.recordingFirstBeat));
      keep("chords", details.recordingChords === null, () => (details.recordingChords = readRecordingChords(stem.recordingChords)));
      keep("sections", !details.cuePoints?.length, () => (details.cuePoints = (stem.cuePoints as CuePoint[] | null) ?? null));
      // Asked for and none found: those it had stay, as they were.
      if (sectionsAsked && !details.cuePoints?.length && !guessed("sections")) details.cuePoints = (stem.cuePoints as CuePoint[] | null) ?? null;
      if (!said) keep("beats", details.recordingBeats.length === 0, () => ((details.recordingBeats = stem.recordingBeats), (details.recordingDownbeats = stem.recordingDownbeats)));
      // What they said is kept as they said it, and is theirs, not a guess.
      if (hints.timeSignature) details.recordingTimeSignature = hints.timeSignature;
      if (hints.tempo !== undefined) details.recordingTempo = hints.tempo;
      if (hints.firstBeat !== undefined) details.recordingFirstBeat = hints.firstBeat;
      const theirs = new Set<DetectedDetail>([...(hints.timeSignature ? (["timeSignature"] as const) : []), ...(hints.tempo !== undefined ? (["tempo"] as const) : []), ...(hints.firstBeat !== undefined ? (["firstBeat"] as const) : [])]);
      const detected = [...new Set([...details.detected, ...kept])].filter((detail) => !theirs.has(detail));
      return this.prisma.client.attachment.update({
        where: { id: stem.id },
        data: {
          recordingKey: details.recordingKey,
          recordingTempo: details.recordingTempo,
          recordingTimeSignature: details.recordingTimeSignature,
          recordingFirstBeat: details.recordingFirstBeat,
          recordingFreeIntro: details.recordingFreeIntro,
          recordingBeats: details.recordingBeats,
          recordingDownbeats: details.recordingDownbeats,
          recordingChords: details.recordingChords ? (details.recordingChords as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          cuePoints: details.cuePoints?.length ? (details.cuePoints as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          detected,
          recordingAnalysis: (check as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
        },
      });
    });
    await this.prisma.client.$transaction([...updates, this.prisma.client.stemSeparation.update({ where: { id: separation.id }, data: { status: "COMPLETED", error: null } })]);
    await this.over(separation.id);
    this.logger.log(`Analysed again with ${JSON.stringify(hints)}: ${stems.length} stems updated`);
    return { analysed: stems.length };
  }

  /**
   * The HQ pass's stems, in place of the fast ones: each part a new file
   * (so devices keeping it offline fetch it again), with everything the
   * fast one had by then - its sections, name, lock, who sees it.
   */
  private async importHq(separationId: string, server: SeparationServer, files: DemucsFile[]) {
    const separation = await this.prisma.client.stemSeparation.findUniqueOrThrow({ where: { id: separationId } });
    // Only its own stems (issue #174): never a recording someone made into this multitrack.
    const current = await this.prisma.client.attachment.findMany({ where: { songVersionId: separation.songVersionId, multitrackId: separation.multitrackId ?? "-", origin: "SEPARATED" } });
    const stems = await this.fetchStems(server, files, separation.parts);
    const replaced: string[] = [];
    const replacedFiles: typeof current = [];
    for (const stem of stems) {
      const fast = current.find((file) => file.stemPart === stem.part.stemPart && (file.partName ?? null) === stem.part.partName && !replaced.includes(file.storageKey));
      // Deleted since: not brought back.
      if (!fast) continue;
      // Beside the fast one, where it is (issue #206).
      const { hash, sizeBytes } = await this.storage.put(stem.body, stem.mimeType, fast.storedInOrganizationId);
      const rest: Partial<typeof fast> = { ...fast };
      delete rest.id;
      await this.prisma.client.$transaction([
        this.prisma.client.attachment.create({
          data: { ...(rest as Omit<typeof fast, "id">), cuePoints: fast.cuePoints ?? Prisma.DbNull, recordingChords: fast.recordingChords ?? Prisma.DbNull, recordingAnalysis: fast.recordingAnalysis ?? Prisma.DbNull, filename: fast.filename.replace(/\.[a-z0-9]{1,5}$/i, `.${stem.extension}`), mimeType: stem.mimeType, storageKey: hash, sizeBytes },
        }),
        this.prisma.client.attachment.delete({ where: { id: fast.id } }),
      ]);
      replaced.push(fast.storageKey);
      replacedFiles.push({ ...fast, originalStorageKey: null });
    }
    await this.storage.deleteUnreferencedFiles(replacedFiles);
    await this.prisma.client.stemSeparation.update({ where: { id: separation.id }, data: { status: "COMPLETED", hqDone: true, error: null } });
    this.logger.log(`High-quality stems in: ${replaced.length} replaced`);
    return { replaced: replaced.length };
  }
}

/** The check every two minutes; upsertJobScheduler is idempotent, so every process registering it leaves one. */
@Injectable()
export class StemSeparationScheduler implements OnModuleInit {
  constructor(@InjectQueue(STEM_SEPARATION_QUEUE) private readonly queue: Queue) {}

  async onModuleInit(): Promise<void> {
    await this.queue.upsertJobScheduler(POLL_SCHEDULER_ID, { every: POLL_EVERY_MS }, { name: POLL_SCHEDULER_ID });
  }
}

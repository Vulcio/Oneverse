import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnsupportedMediaTypeException } from "@nestjs/common";
import type { Queue } from "bullmq";
import { parseKey, readRecordingAnalysis, readSheetReport, shiftRecordingBeat, type StemPart, type WaveformWire } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { SHEET_REPORT_SUMMARY } from "./sheet-reports.js";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import type { AttachmentVisibilityValue, UpdateAttachmentDto } from "./dto/upload-attachment.dto.js";
import { ImageService, type ProcessedImage } from "../images/image.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { type UploadedDiskFile, uploadHead } from "../common/uploads.js";
import { type StorageLocation, StorageService } from "../storage/storage.service.js";
import { RECORDINGS_QUEUE, WAVEFORMS_QUEUE } from "../jobs/jobs.constants.js";
import { waveformsSoon } from "../waveforms/waveforms.processor.js";
import { audioRights } from "../roles/audio-rights.js";
import { MAX_UPLOAD_BITRATE } from "../recordings/ffmpeg.js";
import type { ProcessTakeJob, ShrinkUploadJob } from "../recordings/recordings.processor.js";
import type { AttachmentTypeValue } from "./dto/upload-attachment.dto.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { SET_FOR_KEEPING, setRecordingDeletedOn } from "../recordings/set-recordings.js";

/**
 * What decides which files a viewer sees beyond the song's own: their teams,
 * the teams they run that a recording was asked for (issue #728), and the
 * sets they're part of whose recordings are for everyone in them (SET).
 */
export interface FileScope {
  teamIds: string[];
  adminTeamIds?: string[];
  setIds?: string[];
}

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly images: ImageService,
    private readonly access: AccessPolicyService,
    @InjectQueue(RECORDINGS_QUEUE) private readonly recordings: Queue<ProcessTakeJob | ShrinkUploadJob>,
    @InjectQueue(WAVEFORMS_QUEUE) private readonly waveformsQueue: Queue,
    private readonly notifications: NotificationsService,
    private readonly sets: SetlistAccessService,
  ) {}

  /**
   * The viewer's FileScope for the files of these songs: the sets those
   * files are for that the viewer is part of (not as a share-link guest),
   * and the teams they run that one was asked for.
   */
  async scope(viewer: Viewer, songVersionIds: string[]): Promise<FileScope> {
    const teamIds = await this.access.teamIds(viewer.id);
    if (viewer.isGlobalAdmin) return { teamIds };
    const [forSets, asked] = await Promise.all([
      this.prisma.client.attachment.findMany({
        where: { songVersionId: { in: songVersionIds }, visibility: "SET", multitrackSetlistId: { not: null } },
        select: { multitrackSetlist: { select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } } },
        distinct: ["multitrackSetlistId"],
      }),
      this.prisma.client.attachment.findMany({ where: { songVersionId: { in: songVersionIds }, askedTeamId: { not: null } }, select: { askedTeamId: true }, distinct: ["askedTeamId"] }),
    ]);
    const setRows = forSets.flatMap((row) => (row.multitrackSetlist ? [row.multitrackSetlist] : []));
    const access = setRows.length > 0 ? await this.sets.accessAll(viewer, setRows) : new Map();
    const setIds = setRows.filter((set) => { const right = access.get(set.id); return !!right?.canView && !right.isGuest; }).map((set) => set.id);
    const askedTeams = asked.flatMap((row) => (row.askedTeamId ? [row.askedTeamId] : []));
    const adminTeamIds = [];
    for (const teamId of askedTeams) if (await this.access.runsTeam(viewer, teamId)) adminTeamIds.push(teamId);
    return { teamIds, adminTeamIds, setIds };
  }

  /**
   * A part recorded into a multitrack of someone's song (issue #149): its
   * owner - a team song's admins - told; once an hour at most for the same
   * person and song, while the last one is unread.
   */
  private async tellRecorded(viewer: Viewer, songVersionId: string, part: string | null) {
    const song = await this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { title: true, ownerUserId: true, ownerTeamId: true } });
    if (!song) return;
    const owners = song.ownerTeamId
      ? (await this.prisma.client.teamMembership.findMany({ where: { teamId: song.ownerTeamId, role: "ADMIN" }, select: { userId: true } })).map((row) => row.userId)
      : song.ownerUserId
        ? [song.ownerUserId]
        : [];
    const me = await this.prisma.client.user.findUnique({ where: { id: viewer.id }, select: { displayName: true } });
    const url = `/library/${songVersionId}`;
    const recent = await this.prisma.client.notification.findMany({
      where: { userId: { in: owners }, kind: "PART_RECORDED", url, readAt: null, createdAt: { gte: new Date(Date.now() - 3_600_000) }, data: { path: ["by"], equals: me?.displayName ?? "" } },
      select: { userId: true },
    });
    const told = new Set(recent.map((row) => row.userId));
    await this.notifications.notify(
      owners.filter((userId) => !told.has(userId)).map((userId) => ({ userId, kind: "PART_RECORDED" as const, data: { by: me?.displayName ?? "", song: song.title, ...(part ? { partName: part } : {}) }, url })),
      viewer.id,
    );
  }

  /**
   * The files `viewer` sees (issue #72): their own, the song's (SONG),
   * their teams' (TEAM), their sets' (SET, issue #728), those asked for a team they run, and those for the people the song is shared with
   * when it's shared with them or their teams (SHARED, #79, #331); a global admin sees them all. Seeing the song
   * itself is checked separately.
   */
  static visibleWhere(viewer: Viewer, { teamIds, adminTeamIds = [], setIds = [] }: FileScope): Prisma.AttachmentWhereInput {
    if (viewer.isGlobalAdmin) return {};
    return {
      OR: [
        { visibility: "SONG" },
        { uploadedByUserId: viewer.id },
        { visibility: "TEAM", visibleToTeamId: { in: teamIds } },
        // For everyone in its set (issue #728), and asked for a team, to that team's admins.
        ...(setIds.length > 0 ? [{ visibility: "SET" as const, multitrackSetlistId: { in: setIds } }] : []),
        ...(adminTeamIds.length > 0 ? [{ askedTeamId: { in: adminTeamIds } }] : []),
        { visibility: "SHARED", songVersion: { accessGrants: { some: { OR: [{ grantedToUserId: viewer.id }, { grantedToTeamId: { in: teamIds } }, { grantedToOrganization: { memberships: { some: { userId: viewer.id } } } }] } } } },
      ],
    };
  }

  /** The song's files the viewer sees, newest first, with what they may do with each. */
  async listForSongVersion(viewer: Viewer, songVersionId: string) {
    const [scope, canEditSong] = await Promise.all([this.scope(viewer, [songVersionId]), this.canEditSong(viewer, songVersionId)]);
    const rows = await this.prisma.client.attachment.findMany({
      where: { songVersionId, ...AttachmentsService.visibleWhere(viewer, scope) },
      include: ATTACHMENT_INCLUDE,
      orderBy: { createdAt: "desc" },
    });
    return rows.map((row) => present(row, viewer, canEditSong, scope));
  }

  /**
   * The waveforms of the song's audio files the viewer sees (issue #388),
   * as far as the Worker has worked them out: what a player draws before
   * the audio has arrived. A file without one yet isn't listed.
   */
  async waveforms(viewer: Viewer, songVersionId: string): Promise<WaveformWire[]> {
    const files = await this.prisma.client.attachment.findMany({
      where: { songVersionId, type: "AUDIO", ...AttachmentsService.visibleWhere(viewer, await this.scope(viewer, [songVersionId])) },
      select: { id: true, storageKey: true },
    });
    if (files.length === 0) return [];
    const rows = await this.prisma.client.audioWaveform.findMany({ where: { storageKey: { in: [...new Set(files.map((file) => file.storageKey))] } } });
    const byKey = new Map(rows.filter((row) => row.peaks.length > 0).map((row) => [row.storageKey, row]));
    return files.flatMap((file) => {
      const row = byKey.get(file.storageKey);
      return row ? [{ attachmentId: file.id, rate: row.rate, seconds: row.seconds, loudest: row.loudest, peaks: Buffer.from(row.peaks).toString("base64") }] : [];
    });
  }

  /**
   * listForSongVersion for many songs at once (issue #122), in one query:
   * `canEditSong` says, for each song, whether the viewer manages it.
   */
  async listForSongVersions(viewer: Viewer, songs: { id: string; canEditSong: boolean }[]) {
    const scope = await this.scope(viewer, songs.map((song) => song.id));
    const rows = await this.prisma.client.attachment.findMany({
      where: { songVersionId: { in: songs.map((song) => song.id) }, ...AttachmentsService.visibleWhere(viewer, scope) },
      include: ATTACHMENT_INCLUDE,
      orderBy: { createdAt: "desc" },
    });
    const bySong = new Map(songs.map((song) => [song.id, [] as ReturnType<typeof present>[]]));
    const canEdit = new Map(songs.map((song) => [song.id, song.canEditSong]));
    for (const row of rows) bySong.get(row.songVersionId)?.push(present(row, viewer, canEdit.get(row.songVersionId) ?? false, scope));
    return bySong;
  }

  /**
   * A file on the song, for its uploader. Anyone who can see the song may
   * add their own (PRIVATE, or for a team of theirs); only who manages
   * the song may show one to everyone who sees it (SONG) or to the people
   * it's shared with (SHARED).
   */
  async upload(
    viewer: Viewer,
    songVersionId: string,
    type: AttachmentTypeValue,
    file: UploadedDiskFile,
    stemPart: StemPart | null = null,
    visibility: AttachmentVisibilityValue = "PRIVATE",
    teamId: string | null = null,
    recording: RecordingChange = {},
    take: { process?: string; otherTake?: boolean; partName?: string } = {},
  ) {
    const { originalname: filename, mimetype: mimeType } = file;
    if (stemPart && type !== "AUDIO") throw new BadRequestException("Only audio files can be stems");
    // Uploading audio files is a role's (issue #183); what's recorded in Songverse (a take it processes) isn't.
    if (type === "AUDIO" && !take.process && !viewer.isGlobalAdmin && !(await audioRights(this.prisma.client, this.storage, viewer.id, songVersionId)).canUploadAudio) {
      throw new ForbiddenException("Uploading audio files needs a role that allows it: ask an admin. You can still record in Songverse");
    }
    const details = recordingData(recording);
    if (type !== "AUDIO" && (Object.values(details).some((value) => value !== null) || take.otherTake || take.process)) {
      throw new BadRequestException("Only audio files can have a recording's key and tempo or be part of a multitrack");
    }
    // A recorded take to turn into Opus (issue #127): the browser's WAV.
    const steps = take.process?.split(",") ?? [];
    if (take.process && !WAV_TYPES.has(mimeType)) throw new BadRequestException("Only a WAV file can be processed");
    if (details.multitrackSetlistId) await this.assertSetOfSong(viewer, details.multitrackSetlistId, songVersionId);
    const song = await this.songRights(viewer, songVersionId);
    const canEditSong = song.canEditSong;
    const audience = await this.audience(viewer, song, visibility, teamId, { multitrackSetlistId: details.multitrackSetlistId ?? null, recorded: !!take.process });
    const location = await this.assertCanStore(viewer, songVersionId, file.size);
    const { hash, sizeBytes } = await this.storage.putUpload(file, mimeType, location);
    // Made Opus by the Worker above 320 kbps (issue #182): a WAV says its rate in its header, so it's known now;
    // a FLAC or AIFF always is, for music; anything else, the Worker finds out (null: maybe).
    const bitrate = wavBitrate(await uploadHead(file, 44));
    const shrinks = type !== "AUDIO" || take.process ? false : bitrate !== null ? bitrate > MAX_UPLOAD_BITRATE : LOSSLESS_TYPES.has(mimeType) ? true : null;
    const row = await this.prisma.client.attachment.create({
      data: {
        songVersionId,
        type,
        filename,
        mimeType,
        storageKey: hash,
        storedInOrganizationId: location,
        sizeBytes,
        uploadedByUserId: viewer.id,
        stemPart,
        ...details,
        ...audience,
        otherTake: take.otherTake ?? false,
        partName: type === "AUDIO" ? take.partName || null : null,
        // A WAV, FLAC or AIFF upload is made Opus (issue #182): it says so meanwhile.
        processing: take.process || shrinks === true ? "PENDING" : null,
        // Recorded in Songverse's recorder (issue #175): a take it processes.
        origin: take.process ? "RECORDED" : "UPLOADED",
        // Audio uploaded as it is among the song's own files - its original stems, or its recording -
        // kept so until unlocked (issue #145); a recording, or a file added to a multitrack, isn't.
        locked: type === "AUDIO" && !take.process && !take.otherTake && !details.multitrackId,
      },
      include: ATTACHMENT_INCLUDE,
    });
    if (take.process && details.multitrackId) await this.tellRecorded(viewer, songVersionId, take.partName || null);
    if (row.askedTeamId) await this.tellAsked(viewer, songVersionId, row.askedTeamId);
    if (take.process) {
      await this.recordings.add(
        "process-take",
        { attachmentId: row.id, filename, voice: steps.includes("voice"), level: steps.includes("level"), noise: steps.includes("noise"), quietFor: row.recordingFirstBeat },
        { attempts: 2, backoff: { type: "exponential", delay: 10000 }, removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } },
      );
    }
    // Above 320 kbps, an upload is made Opus by the Worker (issue #182); it checks.
    if (shrinks !== false) {
      // A lossless original kept beside it for who may (a role, issue #182).
      const keepOriginal = viewer.isGlobalAdmin || (await audioRights(this.prisma.client, this.storage, viewer.id, songVersionId)).canKeepLosslessAudio;
      await this.recordings.add("shrink-upload", { attachmentId: row.id, filename, keepOriginal }, { attempts: 2, backoff: { type: "exponential", delay: 10000 }, removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } });
    }
    // Its waveform (issue #388), once it's the file it stays (a take or a big upload waits for the Worker's Opus).
    if (type === "AUDIO" && !row.processing) await waveformsSoon(this.waveformsQueue);
    return present(row, viewer, canEditSong);
  }

  /** Refused when they can't see the song, or its files have no room for `bytes` more: asked before a file is read. */
  async assertCanAddFile(viewer: Viewer, songVersionId: string, bytes: number): Promise<void> {
    await this.access.assertCanSeeSong(viewer, songVersionId);
    await this.assertCanStore(viewer, songVersionId, bytes);
  }

  /** Where the song's files go, when there's room: in its organisation's own bucket (issue #206), its admins' limits there, not the server's pools. */
  private async assertCanStore(viewer: Viewer, songVersionId: string, bytes: number): Promise<StorageLocation> {
    const location = await this.storage.locationForSong(songVersionId);
    if (location) await this.quota.assertCanStoreInOrganization(location, viewer.id, bytes, songVersionId);
    else await this.quota.assertCanStore(viewer.id, bytes, songVersionId);
    return location;
  }

  /**
   * Cleans up an audio file afterwards (issue #132): the Worker runs the
   * steps on it - RNNoise on a voice, the level evened out, steady noise
   * reduced - and it comes back as Opus, a new file in its place.
   */
  async process(viewer: Viewer, songVersionId: string, attachmentId: string, steps: ("voice" | "level" | "noise")[]) {
    const { attachment, canEditSong } = await this.findVisible(viewer, songVersionId, attachmentId);
    if (!present(attachment, viewer, canEditSong).canChange) throw new ForbiddenException("Only its uploader or the song's editors can change this file");
    if (attachment.type !== "AUDIO") throw new BadRequestException("Only audio files can be processed");
    if (attachment.locked) throw new ForbiddenException("This file is locked: its uploader can unlock it on the Audio tab");
    if (attachment.processing === "PENDING") throw new BadRequestException("This file is already being processed");
    const row = await this.prisma.client.attachment.update({ where: { id: attachment.id }, data: { processing: "PENDING" }, include: ATTACHMENT_INCLUDE });
    await this.recordings.add(
      "process-take",
      { attachmentId: row.id, filename: row.filename, voice: steps.includes("voice"), level: steps.includes("level"), noise: steps.includes("noise"), quietFor: row.recordingFirstBeat },
      { attempts: 2, backoff: { type: "exponential", delay: 10000 }, removeOnComplete: { count: 200 }, removeOnFail: { count: 200 } },
    );
    return present(row, viewer, canEditSong);
  }

  /** A set the viewer's (theirs, or their team's) with the song in it: what a multitrack can be recorded for (issue #127). */
  private async assertSetOfSong(viewer: Viewer, setlistId: string, songVersionId: string) {
    const set = await this.prisma.client.setlist.findFirst({
      where: { id: setlistId, items: { some: { songVersionId } } },
      select: { ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, editorTeams: { select: { teamId: true } } },
    });
    // An organisation's set (issue #1037): one of the teams that change it.
    const teams = set ? [...(set.ownerTeamId ? [set.ownerTeamId] : []), ...set.editorTeams.map((row) => row.teamId)] : [];
    const mine =
      !!set &&
      (viewer.isGlobalAdmin || set.ownerUserId === viewer.id || (await Promise.all(teams.map((teamId) => this.access.teamRole(viewer.id, teamId)))).some((role) => role !== null));
    if (!mine) throw new BadRequestException("multitrackSetlistId must be a set of yours with this song in it");
  }

  /**
   * Plays this take of its part (issue #127) - instead of `instead`, which
   * becomes another take, when given. Both in the same multitrack, and the
   * viewer's to change.
   */
  async useTake(viewer: Viewer, songVersionId: string, attachmentId: string, instead: string | null) {
    const { attachment, canEditSong } = await this.findVisible(viewer, songVersionId, attachmentId);
    if (!present(attachment, viewer, canEditSong).canChange) throw new ForbiddenException("Only its uploader or the song's editors can change this file");
    const replaced = instead ? await this.findVisible(viewer, songVersionId, instead) : null;
    if (replaced) {
      if (!present(replaced.attachment, viewer, canEditSong).canChange) throw new ForbiddenException("Only its uploader or the song's editors can change the take it replaces");
      if (replaced.attachment.locked) throw new ForbiddenException("This file is locked: its uploader can unlock it on the Audio tab");
      if (replaced.attachment.id === attachment.id || (replaced.attachment.multitrackId ?? null) !== (attachment.multitrackId ?? null) || replaced.attachment.type !== "AUDIO") {
        throw new BadRequestException("instead must be another file of the same multitrack");
      }
    }
    await this.prisma.client.$transaction([
      this.prisma.client.attachment.update({ where: { id: attachment.id }, data: { otherTake: false } }),
      ...(replaced ? [this.prisma.client.attachment.update({ where: { id: replaced.attachment.id }, data: { otherTake: true } })] : []),
    ]);
    return this.listForSongVersion(viewer, songVersionId);
  }

  /**
   * An audio file's part of the song (a stem, #64), its recording's key
   * and tempo (#65) - for its uploader or who can edit the song - and who
   * sees it (#72), for its uploader. What's left out stays; null clears.
   */
  async update(viewer: Viewer, songVersionId: string, attachmentId: string, change: UpdateAttachmentDto) {
    const { attachment, canEditSong, scope } = await this.findVisible(viewer, songVersionId, attachmentId);
    const rights = present(attachment, viewer, canEditSong, scope);
    const data: Prisma.AttachmentUncheckedUpdateInput = recordingData(change);
    if (change.stemPart !== undefined) data.stemPart = change.stemPart;
    if (change.partName !== undefined) data.partName = change.partName;
    if (change.multitrackSetlistId) await this.assertSetOfSong(viewer, change.multitrackSetlistId, songVersionId);
    if (change.otherTake !== undefined) {
      if (attachment.type !== "AUDIO") throw new BadRequestException("Only audio files can be takes");
      if (change.otherTake && attachment.locked && !attachment.otherTake) throw new ForbiddenException("This file is locked: its uploader can unlock it on the Audio tab");
      data.otherTake = change.otherTake;
    }
    // The beat set by hand (issue #299): the detected beats and bars no longer hold, the tempo and first beat do.
    const beatSetByHand = (change.recordingTempo !== undefined || change.recordingFirstBeat !== undefined) && attachment.recordingBeats.length > 0;
    if (beatSetByHand) {
      data.recordingBeats = [];
      data.recordingDownbeats = [];
    }
    // Moved by hand (issue #448): the detected beats and bars move with it, rather than being dropped.
    const shift = change.recordingBeatShift;
    if (shift && change.recordingFirstBeat === undefined && change.recordingTempo === undefined) {
      const map = attachment.recordingBeats.length >= 2 ? { beats: attachment.recordingBeats, downbeats: attachment.recordingDownbeats } : null;
      const tempo = attachment.recordingTempo ?? (map ? 60 / ((map.beats.at(-1)! - map.beats[0]!) / (map.beats.length - 1)) : null);
      if (!tempo) throw new BadRequestException("recordingBeatShift needs the recording's tempo or beats");
      const moved = shiftRecordingBeat({ tempo, firstBeat: attachment.recordingFirstBeat ?? map?.downbeats[0] ?? 0, map }, shift);
      data.recordingFirstBeat = moved.firstBeat;
      if (moved.map) {
        data.recordingBeats = [...moved.map.beats];
        data.recordingDownbeats = [...moved.map.downbeats];
      }
    }
    // What a separation's analysis found (issue #175): confirmed as it is, or by changing it.
    if (attachment.detected.length > 0) {
      const confirmed = change.confirmDetected
        ? attachment.detected
        : attachment.detected.filter(
            (detail) => (DETECTED_FIELDS[detail] && change[DETECTED_FIELDS[detail]] !== undefined) || (detail === "beats" && beatSetByHand) || (shift !== undefined && (detail === "firstBeat" || detail === "beats")),
          );
      if (confirmed.length > 0) data.detected = attachment.detected.filter((detail) => !confirmed.includes(detail));
    }
    // Locked or not (issue #145): its uploader's to decide, as who sees it is.
    if (change.locked !== undefined) {
      if (!rights.canChangeVisibility) throw new ForbiddenException("Only its uploader can lock or unlock this file");
      data.locked = change.locked;
    }
    if (attachment.type !== "AUDIO" && Object.values(data).some((value) => value !== null)) {
      throw new BadRequestException("Only audio files can be stems or have a recording's key and tempo");
    }
    // What a printed file is for (issue #34): its instrument and the key it's written in.
    if (change.instrument !== undefined || change.writtenKey !== undefined) {
      if (attachment.type === "AUDIO") throw new BadRequestException("Only printed files have an instrument and a written key");
      if (change.instrument !== undefined) data.instrument = change.instrument;
      if (change.writtenKey !== undefined) data.writtenKey = change.writtenKey;
    }
    if (Object.keys(data).some((field) => field !== "locked") && !rights.canChange) throw new ForbiddenException("Only its uploader or the song's editors can change this file");
    const setlistId = change.multitrackSetlistId !== undefined ? change.multitrackSetlistId : attachment.multitrackSetlistId;
    if (change.visibility !== undefined) {
      if (!rights.canChangeVisibility) throw new ForbiddenException("Only its uploader decides who sees this file");
      Object.assign(data, await this.audience(viewer, await this.songRights(viewer, songVersionId), change.visibility, change.teamId ?? null, { multitrackSetlistId: setlistId, recorded: attachment.origin === "RECORDED", current: attachment.visibility, currentTeamId: attachment.visibleToTeamId }));
    } else if (attachment.visibility === "SET" && !setlistId) {
      // No set any more (issue #728): its uploader's own again.
      data.visibility = "PRIVATE";
    }
    const row = await this.prisma.client.attachment.update({ where: { id: attachment.id }, data, include: ATTACHMENT_INCLUDE });
    if (row.askedTeamId && row.askedTeamId !== attachment.askedTeamId) await this.tellAsked(viewer, songVersionId, row.askedTeamId);
    return present(row, viewer, canEditSong, scope);
  }

  /** One of the song's files the viewer sees, or 404. */
  async find(viewer: Viewer, songVersionId: string, attachmentId: string) {
    return (await this.findVisible(viewer, songVersionId, attachmentId)).attachment;
  }

  /** One of the song's files the viewer sees (or 404), and whether they may change it. */
  async findWithRights(viewer: Viewer, songVersionId: string, attachmentId: string) {
    const { attachment, canEditSong } = await this.findVisible(viewer, songVersionId, attachmentId);
    return { attachment, canChange: present(attachment, viewer, canEditSong).canChange };
  }

  /** One of the song's files as the viewer gets it in the song's list. */
  async presented(viewer: Viewer, songVersionId: string, attachmentId: string) {
    const { attachment, canEditSong, scope } = await this.findVisible(viewer, songVersionId, attachmentId);
    return present(attachment, viewer, canEditSong, scope);
  }

  /** What the converter that made a sheet said of it (issue #1057), or 404. */
  async sheetReport(viewer: Viewer, songVersionId: string, attachmentId: string) {
    const { attachment } = await this.findVisible(viewer, songVersionId, attachmentId);
    const row = await this.prisma.client.sheetReport.findUnique({ where: { attachmentId: attachment.id }, select: { report: true } });
    const report = row && readSheetReport(row.report);
    if (!report) throw new NotFoundException("This file has no report");
    return { ...report, undo: await this.prisma.client.sheetVersion.count({ where: { attachmentId: attachment.id } }) };
  }

  /** A resized WebP rendition of an image attachment (see ImageService.resize for sizing rules). */
  async resizedImage(viewer: Viewer, songVersionId: string, attachmentId: string, width: number): Promise<ProcessedImage> {
    const attachment = await this.find(viewer, songVersionId, attachmentId);
    if (attachment.type !== "IMAGE" && !attachment.mimeType.startsWith("image/")) {
      throw new UnsupportedMediaTypeException("This attachment isn't an image");
    }
    return this.images.resize(attachment.storageKey, () => this.storage.get(attachment.storageKey, attachment.storedInOrganizationId), width);
  }

  /**
   * Deletes the Attachment row, then deletes the underlying object only if
   * no other Attachment (in this or any other song version) or avatar still
   * references the same content hash - see docs/songbooks-and-catalog.md
   * §8. Checked on demand rather than via a maintained counter, which
   * could drift out of sync with the actual row count.
   */
  async remove(viewer: Viewer, songVersionId: string, attachmentId: string): Promise<void> {
    const { attachment, canEditSong } = await this.findVisible(viewer, songVersionId, attachmentId);
    if (!present(attachment, viewer, canEditSong).canChange) throw new ForbiddenException("Only its uploader or the song's editors can remove this file");
    if (attachment.locked) throw new ForbiddenException("This file is locked: its uploader can unlock it on the Audio tab");
    await this.prisma.client.attachment.delete({ where: { id: attachment.id } });
    await this.storage.deleteUnreferencedFiles([attachment]);
  }

  private async canEditSong(viewer: Viewer, songVersionId: string): Promise<boolean> {
    return (await this.songRights(viewer, songVersionId)).canEditSong;
  }

  private async songRights(viewer: Viewer, songVersionId: string) {
    const song = await this.prisma.client.songVersion.findUnique({
      where: { id: songVersionId },
      select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (!song) throw new NotFoundException("Song version not found");
    return { canEditSong: await this.access.canEdit(viewer, song), isGlobal: song.ownerScope === "GLOBAL" };
  }

  /** Checks who a file may be shown to, as the columns that say so. */
  private async audience(
    viewer: Viewer,
    { canEditSong, isGlobal }: { canEditSong: boolean; isGlobal: boolean },
    visibility: AttachmentVisibilityValue,
    teamId: string | null,
    file: { multitrackSetlistId: string | null; recorded: boolean; current?: AttachmentVisibilityValue; currentTeamId?: string | null },
  ): Promise<{ visibility?: AttachmentVisibilityValue; visibleToTeamId?: string | null; askedTeamId: string | null }> {
    if (visibility === "SONG" && !canEditSong) throw new ForbiddenException("Only who can edit the song can show a file to everyone who sees it");
    if (visibility === "SHARED") {
      if (!canEditSong) throw new ForbiddenException("Only who shares the song can show a file to the people it's shared with");
      if (isGlobal) throw new BadRequestException("A catalogue song isn't shared with anyone: everyone sees it");
    }
    // For everyone in its set (issue #728): a file recorded for a set, given to it by one of the set's people.
    if (visibility === "SET") {
      if (!file.multitrackSetlistId) throw new BadRequestException("Only a recording for a set can be for everyone in it: record it for the set first");
      const set = await this.prisma.client.setlist.findUnique({ where: { id: file.multitrackSetlistId }, select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
      const right = set ? await this.sets.access(viewer, set) : null;
      if (!right?.canView || right.isGuest) throw new ForbiddenException("Only the people of a set can give it a recording");
      return { visibility, visibleToTeamId: null, askedTeamId: null };
    }
    if (visibility !== "TEAM") return { visibility, visibleToTeamId: null, askedTeamId: null };
    if (!teamId) throw new BadRequestException("Choose the team that sees it");
    // Already the team's: kept (an ask for another team, dropped).
    if (file.current === "TEAM" && file.currentTeamId === teamId) return { visibility, visibleToTeamId: teamId, askedTeamId: null };
    if (!viewer.isGlobalAdmin && !(await this.access.teamRole(viewer.id, teamId))) throw new ForbiddenException("Not a member of that team");
    // A recording made in Songverse is asked for (issue #728): its team's admins give it to the team, or not; meanwhile it stays as it is.
    if (file.recorded && !(await this.access.runsTeam(viewer, teamId))) return { askedTeamId: teamId, ...(file.current ? {} : { visibility: "PRIVATE" as const, visibleToTeamId: null }) };
    return { visibility, visibleToTeamId: teamId, askedTeamId: null };
  }

  /**
   * A recording asked for a team (issue #728), answered by one of the team's
   * admins: given to the team (TEAM), or left as its uploader had it. Its
   * uploader is told either way.
   */
  async answerAsk(viewer: Viewer, songVersionId: string, attachmentId: string, accept: boolean) {
    const { attachment, canEditSong, scope } = await this.findVisible(viewer, songVersionId, attachmentId);
    const teamId = attachment.askedTeamId;
    if (!teamId) throw new BadRequestException("Nobody asked to give this recording to a team");
    if (!(await this.access.runsTeam(viewer, teamId))) throw new ForbiddenException("Only the team's admins answer this");
    const row = await this.prisma.client.attachment.update({
      where: { id: attachment.id },
      data: accept ? { visibility: "TEAM", visibleToTeamId: teamId, askedTeamId: null } : { askedTeamId: null },
      include: ATTACHMENT_INCLUDE,
    });
    if (attachment.uploadedByUserId && attachment.uploadedByUserId !== viewer.id) {
      const [me, song] = await Promise.all([
        this.prisma.client.user.findUnique({ where: { id: viewer.id }, select: { displayName: true } }),
        this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { title: true } }),
      ]);
      await this.notifications.notify(
        [{ userId: attachment.uploadedByUserId, kind: accept ? ("RECORDING_ASK_ACCEPTED" as const) : ("RECORDING_ASK_DECLINED" as const), data: { by: me?.displayName ?? "", song: song?.title ?? "", team: attachment.askedTeam?.name ?? "" }, url: `/library/${songVersionId}`, teamId }],
        viewer.id,
      );
    }
    return present(row, viewer, canEditSong, scope);
  }

  /** A recording asked for a team (issue #728): the team's admins told, to answer on the song's Audio tab. */
  private async tellAsked(viewer: Viewer, songVersionId: string, teamId: string) {
    const [admins, me, song, team] = await Promise.all([
      this.access.teamAdminIds(teamId),
      this.prisma.client.user.findUnique({ where: { id: viewer.id }, select: { displayName: true } }),
      this.prisma.client.songVersion.findUnique({ where: { id: songVersionId }, select: { title: true } }),
      this.prisma.client.team.findUnique({ where: { id: teamId }, select: { name: true } }),
    ]);
    await this.notifications.notify(
      admins.filter((userId) => userId !== viewer.id).map((userId) => ({ userId, kind: "RECORDING_ASKED" as const, data: { by: me?.displayName ?? "", song: song?.title ?? "", team: team?.name ?? "" }, url: `/library/${songVersionId}`, teamId })),
      viewer.id,
    );
  }

  /** A file of the song the viewer sees (404 otherwise, not telling hidden from missing). */
  private async findVisible(viewer: Viewer, songVersionId: string, attachmentId: string) {
    const [scope, canEditSong] = await Promise.all([this.scope(viewer, [songVersionId]), this.canEditSong(viewer, songVersionId)]);
    const attachment = await this.prisma.client.attachment.findFirst({
      where: { id: attachmentId, songVersionId, ...AttachmentsService.visibleWhere(viewer, scope) },
      include: ATTACHMENT_INCLUDE,
    });
    if (!attachment) throw new NotFoundException("Attachment not found");
    return { attachment, canEditSong, scope };
  }
}

const ATTACHMENT_INCLUDE = {
  uploadedBy: { select: { id: true, displayName: true, avatarUrl: true } },
  sheetReport: { select: SHEET_REPORT_SUMMARY },
  visibleToTeam: { select: { id: true, name: true } },
  askedTeam: { select: { id: true, name: true } },
  multitrackSetlist: { select: { id: true, name: true, ...SET_FOR_KEEPING } },
} satisfies Prisma.AttachmentInclude;

type AttachmentRow = Prisma.AttachmentGetPayload<{ include: typeof ATTACHMENT_INCLUDE }>;

/**
 * A file as the viewer gets it: `canChange` (its part, key and tempo, or
 * removing it) for its uploader and who can edit the song;
 * `canChangeVisibility` for its uploader (or, for a file whose uploader
 * isn't known, the song's editors).
 */
/** An audio file's recording details (#65, #100) and multitrack (#123): what's left out stays, null clears. */
export interface RecordingChange {
  recordingKey?: string | null;
  recordingTempo?: number | null;
  recordingFirstBeat?: number | null;
  recordingFreeIntro?: boolean;
  recordingTimeSignature?: string | null;
  pitchOffset?: number | null;
  multitrackId?: string | null;
  multitrackName?: string | null;
  multitrackSetlistId?: string | null;
  cuePoints?: { at: number; sectionId: string }[] | null;
}

/** Which change confirms each detail a separation's analysis found (issue #175). */
const DETECTED_FIELDS: Record<string, "recordingKey" | "recordingTempo" | "recordingTimeSignature" | "recordingFirstBeat" | "cuePoints"> = {
  key: "recordingKey",
  tempo: "recordingTempo",
  timeSignature: "recordingTimeSignature",
  firstBeat: "recordingFirstBeat",
  sections: "cuePoints",
};

const WAV_TYPES = new Set(["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"]);
/** A WAV file's bitrate (bits a second), from its header; null when it isn't a WAV file. */
function wavBitrate(body: Buffer): number | null {
  return body.length >= 44 && body.toString("latin1", 0, 4) === "RIFF" && body.toString("latin1", 8, 12) === "WAVE" ? body.readUInt32LE(28) * 8 : null;
}

/** Uncompressed or lossless: always above 320 kbps for music, so made Opus (issue #182). */
const LOSSLESS_TYPES = new Set([...WAV_TYPES, "audio/flac", "audio/x-flac", "audio/aiff", "audio/x-aiff"]);

function recordingData(change: RecordingChange): Omit<Prisma.AttachmentUncheckedCreateInput, "songVersionId" | "type" | "filename" | "mimeType" | "storageKey"> {
  const data: Record<string, unknown> = {};
  if (change.recordingKey !== undefined) {
    // Kept as written ("Gb" stays "Gb"), once it reads as a key.
    const written = change.recordingKey?.trim() ?? "";
    if (written && !parseKey(written)) throw new BadRequestException(`"${written}" isn't a key Songverse can read`);
    data.recordingKey = written || null;
  }
  // Cue points (issue #110): in time order; none is no column at all.
  if (change.cuePoints !== undefined) {
    (data as Record<string, unknown>).cuePoints = change.cuePoints?.length ? [...change.cuePoints].sort((a, b) => a.at - b.at) : Prisma.DbNull;
  }
  for (const field of ["recordingTempo", "recordingFirstBeat", "recordingFreeIntro", "recordingTimeSignature", "pitchOffset", "multitrackId", "multitrackName", "multitrackSetlistId"] as const) {
    if (change[field] !== undefined) (data as Record<string, unknown>)[field] = change[field];
  }
  return data as Omit<Prisma.AttachmentUncheckedCreateInput, "songVersionId" | "type" | "filename" | "mimeType" | "storageKey">;
}

function present(row: AttachmentRow, viewer: Viewer, canEditSong: boolean, scope: FileScope = { teamIds: [] }) {
  const mine = row.uploadedByUserId === viewer.id;
  const set = row.multitrackSetlist;
  const { originalStorageKey, originalMimeType, originalSizeBytes, ...rest } = row;
  return {
    ...rest,
    // A lossless upload's original kept beside it (issue #182): downloaded at /original.
    // How sure a separation's analysis was, and what else it might be (issue #452).
    recordingAnalysis: readRecordingAnalysis(row.recordingAnalysis),
    original: originalStorageKey ? { mimeType: originalMimeType ?? "audio/flac", sizeBytes: originalSizeBytes } : null,
    // The set its multitrack was recorded for (issue #127), named as sets are: its date a calendar day.
    multitrackSetlist: set ? { id: set.id, name: set.name, eventDate: set.eventDate ? set.eventDate.toISOString().slice(0, 10) : null, fromEvent: set.eventDates.length > 0 } : null,
    // A set's recording (issue #728): the day it's deleted.
    deletedOn: row.visibility === "SET" && set ? setRecordingDeletedOn(set, row.createdAt).toISOString().slice(0, 10) : null,
    // Asked for a team (issue #728): its admins may answer.
    canAnswerAsk: !!row.askedTeamId && (viewer.isGlobalAdmin || (scope.adminTeamIds ?? []).includes(row.askedTeamId)),
    mine,
    canChange: viewer.isGlobalAdmin || canEditSong || mine,
    canChangeVisibility: viewer.isGlobalAdmin || mine || (row.uploadedByUserId === null && canEditSong),
  };
}

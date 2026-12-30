import type { RecordingAnalysis } from "../../recording/analysis-check.js";
import type { RecordingChord } from "../../recording/chords.js";
import type { CuePoint } from "../../recording/cues.js";
import type { StemSeparationParts } from "../../requests/stem-separation.js";
import type { StemPart } from "../../stems/index.js";

/** A recording split into stems (issue #63), as the song's Audio tab shows it. */
export interface StemSeparation {
  id: string;
  sourceAttachmentId: string;
  parts: StemSeparationParts;
  status: "QUEUED" | "SUBMITTED" | "FAST_READY" | "COMPLETED" | "FAILED";
  hqRequested: boolean;
  hqDone: boolean;
  /** The models it was sent with (issue #175): the quick pass's, and the finer pass's (null without one); null for one sent before they were kept. */
  fastModel: string | null;
  hqModel: string | null;
  /** The recording's name, kept after it's deleted. */
  sourceFilename: string | null;
  multitrackId: string | null;
  /** The earlier separation's multitrack it replaces (issue #175), once its stems are in. */
  replacesMultitrackId: string | null;
  error: string | null;
  /** Not a separation (issue #452): its recording analysed again with what someone said of it (`hints`), the answer written on `multitrackId`'s stems. */
  analysisOnly?: boolean;
  hints?: RecordingAnalysis["hints"] | null;
  /** The song's words went with it (issue #450); without them its sections were guessed, and are placed again once it has some (issue #452). */
  withWords?: boolean;
  /** Analysed again for its sections (issue #452): on request ("asked"), or because words were added to the song ("words"). */
  sectionsAgain?: "asked" | "words" | null;
  requestedBy: string | null;
  createdAt: string;
}

export interface StemSeparations {
  /** Whether the viewer may split this song's recordings; `refusal` says why not. */
  available: boolean;
  refusal: "not-configured" | "not-granted" | null;
  /** Whose Sonic server it goes to (issue #300): the song's team's or its organisation's; null for the instance's. */
  server: { kind: "team" | "organization"; name: string } | null;
  separations: StemSeparation[];
}

export type AttachmentType = "PDF" | "CHORDPRO" | "MUSICXML" | "ABC_NOTATION" | "TEXT" | "IMAGE" | "AUDIO" | "OTHER";

export interface Attachment {
  id: string;
  songVersionId: string;
  type: AttachmentType;
  filename: string;
  mimeType: string;
  sizeBytes: number | null;
  /** For audio: the part of the song it is (a stem), or null for a full mix. */
  stemPart: StemPart | null;
  /** Its own name for the part (issue #131), shown instead of the part's; null: the part's. */
  partName: string | null;
  /** The viewer uploaded it (issue #131): others' parts say who recorded them. */
  mine: boolean;
  /** Sheet music and other printed files (issue #34): the instrument it's written for, and the key it's written in; null: for anyone, in the song's key. */
  instrument?: string | null;
  writtenKey?: string | null;
  /** For audio: the recording's key and tempo (BPM) when they aren't the song's, else null. */
  recordingKey: string | null;
  recordingTempo: number | null;
  /** Where its first beat falls, in seconds (issue #100); null for 0:00. */
  recordingFirstBeat: number | null;
  /** Played freely before its first beat (issue #178): the click waits for it, with a count-in, rather than clicking from 0:00. */
  recordingFreeIntro?: boolean;
  /** Its beats and the first beat of each of its bars, in seconds (issue #299), as the stem separation's analysis found them; empty or left out for none. */
  recordingBeats?: number[];
  recordingDownbeats?: number[];
  /** Its chords (issue #393), as the stem separation's analysis found them: suggestions; null or left out for none. */
  recordingChords?: RecordingChord[] | null;
  /** A lossless upload's original (issue #182), kept as FLAC beside this Opus copy: downloadAttachmentOriginal. */
  original?: { mimeType: string; sizeBytes: number | null } | null;
  /** Recorded this many semitones above its multitrack (issue #135), while the player was transposed; null: in its key. */
  pitchOffset: number | null;
  /** Its time signature ("4/4") when it isn't the song's (issue #123). */
  recordingTimeSignature: string | null;
  /** The multitrack it's part of (issue #123): files recorded together; null for the song's original stems. */
  multitrackId: string | null;
  multitrackName: string | null;
  /** The set its multitrack was recorded for (issue #127). */
  multitrackSetlistId: string | null;
  multitrackSetlist: { id: string; name: string | null; eventDate: string | null; fromEvent?: boolean } | null;
  /** Another take of its part, kept but not played (issue #127). */
  otherTake: boolean;
  /** A recorded take being turned into Opus (PENDING), or that couldn't be (FAILED); null once done, or for any other file. */
  processing: "PENDING" | "FAILED" | null;
  /** Made by a converter (issue #1057): its report, read whole with getSheetReport; null or left out for none. */
  sheetReport?: { toCheck: number; source: string | null; converter: string | null; converterVersion: string | null; corrected: boolean; checked: boolean } | null;
  /** Who sees it besides its uploader (issue #72): nobody, a team, everyone who sees the song, or everyone in its set (SET, issue #728). */
  visibility: AttachmentVisibility;
  visibleToTeamId: string | null;
  visibleToTeam: { id: string; name: string } | null;
  /** A team its uploader asked to give it to (issue #728), until one of the team's admins answers; left out by an older API. */
  askedTeamId?: string | null;
  askedTeam?: { id: string; name: string } | null;
  /** The viewer runs that team: may accept or decline. */
  canAnswerAsk?: boolean;
  /** For a set's recording (SET): the day it's deleted, a while after the set's last date (YYYY-MM-DD). */
  deletedOn?: string | null;
  uploadedByUserId: string | null;
  uploadedBy: { id: string; displayName: string; avatarUrl?: string | null } | null;
  /** Where each section starts in the recording (issue #110), the same on each file of a multitrack. */
  cuePoints?: CuePoint[] | null;
  /** Kept as uploaded (issue #145): not deleted, replaced, merged or cleaned up until its uploader unlocks it. */
  locked?: boolean;
  /** How it came in (issue #175): uploaded, separated from a recording, or recorded in Songverse's recorder. */
  origin?: AttachmentOrigin;
  /** Its recording details a separation's analysis found, not yet confirmed (issue #175). */
  detected?: DetectedDetail[];
  /** How sure that analysis was, and what else each detail might be (issue #452): offered to check. */
  recordingAnalysis?: RecordingAnalysis | null;
  /** The viewer may change its part, key and tempo, or remove it. */
  canChange: boolean;
  /** The viewer may change who sees it. */
  canChangeVisibility: boolean;
  createdAt: string;
}

export type AttachmentVisibility = "PRIVATE" | "TEAM" | "SONG" | "SHARED" | "SET";

export type AttachmentOrigin = "UPLOADED" | "SEPARATED" | "RECORDED";

export type DetectedDetail = "key" | "tempo" | "timeSignature" | "firstBeat" | "beats" | "sections" | "chords";

/** Who sees a file: `teamId` for TEAM. */
/** An audio file's recording details and multitrack (issues #65, #100, #123). */
export interface RecordingDetails {
  recordingKey?: string;
  recordingTempo?: number;
  recordingTimeSignature?: string;
  recordingFirstBeat?: number;
  recordingFreeIntro?: boolean;
  pitchOffset?: number;
  multitrackId?: string;
  multitrackName?: string;
  multitrackSetlistId?: string;
  partName?: string;
  /** A recorded WAV take to turn into Opus (issue #127): "encode", plus ",level" and ",noise" if wanted. */
  process?: string;
  otherTake?: boolean;
}

export interface AttachmentAudience {
  visibility: AttachmentVisibility;
  teamId?: string | null;
}

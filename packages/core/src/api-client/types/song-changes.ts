import type { SongChange, SongSnapshot } from "../../song-history/index.js";

/** One step in a song's history (issue #71), newest first in a list. */
export interface SongRevisionEntry {
  id: string;
  /** EDITED; CREATED; RESTORED (`restoredFrom` it); BASELINE: the song as it was before its history was kept; CATALOG: a correction to the catalogue entry it was started from (issue #1039). */
  kind: "CREATED" | "EDITED" | "RESTORED" | "BASELINE" | "CATALOG";
  createdAt: string;
  /** When its last save landed: saves by the same person a few minutes apart are one entry. */
  updatedAt: string;
  /** Null once they're deleted, or for BASELINE. */
  author: { id: string; displayName: string } | null;
  /** Saved through an AI app (issue #751): its name, as "Brice via Claude". */
  viaApp: string | null;
  changes: SongChange[];
  restoredFrom: { id: string; updatedAt: string } | null;
}

/** An entry with the song as it left it, and as the entry before left it (null for the first). */
export interface SongRevisionDetail extends SongRevisionEntry {
  snapshot: SongSnapshot;
  previous: SongSnapshot | null;
}

/** A suggested change to a catalogue song (issue #74). */
export interface Suggestion {
  id: string;
  state: "OPEN" | "UNDER_REVIEW" | "ACCEPTED" | "REJECTED" | "PARTIALLY_APPLIED" | "WITHDRAWN";
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  /** What it changes and why, for the reviewer. */
  description: string | null;
  reviewNotes: string | null;
  proposer: { id: string; displayName: string };
  reviewer: { id: string; displayName: string } | null;
  song: { id: string; title: string; versionName: string | null; ownerScope: string };
  changes: SongChange[];
}

/** A suggestion with the song as it was when it was made and as it would leave it; `conflicts` are the parts changed since in the same place. */
export interface SuggestionDetail extends Suggestion {
  base: SongSnapshot;
  proposed: SongSnapshot;
  conflicts: string[];
}

/**
 * `message` is the API's human-readable message when the body is a NestJS
 * error ({ message, code? }), otherwise the raw body; `code` is the
 * machine-readable one, when the API sent one (e.g. STORAGE_LIMIT_EXCEEDED).
 */
export type SubmissionState = "SUBMITTED" | "UNDER_REVIEW" | "NEEDS_CHANGES" | "APPROVED" | "REJECTED" | "WITHDRAWN";

/** A global song that looks like the one being published. */
export interface CatalogueMatch {
  id: string;
  title: string;
  versionName: string | null;
  language: string;
  artists: string[];
  /** Who wrote it (its composers, else its lyricists), only when it has no artist (issue #791): see songCredit(). */
  writtenBy?: string[];
  reason: "titleAndArtist" | "title" | "ccli";
}

/** A song put forward for the global catalogue. */
export interface Submission {
  id: string;
  state: SubmissionState;
  createdAt: string;
  updatedAt: string;
  reviewedAt: string | null;
  submitterMessage: string | null;
  duplicateReason: string | null;
  reviewNotes: string | null;
  mergeTargetId: string | null;
  publishedVersionId: string | null;
  submitter: { id: string; displayName: string };
  reviewer: { id: string; displayName: string } | null;
  publishedVersion: { id: string; title: string } | null;
  /** Global look-alikes when it was submitted. */
  matches: CatalogueMatch[];
  song: {
    id: string;
    title: string;
    versionName: string | null;
    language: string;
    ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
    ownerUserId: string | null;
    ownerTeamId: string | null;
    teamName: string | null;
    artists: string[];
    /** Who wrote it (its composers, else its lyricists), only when it has no artist (issue #791): see songCredit(). */
    writtenBy?: string[];
  };
}

/** Where a song stands with the global catalogue, for its page. */
export interface SongPublication {
  submission: Submission | null;
  /** The global song it's linked to, once approved. */
  published: { id: string; title: string } | null;
  matches: CatalogueMatch[];
  canSubmit: boolean;
  canPublishDirectly: boolean;
}

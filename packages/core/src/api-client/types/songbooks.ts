import type { SongInfoProposal } from "../../metadata/proposals.js";
import type { CreateCatalogSchema, ImportSongbookFromCatalogSchema, UpdateCatalogSchema } from "../../requests/index.js";
import type { CreateSongbookRequest, SongbookReaders, UpdateSongbookRequest } from "../../requests/songbooks.js";
import type { MetadataMatch } from "../../schemas/metadata.js";
import type { CatalogEntryData, CatalogEntryFieldKey, CatalogFileProblem } from "../../songbook-catalog-format/index.js";
import type { SongbookSection } from "../../songbook-sections/index.js";
import type { z } from "zod";
import type { OwnershipScope } from "./song-sharing.js";
import type { SongVersionSummary } from "./songs.js";
import type { SongSung } from "./sung.js";

/** A songbook entry found by reference ("HY 42"), for search (issue #48). */
export interface SongbookEntryHit {
  songbookId: string;
  songbookName: string;
  abbreviation: string | null;
  entryCode: string;
  /** The printed volume, when the songbook has sections. */
  sectionLabel: string | null;
  songVersionId: string;
  title: string;
  /** How its number answers the search (issue #213): exactly, starting with it, or containing it. */
  match?: "exact" | "prefix" | "contains";
  /** In a set's Add songs (issue #1077): how often its team or organisation sang it. */
  sung?: SongSung;
}

export type SongbookKind = "SIMPLE" | "NUMBERED";

export interface SongbookEntry {
  id: string;
  songVersionId: string;
  entryCode: string | null;
  songVersionTitle: string | null;
  sectionLabel: string | null;
}

export interface SongbookSummary {
  id: string;
  name: string;
  abbreviation: string | null;
  language: string | null;
  publisher: string | null;
  year: number | null;
  kind: SongbookKind;
  sections: SongbookSection[] | null;
  ownerScope: OwnershipScope;
  ownerUserId: string | null;
  ownerTeamId: string | null;
  /** An organisation's songbook (issue #620). Left out by an older API. */
  ownerOrganizationId?: string | null;
  /** An organisation's songbook read by everyone in it, or only by the teams given it (issue #665). Left out by an older API. */
  readers?: SongbookReaders;
  sourceCatalogId?: string | null;
  /** Its colour and picture (issue #161). */
  color: string | null;
  avatarUrl: string | null;
  /**
   * What the user may do with it (issue #211): own it (change, share,
   * delete), edit its entries and details (shared to edit), or only view
   * it. Missing from copies kept offline before then.
   */
  access?: "own" | "edit" | "view";
  /** Shared with the viewer themselves, not only through a team (issue #211): theirs to leave. Left out by an older API. */
  sharedWithMe?: boolean;
  /** How many songs it holds (not those in the bin): the sidebar's count. Only in the list of songbooks. */
  songCount?: number;
}

/** Giving a songbook to a team (issue #211): how many of the giver's songs in it were moved to the team, or shared with it. */
export interface SongbookGiveResult {
  moved: number;
  shared: number;
}

export interface PendingSongbookEntry {
  catalogEntryId: string;
  entryCode: string;
  title: string;
}

/** A songbook's song as the Library lists it, with what its list shows besides (issue #440). */
export interface SongbookSong extends SongVersionSummary {
  /** As written ("G", "Bbm"), from the chart. */
  key: string | null;
  tempo: number | null;
  /** "6/8". */
  timeSignature: string | null;
  durationSeconds: number | null;
  isFavorite: boolean;
}

/** A songbook's song with the details it's known by, for editing them in place (issue #353). */
export interface SongbookSongInfo {
  entryId: string;
  songVersionId: string;
  entryCode: string | null;
  title: string;
  artists: string[];
  /** Everyone credited with writing it. */
  writers: string[];
  album: string | null;
  year: number | null;
  key: string | null;
  tempo: number | null;
  /** "4/4". */
  timeSignature: string | null;
  durationSeconds: number | null;
  ccli: string | null;
  copyright: string | null;
  isrc: string | null;
  hasImage: boolean;
  /** Linked to song info (Auto detect). */
  linked: boolean;
  /** Whether the viewer changes it; a catalogue song they can't is corrected by a suggestion. */
  canEdit: boolean;
  canSuggest: boolean;
  /** The chart's revision, for saving a change. */
  revision: number;
}

/** One song of a refresh (issue #353): what its match would change, against the song as it is now. */
export interface SongInfoRefreshSong {
  songVersionId: string;
  entryCode: string | null;
  title: string;
  outcome: "found" | "no-artist" | "no-close-match" | "providers-unavailable" | "failed" | "waiting";
  match: MetadataMatch | null;
  proposals: SongInfoProposal[];
  canEdit: boolean;
}

/** A songbook's songs looked up again (issue #353): the Worker's progress, then each song to review. */
export interface SongInfoRefreshView {
  id: string;
  status: "queued" | "running" | "done" | "failed";
  total: number;
  done: number;
  createdAt: string;
  finishedAt: string | null;
  songs: SongInfoRefreshSong[];
}

export interface SongbookDetail extends SongbookSummary {
  entries: SongbookEntry[];
  pendingEntries?: PendingSongbookEntry[];
  /** Imported from a catalogue whose printed volumes differ from the songbook's own: offered to use (issue #55). */
  catalogSections?: SongbookSection[] | null;
  /** Its sections are its catalogue's, and follow them: it has none of its own (issue #1069). Left out by an older API. */
  followsCatalogSections?: boolean;
  /** An organisation's songbook (issue #620): whose, and the teams whose admins edit it. Left out by an older API. */
  organization?: { id: string; name: string } | null;
  editorTeams?: { id: string; name: string }[];
}

export type CreateSongbookInput = CreateSongbookRequest;

export type ImportSongbookFromCatalogInput = z.input<typeof ImportSongbookFromCatalogSchema>;

export type BulkUploadContentType = "CHORDPRO" | "PDF" | "MUSICXML";

export interface BulkUploadCommitResult {
  /** Given with the next part, when the files are sent in several (issue #1098). */
  bulkUploadId: string;
  queued: number;
  skipped: string[];
}

/** A songbook's sheets a converter made, with their reports (issue #1057): counted, and the songs with places to check, the most first. */
export interface SongbookSheets {
  sheets: number;
  /** Sheets with places to check, not yet marked as checked. */
  toCheck: number;
  songs: { songVersionId: string; entryCode: string | null; title: string; attachmentId: string; filename: string; places: number }[];
}

/** A song's PDFs made into sheet music by a Sonic server (issue #1062): its converter's version, null without one or when the viewer may not use it, and each PDF's last conversion. */
export interface SheetConversions {
  converterVersion: string | null;
  conversions: { id: string; sourceAttachmentId: string; status: "QUEUED" | "SUBMITTED" | "COMPLETED" | "FAILED"; error: string | null }[];
}

/** A songbook's PDFs made into sheet music at once (issue #1086), for those the viewer may change. */
export interface SongbookSheetConversions {
  /** Whether a Sonic server of its songs has the converter, and the viewer may use it. */
  available: boolean;
  /** PDFs without a sheet, and sheets an earlier converter made that nobody corrected or checked. */
  missing: number;
  older: number;
  /** Whose last conversion didn't work: how many, and the first hundred. */
  failed: number;
  failures: { songVersionId: string; entryCode: string | null; title: string; filename: string; error: string | null }[];
  /** The ones asked for and not over yet, with those done meanwhile; null when there's nothing left. */
  progress: { total: number; done: number; waiting: number } | null;
  /** Why the waiting ones aren't sent: their server doesn't answer. They go on once it does. */
  heldBack: string | null;
}

/** A songbook's charts made or completed from its songs' sheet music (issue #1099), for those the viewer may change. */
export interface SongbookSheetCharts {
  /** Its songs with sheet music that lack something it has: a chart, the chords over their words, or only the bars. */
  chart: number;
  chords: number;
  bars: number;
  /** The last time it was asked for; null when it never was. */
  run: {
    status: "queued" | "running" | "done" | "stopped" | "failed" | "undoing" | "undone";
    total: number;
    /** Those over, whatever came of them: of the songs changed, those put back while it's taken back. */
    done: number;
    /** What was made, and still is. */
    chart: number;
    chords: number;
    bars: number;
    /** Put back as they were, and those that weren't: changed since. */
    undone: number;
    kept: number;
    finishedAt: string | null;
  } | null;
  /** Songs of that run nothing was taken for, and why: the first hundred, in the songbook's order. */
  left: { songVersionId: string; entryCode: string | null; title: string; why: "different" | "empty" | "unreadable" | "changed" | "failed" }[];
}

export type UpdateSongbookInput = UpdateSongbookRequest;

/** Every field of the catalogue file format (see songbook-catalog-format), plus where "Original song" points. */
export interface SongbookCatalogEntry extends CatalogEntryData {
  id: string;
  /** The entry `originalSong` refers to ("JEM 245"), when it exists in Songverse. */
  original: {
    catalogId: string;
    catalogName: string;
    catalogAbbreviation: string | null;
    entryId: string;
    entryCode: string;
    title: string;
  } | null;
  /** The entries whose original song this is, in any catalogue (issue #210); on a catalogue's page. */
  translations?: NonNullable<SongbookCatalogEntry["original"]>[];
}

/** A catalogue's entries already songs in songbooks someone can see, started from it (issue #210). */
export interface SongbookCatalogLibrary {
  /** Their songbooks started from this catalogue; "Start" makes the song in the first they may edit. */
  songbooks: { id: string; name: string; access: "own" | "edit" | "view" }[];
  songs: { catalogEntryId: string; entryCode: string; songbookId: string; songbookName: string; songVersionId: string; title: string }[];
}

export interface SongbookCatalogSummary {
  id: string;
  name: string;
  abbreviation: string | null;
  publisher: string | null;
  isbn: string | null;
  description: string | null;
  coverImageUrl: string | null;
  officialUrl: string | null;
  language: string | null;
  licensed: boolean;
  /** The printed volumes' number ranges ("JEM1": 1-371...), copied into imported songbooks (issue #55). */
  sections: SongbookSection[] | null;
}

export interface SongbookCatalogDetail extends SongbookCatalogSummary {
  entries: SongbookCatalogEntry[];
}

export type CreateSongbookCatalogInput = z.input<typeof CreateCatalogSchema>;

export type UpdateSongbookCatalogInput = z.input<typeof UpdateCatalogSchema>;

/** Any fields of an entry; null or "" clears, a field left out is left alone. */
export type SongbookCatalogEntryInput = { [K in keyof CatalogEntryData]?: CatalogEntryData[K] | null };

export interface SongbookCatalogImportResult {
  format: "csv" | "json";
  dryRun: boolean;
  /** False when nothing was saved: a dry run, or replace mode with problems in the file. */
  applied: boolean;
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
  problems: CatalogFileProblem[];
  unknownColumns: string[];
  /** The first 500 changes. */
  changes: { entryCode: string; kind: "create" | "update" | "delete"; fields: CatalogEntryFieldKey[] }[];
  /** Songs started from the changed entries that took a corrected fact (issue #1039); left out by an older API. */
  songsUpdated?: number;
}

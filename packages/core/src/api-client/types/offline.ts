import type { AppModeValue, CapoDisplayModeValue, ChordDiagramsValue, ChordNotationValue, LiveViewValue } from "../../constants/index.js";
import type { DiagramPlayer, DisplaySettings } from "./charts.js";
import type { Attachment } from "./files.js";
import type { SongNotes } from "./notes.js";
import type { SetlistDetail, SetlistSongView } from "./sets.js";
import type { SongbookDetail } from "./songbooks.js";
import type { SongVersionDetail } from "./songs.js";

/** A set to keep offline (GET /setlists/:id/offline): the set, and each of its songs as the song view gives it. */
export interface SetlistOfflineCopy {
  set: SetlistDetail;
  songs: SetlistSongView[];
  /** The notes one sees on each of its songs in this set (issue #256), by song. */
  notes: Record<string, SongNotes>;
  /** Changes whenever anything in the copy would. */
  version: string;
}

/** A song to keep offline (issue #52): its details, its files' list, and a version. */
export interface SongOfflineCopy {
  song: SongVersionDetail;
  attachments: Attachment[];
  /** The notes one sees on it, outside any set (issue #256). */
  notes: SongNotes;
  version: string;
}

/** A songbook to keep offline (issue #52): its entries, and a version. */
export interface SongbookOfflineCopy {
  songbook: SongbookDetail;
  version: string;
}

export type OfflinePinKind = "SET" | "SONG" | "SONGBOOK";

/** Something the user keeps offline on every device ("Available offline", "Keep a local copy"). */
export interface OfflinePin {
  kind: OfflinePinKind;
  targetId: string;
  includeAudio: boolean;
  createdAt: string;
}

/** POST /offline/sync (issues #51, #52): what a device should keep offline now. */
export interface OfflineSyncResponse {
  days: number;
  /** The sets dated from yesterday to `days` ahead. */
  upcoming: string[];
  /** Upcoming, pinned and known sets still visible; `copy` only when the device's version is out of date. */
  sets: { id: string; version: string; copy?: SetlistOfflineCopy }[];
  /** Known sets deleted, or no longer visible: remove them. */
  gone: string[];
  /** Pinned songbooks. */
  songbooks: { id: string; version: string; copy?: SongbookOfflineCopy }[];
  goneSongbooks: string[];
  /**
   * The user's own songs, pinned ones, and those in kept sets and songbooks;
   * `audio`: download their audio files too. `pending`: out of date on the
   * device but not in this answer (it carries so many copies at most, issue
   * #122) - fetch it with POST /offline/songs.
   */
  songs: { id: string; version: string; audio: boolean; copy?: SongOfflineCopy; pending?: true }[];
  goneSongs: string[];
  pins: OfflinePin[];
  /** The user's chord settings, for songs shown on their own. */
  viewer: {
    chordNotation: ChordNotationValue;
    capoDisplayMode: CapoDisplayModeValue;
    liveView?: LiveViewValue;
    chordDiagrams?: ChordDiagramsValue;
    chordColors?: boolean;
    /** Each mode's display settings (issue #209), for offline. */
    displaySettings?: Partial<Record<AppModeValue, DisplaySettings>>;
  } & DiagramPlayer;
}

/**
 * POST /offline/sync with a `fingerprint` (issue #121): whether what the
 * device keeps is still what it should keep. Unchanged, it carries only
 * the small settings; changed, the device syncs with its lists.
 */
export type OfflineSyncCheck =
  | ({ unchanged: true } & Pick<OfflineSyncResponse, "days" | "upcoming" | "pins" | "viewer">)
  | { unchanged: false };

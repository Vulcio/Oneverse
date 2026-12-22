import type { NoteAnchor, NotePlace } from "../../notes/index.js";

/** Someone who wrote a note or a reply (issue #256). */
export interface NoteAuthor {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface SongNoteReply {
  id: string;
  content: string;
  author: NoteAuthor;
  createdAt: string;
  updatedAt: string;
  /** Its author, or a moderator of the note's place. */
  canEdit: boolean;
}

/** A note on a song (issue #256): where it's saved decides who sees it. */
export interface SongNote {
  id: string;
  songVersionId: string;
  content: string;
  place: NotePlace;
  /** The team, songbook or set it's saved in; for ME, the set it only shows in, if any. */
  placeId: string | null;
  /** That team's, songbook's or set's name ("Morning Band", "Sunday service"). */
  placeName: string | null;
  /** Where it's pinned, as the song is now. */
  anchor: NoteAnchor;
  /** What it was pinned to is gone: it moved up (to its line, section, or the song). */
  moved: boolean;
  author: NoteAuthor;
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
  replies: SongNoteReply[];
  /** Its author, or a moderator of its place (a team's or songbook's admins, a set's leaders, the song's editors): edit, resolve, delete. */
  canEdit: boolean;
  /** Anyone who sees it may reply. */
  canReply: boolean;
}

/** A place one may save a note in, from where the song was opened. */
export interface NotePlaceChoice {
  place: NotePlace;
  /** The team, songbook or set; null for ME and SONG. */
  id: string | null;
  name: string | null;
}

export interface SongNotes {
  notes: SongNote[];
  /** Where a new note may go; the first is the default (where one came from). */
  places: NotePlaceChoice[];
}

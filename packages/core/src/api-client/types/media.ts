import type { MediaKind, MediaUse } from "../../requests/media.js";
import type { CollectionShown } from "../../slides/set-media.js";

/** Whose something in Media is (issue #910). */
export interface MediaOwner {
  scope: "USER" | "TEAM" | "ORGANIZATION";
  /** Null for one's own. */
  id: string | null;
  name: string | null;
}

export interface MediaItem {
  id: string;
  kind: MediaKind;
  name: string;
  owner: MediaOwner;
  /** The file, for as long as a day or two; null for a YouTube video. */
  url: string | null;
  /** A small picture of it, once the server made one; YouTube's own for its videos. */
  preview: string | null;
  /** A sound's shape: its levels, from 0 to 100. */
  peaks: number[];
  youtube: string | null;
  mimeType: string | null;
  filename: string | null;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  seconds: number | null;
  use: MediaUse | null;
  addedBy: string | null;
  createdAt: string;
  /** Whether they may change and delete it. */
  canEdit: boolean;
  /** In the bin: since when, who by, and when it goes for good. */
  deletedAt?: string;
  deletedBy?: string | null;
  purgeAt?: string;
}

export interface MediaList {
  items: MediaItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** Where something in Media is shown. */
export interface MediaUses {
  /** The sets they can open, soonest first, then the past ones, then those without a date. */
  sets: { id: string; name: string | null; eventDate: string | null; upcoming: boolean }[];
  decks: { id: string; name: string }[];
  quizzes: { id: string; name: string }[];
  /** Of its owner's, but not theirs to open: how many sets, and how many of those are still to come. */
  others: { sets: number; upcoming: number };
}

export interface MediaDetail extends MediaItem {
  uses: MediaUses;
}

/** Photos or sounds of Media kept together in order, to put in a set at once (issue #910). */
export interface MediaCollection {
  id: string;
  name: string;
  owner: MediaOwner;
  /** What a set starts with, and what it holds: `kind`. */
  shown: CollectionShown;
  count: number;
  /** How long its sounds play in all; null for photos, or when one's length isn't known. */
  seconds: number | null;
  /** The first few, to see what it is. */
  first: MediaItem[];
  /** How many sets it was put in, theirs to open or not. */
  sets: number;
  /** Whether they may change and delete it. */
  canEdit: boolean;
}

export interface MediaCollectionDetail extends MediaCollection {
  items: MediaItem[];
  uses: Pick<MediaUses, "sets" | "others">;
}

/** What changed in the collection a set's item was made from, since; null when nothing did, or it isn't theirs to see. */
export interface MediaCollectionChanges {
  id: string;
  name: string;
  added: MediaItem[];
  /** The slides of what was taken out of it, still in the set. */
  removed: string[];
  /** Its order changed. */
  reordered: boolean;
}

/** What images and videos are kept as, for an owner or the server. */
export interface MediaLimits {
  /** The longest side, in pixels; 0 as uploaded. */
  maxSide: number;
  maxPictureMb: number;
  maxVideoMb: number;
}

/** Whose Media they can look in, and whether they may add to it. */
export interface MediaLibrary extends MediaOwner {
  canAdd: boolean;
}

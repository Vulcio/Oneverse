import type { MetadataMatch } from "../../schemas/metadata.js";

/**
 * A song asked for, as Library > Requests lists it (issue #644): who it's
 * for, the song picked at the providers, its votes, the song that fulfilled
 * it and the sets it's asked for in; what the reader may do with it.
 */
export interface SongRequestView {
  id: string;
  for: { kind: "team" | "organization"; id: string; name: string };
  /** Where a song made for it goes: its organisation's default songbook (issue #1081), if any. */
  songbook: { id: string; name: string } | null;
  title: string;
  /** Null when who asked didn't know it (issue #796). */
  artist: string | null;
  match: MetadataMatch | null;
  link: string | null;
  note: string | null;
  status: "OPEN" | "FULFILLED" | "DONE" | "DECLINED";
  requestedBy: { id: string; displayName: string } | null;
  createdAt: string;
  /** Everyone who wants it too; the asker isn't counted. */
  votes: number;
  voted: boolean;
  /** The reader asked for it. */
  mine: boolean;
  song: { id: string; title: string } | null;
  fulfilledBy: { id: string; displayName: string } | null;
  reviewedBy: { id: string; displayName: string } | null;
  declineReason: "WRONG_SONG" | "NOT_SUITABLE" | "ALREADY_HAVE" | "OTHER" | null;
  reviewNote: string | null;
  /** The sets it's asked for in, with their dates. */
  sets: { id: string; name: string | null; eventDate: string | null }[];
  canFulfil: boolean;
  canReview: boolean;
  /** Whoever asked, while it's open; and its reviewers. */
  canWithdraw: boolean;
}

/** Who one can ask a song for (issue #644): one's teams that use Songverse, and one's organisations. */
export interface SongRequestTarget {
  kind: "team" | "organization";
  id: string;
  name: string;
  imageUrl: string | null;
}

import type { AssignmentStatus, EventPart } from "../../calendar/index.js";
import type { SetTransitionValue, SetlistItemKind } from "../../constants/index.js";
import type { OperatorTimerPreset, SetAutoNext, SetlistItemText } from "../../requests/sets.js";
import type { ArrangementDocumentV2 } from "../../schemas/arrangement-document-v2.js";
import type { SectionInstance, SectionV2, SongDocumentV2 } from "../../schemas/song-document-v2.js";
import type { SetItemPassage } from "../../screens/index.js";
import type { SetSegment } from "../../sets/segments.js";
import type { SetItemDeck, SetItemQuiz, SetMedia } from "../../slides/index.js";
import type { ChartViewSettings } from "./charts.js";
import type { MemberEventAnswer } from "./events.js";
import type { ShareByName } from "./song-sharing.js";
import type { SongSung } from "./sung.js";

export interface SetlistSongRef {
  id: string;
  title: string;
  /** Tells this version apart from the song's others, e.g. "Acoustic". */
  versionName: string | null;
  workId: string;
  /** The song's own key as written on it, if any. */
  key: string | null;
  ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
  teamName: string | null;
  /** Its artists' names (issue #68); missing from copies kept offline before then. */
  artists?: string[];
  /** Who wrote it (its composers, else its lyricists), only when it has no artist (issue #791): see songCredit(). */
  writtenBy?: string[];
  /** From its chart (issue #199); missing from copies kept offline before then. */
  tempo?: number | null;
  timeSignature?: { numerator: number; denominator: number } | null;
  durationSeconds?: number | null;
}

export interface SetlistSummary {
  id: string;
  /** Null when the set is shown by its date (or as untitled). */
  name: string | null;
  /** YYYY-MM-DD */
  eventDate: string | null;
  /** Null for a personal set. */
  teamId: string | null;
  teamName: string | null;
  /** An organisation's set (issue #1037), a church service everyone in it reads: its organisation. Left out by an older API. */
  organizationId?: string | null;
  organizationName?: string | null;
  /** Whose personal set it is; null for a team set. */
  ownerName: string | null;
  itemCount: number;
  /** How many of its items are songs (not texts, passages, requests or decks): the sidebar's count. Only in the list of sets. */
  songCount?: number;
  canEdit: boolean;
  /** Deletes it or gives it to another owner (issue #520): false for those who edit it through its date, who only edit it. Left out by an older API: as canEdit. */
  canManage?: boolean;
  /** A guest's: they may leave it, rather than have it through a team or an organisation it's shared with. Left out by an older API: they may. */
  canLeave?: boolean;
  /** Shared with the current user, by link or by name (issue #921), rather than theirs or their team's. */
  isGuest: boolean;
  /** Made for a date of its team's calendar (issue #235): shown as its name and date, "Morning service - 12 Oct". Left out by older offline copies. */
  fromEvent?: boolean;
  /** For an event's set: the viewer signed up for its date (on its line-up, or joined it), or was let in by its share link. */
  signedUp?: boolean;
  /** Its date is over: an event's in the team's time zone, a set made by hand's on its own date (issue #642). None for an undated set. */
  past?: boolean;
  /** Over for longer than PAST_SET_DAYS: in the Archive rather than Past (issue #642). */
  archived?: boolean;
}

/** Someone's Quick selection (issue #334): songs gathered, to add to a set at once. */
export interface QuickSelection {
  songs: SetlistSongRef[];
}

/** What came of adding the Quick selection to a set. */
export interface QuickSelectionAdded {
  added: number;
  /** Already in the set, or not allowed in it (a team set takes the team's songs). */
  skipped: { songVersionId: string; title: string; reason: "in-set" | "not-addable" }[];
  set: SetlistDetail;
  selection: QuickSelection;
}

/**
 * How often a song was played in a team's sets lately (issue #335): the
 * sets of the team dated in the last `weeks` weeks, before today, that had
 * it (any version), the last one's date, and the team's limit - from which
 * it's flagged (null: never). Never stops it being added.
 */
export interface RecentPlays {
  count: number;
  /** YYYY-MM-DD, or null when it wasn't played. */
  last: string | null;
  weeks: number;
  limit: number | null;
}

/** Past the team's limit: to flag. */
export const playedTooOften = (plays: RecentPlays | null | undefined) => !!plays && plays.limit !== null && plays.count >= plays.limit;

/** A set a song could go in (issue #330): the song's Add to set. */
export interface SetForSong extends SetlistSummary {
  /** The song is in it already. */
  hasSong: boolean;
  /** It may go in it (a team set takes the team's songs, approved global ones, songs shared with the team, and the user's own: shared with it as they're added, issue #331). */
  canAddSong: boolean;
  /** A team set: how often the song was played in the team's sets lately (issue #335). */
  recentPlays?: RecentPlays | null;
  /** How often its team or organisation sang the song (issue #1077); left out for one's own set, or with no record. */
  sung?: SongSung;
}

/** A song asked for in a set (issue #621), as a set's music leaders see it. */
export interface SetlistItemRequestView {
  title: string;
  artist: string;
  link: string | null;
  note: string | null;
  requestedBy: { id: string; displayName: string } | null;
  /** Its request in Library > Requests (issue #644), when it has one: its votes and how it's going. */
  songRequestId?: string | null;
}

export interface SetlistItem {
  id: string;
  /** What it is (issue #305): left out by an older API, a song. A kind this client doesn't know is shown as a placeholder. */
  kind?: SetlistItemKind;
  /** A text item's title and body, its paragraphs its slides (textSlides); null or left out for a song. */
  text?: SetlistItemText | null;
  /** A passage item's Bible, reference and verses (issue #301); null or left out for any other kind. */
  passage?: SetItemPassage | null;
  /** A song asked for (issue #621): what, and who asked; null or left out for any other kind. */
  request?: SetlistItemRequestView | null;
  /** A deck of slides (issue #646): its name and how many slides; null or left out for any other kind. */
  deck?: { id: string; name: string; slides: number; /** Some of its slides move on by themselves (issue #895): autoplay has something to turn off. */ timed?: boolean; /** The set's own photos or video (issue #906), and what's chosen for them; left out for a presentation. */ media?: SetMedia } | null;
  /** A quiz on its own (issue #709): its name and how many questions; null or left out for any other kind. */
  quiz?: { id: string; name: string; questions: number } | null;
  position: number;
  /** The segment it's in (issue #887): one of the set's; null above the first. Left out by an older API. */
  segmentId?: string | null;
  /** Semitones relative to the song's own key. */
  transposeSteps: number;
  /** Its own tempo in this set (issue #382), in the song's tempo note; null: the song's. Left out by an older API. */
  tempoOverride?: number | null;
  notes: string | null;
  /** What happens after it (issue #199); null: nothing said. Missing from copies kept offline before then. */
  transition?: SetTransitionValue | null;
  transitionNote?: string | null;
  /** The chords played into the next song (issue #10), as degrees of its key. */
  transitionChords?: string[];
  /** Its own timer (issue #269), started on the screens' stage when Live comes to it; left out by an older API. */
  timer?: { kind: "countdown" | "count-up"; duration: number } | null;
  /** What starts the next item by itself (issue #895); null or left out: someone moves on. */
  autoNext?: SetAutoNext | null;
  /** A presentation plays by its slides' own times in this set (issue #895); left out: yes. */
  autoplay?: boolean;
  /** Only for now (issue #1025): put up from the operator's console, taken out once the screens leave it. Left out: a planned item. */
  unplanned?: boolean;
  /** A song in a team set: how often it was played in the team's other sets lately (issue #335); left out otherwise. */
  recentPlays?: RecentPlays | null;
  /** How often the set's team or organisation had sung it by the set's date (issue #1077); left out for one's own set, or with no record. */
  sung?: SongSung;
  /** Its first and last chords as played (issue #217); null when the viewer can't read it. */
  edgeChords?: { first: string | null; last: string | null } | null;
  /** Null when the song isn't readable by the current user (shown as a placeholder), and for an item that isn't a song. */
  song: SetlistSongRef | null;
  /** Also in the current user's own library, i.e. openable outside the set. */
  inLibrary: boolean;
  /** Someone's personal song shared into this (team) set by them, read-only. */
  sharedBy: { id: string; displayName: string } | null;
  /** The set's team has asked for this song; `canDecide` when it's the current user's. */
  ownershipRequest: { id: string; canDecide: boolean } | null;
  /** A team admin can ask for this shared song (or, owning it, hand it over). */
  canRequestOwnership: boolean;
  /** Where the song is in the viewer's numbered songbooks: "JEM 855 · JEM3" (issue #55). */
  songbookReferences: string[];
  /** Versions of the same song this item can switch to (editors only). */
  versions: SetlistSongRef[];
  /** The arrangement it's played in (and the semitones it moves the song's key); null plays the song as written. */
  arrangement: { id: string; name: string; transposeSteps: number; /** Its own tempo; null or left out: the song's. */ tempo?: number | null; setOnly: boolean } | null;
  /** The arrangements this set could play for it (editors only); `setOnly` is its own for this set. */
  arrangements: { id: string; name: string; isTeamDefault: boolean; setOnly: boolean }[];
}

export interface SetlistDetail extends SetlistSummary {
  items: SetlistItem[];
  /** Its segments in order (issue #887), empty ones too: setRows() reads the two together. Left out by an older API. */
  segments?: SetSegment[];
  /** Says who else opens it (issue #921): false for those who edit it only because it was shared with them. Left out by an older API: as canEdit. */
  canShare?: boolean;
  /** A date's set the viewer only views (issue #578): they may ask to edit it. Left out by an older API. */
  canAskToEdit?: boolean;
  /** The viewer's ask to edit it (issue #578); null: none. */
  myEditRequest?: { id: string; status: SetEditRequestStatus } | null;
  /** For its editors (issue #621): songs it may ask for - its organisation's limit, null none - and how many it asked; null for others. */
  songRequests?: { limit: number | null; count: number } | null;
  /** An organisation's set (issue #1037): the teams of it that change it. */
  editorTeams?: { id: string; name: string }[];
  /** For who manages it: the organisations whose sets they manage, with their teams - where it can go, and who may change it (issue #1037). */
  organizations?: { id: string; name: string; teams: { id: string; name: string }[] }[];
}

export type SetEditRequestStatus = "PENDING" | "GRANTED" | "DECLINED";

/** Someone asking to edit a date's set they only view (issue #578), for its editors. */
export interface SetEditRequest {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  status: SetEditRequestStatus;
  createdAt: string;
  decidedBy: string | null;
}

/** One song of a set, as anyone who can open the set sees it. */
/** A set song's transition into the next (issue #199). */
export interface SetTransitionView {
  kind: SetTransitionValue;
  note: string | null;
  /** The chords played into the next song (issue #10), as degrees of its key: spell them with degreeChords(chords, toKey). */
  chords?: string[];
  fromKey: string | null;
  toKey: string | null;
  fromTempo: number | null;
  toTempo: number | null;
  /** The song's last chord and the next one's first, as played (issue #217): where the transition goes from and to. */
  lastChord?: string | null;
  firstChord?: string | null;
}

export interface SetlistSongView {
  set: SetlistSummary;
  /** Whether the viewer may change this item: with the whole set, or in a segment of their team (issue #887). Left out by an older server. */
  canEditItem?: boolean;
  item: { id: string; position: number; transposeSteps: number; /** Its own tempo in this set (issue #382); null or left out: the song's. */ tempoOverride?: number | null; notes: string | null; arrangementId: string | null; kind?: SetlistItemKind; /** Only for now (issue #1025); left out: planned. */ unplanned?: boolean };
  /** A text item's title and body (issue #305); null or left out for a song. */
  text?: SetlistItemText | null;
  /** A passage item's Bible, reference and verses (issue #301); null or left out for any other kind. */
  passage?: SetItemPassage | null;
  /** A deck item's deck (issue #646): its document and files; null or left out for any other kind. */
  deck?: SetItemDeck | null;
  /** A quiz item's quiz (issue #709), as a deck of one Quiz slide; null or left out for any other kind. */
  quiz?: SetItemQuiz | null;
  /** What happens after it (issue #199), with the keys and tempos either side as played; null: nothing said. */
  transition?: SetTransitionView | null;
  song:
    | (SetlistSongRef & {
        tempo: number | null;
        sections: SectionV2[];
        flow: SectionInstance[];
        /** The whole document, for renderChart(). */
        document: SongDocumentV2;
        /** A capo written on the song: a suggestion when the arrangement sets none. */
        suggestedCapo: number | null;
        /** Its image (issue #173), signed for a day or two (add `&w=` for a width); null: none. Left out by an older API, and stale in a copy kept offline. */
        imageUrl?: string | null;
      })
    | null;
  /** The arrangement the set plays it in (null: as written). */
  arrangement: { id: string; name: string; document: ArrangementDocumentV2; /** Only for this set. */ setOnly?: boolean; linkId?: string | null; multitrackId?: string | null } | null;
  /** How the current user reads it. */
  view: ChartViewSettings;
  inLibrary: boolean;
  sharedBy: { id: string; displayName: string } | null;
  previousItemId: string | null;
  nextItemId: string | null;
  /** Where the song is in the viewer's numbered songbooks: "JEM 855 · JEM3" (issue #59). */
  songbookReferences: string[];
  /** The next item's title (a song's, or a text's); null at the end of the set, or when the viewer can't read that song. */
  nextTitle: string | null;
  /** The current user's private note on this song of the set. */
}

export interface SetlistGuest {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string;
}

export interface SetlistSharing {
  link: { token: string; createdAt: string } | null;
  /** Who it's shared with by name (issue #921): people, teams and organisations. Left out by an older API. */
  shares?: ShareByName[];
  guests: SetlistGuest[];
}

export interface SetInvitePreview {
  name: string | null;
  eventDate: string | null;
  teamName: string | null;
  ownerName: string | null;
  fromEvent?: boolean;
  itemCount: number;
}

/** A screen showing a set (issue #186). */
/**
 * What the operator's console keeps at hand for a set (issue #358): its
 * owner's named timers and quick messages - a team's for a team's set, the
 * person's for their own - null for each still the built-in list.
 */
export interface OperatorPresets {
  timers: OperatorTimerPreset[] | null;
  messages: string[] | null;
  owner: { kind: "team" | "user"; name: string };
  /** This person may change them: they can edit the set, or run its screens. */
  canEdit: boolean;
}

/**
 * Who can play on the date a set was made for (issue #520), for those who
 * can edit the set: each member's answer and wished parts, and who's on the
 * line-up. Notes only for the team's admins.
 */
export interface SetAvailability {
  teamId: string;
  /** The team's name (issue #605): its leading place is named after it. */
  teamName?: string;
  eventId: string;
  date: string;
  title: string;
  /** The event's parts with what the date asks for besides (issue #549). */
  parts: EventPart[];
  /** What the date asks for besides its event's parts (issues #549, #605): the positions its leaders asked for. */
  asks?: EventPart[];
  /** The viewer may change the asks: a team admin, or one of the date's leaders (issue #605). */
  canAsk?: boolean;
  members: MemberEventAnswer[];
  /** `id` (issue #627) to take a place off; left out by older servers. */
  lineup: { id?: string; userId: string | null; displayName: string; partKey: string; status: AssignmentStatus }[];
  /** The viewer runs the team (issue #627): they put someone on the line-up, its leading place too. */
  canPlace?: boolean;
  /** Whoever's on the line-up on a part that leads the set (setLeaders()): they edit the set too. */
  leaders: { userId: string; partKey: string }[];
  /** The parts that lead the set (issue #559, setLeadingKeys()), in order. */
  leadingParts: string[];
}

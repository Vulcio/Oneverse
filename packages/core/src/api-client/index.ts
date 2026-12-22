import "../zod-config.js";
import type { FeatureKey } from "../features/index.js";
import { accountEndpoints } from "./endpoints/account.js";
import { organizationsEndpoints } from "./endpoints/organizations.js";
import { planningEndpoints } from "./endpoints/planning.js";
import { songbooksEndpoints } from "./endpoints/songbooks.js";
import { songsEndpoints } from "./endpoints/songs.js";
import { adminEndpoints } from "./endpoints/admin.js";
import { setsEndpoints } from "./endpoints/sets.js";
import { screensEndpoints } from "./endpoints/screens.js";
import { songRequestsEndpoints } from "./endpoints/song-requests.js";
import { decksEndpoints } from "./endpoints/decks.js";
import { quizzesEndpoints } from "./endpoints/quizzes.js";
import type { EndpointContext } from "./endpoints/context.js";
import type {
  CapoDisplayModeValue,
  ChordNotationValue,
  ChordDiagramsValue,
  DisplayColumnsValue,
  GridBarsPerRowValue,
  WordsLabelsValue,
  WordsLayoutValue,
  WordsRepeatsValue,
  ChartLookValue,
  ChartSectionColorsValue,
  ChartCurrentValue,
  ChartChorusAgainValue,
  WordsSungValue,
  MetronomeDisplayValue,
  MetronomeLightUpValue,
  DisplayFontValue,
  ControlsLayoutValue,
  DiagramPositionValue,
  ChordRowFontValue,
  ChordRowNamesValue,
  ChordRowWeightValue,
  ControlsPositionValue,
  LiveControlValue,
  AppModeValue,
  DisplaySpacingValue,
  LiveViewValue,
  SetTransitionValue,
  SetlistItemKind,
  TechRoleValue,
  AccountThemeValue,
} from "../constants/index.js";
import type { ArrangementDocumentV2, ChartPreferences } from "../schemas/arrangement-document-v2.js";
import type { CatalogEntryData, CatalogEntryFieldKey, CatalogFileProblem } from "../songbook-catalog-format/index.js";
import type { PdfChart } from "../pdf-chart/read.js";
import type { MetadataCapability, MetadataMatch, MetadataProviderKey } from "../schemas/metadata.js";
import type { SongInfoProposal } from "../metadata/proposals.js";
import type { SectionInstance, SectionV2, SongDocumentV2 } from "../schemas/song-document-v2.js";
import type { SongbookSection } from "../songbook-sections/index.js";
import type { StemPart } from "../stems/index.js";
import type { NewNotes, NoteAnchor, NoteColor, NoteLook, NotePlace, NotePlacement, NoteShow, NoteSize } from "../notes/index.js";
import type { AnnouncementTexts, NotificationData, NotificationKind, NotificationPreferences, QuietHours } from "../notifications/index.js";
import type { AnnouncementAudience } from "../requests/announcements.js";
import type { LyricsMatch } from "../search-text/lyrics.js";
import type { PlaceKind, Places, RegistrationAnswers, RegistrationQuestion, RegistrationState, RegistrationStatus } from "../calendar/registration.js";
import type { SecondChordRow } from "../display/chord-rows.js";
import type { CuePoint } from "../recording/cues.js";
import type { RecordingChord } from "../recording/chords.js";
import type { RecordingAnalysis } from "../recording/analysis-check.js";
import type { BrandAssetKind, BrandContent } from "../brands/index.js";
import type { z } from "zod";
import type { SetItemPassage } from "../screens/index.js";
import type { SetItemDeck, SetItemQuiz } from "../slides/index.js";
import type { BibleSourceFormat } from "../scriptures/bible.js";
import type { PassageChapter } from "../scriptures/references.js";
import type { OrganizationKind, OrganizationSize, OrganizationMode, TeamJoining } from "../requests/organizations.js";
import type { OperatorTimerPreset, SetlistItemText } from "../requests/sets.js";
import type { AssignmentStatus, AvailabilityAnswer, EventDate, EventPart, EventRepeat, EventTeam, EventTypeTeam, PartCoverage } from "../calendar/index.js";
import type { StemSeparationParts } from "../requests/stem-separation.js";
import type { AttachmentTypeValue, AttachmentVisibilityValue } from "../requests/files.js";
import type { SongLinkService } from "../streaming-links/reference.js";
import type { ScreenSwitchableLayer, ScreenTheme, ScreenWidgetKind, ScreenWidgetLook } from "../screens/theme.js";
import type { ScreenBackgroundTheme, ScreenContentTheme, ScreenEffects, ScreenPartKind, ScreenTemplateLayout } from "../screens/parts.js";
import type { ScreenMode } from "../screens/index.js";
import type { ScreenReport, ScreenTier } from "../screens/reports.js";
import type {
  CreateCatalogSchema,
  CreateInviteLinkSchema,
  ImportSongbookFromCatalogSchema,
  SaveAuthConfigSchema,
  SaveStorageConfigSchema,
  UpdateCatalogSchema,
  UpdateUserByAdminSchema,
} from "../requests/index.js";
import type { CreateSongbookRequest, SongbookReaders, UpdateSongbookRequest } from "../requests/songbooks.js";
import type { CreateSongVersionRequest, SongSort, UpdateSongVersionRequest } from "../requests/songs.js";
import type { SongChange, SongSnapshot } from "../song-history/index.js";
import type { SongProviderHook } from "../song-provider/index.js";

/** A chart being read by the server (issue #124): waiting, being read (which page), read, or not readable. */
export interface ChartReading {
  state: "waiting" | "reading" | "read" | "failed";
  progress?: { page: number; pages: number } | null;
  result?: (PdfChart & { ocr: boolean }) | null;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Resolves the current bearer token, or null when signed out. */
  getToken: () => Promise<string | null>;
  /** Called when the API answers 401, e.g. so a cached token isn't reused. */
  onUnauthorized?: () => void;
  /** Called after any request that changes something succeeds, e.g. so cached reads are refetched. */
  onChange?: () => void;
  /** The message for a request refused as one too many (429, issue #113), in the reader's language. */
  rateLimitedMessage?: () => string | undefined;
}

export interface AdminCommandResult {
  ok: boolean;
  command: string;
  stdout: string;
  stderr: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  emailVerified: boolean;
  isGlobalAdmin: boolean;
  /** From their roles, or their teams'. */
  isReviewer: boolean;
  /** Their own roles (issue #160). */
  roles: { id: string; name: string }[];
  /** The roles their teams give them. */
  teamRoles: { id: string; name: string; teamName: string }[];
  createdAt: string;
  bannedAt: string | null;
  banReason: string | null;
  /** Set while the account awaits a content transfer. */
  deletedAt: string | null;
  transferExpiresAt: string | null;
  usedBytes: number;
  /** Null means unlimited (global admins). */
  limitBytes: number | null;
  teamCount: number;
  songCount: number;
  /** How they sign in (issue #640): Google sign-in with an account's address joins that account. */
  signInMethods: ("password" | "google" | "passkey")[];
}

export type UpdateUserByAdminInput = z.input<typeof UpdateUserByAdminSchema>;

export interface TransferLink {
  transferUrl: string;
  expiresAt: string;
}

export interface TransferPreview {
  fromDisplayName: string;
  expiresAt: string;
  songCount: number;
  arrangementCount: number;
  songbookCount: number;
  tagCount: number;
  setCount: number;
  storageBytes: number;
}

export interface StorageLimits {
  defaultLimitMb: number;
  isBuiltIn: boolean;
  builtInDefaultMb: number;
  /** A team's pool when no role sets one (issue #160). */
  defaultTeamLimitMb: number;
  teamIsBuiltIn: boolean;
  builtInTeamDefaultMb: number;
}

/** An archive of what someone, a team or an organisation owns (issue #351): made, or imported. */
export interface ContentArchive {
  id: string;
  kind: "EXPORT" | "IMPORT";
  status: "PENDING" | "RUNNING" | "DONE" | "FAILED";
  trigger: "MANUAL" | "WEEKLY";
  filename: string | null;
  sizeBytes: number | null;
  /** An export: how many of each it holds. An import: an ArchiveImportSummary. */
  summary: Record<string, number> | ArchiveImportSummary | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  /** Under the API, signed (see archiveDownloadUrl): null once it can't be downloaded. */
  downloadPath: string | null;
}

/** What an archive's import did. */
export interface ArchiveImportSummary {
  created: Record<"songs" | "arrangements" | "songbooks" | "sets" | "decks" | "notes" | "files" | "teams", number>;
  kept: Record<"songs" | "arrangements" | "songbooks" | "sets" | "decks", number>;
  leftOut: string[];
  leftOutCount: number;
}

/** An organisation's own bucket for its teams' files (issue #206), as its admins see it. */
export interface OwnStorageSummary {
  allowed: boolean;
  configured: boolean;
  provider: "R2" | "S3" | "B2" | "WASABI" | null;
  accountId: string | null;
  region: string | null;
  bucket: string | null;
  accessKeyIdMasked: string | null;
  state: "ACTIVE" | "LEAVING" | null;
  reachable: boolean;
  lastError: string | null;
  checkedAt: string | null;
  files: number;
  moving: number;
  /** Its admins' limits on what goes into it, in MB (null: none), and how much is there. */
  teamLimitMb: number | null;
  memberLimitMb: number | null;
  maxFileMb: number | null;
  usedBytes: number;
}


export type ArchiveOwnerRef = { scope: "user" } | { scope: "team" | "organization"; id: string };

export interface StorageUsage {
  usedBytes: number;
  /** Null means unlimited. */
  limitBytes: number | null;
}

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
  /** Whose personal set it is; null for a team set. */
  ownerName: string | null;
  itemCount: number;
  /** How many of its items are songs (not texts, passages, requests or decks): the sidebar's count. Only in the list of sets. */
  songCount?: number;
  canEdit: boolean;
  /** Shared with the current user by link, rather than theirs or their team's. */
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

/**
 * A song asked for, as Library > Requests lists it (issue #644): who it's
 * for, the song picked at the providers, its votes, the song that fulfilled
 * it and the sets it's asked for in; what the reader may do with it.
 */
export interface SongRequestView {
  id: string;
  for: { kind: "team" | "organization"; id: string; name: string };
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
  deck?: { id: string; name: string; slides: number } | null;
  /** A quiz on its own (issue #709): its name and how many questions; null or left out for any other kind. */
  quiz?: { id: string; name: string; questions: number } | null;
  position: number;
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
  /** A song in a team set: how often it was played in the team's other sets lately (issue #335); left out otherwise. */
  recentPlays?: RecentPlays | null;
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
  arrangement: { id: string; name: string; transposeSteps: number; setOnly: boolean } | null;
  /** The arrangements this set could play for it (editors only); `setOnly` is its own for this set. */
  arrangements: { id: string; name: string; isTeamDefault: boolean; setOnly: boolean }[];
}

export interface SetlistDetail extends SetlistSummary {
  items: SetlistItem[];
  /** Deletes it or gives it to another owner (issue #520): false for those who edit it through its date, who only edit it. Left out: as canEdit. */
  canManage?: boolean;
  /** A date's set the viewer only views (issue #578): they may ask to edit it. Left out by an older API. */
  canAskToEdit?: boolean;
  /** The viewer's ask to edit it (issue #578); null: none. */
  myEditRequest?: { id: string; status: SetEditRequestStatus } | null;
  /** For its editors (issue #621): songs it may ask for - its organisation's limit, null none - and how many it asked; null for others. */
  songRequests?: { limit: number | null; count: number } | null;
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
  item: { id: string; position: number; transposeSteps: number; /** Its own tempo in this set (issue #382); null or left out: the song's. */ tempoOverride?: number | null; notes: string | null; arrangementId: string | null; kind?: SetlistItemKind };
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
  arrangement: { id: string; name: string; document: ArrangementDocumentV2; linkId?: string | null; multitrackId?: string | null } | null;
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

/** The shape a player chose for a chord of a song (issue #207): theirs only, per instrument and tuning; `frets` as players write it ("320003"). */
export interface ChordShapeChoice {
  instrument: "guitar" | "ukulele" | "piano";
  tuning: string;
  chord: string;
  frets: string;
}

/** A player's own way of reading charts: this chart's preferences, and their settings for every chart. */
export interface ChartViewSettings {
  preferences: ChartPreferences | null;
  chordNotation: ChordNotationValue;
  capoDisplayMode: CapoDisplayModeValue;
  /** How songs read in Live unless chosen for this one (issue #155); left out by an older copy kept offline. */
  liveView?: LiveViewValue;
  /** Chord diagrams beside the chart (issue #207); left out by an older copy kept offline. */
  chordDiagrams?: ChordDiagramsValue;
  /** Chords coloured by family (issue #9); left out by an older copy kept offline. */
  chordColors?: boolean;
  /** Left-handed diagrams and tunings (issue #207); left out by an older copy kept offline. */
  leftHanded?: boolean;
  guitarTuning?: string;
  ukuleleTuning?: string;
  pianoSmooth?: boolean;
  pianoHands?: string;
  pianoNoteNames?: string;
  /** Each mode's display settings (issue #209). Missing from copies kept offline before then. */
  displaySettings?: Partial<Record<AppModeValue, DisplaySettings>>;
}

/** How a player's diagrams are drawn (issue #207 phases 3 and 4): mirrored, in which tunings, and the piano's options. */
export interface DiagramPlayer {
  leftHanded?: boolean;
  guitarTuning?: string;
  ukuleleTuning?: string;
  /** Each chord's inversion nearest the one before (default), or root position. */
  pianoSmooth?: boolean;
  /** "both" hands (default) or "right" only. */
  pianoHands?: string;
  /** Note names on the keys: "card" (default), "all" or "none". */
  pianoNoteNames?: string;
}

/** An arrangement of a song, as listed (docs/arrangement-document-v2.md). */
export interface ArrangementSummary {
  id: string;
  songVersionId: string;
  name: string;
  description: string | null;
  /** What the glossary calls its arrangement (issue #557): "String quartet". */
  instrumentation: string | null;
  ownerScope: "USER" | "TEAM" | "GLOBAL";
  teamId: string | null;
  teamName: string | null;
  ownerName: string | null;
  isTeamDefault: boolean;
  /** The song's reference recording it's played along to (issue #346); null: the song's own. */
  linkId: string | null;
  /** The song's multitrack it plays (issue #346); null: the song's own. */
  multitrackId: string | null;
  /** Set when it's one song's own arrangement for one set: that set's id. */
  setlistId: string | null;
  /** The key it's played in, when the song has one. */
  key: string | null;
  transposeSteps: number;
  capo: number | null;
  /** The song changed since the arrangement was last checked against it. */
  needsReview: boolean;
  canEdit: boolean;
  updatedAt: string;
}

/** A song's reference recording (issue #346): "Live 2019", a video or a track, from an optional start. */
export interface SongLink {
  id: string;
  songVersionId: string;
  url: string;
  service: SongLinkService;
  /** The video's or track's ID on its service; null for OTHER. */
  value: string | null;
  label: string;
  startSeconds: number | null;
  visibility: AttachmentVisibilityValue;
  visibleToTeamId: string | null;
  addedBy: { id: string; displayName: string } | null;
  /** The viewer added it: they change it and choose who sees it. */
  mine: boolean;
  /** The viewer may change or remove it (theirs, or they manage the song). */
  canChange: boolean;
  createdAt: string;
}

export interface ArrangementDetail extends ArrangementSummary {
  document: ArrangementDocumentV2;
  song: { revision: number; key: string | null };
  /** References to the song that no longer match (deleted lines or chords). */
  problems: string[];
}

export interface SetlistGuest {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string;
}

export interface SetlistSharing {
  link: { token: string; createdAt: string } | null;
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

export interface SongOwnershipRequest {
  id: string;
  createdAt: string;
  song: { id: string; title: string };
  team: { id: string; name: string };
  requestedByName: string | null;
  setlistId: string | null;
  /** When false, handing the song over means losing access to it. */
  ownerIsTeamMember: boolean;
  /**
   * `ask`: the team asked for the user's song (they decide); `offer`: the
   * song's owner (requestedByName) offers it to a team the user is an admin
   * of (issue #331), and the team's admins decide.
   */
  kind?: "ask" | "offer";
}

/** One mode's display settings (issue #209): only what it changes; the rest comes from the account's. */
export interface DisplaySettings {
  textSize?: number;
  /** The chords' own size (issue #225); left out, the same as the lyrics'. */
  chordSize?: number;
  font?: DisplayFontValue;
  spacing?: DisplaySpacingValue;
  columns?: DisplayColumnsValue;
  /** The main row's names (issue #230): a notation, or a diagram on each chord. */
  chordNotation?: ChordRowNamesValue;
  chordColors?: boolean;
  /** The main row's look (issue #230). */
  chordFont?: ChordRowFontValue;
  chordWeight?: ChordRowWeightValue;
  chordColor?: string;
  /** A second row of chords (issue #230). */
  secondRow?: (Partial<SecondChordRow> & { on?: boolean }) | null;
  capoDisplayMode?: CapoDisplayModeValue;
  chordDiagrams?: ChordDiagramsValue;
  /** Where the diagrams sit (issue #212). */
  diagramsPosition?: DiagramPositionValue;
  hideChords?: boolean;
  /** A section sung again straight after, the same way (issue #457): once (×4) or written out. */
  chartRepeats?: WordsRepeatsValue;
  /** How the chart looks (issue #226): a named look and the player's changes to it. */
  chartLook?: ChartLookValue;
  lookSectionColors?: ChartSectionColorsValue;
  lookCurrent?: ChartCurrentValue;
  lookChorusAgain?: ChartChorusAgainValue;
  /** The bars row at the top (issue #238): the chords in bars and beats, following the music. */
  bars?: boolean;
  /** The chord grid's bars a row (issue #408). */
  gridBarsPerRow?: GridBarsPerRowValue;
  /** The sections bar over the Grid and Words views, outside Live (issue #416). */
  structureBar?: boolean;
  /** The Words view (issue #416). */
  wordsSize?: number;
  wordsLayout?: WordsLayoutValue;
  wordsLabels?: WordsLabelsValue;
  wordsRepeats?: WordsRepeatsValue;
  wordsInstrumental?: boolean;
  wordsNext?: boolean;
  wordsSung?: WordsSungValue;
  wordsFill?: boolean;
  wordsChords?: boolean;
  /** The metronome's beat on a song's page (issue #443). */
  metronomeDisplay?: MetronomeDisplayValue;
  metronomeBrightness?: number;
  metronomeLightUp?: MetronomeLightUpValue;
  /** The Drums view (issue #107). */
  drumsWords?: boolean;
  drumsNext?: boolean;
  /** Live's controls (issue #224). */
  controls?: ControlsLayoutValue;
  controlsPosition?: ControlsPositionValue;
  hiddenControls?: LiveControlValue[];
  controlsOpacity?: number;
  /** Notes on the chart (issue #256). */
  notes?: NoteShow;
  /** What a note is on, marked on the chart (issue #263). */
  noteMarks?: boolean;
  /** Someone else's new notes: at once, or on a tap (issue #263). */
  newNotes?: NewNotes;
  /** Where notes go, and how they look (issue #264). */
  notesPlacement?: NotePlacement;
  notesLook?: NoteLook;
  notesSize?: NoteSize;
  notesColor?: NoteColor;
}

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

/** One of Oneverse's apps (issue #552): its hub, Plan, Songverse, the screens' console and Slides (issue #646). */
export type AppKey = "oneverse" | "plan" | "songverse" | "screen" | "slides";

/**
 * An app someone can open (issue #552): deployed (its address set on the
 * API), and allowed by their roles. The hub's tiles and every app's
 * switcher read the same list, in this order: Oneverse, Plan, Songverse,
 * Screen, Slides.
 */
export interface AppLink {
  app: AppKey;
  /** Its address, without a trailing slash. */
  url: string;
  /** Songverse not theirs yet (issue #622): its page offers to turn it on. Left out of the switcher. */
  turnOn?: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  /** The name in two parts (issue #540): what was set, else displayName split at its first space. */
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  locale: string;
  /** Light or dark in every app (issue #540); null follows each device. */
  theme: AccountThemeValue | null;
  isGlobalAdmin: boolean;
  /** From their roles, or their teams' (issue #160). */
  isReviewer: boolean;
  canSeparateStems: boolean;
  /** May upload audio files (issue #183): a role's, or a global admin. */
  canUploadAudio: boolean;
  /** Their roles' names, their own and their teams'. */
  roles: string[];
  permissions: string[];
  /** Built-in instruments' keys, then the ids of those an admin added (issue #166). */
  instruments: string[];
  techRoles: TechRoleValue[];
  /** Ask them what they play or do (issue #109): nothing said yet, and not skipped lately. Left out by an older API. */
  askProfile?: boolean;
  /** Signed up asking for an organisation, not approved yet (issue #533): only where it stands is open to them. */
  awaitingApproval?: boolean;
  /**
   * Songverse (issue #622): whether they have it and how - everyone on a
   * server without organisations, a global admin, a team that uses it, or
   * their own turned on (`personal`). Left out by an older API: they have it.
   */
  songverse?: { has: boolean; from: "everyone" | "admin" | "team" | "personal" | null; personal: boolean };
  /** Features not ready for everyone that are open to them (Admin > Features): all of them for a global admin. */
  features?: FeatureKey[];
  /** With a capo: chords as they sound, or the shapes a guitarist plays. */
  capoDisplayMode: CapoDisplayModeValue;
  /** Chord names in letters or solfège. */
  chordNotation: ChordNotationValue;
  /** How songs read in Live unless chosen for a song (issue #155). */
  liveView: LiveViewValue;
  /** Chord diagrams beside every chart (issue #207). */
  chordDiagrams: ChordDiagramsValue;
  /** Chords coloured by family (issue #9). */
  chordColors: boolean;
  /** Chord diagrams mirrored for a left-handed player, and each instrument's tuning (issue #207). */
  leftHanded: boolean;
  /** Calendars' first day of the week (issue #235): 0 Sunday, 1 Monday, 6 Saturday; null from the language. */
  weekStartsOn: 0 | 1 | 6 | null;
  guitarTuning: string;
  ukuleleTuning: string;
  /** Piano diagrams' options (issue #207 phase 4). */
  pianoSmooth: boolean;
  pianoHands: string;
  pianoNoteNames: string;
  /** What the Display panel changed for each mode (issue #209): over the account's settings above. */
  displaySettings?: Partial<Record<AppModeValue, DisplaySettings>>;
}

export type StorageConfigSource = "database" | "env" | "none";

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

/** Admin > Stem separation (issue #63). */
export interface StemSeparationSummary {
  source: "database" | "env" | "none";
  apiUrl: string | null;
  hasDatabaseKey: boolean;
  hasKey: boolean;
  fastModel: string;
  hqModel: string;
  hqEnabled: boolean;
  monthlyLimit: number | null;
  signedCallbacks: boolean;
  /** Whether the instance has its own server: optional, teams and organisations may run theirs (issue #300). */
  configured: boolean;
  /** Teams and organisations may connect their own Sonic servers, and on private or local addresses. */
  ownServers: boolean;
  ownServersPrivate: boolean;
}

export type StemSeparationTest =
  | {
      ok: true;
      health: Record<string, unknown>;
      models: { models: string[]; default: string; hq_default: string; devices: string[]; default_device: string };
      /** Its API's version (Sonic 1.6 and later say it), and whether it finds beats and bars (1.5 and later); null when it doesn't say. */
      version: string | null;
      beats: boolean | null;
    }
  | { ok: false; error: string };

/** A team's or an organisation's own Sonic server (issue #300), as its admins see it: never its key. */
export interface SonicServerSummary {
  /** Whether Admin lets teams and organisations connect their own, and on private or local addresses. */
  allowed: boolean;
  allowPrivate: boolean;
  server: { apiUrl: string; hasKey: boolean; fastModel: string | null; hqModel: string | null; hqEnabled: boolean; monthlyLimit: number | null; updatedAt: string } | null;
}

/** Admin > Stem separation's list of the servers teams and organisations connected. */
export interface ConnectedSonicServer {
  id: string;
  owner: { kind: "team" | "organization"; id: string; name: string };
  apiUrl: string;
  separations: number;
  updatedAt: string;
}

export type SonicServerOwnerRef = { teamId: string } | { organizationId: string };


/** Admin > Storage > File size limits (issue #163): each type's, in MB. */
export interface FileSizeLimits {
  limitsMb: Record<AttachmentTypeValue, number>;
  builtInMb: Record<AttachmentTypeValue, number>;
  /** The types whose limit is saved rather than built in. */
  custom: AttachmentTypeValue[];
}

/** An instrument an admin added to the list (issue #166): picked by its id. */
export interface CustomInstrument {
  id: string;
  /** In English, and the fallback. */
  label: string;
  /** Per locale, e.g. {"fr": "Nyckelharpa"}. */
  translations: Record<string, string> | null;
}

/** Admin > Instruments: who plays it. */
export interface AdminCustomInstrument extends CustomInstrument {
  userCount: number;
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

export interface ScreenSummary {
  id: string;
  /** Whose it is (issue #222): a person's, a team's or an organisation's. */
  owner: { kind: "user" | "team" | "organization"; id: string; name: string };
  /** The viewer renames it, changes its look and owner, or disconnects it. */
  canManage: boolean;
  name: string;
  mode: ScreenMode;
  setlistId: string | null;
  setlist: { id: string; name: string | null; eventDate: string | null; fromEvent?: boolean } | null;
  /** When it last loaded its set. */
  lastSeenAt: string | null;
  /** A set put on it, its owner's set of the day (issue #274), or the event on now at a location (issue #320); left out by an older API. */
  setMode?: "FIXED" | "DAY" | "LOCATION";
  /** A screen, or a Oneverse Pulse (issue #320); left out by an older API. */
  kind?: "SCREEN" | "PULSE";
  /** The location it follows in LOCATION mode (issue #320). */
  location?: { id: string; name: string } | null;
  /** The room of that location it's in (issue #566): it follows the events taking it, and those taking no room. */
  room?: { id: string; name: string } | null;
  /** A screen on wheels (issue #566): the resource it is. */
  resource?: { id: string; name: string } | null;
  /** Connected now (issue #267); left out where it isn't known (a screen's own view of itself). */
  online?: boolean;
  /** Its screen is connected, showing another of its pairings (issue #786); left out by an older API. */
  standby?: boolean;
  createdAt: string;
  /** Its look (issue #194): a saved theme, or a built-in one by its id; neither, the default. */
  themeId: string | null;
  themeTemplate: string | null;
  /** Its look for a Bible passage without a template of its own (issue #402): a saved template, or a built-in one; neither, its look above. Left out by an older API. */
  scriptureThemeId?: string | null;
  scriptureThemeTemplate?: string | null;
  /** Its look for a deck of slides (issue #682), the same way; left out by an older API. */
  slidesThemeId?: string | null;
  slidesThemeTemplate?: string | null;
  /** The layers it never shows (issue #287); left out by an older API. */
  hiddenLayers?: ScreenSwitchableLayer[];
  /** Effects shown (issue #281), or off on a screen that can't keep up; left out by an older API. */
  effects?: boolean;
  /** Its own remote's, keyboard's or clicker's keys move the set's slides for everyone (issue #195); left out by an older API. */
  remoteKeys?: boolean;
  /** Black covers it (issue #637); false for a stage display or the band's chart. Left out by an older API: yes. */
  blackOut?: boolean;
  /** Its latest report about itself (issue #286), with what it can run; for who manages it, and null before its first. */
  report?: (ScreenReport & { at: string; tier: ScreenTier }) | null;
  /** When a temporary pairing ends (issue #284); null: until it's disconnected. Left out by an older API. */
  expiresAt?: string | null;
  /** Borrowed for the set it shows (issue #480): until when, and by whom; then it shows what it showed before. Null: not borrowed. Left out by an older API. */
  borrowed?: { until: string; by: string } | null;
  /** The viewer may put a set on it and borrow it now (issue #623): an organisation's screen only for its allowed and approving teams, and for a team's date it was approved for. Left out by an older API. */
  canUse?: boolean;
  /** An organisation's screen (issue #623): the teams that use it without asking, and the team that answers the others' requests (null: the organisation's admins). */
  allowedTeams?: { id: string; name: string }[];
  approvingTeam?: { id: string; name: string } | null;
  /** An organisation's screen the viewer's teams aren't allowed on (issue #623): the teams they may ask as, and their teams' requests for it. */
  askAs?: { id: string; name: string }[];
  requests?: ScreenRequestOfMine[];
}

/** What a team asked for an organisation's screen (issue #623), as its members see it. */
export interface ScreenRequestOfMine {
  id: string;
  teamId: string;
  teamName: string;
  eventId: string;
  event: string;
  date: string;
  status: "REQUESTED" | "APPROVED" | "DECLINED";
  /** Why it was declined. */
  note: string | null;
}

/** A request for an organisation's screen waiting for the viewer's answer (issue #623). */
export interface ScreenRequestToAnswer {
  id: string;
  screenId: string;
  screen: string;
  teamId: string;
  team: string;
  eventId: string;
  event: string;
  date: string;
  requestedBy: string | null;
  requestedAt: string;
}

/** An event date's organisation's screen (issue #623): whether its team uses it without asking, and what it asked. */
export interface DateScreen {
  id: string;
  name: string;
  allowed: boolean;
  request: { id: string; status: "REQUESTED" | "APPROVED" | "DECLINED"; note: string | null } | null;
}

/** A screen theme's own file (issue #194): a background picture or video ("media"), or a font, at a signed address. */
export interface ScreenThemeAsset {
  id: string;
  kind: "media" | "font" | "shader";
  mimeType: string;
  filename: string;
  url: string;
}

/** A brand's file (issue #279): a logo in its slot, a background or a font, at its signed address. */
export interface BrandAsset {
  id: string;
  kind: BrandAssetKind;
  /** A background's or a font's name. */
  name: string | null;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  url: string;
}

/** A brand (issue #279): a team's or an organisation's logos, colours, fonts, backgrounds and links. */
export interface Brand extends BrandContent {
  id: string;
  name: string;
  owner: { kind: "team" | "organization"; id: string; name: string };
  /** The one picked first among its owner's. */
  isDefault: boolean;
  /** Its owner's admins change it. */
  canEdit: boolean;
  assets: BrandAsset[];
  updatedAt: string;
}

/** A location (issue #320): where an organisation's or a team's events take place. */
export interface EventLocation {
  id: string;
  name: string;
  address: string | null;
  timeZone: string;
  owner: { kind: "team" | "organization"; id: string; name: string };
  /** At someone's home (issue #563): its address only for those who see its events. */
  home?: boolean;
  /** Its rooms (issue #563), if it has any. */
  rooms?: LocationRoom[];
  /** Its owner's admins change it. */
  canEdit: boolean;
}

/** A space inside a venue that events book (issue #563). */
export interface LocationRoom {
  id: string;
  name: string;
  capacity: number | null;
  /** Held this long before and after an event, by default (bookings, issue #565). */
  setupMinutes: number;
  teardownMinutes: number;
  /** Its bookings wait for approval (issue #565): by its manager team's admins, else its owner's. */
  needsApproval?: boolean;
  managerTeamId?: string | null;
  managerTeam?: { id: string; name: string } | null;
}

/** A room an event takes. */
export interface EventRoom {
  id: string;
  name: string;
}

/** Something a team or an organisation owns that events book besides rooms (issue #564). */
export interface Resource {
  id: string;
  name: string;
  /** How many there are. */
  quantity: number;
  /** The venue it's kept at. */
  location: { id: string; name: string } | null;
  owner: { kind: "team" | "organization"; id: string; name: string };
  /** Its bookings wait for approval (issue #565): by its manager team's admins, else its owner's. */
  needsApproval?: boolean;
  managerTeam?: { id: string; name: string } | null;
  /** Its owner's admins change it. */
  canEdit: boolean;
}

/** One booking on a room's or a resource's calendar (issue #565). */
export interface Booking {
  kind: "room" | "resource";
  id: string;
  what: string;
  quantity: number;
  date: string;
  startsAt: string;
  endsAt: string;
  /** From the room's setup to its teardown. */
  heldFrom: string;
  heldUntil: string;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
}

/** A booking waiting for the user's approval (issue #565). */
export interface BookingRequest {
  id: string;
  kind: "room" | "resource";
  what: string;
  venue: string | null;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
  /** Its first date, and whether it repeats. */
  date: string;
  repeats: boolean;
  requestedBy: string | null;
  requestedAt: string;
}

/** How many of a resource an event takes. */
export interface EventResourceUse {
  resourceId: string;
  name: string;
  quantity: number;
}

/**
 * A booking clash (issue #565): on the event's `date`, a room or resource it
 * takes is already booked by another event (a 409 with code BOOKING_CLASH
 * lists them in `clashes`).
 */
export interface BookingClash {
  date: string;
  kind: "room" | "resource";
  id: string;
  what: string;
  eventId: string;
  eventKind: "team" | "organization";
  event: string;
  owner: string;
  heldOn: string;
  startsAt: string;
  endsAt: string;
}

/** Why a save was refused for its bookings (issue #565): the clashes, and how many of its coming dates are free (null: not said). */
export interface BookingRefusal {
  clashes: BookingClash[];
  freeDates: number | null;
}

/** The clashes a refused save names (issue #565); null for any other error. */
export function bookingClashes(error: unknown): BookingRefusal | null {
  if (!(error instanceof ApiError) || error.code !== "BOOKING_CLASH") return null;
  const { clashes, freeDates } = error.details ?? {};
  return { clashes: Array.isArray(clashes) ? (clashes as BookingClash[]) : [], freeDates: typeof freeDates === "number" ? freeDates : null };
}

/** A widget's default look (issue #273): the user's own, or a team's. */
export interface ScreenWidgetDefault {
  kind: ScreenWidgetKind;
  teamId: string | null;
  teamName: string | null;
  look: ScreenWidgetLook;
  /** Theirs, or a team's they're an admin of. */
  canEdit: boolean;
}

/** A saved screen theme (issue #194): the user's own or a team's. */
/** A template's part (issue #281): a built-in one by its id, or a saved one with its name. */
export type ScreenPartRefView = { builtIn: string } | { id: string; name: string };

/** A saved part (issue #281): a content theme, a background theme or effects. */
export interface ScreenPartSummary {
  id: string;
  kind: ScreenPartKind;
  name: string;
  document: ScreenContentTheme | ScreenBackgroundTheme | ScreenEffects;
  ownerUserId: string | null;
  ownerTeamId: string | null;
  teamName: string | null;
  canEdit: boolean;
  /** How many templates use it. */
  templates: number;
  /** A content theme's fonts, a background theme's pictures and videos. */
  assets: ScreenThemeAsset[];
  updatedAt: string;
}

export interface ScreenThemeSummary {
  id: string;
  name: string;
  /** What screens using it draw: its parts and layout composed (issue #281). */
  theme: ScreenTheme;
  /** Its tags, widget grid and masks. */
  template: ScreenTemplateLayout;
  /** The parts that changed since it was saved, which it set nothing of its own on (issue #428): saved again without its `look` for them, it takes them as they are now. Left out by an older API. */
  updates?: ScreenPartKind[];
  /** Its parts (issue #281); effects null: none. */
  parts: { content: ScreenPartRefView; background: ScreenPartRefView; effects: ScreenPartRefView | null };
  ownerUserId: string | null;
  ownerTeamId: string | null;
  teamName: string | null;
  /** Theirs, or a team's they're an admin of: they change and delete it. */
  canEdit: boolean;
  updatedAt: string;
  /** Its pictures, videos and fonts, which its document refers to by id. */
  assets: ScreenThemeAsset[];
}

/**
 * How the screens showing a set look (GET /screens/looks?setlistId=, issue
 * #358), for the operator's console to draw each as it is: its template, its
 * items' own, the layers it never shows; the files they refer to, and the
 * songs' credits, by song version.
 */
export interface SetScreenLooks {
  screens: {
    id: string;
    theme: ScreenTheme;
    /** Its template's name: a saved one's, or (name null) a built-in one's id. */
    template: { name: string | null; builtIn: string | null };
    /** Its effects shown, or off on a screen that can't keep up. */
    effects: boolean;
    itemThemes: Record<string, ScreenTheme>;
    hiddenLayers: ScreenSwitchableLayer[];
    /** Black covers it (issue #637); left out by an older API: yes. */
    blackOut?: boolean;
  }[];
  assets: ScreenThemeAsset[];
  credits: Record<string, { writers: string[]; copyright: string | null; ccli: string | null }>;
}

/** What a screen shows (GET /screens/current, with its own token): itself, and its set to keep - each song as the song view gives it - with the songs' credits. */
export interface ScreenCurrent {
  screen: ScreenSummary;
  /** Its look (issue #194), worked out: its theme, else its built-in one, else the default. */
  theme: ScreenTheme;
  /** Its theme's pictures, videos and fonts, and those of its items' own templates; left out by an older API. */
  assets?: ScreenThemeAsset[];
  /** Its set's items that have a template of their own (issue #310, a passage's), by item id: their look while they're presented. */
  itemThemes?: Record<string, ScreenTheme>;
  set: (SetlistOfflineCopy & { credits: Record<string, { writers: string[]; copyright: string | null; ccli: string | null }> }) | null;
}

/**
 * The roles a team's or an organisation's admins give their members, there
 * only (issue #270): those Admin made team-assignable, and who has which.
 */
export interface ScopedRolesView {
  /** The server's roles teams may give. */
  roles: { id: string; name: string; description: string; canOperateScreens: boolean; canCue: boolean; canRoute: boolean; canManageScreens: boolean; canManageRegistrations: boolean }[];
  /** The team's or organisation's own (issue #206). */
  own: OwnRole[];
  members: { userId: string; roleIds: string[] }[];
  /** An organisation's teams, and which of its own roles each has (a team's: none). */
  teams: { teamId: string; name: string; roleIds: string[] }[];
}

/** A team's or an organisation's own role (issue #206): what it allows, there only. */
export interface OwnRole {
  id: string;
  name: string;
  description: string;
  canSeparateStems: boolean;
  canKeepLosslessAudio: boolean;
  canUploadAudio: boolean;
  canOperateScreens: boolean;
  canCue: boolean;
  canRoute: boolean;
  canManageScreens: boolean;
  /** Manages the registrations of its events (issue #593). */
  canManageRegistrations: boolean;
  /** An organisation's: keeps files in its own bucket. */
  canStoreFiles: boolean;
  stemSeparationMonthlyLimit: number | null;
  storageLimitMb: number | null;
}

/** An event's registration (issue #593): its settings, for its managers. */
export interface RegistrationForm {
  id: string;
  teamEventId: string | null;
  organizationEventId: string | null;
  publicId: string;
  /** The public page's address, in the Oneverse app. */
  publicUrl: string;
  open: boolean;
  opensDaysBefore: number | null;
  closesHoursBefore: number;
  limit: number | null;
  placeKinds: PlaceKind[];
  currency: string | null;
  questions: RegistrationQuestion[];
  waitingList: boolean;
  intro: string | null;
}

/** GET /registration-forms: an event's registration (null when off), and whether the viewer manages it. */
export interface EventRegistration {
  form: RegistrationForm | null;
  canManage: boolean;
}

/** One date's registration: open or not, places taken and left, in all and by kind. */
export interface RegistrationDate {
  date: string;
  startsAt: string;
  endsAt: string;
  state: RegistrationState;
  /** When it opens, when it isn't open yet. */
  opensAt: string | null;
  taken: { total: number; byKind: Places };
  left: { total: number | null; byKind: Record<string, number | null> };
  waiting: number;
}

/** Someone's registration, as its managers see it. */
export interface RegistrationEntry {
  id: string;
  date: string;
  name: string;
  email: string;
  /** Registered while signed in. */
  member: boolean;
  places: Places;
  count: number;
  answers: RegistrationAnswers;
  status: RegistrationStatus;
  paid: boolean;
  /** In cents; null when nothing has a price. */
  price: number | null;
  createdAt: string;
}

/** GET /registration-forms/:id/dates/:date: a date's registrations, for its managers. */
export interface RegistrationList {
  form: RegistrationForm;
  date: RegistrationDate;
  registrations: RegistrationEntry[];
}

/** What the public registration page shows: the event, its form, its coming dates. */
export interface PublicRegistrationPage {
  publicId: string;
  title: string;
  /** The team's or organisation's name. */
  organizer: string;
  place: string | null;
  timeZone: string;
  intro: string | null;
  placeKinds: PlaceKind[];
  currency: string | null;
  questions: RegistrationQuestion[];
  waitingList: boolean;
  dates: Omit<RegistrationDate, "taken" | "waiting">[];
}

/** Someone's own registration, from the link in its email (or right after registering). */
export interface MyRegistration {
  /** The secret that opens it: kept by the page, never shown to others. */
  token?: string;
  date: string;
  name: string;
  email: string;
  places: Places;
  answers: RegistrationAnswers;
  status: RegistrationStatus;
  paid: boolean;
  price: number | null;
  /** Whether places and answers can still change (its date's registration is open). */
  canChange: boolean;
  page: Omit<PublicRegistrationPage, "dates"> & { date: PublicRegistrationPage["dates"][number] | null };
}

/** Admin > Roles (issue #160): what a role allows, and how many have it. */
export interface AdminRole {
  id: string;
  name: string;
  description: string;
  /** "REVIEWER" | "STEM_SEPARATION": can't be deleted. */
  builtIn: string | null;
  canReview: boolean;
  canSeparateStems: boolean;
  /** Lossless audio uploads keep their original, as FLAC (issue #182). */
  canKeepLosslessAudio: boolean;
  /** Uploads audio files (issue #183); recording in Songverse needs no role. */
  canUploadAudio: boolean;
  /** Controls what's presented on the screens of the sets they can open (issue #305). */
  canOperateScreens: boolean;
  /** Moves the screens of the sets they can open to the next or previous song or section (issue #322). */
  canCue: boolean;
  /** Changes what the screens of the sets they can open draw - their layers and overlays - without presenting (issue #322). */
  canRoute: boolean;
  /** Pairs, changes and disconnects the screens of their teams and organisations, without being their admin (issue #322). */
  canManageScreens: boolean;
  /** Manages the registrations of their teams' and organisations' events, without being their admin (issue #593). */
  canManageRegistrations: boolean;
  /** Connects an organisation's own bucket for its teams' files, as its admin (issue #206). */
  canUseOwnStorage: boolean;
  /** A team's or an organisation's admins give it to their own members, on their team or organisation only (issue #270). */
  teamAssignable: boolean;
  /** Null: Admin > Stem separation's. */
  stemSeparationMonthlyLimit: number | null;
  /** A storage tier (MB). */
  storageLimitMb: number | null;
  permissions: string[];
  userCount: number;
  teamCount: number;
}

/** Admin > Teams (issue #160). */
export interface AdminTeamSummary {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  avatarUrl: string | null;
  createdAt: string;
  memberCount: number;
  songCount: number;
  roles: { id: string; name: string }[];
  /** Its pool: what's on its songs, and its limit. */
  usedBytes: number;
  limitBytes: number;
}

/** Admin > Security (issue #113): each setting's value, and whether it comes from the database, its env var or the default. */
/** Admin > Collaboration (issue #27). */
export interface CollaborationSettingsSummary {
  source: "database" | "env" | "none";
  settings: { liveCoEditing: SecuritySetting<boolean> };
}

/** Admin > Error reporting (issue #469): each setting, and whether it comes from the database, its env var or the default; `on` once a DSN is set. */
export interface ErrorReportingSummary {
  source: "database" | "env" | "none";
  on: boolean;
  settings: { dsn: SecuritySetting<string | null>; browsers: SecuritySetting<boolean>; environment: SecuritySetting<string> };
}

/** A Song provider plugin's server (issue #157), as Admin > Plugins shows it: its key is never sent back. */
export interface SongProviderSourceSummary {
  id: string;
  name: string;
  apiUrl: string;
  hasApiKey: boolean;
  allowPrivate: boolean;
  hooks: SongProviderHook[];
  provides: SongProviderHook[];
  enabled: boolean;
  lastError: string | null;
  checkedAt: string | null;
}

/** A plugin in Admin > Plugins (issue #157): for 1.0, the built-in ones. */
export interface PluginSummary {
  id: string;
  version: string;
  label: string;
  description: string;
  provides: string[];
  docsPath: string;
  builtIn: true;
  enabled: boolean;
  source: "database" | "env" | "default";
  sources?: SongProviderSourceSummary[];
}

export interface PluginsSummary {
  plugins: PluginSummary[];
  /** Whether SETTINGS_ENCRYPTION_KEY is set: without it, servers' keys can't be saved. */
  encryptionKey: boolean;
}

/** Admin > Backups (issue #119): where the server's backups go, when, and the last runs. */
export interface BackupSummary {
  destination: {
    kind: "s3" | "dir" | "none";
    source: "database" | "env" | "none";
    endpoint: string | null;
    region: string | null;
    bucket: string | null;
    prefix: string;
    accessKeyIdMasked: string | null;
    /** BACKUP_DIR, a folder on the Worker (env only). */
    dir: string | null;
  };
  /** What's saved in the database, to fill the form; the secret only as whether there is one. */
  saved: { endpoint: string | null; region: string | null; bucket: string | null; prefix: string | null; accessKeyIdMasked: string | null; hasDatabaseSecret: boolean };
  hasDatabaseConfig: boolean;
  settings: {
    enabled: SecuritySetting<boolean>;
    hourUtc: SecuritySetting<number>;
    keepDaily: SecuritySetting<number>;
    keepWeekly: SecuritySetting<number>;
    keepMonthly: SecuritySetting<number>;
    fileRetentionDays: SecuritySetting<number>;
  };
  runs: BackupRun[];
}

export interface BackupRun {
  id: string;
  trigger: "schedule" | "manual";
  status: "running" | "ok" | "failed";
  startedAt: string;
  finishedAt: string | null;
  databaseKey: string | null;
  databaseBytes: number | null;
  filesCopied: number;
  filesBytes: number;
  filesKept: number;
  filesMissing: number;
  filesRemoved: number;
  dumpsRemoved: number;
  error: string | null;
}

export interface SecuritySettingsSummary {
  source: "database" | "env" | "none";
  settings: {
    rateLimitEnabled: SecuritySetting<boolean>;
    rateLimitPerMinute: SecuritySetting<number>;
    rateLimitAnonymousPerMinute: SecuritySetting<number>;
    rateLimitHeavyPerMinute: SecuritySetting<number>;
    rateLimitQuizJoinsPerMinute: SecuritySetting<number>;
    trustedProxies: SecuritySetting<number>;
    apiDocsPublic: SecuritySetting<boolean>;
    contentSecurityPolicy: SecuritySetting<"ENFORCE" | "REPORT_ONLY" | "OFF">;
    signupInviteOnly: SecuritySetting<boolean>;
    signupOrganizationRequests: SecuritySetting<boolean>;
  };
}
/** Admin > Agents (issue #751): AI agents through the MCP endpoint. */
export interface AgentSettingsSummary {
  source: "database" | "env" | "none";
  settings: { enabled: SecuritySetting<boolean>; allowedClientHosts: SecuritySetting<string[]>; dynamicRegistration: SecuritySetting<boolean> };
}

/** An outside app - an AI agent - someone let act for them (issue #751), on the account page. */
export interface ConnectedApp {
  clientId: string;
  name: string;
  /** Where it comes from: its metadata document's host (claude.ai), else its own address's. */
  host: string | null;
  /** Its host is proven (a metadata document at that address), not only said by the app. */
  verified: boolean;
  scopes: string[];
  connectedAt: string;
  lastUsedAt: string | null;
}

export interface SecuritySetting<T> {
  value: T;
  source: "database" | "env" | "default";
  /** Its environment variable. */
  env: string;
}

export interface AdminStorageStats {
  driver: "s3" | "local";
  source: StorageConfigSource;
  attachmentCount: number;
  totalBytes: number;
  byType: Record<string, number>;
}

/** Stored files nothing uses (Admin > Storage, issue #794): being looked for, found and waiting for the admin, being deleted, deleted - or what stopped. */
export interface UnusedFilesReport {
  id: string;
  state: "looking" | "ready" | "deleting" | "deleted" | "failed" | "stopped";
  askedAt: string;
  changedAt: string;
  /** Made about the storage used before another was chosen: it can only be made again. */
  otherStorage: boolean;
  /** Every file of Oneverse's there. */
  checkedFiles: number;
  checkedBytes: number;
  /** Those nothing uses. */
  files: number;
  bytes: number;
  oldest: string | null;
  newest: string | null;
  largest: { key: string; bytes: number; storedAt: string }[];
  deletedFiles: number;
  deletedBytes: number;
}

export interface StorageConfigSummary {
  source: StorageConfigSource;
  driver: "s3" | "local";
  hasDatabaseConfig: boolean;
  accountId: string | null;
  accessKeyIdMasked: string | null;
  bucket: string | null;
  endpoint: string | null;
}

export type SaveStorageConfigInput = z.input<typeof SaveStorageConfigSchema>;

export type AuthConfigSource = "database" | "env" | "none";

export interface AuthConfigSummary {
  emailSource: AuthConfigSource;
  emailFrom: string;
  emailProvider: "resend" | "smtp";
  emailConfigured: boolean;
  hasDatabaseResendKey: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpSecure: boolean | null;
  smtpUser: string | null;
  hasDatabaseSmtpPassword: boolean;
  googleSource: AuthConfigSource;
  googleClientId: string | null;
  hasDatabaseGoogleSecret: boolean;
}

export type SaveAuthConfigInput = z.input<typeof SaveAuthConfigSchema>;

export interface AuthPublicConfig {
  hasGoogleAuth: boolean;
  /** Only invited people can create an account (issue #198). */
  signupInviteOnly: boolean;
  /** Anyone else may sign up by asking for an organisation, approved by a global admin (issue #533). */
  signupOrganizationRequests?: boolean;
  /** Addresses are suggested as they're typed (issue #533). */
  addressSuggestions?: boolean;
}

/** An invitation to create an account (issue #198), as Admin > Users lists it. */
export interface SignupInvitationSummary {
  id: string;
  email: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  invitedBy: { id: string; displayName: string } | null;
  /** The web app's page for it, to copy and send by other means. */
  link: string;
}

/** What an invitation's page shows before signing up. */
export interface SignupInvitationPreview {
  email: string;
  status: "pending" | "expired" | "accepted";
}

export type TeamRole = "MEMBER" | "ADMIN";

export interface TeamSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  currentUserRole: TeamRole;
  /** Its colour (issue #161); null: one derived from its name (entityColor). */
  color: string | null;
  /** Its picture, if it has one. */
  avatarUrl: string | null;
  /** The organisation it's part of (issue #241), if any; `bible`: it turned the Bible on for its teams (issue #310). */
  organization?: { id: string; name: string; color: string | null; bible?: boolean } | null;
  /** A Bible in its members' sidebar (issue #310), turned on by its admins. */
  bible?: boolean;
  /** Songs played often (issue #335): the weeks a song's plays are counted over, and from how many it's flagged (null: never). */
  repeatWeeks?: number;
  repeatLimit?: number | null;
  /** How long recordings for its sets are kept (issue #728), in days after the set's last date. */
  setRecordingDays?: number;
  /** A Songverse team (songs, songbooks, sets), or a group that only plans (issue #241). */
  usesSongverse?: boolean;
  /** Shown in Plan (issue #622): its calendar, dates and page; left out by an older API, it is. */
  usesPlan?: boolean;
  /** The group it's under, in its organisation. */
  parentId?: string | null;
  /** How many people are in it: in the list of one's teams (`listTeams`) only. */
  memberCount?: number;
  /** How many songs it owns, not those in the bin: in the list of one's teams (`listTeams`) only. */
  songCount?: number;
}

/**
 * One team (`getTeam`), seen by a member or by an admin of its organisation
 * who runs it without being in it (issue #619): then `currentUserRole` is null.
 */
export interface TeamDetail extends Omit<TeamSummary, "currentUserRole"> {
  currentUserRole: TeamRole | null;
  /** They run it: one of its admins, or of its organisation's. */
  canManage: boolean;
  /** Its own admins; none: its organisation's admins run it. */
  adminCount: number;
}

/** A group's own position (issue #241): "Greeter", "Coffee". */
export interface TeamPosition {
  id: string;
  name: string;
}

/** An organisation (issue #241) one is in. */
export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  color: string | null;
  currentUserRole: TeamRole;
  memberCount: number;
  teamCount: number;
  /** A Bible in its teams' members' sidebar (issue #310), turned on by its admins. */
  bible?: boolean;
}

/** GET /organizations: the instance's mode, whether one may create one, and one's own. */
export interface MyOrganizations {
  mode: OrganizationMode;
  canCreate: boolean;
  /** Ask for one instead (issue #364): a global admin reviews it. */
  canRequest?: boolean;
  organizations: OrganizationSummary[];
  /** What one asked for and isn't made yet: waiting, or declined lately. */
  requests?: OrganizationRequestView[];
}

/** An organisation asked for (issue #364). */
export interface OrganizationRequestView {
  id: string;
  name: string;
  description: string | null;
  kind: OrganizationKind;
  city: string;
  /** Its address and the person responsible (issue #533); older requests have none. */
  street: string | null;
  postalCode: string | null;
  country: string | null;
  responsibleFirstName: string | null;
  responsibleLastName: string | null;
  /** Sent with the account, at sign-up: its approval lets them in (issue #533). */
  atSignup: boolean;
  /** A phone number, E.164 ("+33612345678"). */
  phone: string | null;
  /** Whether the address lookup found the address when it was sent, and as what ("8 Quai des Chartrons 33000 Bordeaux · BAN"); null: not looked up. */
  addressFound: boolean | null;
  addressFoundAs: string | null;
  contactName: string;
  contactEmail: string;
  website: string | null;
  peopleCount: OrganizationSize | null;
  duplicateNote: string | null;
  /** The organisations and waiting requests it looks like. */
  looksLike: OrganizationLookalike[];
  status: "PENDING" | "APPROVED" | "DECLINED";
  declineReason: string | null;
  reviewedAt: string | null;
  organizationId: string | null;
  createdAt: string;
}

export interface OrganizationLookalike {
  source: "organization" | "request";
  id: string;
  name: string;
  city: string | null;
  /** "same": nearly the same name at the same address, refused (issue #533); "close": sent only with a note. */
  match?: "same" | "close";
}

/** An address the lookup suggests as it's typed (issue #533): France's national base, or OpenStreetMap through Photon. */
export interface AddressSuggestion {
  label: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  source: "ban" | "photon";
}

/** GET /organizations/requests/mine (issue #533): one's own requests, and whether one waits for one to be approved. */
export interface MyOrganizationRequests {
  awaitingApproval: boolean;
  requests: OrganizationRequestView[];
}

/** Admin > Organisations: the requests waiting, and the last ones reviewed. */
export interface AdminOrganizationRequests {
  pending: AdminOrganizationRequest[];
  reviewed: AdminOrganizationRequest[];
}

export interface AdminOrganizationRequest extends OrganizationRequestView {
  requestedBy: { id: string; displayName: string; email: string; emailVerified?: boolean };
  reviewedBy: { id: string; displayName: string } | null;
}

/** An organisation's admins' setup checklist (issue #364): what's done. */
export interface OrganizationSetup {
  dismissed: boolean;
  invited: boolean;
  teams: boolean;
  roles: boolean;
  storage: boolean;
  sonic: boolean;
  /** Whether this server lets organisations use their own bucket, and their own Sonic server. */
  storageAllowed: boolean;
  sonicAllowed: boolean;
}

/** A team of an organisation, as its members see it. */
export interface OrganizationTeam {
  id: string;
  name: string;
  color: string | null;
  avatarUrl: string | null;
  memberCount: number;
  /** Whether one is in it. */
  mine: boolean;
  usesSongverse: boolean;
  /** Shown in Plan (issue #622). */
  usesPlan?: boolean;
  /** The group it's under, if any. */
  parentId: string | null;
  /** Its members' offers wait for an admin to confirm them (issue #559). */
  confirmOffers?: boolean;
  /** How the organisation's members join it (issue #664); a HIDDEN one is listed only to its members and the organisation's admins. */
  joining?: TeamJoining;
  /** One's own ask to join it, if any (issue #664): waiting, or declined (with why). */
  myRequest?: { status: "PENDING" | "DECLINED"; declineReason: string | null } | null;
  /** Asks waiting for its admins: for those who run it only. */
  pendingRequests?: number;
  /** Its own positions, parts an event can ask it for. */
  positions: TeamPosition[];
}

/** Someone asking to join a team (issue #664), as its admins see them. */
/** An organisation's songbooks as its page shows them (issue #665). */
export interface OrganizationSongbookAccess {
  /** The viewer is one of its admins: they say who reads each, and answer the asks. */
  manages: boolean;
  songbooks: {
    id: string;
    name: string;
    readers: SongbookReaders;
    /** The teams of it the viewer runs: what each has of it, and its ask. */
    teams: {
      teamId: string;
      teamName: string;
      usesSongverse: boolean;
      has: "edit" | "read" | null;
      request: { canEdit: boolean; status: "PENDING" | "DECLINED"; declineReason: string | null } | null;
    }[];
    /** The asks waiting, for its admins. */
    requests: {
      id: string;
      canEdit: boolean;
      message: string | null;
      status: "PENDING";
      declineReason: null;
      createdAt: string;
      team: { id: string; name: string };
      askedBy: { id: string; displayName: string } | null;
    }[];
  }[];
}

/** Someone added to a team, waiting to accept (issue #766): for whoever runs the team. */
export interface TeamMemberInvitationView {
  id: string;
  user: { id: string; displayName: string; avatarUrl: string | null };
  role: TeamRole;
  createdAt: string;
}

/** A team one was added to, waiting for one's answer (issue #766). */
export interface MyTeamInvitation {
  id: string;
  team: { id: string; name: string; color: string | null; avatarUrl: string | null; organization: { id: string; name: string } | null };
  role: TeamRole;
  invitedBy: { id: string; displayName: string } | null;
  createdAt: string;
}

/** Someone a team's admins may add (issue #766): name and picture only. */
export interface PersonToAdd {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface TeamJoinRequestView {
  id: string;
  user: { id: string; displayName: string; avatarUrl: string | null };
  message: string | null;
  createdAt: string;
}

export interface OrganizationDetail extends OrganizationSummary {
  teams: OrganizationTeam[];
  kind?: string | null;
  city?: string | null;
  /** Its admins and this server's only (issue #661). */
  contactName?: string | null;
  contactEmail?: string | null;
  website?: string | null;
  /** Songs a set of its teams may ask for (issue #621): null no limit, 0 none. */
  songRequestsPerSet?: number | null;
  /** Its admins' checklist; null for its members. */
  setup?: OrganizationSetup | null;
}

/** Other people are shown by name and picture, never their address (issue #661). */
export interface OrganizationMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: TeamRole;
  joinedAt: string;
}

/** Admin > Organisations (issue #241): the mode and who may create one, where each comes from, and every organisation. */
export interface AdminOrganizations {
  source: "database" | "env" | "none";
  settings: {
    mode: SecuritySetting<OrganizationMode>;
    anyoneCreates: SecuritySetting<boolean>;
    /** Organisations may keep their teams' files in their own bucket (issue #206). */
    ownStorage: SecuritySetting<boolean>;
    /** With anyone allowed, each is asked for and reviewed first (issue #364). */
    reviewRequests: SecuritySetting<boolean>;
    /** Addresses suggested as they're typed, and looked up when a request is sent (issue #533). */
    addressLookup?: SecuritySetting<boolean>;
    /** The Photon server asked for addresses outside France. */
    photonUrl?: SecuritySetting<string>;
    /** French addresses from the Base Adresse Nationale (IGN's Géoplateforme). */
    addressLookupFrance?: SecuritySetting<boolean>;
  };
  /** Planiverse's address (PLANIVERSE_URL, set where it's deployed), or null: not deployed. */
  planiverseUrl: string | null;
  organizations: AdminOrganization[];
}

export interface AdminOrganization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  memberCount: number;
  teamCount: number;
  admins: { id: string; displayName: string; email: string }[];
}

/** Other people are shown by name and picture, never their address (issue #661). */
export interface TeamMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: TeamRole;
  joinedAt: string;
  instruments: string[];
  techRoles: TechRoleValue[];
  /** The group's own positions they cover (TeamPosition ids, issue #241). */
  positionIds?: string[];
}

/** A team's event (issue #235). */
export interface TeamEvent {
  id: string;
  teamId: string;
  title: string;
  /** Its first date, YYYY-MM-DD. */
  date: string;
  startTime: string;
  durationMinutes: number;
  /** Its call time (issue #240): minutes before the start to be there. */
  callMinutes: number | null;
  timeZone: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  /** The rooms of its location it takes (issue #563). */
  rooms?: EventRoom[];
  /** The resources it takes, and how many (issue #564). */
  resources?: EventResourceUse[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval?: string[];
  note: string | null;
  repeat: EventRepeat | null;
  /** The parts it needs (issue #235, phase 7). */
  parts: EventPart[];
  /** A rehearsal tied to another event: its dates are that event's, days before. */
  rehearsalFor: { eventId: string; daysBefore: number } | null;
  /** A group's part of an organisation's event (issue #241): its timing is set there. */
  organizationEventId?: string | null;
  planned?: { organizationEventId: string; organizationId: string; organizationName: string; hostName: string | null } | null;
  /** The team's event type it was made from (issue #523); null: none. */
  typeId?: string | null;
  /** Whether its dates get a set (issue #523). */
  withSet?: boolean;
  /** Whether its leaders that date edit the date's set (issues #578, #605); its admins always do. */
  editsSet?: boolean;
  /** Asked to become its organisation's (issue #549), waiting for its admins; null: not asked. */
  transferRequestedAt?: string | null;
  /** How many lead the team that date (issue #605); left out by older servers. */
  leaders?: number;
  leadSupervised?: boolean;
  /** Joining waits to be confirmed (issue #788). */
  joinSupervised?: boolean;
  peopleMin?: number | null;
  peopleMax?: number | null;
  required?: boolean;
  takesGuests?: boolean;
}

/**
 * A team on one date (issue #605): its numbers that day - the date's own
 * where it changed them (`own`), else the event's - how many people it has
 * (on its line-up or joined), whether it takes more, and how many it's short.
 */
export interface EventTeamOnDateSummary extends EventTeam {
  own: { leaders: number | null; peopleMin: number | null; peopleMax: number | null } | null;
  on: number;
  full: boolean;
  short: number;
}

/** A group's event asking to become its organisation's (issue #549). */
export interface OrganizationEventTransfer {
  teamEventId: string;
  teamId: string;
  teamName: string;
  color: string | null;
  avatarUrl: string | null;
  title: string;
  date: string;
  startTime: string;
  timeZone: string;
  repeat: EventRepeat | null;
  requestedBy: string | null;
  requestedAt: string;
}

/** A kind of event a team holds (issue #523): what a new event of it starts with. */
export interface TeamEventType {
  id: string;
  /** A team's own type; null for an organisation's (issue #528). */
  teamId: string | null;
  /** An organisation's type, offered to all its groups (issue #528): only its admins change it. */
  organizationId: string | null;
  organizationName?: string | null;
  name: string;
  startTime: string | null;
  durationMinutes: number | null;
  callMinutes: number | null;
  parts: EventPart[];
  /** The teams it needs (issue #605), with their leaders and people; left out by older servers. */
  teams?: EventTypeTeam[];
  withSet: boolean;
  /** An organisation's type (issue #578): the groups that edit its events' sets; empty: every group that uses Songverse. */
  editingTeamIds?: string[];
  /** Where its events usually are (issue #559). */
  locationId?: string | null;
  /** Its usual rooms (issue #563), its location's. */
  roomIds?: string[];
  /** Its usual resources (issue #564). */
  resources?: EventResourceUse[];
  /** How many of the team's events were made from it. */
  eventCount: number;
}

/** What an organisation's event needs from one of its groups (issues #241, #605): its leaders and people too. */
export interface OrganizationEventNeed extends Partial<EventTeam> {
  teamId: string;
  teamName: string;
  color: string | null;
  avatarUrl: string | null;
  /** The group's part: one of its events. */
  teamEventId: string;
  parts: EventPart[];
  /** When the group is to be there (issue #240): minutes before the start. */
  callMinutes: number | null;
  /** Whether the group edits each date's set (issues #578, #605): its admins and its leaders that date. Every group views it. */
  editsSet: boolean;
}

/** An organisation's event (issue #241): its host, its timing, the groups it needs. */
export interface OrganizationEvent {
  id: string;
  organizationId: string;
  title: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  timeZone: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  /** The rooms of its location it takes (issue #563). */
  rooms?: EventRoom[];
  /** The resources it takes, and how many (issue #564). */
  resources?: EventResourceUse[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval?: string[];
  note: string | null;
  repeat: EventRepeat | null;
  host: { id: string; displayName: string } | null;
  /** Whether each date has a set (issue #578): one for all its groups. */
  withSet: boolean;
  needs: OrganizationEventNeed[];
  /** The viewer is one of its admins, or its host. */
  canManage: boolean;
}

/** A date's series (issue #612), as calendars show it: which, its look, and the date's own part of it ("Week 2: Peace"). */
export interface SeriesTag {
  id: string;
  name: string;
  /** A key of ENTITY_COLORS, or none. */
  color: string | null;
  avatarUrl: string | null;
  part: string | null;
}

/** A series (issue #612): a theme some events share, an organisation's or a team's. */
export interface EventSeriesSummary {
  id: string;
  organizationId: string | null;
  teamId: string | null;
  /** The organisation's or the team's name. */
  ownerName: string;
  name: string;
  description: string | null;
  color: string | null;
  avatarUrl: string | null;
  /** Its first and last events (YYYY-MM-DD); null with none. */
  firstDate: string | null;
  lastDate: string | null;
  /** How many events it has: an organisation's event once. */
  dateCount: number;
  /** Its last event is past. */
  over: boolean;
  /** The viewer is one of its owner's admins. */
  canManage: boolean;
}

/** A new series someone asked for (issue #612), for the admins to make or decline. */
export interface EventSeriesRequestSummary {
  id: string;
  name: string;
  description: string | null;
  eventId: string;
  date: string;
  eventTitle: string;
  requestedBy: string;
  createdAt: string;
}

/** An organisation's or a team's series (a team's: its own and its organisation's), and for its admins the ones asked for. */
export interface EventSeriesList {
  canManage: boolean;
  series: EventSeriesSummary[];
  requests: EventSeriesRequestSummary[];
}

/** One of a series' events, as its page lists it. */
export interface EventSeriesDate {
  /** Its date's page, where the viewer can open it; null for one they only see as the series' admin. */
  eventId: string | null;
  date: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  title: string;
  part: string | null;
  cancelled: boolean;
  /** The organisation's or the team's name. */
  heldBy: string | null;
}

export interface EventSeriesPage extends EventSeriesSummary {
  dates: EventSeriesDate[];
}

/** A date the series' admins may put in it. */
export interface EventSeriesCandidate {
  eventId: string;
  date: string;
  startsAt: string;
  timeZone: string;
  title: string;
  heldBy: string;
  series: SeriesTag | null;
}

/** A date's series and what the viewer may do with it (issue #612). */
export interface EventDateSeries {
  series: SeriesTag | null;
  /** Put the date in a series, or take it out: the event's admins and its set leaders. */
  canSet: boolean;
  canAsk: boolean;
  /** Whose admins a request goes to. */
  askedOf: "organization" | "team";
  /** The series it may be in, for those who may set it. */
  options: { id: string; name: string; color: string | null; avatarUrl: string | null; ownerName: string; organizationId: string | null; teamId: string | null }[];
  /** The viewer's own requests for this date, waiting. */
  asked: { id: string; name: string }[];
}

/** A date of an organisation's event, with each group's part. */
export interface OrganizationEventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  date: string;
  startsAt: string;
  endsAt: string;
  title: string;
  place: string | null;
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  timeZone: string;
  host: { id: string; displayName: string } | null;
  canManage: boolean;
  /** Cancelled for every group. */
  cancelled: boolean;
  groups: {
    teamId: string;
    teamName: string;
    color: string | null;
    avatarUrl: string | null;
    teamEventId: string;
    /** The viewer is in it. */
    mine: boolean;
    cancelled: boolean;
    /** When the group is to be there (issue #240). */
    callAt: string | null;
    setlistId: string | null;
    songCount: number;
    /** Whether it edits this date's set (issue #578); `dateEditsSet` is this date's exception (null: as usual). */
    editsSet: boolean;
    dateEditsSet: boolean | null;
    parts: EventPart[];
    /** For its admins and the event's host. */
    coverage: PartCoverage[] | null;
    lineup: { displayName: string; partKey: string; status: AssignmentStatus }[];
  }[];
}

/** A date of a team's event, with its set. */
export interface TeamEventDateSummary extends EventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  /** A group's part of an organisation's event (issue #241). Left out by older servers. */
  organizationEventId?: string | null;
  /** The date's own title, or the event's. */
  title: string;
  ownTitle: string | null;
  eventTitle: string;
  /** What the date asks for besides its event's parts (issue #549), included in `parts`. */
  asks?: EventPart[];
  place: string | null;
  /** The venue's rooms it takes (issue #563), by name. */
  rooms?: string[];
  /** Where it takes place (issue #320): one of its owner's locations. */
  locationId: string | null;
  timeZone: string;
  /** When to be there (issue #240), ISO 8601; null without a call time. */
  callAt: string | null;
  repeats: boolean;
  /** Whether its event's dates get a set (issue #523). */
  withSet?: boolean;
  setlistId: string | null;
  songCount: number;
  /** When an admin said its set is ready. */
  setReadyAt: string | null;
  /** The viewer's answer (issue #235). */
  myAnswer: MyEventAnswer;
  /** For the team's admins: how its members answered (NONE: no answer yet). */
  counts: Record<AvailabilityAnswer | "NONE", number> | null;
  /** For the team's admins: how its parts are covered by the answers. */
  coverage: PartCoverage[] | null;
  parts: EventPart[];
  /** The parts the viewer may say they'd like to play (issue #520): wishOptions(). */
  wishOptions?: EventPart[];
  /** The required parts (issue #528) its line-up doesn't fill yet, by key. */
  missing?: string[];
  /** The open places (issue #528) the viewer may take, by part key. */
  volunteerOptions?: string[];
  /** Who's on which part (issue #235, phase 7). */
  lineup: LineupPlace[];
  /** Who asked to join and waits (issue #788), when the viewer may confirm them; left out by older servers. */
  asking?: EventJoinRequest[];
  /** The team that date (issue #605): its leaders and people; left out by older servers and for a rehearsal. */
  team?: EventTeamOnDateSummary | null;
  /** A rehearsal's date: the event's date it's for. */
  rehearsalFor: RehearsalFor | null;
}

/** An open place someone may take (issue #528): a part open to one of their teams, with places left. */
export interface OpenPlace {
  teamId: string;
  teamName: string;
  teamColor: string | null;
  eventId: string;
  title: string;
  date: string;
  startsAt: string;
  timeZone: string;
  partKey: string;
  part: EventPart;
  placesLeft: number;
  /** Another team's event: taking it makes one a guest of the date. */
  guest: boolean;
}

/** Someone's answer for a date: their own, or Not available on a day they're away (`away`); null when not answered. */
export interface MyEventAnswer {
  answer: AvailabilityAnswer | null;
  away: boolean;
  note: string | null;
  /** Given by one of the team's admins for them. */
  byAdmin: boolean;
  /** The parts they'd like to play (issue #520), by partKey(); left out by older servers. */
  wishes?: string[];
  /** Asked to join (issue #788): Available, but not on it until a team admin or one of the date's leaders confirms. */
  waiting?: boolean;
}

/** Someone who asked to join a date (issue #788), as those who confirm it see them. */
export interface EventJoinRequest {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  /** The parts they offered to take or would like to play, by partKey(). */
  parts: string[];
  /** They asked to lead: only an admin confirms. */
  leading: boolean;
}

/** A member's answer for a date, as the team's admins see it. */
export interface MemberEventAnswer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  instruments: string[];
  techRoles: string[];
  /** The group's own positions they cover (issue #241). */
  positionIds?: string[];
  role: TeamRole;
  answer: AvailabilityAnswer | null;
  away: boolean;
  note: string | null;
  /** The admin who answered for them. */
  answeredBy: string | null;
  /** The parts they'd like to play (issue #520), by partKey(). */
  wishes?: string[];
  /** Asked to join (issue #788), waiting to be confirmed. */
  waiting?: boolean;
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

/** A date of one of someone's teams, on their own calendar. */
/** Someone on a part for a date (issue #235, phase 7). Notes and clashes are shown to the team's admins and the person. */
export interface LineupPlace {
  id: string;
  /** Null for a guest without an account. */
  userId: string | null;
  displayName: string;
  partKey: string;
  status: AssignmentStatus;
  /** A guest: one of an admin's People ("account"), or someone without an account ("external"). */
  guest: "account" | "external" | null;
  /** A speaker without an account's email (issue #523): for the team's admins only, else null. */
  guestEmail?: string | null;
  mine: boolean;
  /** A place they took themselves (issue #528): they may give it up. */
  volunteered?: boolean;
  note: string | null;
  conflicts: ("AWAY" | "UNAVAILABLE" | "ELSEWHERE")[];
  /** A replacement looked for (a swap), and whether the viewer could take the place. */
  swap: { requestedAt: string; note: string | null } | null;
  canTake: boolean;
}

export interface MyEventDate extends EventDate {
  eventId: string;
  /** Its series (issue #612). Left out by older servers. */
  series?: SeriesTag | null;
  /** A group's part of an organisation's event (issue #241): the organisation's event, the same for each group's; null otherwise. Left out by older servers. */
  organizationEventId?: string | null;
  title: string;
  place: string | null;
  /** The venue's rooms it takes (issue #563), by name. */
  rooms?: string[];
  timeZone: string;
  /** When to be there (issue #240), ISO 8601; null without a call time. */
  callAt: string | null;
  repeats: boolean;
  teamId: string;
  teamName: string;
  teamColor: string | null;
  teamAvatarUrl: string | null;
  isAdmin: boolean;
  setlistId: string | null;
  songCount: number;
  myAnswer: MyEventAnswer;
  parts: EventPart[];
  /** The parts they may say they'd like to play (issue #520): wishOptions(). */
  wishOptions?: EventPart[];
  /** The required parts (issue #528) its line-up doesn't fill yet, by key. */
  missing?: string[];
  /** The open places (issue #528) the viewer may take, by part key. */
  volunteerOptions?: string[];
  lineup: LineupPlace[];
  /** Who asked to join and waits (issue #788), when the viewer may confirm them; left out by older servers. */
  asking?: EventJoinRequest[];
  /** The team that date (issue #605): its leaders and people; left out by older servers and for a rehearsal. */
  team?: EventTeamOnDateSummary | null;
  /** On another team's line-up, as a guest. */
  guest: boolean;
  rehearsalFor: RehearsalFor | null;
}

/** One date's page (issue #575): as on one's calendar, with the event's note and its rehearsals for that date. */
export interface MyEventDateDetail extends MyEventDate {
  locationId: string | null;
  note: string | null;
  rehearsals: { eventId: string; date: string; startsAt: string; endsAt: string; title: string }[];
  /**
   * The event it comes from (issue #599): the team's, or for a group's part
   * of an organisation's event the organisation's (`organization` set, `id`
   * the organisation's event). How it repeats, from its first date, and
   * whether the viewer may change it. Null for a rehearsal.
   */
  event: {
    id: string;
    firstDate: string;
    startTime: string;
    repeat: { everyWeeks: number; until: string | null } | null;
    organization: { id: string; name: string } | null;
    canEdit: boolean;
  } | null;
}

/** What a rehearsal's date is for (issue #235, phase 7): its event, that date, and its title. */
export interface RehearsalFor {
  eventId: string;
  date: string;
  title: string;
}

/** A team admin asking for answers for some dates, by a deadline (issue #235). */
export interface TeamAnswerRequest {
  id: string;
  from: string;
  to: string;
  deadline: string;
  timeZone: string;
  createdBy: string | null;
  createdAt: string;
  remindedAt: string | null;
}

/** Days someone is away, across all their teams. */
export interface AwayDays {
  id: string;
  from: string;
  to: string;
  note: string | null;
}

/** A notification (issue #236): its kind and details, put into words by `notificationText`. */
/** A section that repeats an earlier one (issue #231): how, to link it as a pass of that one. */
export interface SongRepeat {
  sectionId: string;
  ofSectionId: string;
  kind: "same" | "transposed" | "chords" | "lines";
  /** Semitones it's moved. */
  steps: number;
  /** Chords of its own. */
  chords: number;
  /** Lines of the earlier section it leaves out. */
  hiddenLines: number;
}

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  data: NotificationData;
  /** Where it leads in the web app. */
  url: string | null;
  read: boolean;
  createdAt: string;
}

export interface NotificationPage {
  items: AppNotification[];
  /** Older ones to load. */
  more: boolean;
  unread: number;
}

/** How each kind of notification reaches someone, and whether this server emails at all (Admin > Notifications). */
export interface MyNotificationPreferences {
  kinds: NotificationPreferences;
  quiet: QuietHours | null;
  emailAvailable: boolean;
  /** The server's VAPID public key, to turn a device on; null: push isn't set up. */
  pushKey: string | null;
  /** Admin of a team or an organisation (issue #540): "Teams you run" is shown. Left out by an older API. */
  runsTeams?: boolean;
  /** A server admin: asks for an organisation reach them. */
  serverAdmin?: boolean;
}

/** A device someone turned notifications on for (issue #236). */
export interface PushDevice {
  id: string;
  endpoint: string;
  label: string | null;
  createdAt: string;
  lastPushedAt: string | null;
  /** Why the last push to it failed, if it did (issue #237): cleared by one that works. */
  lastError: string | null;
  lastErrorAt: string | null;
}

/** An announcement (issue #536): a draft, or sent (and to how many people). */
export interface Announcement {
  id: string;
  texts: AnnouncementTexts;
  audience: AnnouncementAudience;
  organizationId: string | null;
  organizationName: string | null;
  /** The team whose admins wrote it, for its members. */
  teamId: string | null;
  teamName: string | null;
  /** TEAMS: which teams' members (a team since deleted has no name), and the groups under them too. */
  teams: { id: string; name: string | null }[];
  withSubgroups: boolean;
  /** The release it was drafted for, when a release drafted it. */
  release: string | null;
  createdBy: { id: string; displayName: string } | null;
  sentAt: string | null;
  /** Sent: how many it went to; a draft: how many it would go to now. */
  recipients: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationServerSettingsSummary {
  source: "database" | "env" | "none";
  settings: { emailEnabled: SecuritySetting<boolean> };
  push: {
    source: "database" | "env" | "none";
    ready: boolean;
    publicKey: string | null;
    hasDatabasePrivateKey: boolean;
    /** Set up, but not usable by the API (a saved key it can't decrypt). */
    error: string | null;
    subject: string | null;
    subjectEnv: string | null;
  };
}

export interface TeamCalendarSettings {
  setsAheadWeeks: number;
  /** Whether the team rehearses (issue #635): its dates' leaders plan rehearsals. */
  rehearsals: boolean;
}

/** One rehearsal of an event date (issue #635), as its date's Rehearsals card shows it. */
export interface RehearsalOnDate {
  /** The rehearsal's own ID (a team event): the usual one's, or this date's own. */
  id: string;
  /** The team's usual rehearsal, not changed for this date. */
  usual: boolean;
  /** Its day and time, in `timeZone`. */
  date: string;
  startTime: string;
  durationMinutes: number;
  startsAt: string;
  endsAt: string;
  place: string | null;
  locationId: string | null;
  /** The rooms of its location it books, by name. */
  rooms: { id: string; name: string }[];
  /** Its rooms and resources whose booking waits for a manager's approval (issue #565), by name. */
  awaitingApproval: string[];
  /** A private address (someone's home): only for the people who see the date. */
  address: string | null;
  note: string | null;
  cancelled: boolean;
  /** One's reply: true coming, false can't come, null none yet. */
  myReply: boolean | null;
  /** Who replied, by name. */
  coming: string[];
  notComing: string[];
}

/** An event date's rehearsals (issue #635): who plans them and who's invited. */
export interface DateRehearsals {
  teamId: string;
  teamName: string;
  /** The event's date they're for. */
  eventId: string;
  date: string;
  title: string;
  timeZone: string;
  /** The date's leaders and the team's admins plan them. */
  canPlan: boolean;
  /** One is on the date's line-up (or signed up): one replies. */
  invited: boolean;
  /** How many are invited, and those who haven't replied, by name. */
  invitedCount: number;
  noReply: string[];
  setlistId: string | null;
  /** The usual rehearsal's timing, to start a new one from. */
  usual: { daysBefore: number; startTime: string; durationMinutes: number } | null;
  rehearsals: RehearsalOnDate[];
}

export interface TeamInviteLink {
  id: string;
  token: string;
  role: TeamRole;
  createdAt: string;
  expiresAt: string | null;
  usedCount: number;
  maxUses: number | null;
  /** Sent to this address (issue #550): an invitation by email, waiting until used. */
  email?: string | null;
}

export type CreateInviteLinkInput = z.input<typeof CreateInviteLinkSchema>;

export type OwnershipScope = "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";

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
  /** How many songs it holds (not those in the bin): the sidebar's count. Only in the list of songbooks. */
  songCount?: number;
}

/** Giving a songbook to a team (issue #211): how many of the giver's songs in it were moved to the team, or shared with it. */
export interface SongbookGiveResult {
  moved: number;
  shared: number;
}

/** Someone, or a team, a songbook is shared with (issue #211). */
export interface SongbookShare {
  canEdit: boolean;
  user: Person | null;
  team: { id: string; name: string } | null;
  /** Shared with a whole organisation, to view (issue #620). Left out by an older API. */
  organization?: { id: string; name: string } | null;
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
  /** Imported from a catalogue whose printed volumes differ from the songbook's: offered to use (issue #55). */
  catalogSections?: SongbookSection[] | null;
  /** Shared with the viewer themselves, not only through a team (issue #211): theirs to leave. Left out by an older API. */
  sharedWithMe?: boolean;
  /** An organisation's songbook (issue #620): whose, and the teams whose admins edit it. Left out by an older API. */
  organization?: { id: string; name: string } | null;
  editorTeams?: { id: string; name: string }[];
}

export type CreateSongbookInput = CreateSongbookRequest;

export type ImportSongbookFromCatalogInput = z.input<typeof ImportSongbookFromCatalogSchema>;

export type BulkUploadContentType = "CHORDPRO" | "PDF";

export interface BulkUploadCommitResult {
  queued: number;
  skipped: string[];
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

export interface ArtistSummary {
  id: string;
  userId: string | null;
  source: string | null;
}

export interface TagCategory {
  id: string;
  slug: string;
  label: string;
  translations: Record<string, string> | null;
  isGlobal: boolean;
  sortOrder: number;
}

export interface Tag {
  id: string;
  categoryId: string;
  /** Its category's slug: theme, season, occasion, style (shown as Genre), mood, instrumentation, or an admin's own. */
  category: { slug: string };
  slug: string;
  label: string;
  translations: Record<string, string> | null;
  scope: string;
  isApproved: boolean;
  sortOrder: number;
  /** A theme's group (issue #37): one of TAG_GROUPS. */
  group: string | null;
  /** Other words for it, per locale; names to match, not to show. */
  aliases: Partial<Record<string, string[]>> | null;
  /** Hidden from pickers, still shown on the songs that have it. */
  retired: boolean;
}

export interface SongVersionSummary {
  id: string;
  workId: string;
  title: string;
  alternateTitle: string | null;
  /** Tells this version apart from the song's others, e.g. "Acoustic". */
  versionName: string | null;
  language: string;
  ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
  ownerUserId: string | null;
  ownerTeamId: string | null;
  publicationState: string;
  ccli: string | null;
  /** Who put it in the catalogue (issue #73): a person, and the team whose song it was. */
  contributedBy: { id: string; displayName: string } | null;
  contributedByTeam: { id: string; name: string } | null;
  /** Shared with the viewer by its owner (issue #77): who by, and whether to edit. */
  sharedBy?: SharedBy | null;
  /** Only the viewer can see it (issue #172): theirs, shared with nobody, in no team's or shared set, not sent to the catalogue. Left out by an older API. */
  private?: boolean;
  /** Its image (issue #85), at an address signed for the viewer that works for a day or two; add `&w=` for a width. */
  imageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  artists: ArtistSummary[];
  /** Who wrote it (its composers, else its lyricists), only when it has no artist (issue #791): see songCredit(). */
  writtenBy?: string[];
  tags: Tag[];
  /** Where it is in the viewer's numbered songbooks, abbreviations first ("JEM 58", "HY 12"), when asked for (issue #213). */
  songbookReferences?: string[];
  /** Searched in the lyrics (issue #221): the line found, the words found in it. */
  lyricsMatch?: LyricsMatch;
  /** In the viewer's favorites (issue #81): on the Library's home (issue #434) and a song's own page; left out elsewhere. */
  isFavorite?: boolean;
}


export interface ListSongVersionsQuery {
  /** Matches title, subtitle, version name, artist, composer or lyricist (ignoring case, accents and punctuation), or a CCLI number exactly. */
  q?: string;
  /** "lyrics": q searches the songs' words instead (issue #221), each song with the line found. */
  in?: "lyrics";
  /** Only the user's favorites (issue #81). */
  favorites?: boolean;
  language?: string;
  tagId?: string;
  /** Only this artist's songs: the whole name, ignoring case and accents. */
  artist?: string;
  /** Defaults to updatedAt. */
  sort?: SongSort;
  /** Defaults to desc for dates, asc otherwise. */
  dir?: "asc" | "desc";
  /** 1-based. */
  page?: number;
  /** Up to 200; defaults to 50. */
  pageSize?: number;
  /** Each song's places in the viewer's numbered songbooks too (issue #213). */
  references?: boolean;
  /** Only songs that can go in this set, which the viewer can change (issue #328: its Add songs). */
  addableTo?: string;
}

/** What a smart list (issue #58) filters the library by: the library's own search. */
export interface SmartListFilters {
  q?: string;
  language?: string;
  tagId?: string;
  artist?: string;
  sort?: SongSort;
  dir?: "asc" | "desc";
}

/** A saved library filter, the user's own. */
export interface SmartList {
  id: string;
  name: string;
  filters: SmartListFilters;
  createdAt: string;
  updatedAt: string;
}

/** An artist credited on songs the user can see. */
export interface ArtistCount {
  name: string;
  songCount: number;
  /** Their picture (issue #86), signed for the viewer; null when there's none. */
  imageUrl: string | null;
}

/** An artist's page (issue #86). */
export interface ArtistDetail {
  id: string | null;
  name: string;
  /** Songs by them you can see. */
  songCount: number;
  imageUrl: string | null;
  /** "deezer", "upload", or null. */
  imageSource: string | null;
  /** The picture's source page (Deezer's), to credit it. */
  imageSourceUrl: string | null;
  /** One per language (en, fr): show the reader's. */
  bios: { text: string; language: string; sourceUrl: string | null; custom: boolean }[];
  /** The other names they're credited under (issue #512): a former name, another spelling. `name` is the main one. */
  otherNames: string[];
  /** Whether the providers have been asked yet. */
  lookedUp: boolean;
  lookupsEnabled: boolean;
  /** Global admins edit artists: they're the same for everyone. */
  canEdit: boolean;
}

export interface ArtistSettings {
  enabled: boolean;
  source: "database" | "env" | "default";
}

/** One page of songs, with the total across all pages. */
/** One of Apple Music's matches for a song's artwork (issue #85). */
export interface ArtworkCandidate {
  /** Who it's from (issue #89). */
  provider?: MetadataProviderKey;
  title: string;
  artist: string;
  album: string | null;
  releaseDate?: string | null;
  artworkUrl: string;
  thumbnailUrl: string;
}

/** Auto detect's results (issue #22), and the providers that didn't answer. */
export interface MetadataSearchResult {
  matches: MetadataMatch[];
  unavailable: MetadataProviderKey[];
}

export interface MetadataSettings {
  /** Every provider, in the order they're asked (issue #89). */
  providers: {
    key: MetadataProviderKey;
    name: string;
    /** What it's asked for. */
    capabilities: Record<MetadataCapability, boolean>;
    /** What it can do. */
    supports: MetadataCapability[];
    /** What it can do with the keys it has now. */
    ready: Record<MetadataCapability, boolean>;
  }[];
  source: "database" | "env" | "default";
  /** The Apple Music API's MusicKit key (issue #87): never the private key, only whether the database has one. */
  appleMusic: {
    source: "database" | "env" | "tokenUrl" | "none";
    teamId: string | null;
    keyId: string | null;
    hasDatabasePrivateKey: boolean;
    /** A developer token address, used while there's no key (a stopgap). */
    tokenUrl: string | null;
    tokenUrlSource: "database" | "env" | "none";
    /** The storefront searched (kept with Song artwork's settings). */
    country: string;
  };
  /** Spotify's developer app (issue #89): never the secret, only whether the database has one. */
  spotify: { source: "database" | "env" | "none"; clientId: string | null; hasDatabaseSecret: boolean; market: string; marketSource: "database" | "env" | "default" };
  musicbrainz: { contact: string; source: "database" | "env" | "default" };
  /** The YouTube Data API's key (issue #169), for the song links' YouTube search: never the key, only whether the database has one. */
  youtube: { source: "database" | "env" | "none"; hasDatabaseKey: boolean };
}

/** YouVersion's App Key (issue #304): never the key, only whether the database has one; none: YouVersion off. */
export interface YouVersionSettings {
  source: "database" | "env" | "none";
  hasDatabaseKey: boolean;
  /** Whether passages are kept as long as YouVersion's Cache-Control allows (issue #485): yes by default. */
  cache: boolean;
  /** Where that comes from: the admin's, YOUVERSION_CACHE, or neither (yes). */
  cacheSource: "database" | "env" | "default";
}

/** One of YouVersion's last answers (issue #485), as Admin > Bibles lists it: its Cache-Control and what it allows. */
export interface YouVersionAnswer {
  at: string;
  /** The path and query asked (never the App Key). */
  asked: string;
  status: number;
  cacheControl: string | null;
  age: number | null;
  /** Seconds the server may keep it, and a screen; null when the header says nothing (not kept). */
  shared: number | null;
  private: number | null;
}

/** A YouVersion version (issue #304): its attribution goes with every passage shown. */
export interface YouVersionBible {
  id: number;
  abbreviation: string;
  title: string;
  languageTag: string;
  copyright: string | null;
  /** The copyright line, else the version's title and info (a text out of copyright). */
  attribution: string;
  info: string | null;
  link: string | null;
}

/**
 * A passage of a YouVersion version (issue #304): verses or whole chapters as
 * YouVersion gives them, never to be kept - `rights` says what else it may
 * be used for, nothing until a version's licence is read.
 */
export interface YouVersionPassage {
  reference: string;
  bible: YouVersionBible;
  parts: { id: string; reference: string; text: string }[];
  rights: { offline: boolean; projection: boolean; export: boolean };
}

/**
 * A version's book as the version names it (issue #507): its name and
 * abbreviation in the version's language, and each chapter's verses (index
 * 0: chapter 1) - for an imported Bible, what its file has; for YouVersion's,
 * what YouVersion lists.
 */
export interface BibleVersionBook {
  number: number;
  name: string;
  abbreviation: string | null;
  verses: number[];
}

/** A verse YouVersion's search found (issue #507): its USFM id ("JHN.3.16", "1CO.13.4-8") and its reference as the version names its books - never its text. */
export interface YouVersionSearchVerse {
  id: string;
  reference: string;
}

/** A topic YouVersion relates to a search: a theme to search for in turn, with narrower ones. */
export interface YouVersionSearchTopic {
  id: number | null;
  text: string;
  subtopics: string[];
}

/**
 * What a search in a YouVersion version found (issue #507): verses (as
 * references, read one at a time), related topics, and what YouVersion made
 * of the query - its intent, spellings it suggests, and the corrected query
 * it searched instead, if it did. `next`: the next page of verses, if any.
 */
export interface YouVersionSearchResult {
  verses: YouVersionSearchVerse[];
  topics: YouVersionSearchTopic[];
  userIntent: "unknown" | "text" | "topical" | "reference" | null;
  didYouMean: string[];
  searchInsteadFor: string | null;
  next: string | null;
}

/** What an imported Bible may be used for beyond being read (issue #301): the admin's to say, off until then. */
export interface BibleRights {
  projection: boolean;
  offline: boolean;
  export: boolean;
}

/** A Bible imported from a file (issue #301), with its books as it names them. */
export interface ImportedBible {
  id: string;
  name: string;
  abbreviation: string | null;
  language: string | null;
  copyright: string | null;
  books: { number: number; name: string; osisId?: string; chapters: number }[];
  rights: BibleRights;
}

/** As Admin > Bibles lists it: how its import went too. */
export interface AdminBible extends ImportedBible {
  status: "IMPORTING" | "READY" | "FAILED";
  error: string | null;
  sourceFormat: BibleSourceFormat | null;
  verseCount: number;
  createdAt: string;
}

/** A passage of an imported Bible (issue #301), chapter by chapter, with its copyright line. */
export interface BiblePassage {
  reference: string;
  bible: Pick<ImportedBible, "id" | "name" | "abbreviation" | "copyright">;
  chapters: PassageChapter[];
  rights: BibleRights;
}

/** A song's link to choose from, found at one service by its title and artist (issue #169). */
export interface LinkCandidate {
  title: string;
  /** The artist, or a YouTube video's channel. */
  artist: string | null;
  album: string | null;
  thumbnailUrl: string | null;
  /** The link itself, as the service gives it. */
  url: string;
}

/** Which services a song's links can be searched at (issue #169): Spotify needs its app, YouTube its key. */
export type LinkSearchServices = Record<StreamingLinkType, boolean>;

/** Background jobs (issue #92), for Admin > Metadata. */
export interface JobsHeartbeat {
  at: string;
  host: string;
  /** Its SETTINGS_ENCRYPTION_KEY against the API's (issue #95); null from a Worker too old to say. */
  settingsKey: "missing" | "different" | "same" | null;
  /** Its ffmpeg's version, "" without one (recorded takes stay WAV, issue #127); null from a process too old to say. */
  ffmpeg: string | null;
  /** Its version (issue #164); null from a process too old to say. */
  version: string | null;
}

/** What's running (issue #164): GET /health's answer, and Admin's. */
export interface ServerVersionInfo {
  /** The release's version (`0.9.0`), or the one being prepared as `0.9.0-dev` for a build that isn't a release. */
  version: string;
  /** The commit it was built from, when the build was told. */
  commit: string | null;
  /** The database's latest migration. */
  migration: string | null;
}

export interface JobsStatus {
  /** This API's version, and the database's latest migration (issue #164). */
  server: ServerVersionInfo;
  /** The Worker's last heartbeat (every 15 seconds; gone after a minute), or null. */
  worker: JobsHeartbeat | null;
  /** An API process that runs jobs itself (JOBS_IN_API), or null. */
  api: JobsHeartbeat | null;
  thisApiRunsJobs: boolean;
  queues: { name: string; waiting: number; active: number; delayed: number; failed: number; completed: number }[];
  /** The last jobs done, newest first. */
  recent: JobSummary[];
  /** The jobs that failed, with why (issue #93). */
  failed: JobSummary[];
  /** Failed jobs counted but whose details are gone. */
  failedWithoutDetails: number;
}

export interface JobSummary {
  id: string | null;
  queue: string;
  name: string;
  state: "completed" | "failed";
  finishedAt: string | null;
  result: unknown;
  error: string | null;
  subject: string | null;
}

export interface ArtworkSettings {
  enabled: boolean;
  country: string;
  source: "database" | "default";
}

/** Where a song is in a list (issue #84): the ones before and after it; null position when it isn't in it. */
export interface SongNeighbors {
  position: number | null;
  total: number;
  previous: { id: string; title: string } | null;
  next: { id: string; title: string } | null;
}

/** The Library's home (issue #81): its shelves, each up to 12 songs. */
export interface LibraryHome {
  newest: SongVersionSummary[];
  recent: SongVersionSummary[];
  favorites: SongVersionSummary[];
  popular: SongVersionSummary[];
}

export interface SongPage {
  items: SongVersionSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SongVersionSongbookMembership {
  songbookId: string;
  songbookName: string;
  abbreviation: string | null;
  entryCode: string | null;
  /** The printed volume the number falls in (the songbook's sections). */
  sectionLabel: string | null;
  /** To give someone without the app: "JEM 855 · JEM3" (issue #55). */
  reference: string;
}

export interface VersionContributor {
  id: string;
  userId: string | null;
  source: string | null;
  roles: string[];
  isAutoAttached: boolean;
  displayOrder: number;
}

/** One step in a song's history (issue #71), newest first in a list. */
export interface SongRevisionEntry {
  id: string;
  /** EDITED; CREATED; RESTORED (`restoredFrom` it); BASELINE: the song as it was before its history was kept. */
  kind: "CREATED" | "EDITED" | "RESTORED" | "BASELINE";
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

/** Who shared a song with you (issue #77), and whether to edit. */
export interface SharedBy {
  id: string;
  displayName: string;
  canEdit: boolean;
  /** Shared with one of the viewer's teams (issue #331), rather than with them: which. */
  team?: { id: string; name: string };
  /** Shared with one of the viewer's organisations (issue #350), to view: which. */
  organization?: { id: string; name: string };
}

/** Someone in Songverse (People, issue #77). */
export interface Person {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PeopleOverview {
  people: (Person & { connectionId: string })[];
  /** Asking to connect with you. */
  incoming: { id: string; createdAt: string; from: Person }[];
  /** You asked, and they haven't said yes yet: by the address you typed, or the teammate you picked (their address stays theirs, issue #661). */
  outgoing: { id: string; createdAt: string; email: string | null; person: Person | null }[];
  /** People from your teams you're not connected to. */
  suggestions: Person[];
}

export interface SongShare {
  user: Person;
  canEdit: boolean;
}

/** A team a song is shared with (issue #331): everyone in it views it; to edit, its admins edit it. */
export interface SongTeamShare {
  team: { id: string; name: string };
  canEdit: boolean;
}

/** An organisation a song is shared with (issue #350): everyone in it views it. */
export interface SongOrganizationShare {
  organization: { id: string; name: string };
}

/** Moving a song to a team (issue #331): done, or offered to the team's admins. */
export interface SongMoveResult {
  moved: boolean;
}

/** Where a song is used beyond its owner, before deleting it (issue #340). */
export interface SongUsage {
  sets: { id: string; name: string | null; eventDate: string | null; team: { id: string; name: string } | null }[];
  songbooks: { id: string; name: string }[];
  othersFiles: number;
  othersVersions: number;
  othersNotes: number;
  /** Teams it could be given to instead of deleted. */
  teams: { id: string; name: string }[];
}

/** A song in the bin (issue #340). */
export interface BinnedSong {
  id: string;
  title: string;
  /** Its artists, or who wrote it when it has none. */
  artist: string | null;
  team: { id: string; name: string } | null;
  deletedAt: string;
  deletedBy: string | null;
  /** When it's deleted for good. */
  purgeAt: string;
}

export type StreamingLinkType = "SPOTIFY" | "APPLE_MUSIC" | "DEEZER" | "YOUTUBE";

export interface SongVersionLink {
  id: string;
  type: string;
  value: string;
  sourceUrl: string | null;
}

export interface SongVersionDetail extends SongVersionSummary {
  /** The other names its artists are credited under (issue #512), so a search by any of them finds it offline too. */
  artistOtherNames?: string[];
  sortTitle: string | null;
  album: string | null;
  /** Written or published; separate from copyrightYear. */
  year: number | null;
  copyright: string | null;
  copyrightYear: number | null;
  publisher: string | null;
  /** Compact: USRC17607839. */
  isrc: string | null;
  /** E.g. the scripture a song draws on. */
  reference: string | null;
  notes: string | null;
  relationshipType: string | null;
  /** The version this one derives from, e.g. the original of a translation. */
  parentVersion: { id: string; title: string; language: string } | null;
  /** The music (SongDocument v2); key, tempo, time signature and duration are in `documentJson.defaults`. */
  documentJson: SongDocumentV2;
  /** Capo fret; moves to arrangements once they exist. */
  capo: number | null;
  contributors: VersionContributor[];
  identifiers: SongVersionLink[];
  /** Whether the current user may change its chart, details and credits. */
  canEdit: boolean;
  /** Whether they may delete, publish or share it, or change its links and everyone's files (#77). */
  canManage: boolean;
}

/** A song's optional fields. A field left out is left alone; null clears it. */
export type SongFieldsInput = Omit<UpdateSongVersionRequest, "title" | "language" | "artists" | "revision">;

export type CreateSongVersionInput = CreateSongVersionRequest;

export type UpdateSongVersionInput = UpdateSongVersionRequest;

/** A name already credited on songs you can see. */
export interface CreditSuggestion {
  name: string;
  /** Every role they're credited in: PERFORMER, COMPOSER, LYRICIST... */
  roles: string[];
  songCount: number;
}

/** A song in your library with the title you're adding, and its versions. */
export interface SongMatch {
  workId: string;
  versions: {
    id: string;
    workId: string;
    title: string;
    versionName: string | null;
    language: string;
    ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
    teamName: string | null;
    key: string | null;
    artists: string[];
    /** Who wrote it (its composers, else its lyricists), only when it has no artist (issue #791): see songCredit(). */
    writtenBy?: string[];
    /** This version has the title (the others are its song's other versions). */
    matchesTitle: boolean;
  }[];
}

export interface WorkIdentifier {
  id: string;
  workId: string;
  type: string;
  value: string;
  sourceUrl: string | null;
  verifiedAt: string | null;
  note: string | null;
}

export interface WorkDetail {
  id: string;
  preferredOriginalVersionId: string | null;
  versions: Array<{
    id: string;
    title: string;
    /** Tells it apart from the others, e.g. "Acoustic" (issue #390). */
    versionName: string | null;
    language: string;
    ownerScope: string;
    publicationState: string;
    /** The song it's linked to, as a translation or adaptation of it (issue #78). */
    parentVersionId: string | null;
    relationshipType: string | null;
    createdAt: string;
  }>;
  identifiers: WorkIdentifier[];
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

export class ApiError extends Error {
  readonly code?: string;
  /** The answer's JSON, for what an error carries besides its message (an organisation request's look-alikes). */
  readonly details?: Record<string, unknown>;

  constructor(
    public readonly status: number,
    body: string,
    /** Said instead of the server's message (a 429's, in the reader's language). */
    message?: string,
  ) {
    const parsed = parseErrorBody(body);
    super(message ?? parsed.message ?? body);
    this.name = "ApiError";
    this.code = parsed.code;
    this.details = parsed.details;
  }
}

function parseErrorBody(body: string): { message?: string; code?: string; details?: Record<string, unknown> } {
  try {
    const json = JSON.parse(body) as { message?: unknown; code?: unknown };
    const message = Array.isArray(json.message) ? json.message.join(", ") : json.message;
    return {
      message: typeof message === "string" ? message : undefined,
      code: typeof json.code === "string" ? json.code : undefined,
      details: json && typeof json === "object" ? (json as Record<string, unknown>) : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Thin fetch wrapper shared by every Songverse client (web now, React
 * Native later — see spec §5 "the web frontend and the React Native app
 * share only the packages/core layer"). Each app supplies its own
 * `getToken`; this client only knows how to attach it and parse JSON.
 */
export function createApiClient({ baseUrl, getToken, onUnauthorized, onChange, rateLimitedMessage }: ApiClientOptions) {
  async function failed(response: Response): Promise<ApiError> {
    if (response.status === 401) onUnauthorized?.();
    return new ApiError(response.status, await response.text(), response.status === 429 ? rateLimitedMessage?.() : undefined);
  }

  /**
   * A read the API refused as one too many (429, issue #113) is tried again
   * once it says it may be (Retry-After), twice at most and never after
   * waiting long: the stems or a page shouldn't fail on a burst the device
   * made itself. Anything that changes something isn't retried.
   */
  async function fetchRetrying(url: string, init: RequestInit): Promise<Response> {
    const method = (init.method ?? "GET").toUpperCase();
    for (let attempt = 0; ; attempt++) {
      const response = await fetch(url, init);
      const wait = Number(response.headers.get("Retry-After"));
      if (response.status !== 429 || (method !== "GET" && method !== "HEAD") || attempt >= 2 || !(wait > 0) || wait > 20) return response;
      await new Promise((resolve) => setTimeout(resolve, wait * 1000));
    }
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await getToken();
    const headers = new Headers(init?.headers);
    headers.set("Accept", "application/json");
    // A FormData body (attachment upload) must NOT get an explicit
    // Content-Type - the browser sets one itself, including the
    // multipart boundary, only when it's left unset.
    if (init?.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
    if (token) headers.set("Authorization", `Bearer ${token}`);

    const response = await fetchRetrying(`${baseUrl}${path}`, { ...init, headers });
    if (!response.ok) throw await failed(response);
    if (init?.method && init.method !== "GET" && init.method !== "HEAD") onChange?.();
    // NestJS sends an empty body (Content-Length: 0) for a handler that
    // returns `null` or `undefined` — not the 4-byte JSON literal "null" —
    // and it does this on a plain 200, not just 204. `response.json()` on
    // an empty body throws ("Unexpected end of JSON input"), so check the
    // raw text first rather than trusting status code alone.
    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  }

  const endpoints: EndpointContext = { request, baseUrl, getToken, failed, fetchRetrying };
  return {
    ...accountEndpoints(endpoints),
    ...organizationsEndpoints(endpoints),
    ...planningEndpoints(endpoints),
    ...songbooksEndpoints(endpoints),
    ...songsEndpoints(endpoints),
    ...adminEndpoints(endpoints),
    ...setsEndpoints(endpoints),
    ...screensEndpoints(endpoints),
    ...songRequestsEndpoints(endpoints),
    ...decksEndpoints(endpoints),
    ...quizzesEndpoints(endpoints),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;

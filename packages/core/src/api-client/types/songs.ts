import type { AttachmentVisibilityValue } from "../../requests/files.js";
import type { CreateSongVersionRequest, SongContentsFilter, SongSort, UpdateSongVersionRequest } from "../../requests/songs.js";
import type { MetadataMatch, MetadataProviderKey } from "../../schemas/metadata.js";
import type { SongDocumentV2 } from "../../schemas/song-document-v2.js";
import type { LyricsMatch } from "../../search-text/lyrics.js";
import type { SongLinkService } from "../../streaming-links/reference.js";
import type { SungFilter } from "../../requests/sung.js";
import type { SharedBy } from "./song-sharing.js";
import type { SongSung } from "./sung.js";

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

/** What a song has (issue #1102), among what the viewer can see: words and chords in its chart, a PDF or sheet music (MusicXML) in its files, a YouTube video in its links. */
export interface SongContents {
  lyrics: boolean;
  chords: boolean;
  pdf: boolean;
  sheet: boolean;
  video: boolean;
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
  /** What it has, in lists (issue #1102); left out elsewhere, and by an older API. */
  contents?: SongContents;
  /** Searched in the lyrics (issue #221): the line found, the words found in it. */
  lyricsMatch?: LyricsMatch;
  /** In the viewer's favorites (issue #81): on the Library's home (issue #434) and a song's own page; left out elsewhere. */
  isFavorite?: boolean;
  /** In a list, how many other owners' copies of the same catalogue number it stands for (issue #1039); left out when none. */
  otherCopies?: number;
  /** In a set's Add songs (issue #1077): how often its team or organisation sang it; left out when it has no record. */
  sung?: SongSung;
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
  /** Only songs that have this (issue #1102). */
  contents?: SongContentsFilter;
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
  /** With addableTo: those its team or organisation sang most, not lately, or never (issue #1077). */
  sung?: SungFilter;
}

/** What a smart list (issue #58) filters the library by: the library's own search. */
export interface SmartListFilters {
  q?: string;
  language?: string;
  tagId?: string;
  artist?: string;
  contents?: SongContentsFilter;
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

/** How many of the songs the user can see have a tag (issue #1021). */
export interface TagCount {
  tagId: string;
  songCount: number;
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

/** The same song elsewhere (issue #1039): GET /song-versions/{id}/copies. */
export interface SongCatalogCopies {
  /** Its numbers in published songbooks' catalogues: what makes it the same song. */
  numbers: { catalogId: string; catalogName: string; abbreviation: string | null; entryCode: string }[];
  /** Other owners' songs started from the same entries that the viewer can open, those with words first. */
  copies: { id: string; title: string; owner: { scope: "USER" | "TEAM" | "ORGANIZATION" | "GLOBAL"; name: string | null }; hasWords: boolean; updatedAt: string }[];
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

/** Why a song can't go into another (issue #1034): people would lose it, only the catalogue takes a catalogue song, or it's waiting for review. */
export type SongMergeRefusal = "WOULD_BE_LOST" | "CATALOGUE" | "UNDER_REVIEW";

/** What becomes of the other song's chart: it's the same, the song kept takes it (it had none), it becomes an arrangement, or it goes. */
export type SongMergeChart = "SAME" | "TAKEN" | "ARRANGEMENT" | "DROPPED";

/** A song that looks like another, or one of two to merge. */
export interface MergeableSong {
  id: string;
  title: string;
  versionName: string | null;
  artists: string[];
  /** Who wrote it, only when it has no artist (issue #791): see songCredit(). */
  writtenBy?: string[];
  ownerScope: "GLOBAL" | "TEAM" | "USER" | "ORGANIZATION";
  /** The team or the organisation it belongs to. */
  ownerName: string | null;
}

/** One of two songs to merge, with what's on it, and what keeping it means for the other. */
export interface SongToMerge extends MergeableSong {
  key: string | null;
  sets: number;
  plays: number;
  songbooks: number;
  files: number;
  arrangements: number;
  notes: number;
  ifKept: { refused: SongMergeRefusal | null; chart: SongMergeChart };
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

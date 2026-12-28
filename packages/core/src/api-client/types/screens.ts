import type { BrandAssetKind, BrandContent } from "../../brands/index.js";
import type { ScreenLookKind } from "../../requests/screens.js";
import type { ScreenMode } from "../../screens/index.js";
import type { ScreenBackgroundTheme, ScreenContentTheme, ScreenEffects, ScreenPartKind, ScreenTemplateLayout } from "../../screens/parts.js";
import type { ScreenReport, ScreenTier } from "../../screens/reports.js";
import type { ScreenSwitchableLayer, ScreenTheme, ScreenWidgetKind, ScreenWidgetLook } from "../../screens/theme.js";
import type { DeckCalendars } from "../../slides/calendar.js";
import type { SetlistOfflineCopy } from "./offline.js";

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
    /** Its template for each kind of item (issue #1025); null: the same as for songs. Left out by an older API. */
    templates?: Record<ScreenLookKind, ScreenTemplateRef | null>;
    /** Those changed for this set alone, each with what the screen goes back to; left out: none. */
    changed?: Partial<Record<ScreenLookKind, ScreenTemplateRef | null>>;
    /** Its effects shown, or off on a screen that can't keep up. */
    effects: boolean;
    itemThemes: Record<string, ScreenTheme>;
    hiddenLayers: ScreenSwitchableLayer[];
    /** Black covers it (issue #637); left out by an older API: yes. */
    blackOut?: boolean;
  }[];
  assets: ScreenThemeAsset[];
  /** The events of their templates' calendars (issue #291), by `deckCalendarKey`; left out by an older API. */
  calendars?: DeckCalendars;
  credits: Record<string, { writers: string[]; copyright: string | null; ccli: string | null }>;
}

/** A screen's template by name (issue #1025): a saved one, or a built-in one by its id (`name` null). */
export interface ScreenTemplateRef {
  id: string | null;
  name: string | null;
  builtIn: string | null;
}

/** The templates a screen offers (issue #1025), as they look: its owner's saved ones, before the built-in ones the client has. */
export interface ScreenTemplateChoices {
  templates: { id: string; name: string; madeFor: ScreenLookKind[]; theme: ScreenTheme }[];
  assets: ScreenThemeAsset[];
  /** Whether one may be kept as the screen's own: for whoever manages it. */
  canKeep: boolean;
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
  /** The events of its templates' calendars (issue #291), by `deckCalendarKey`; left out by an older API. */
  calendars?: DeckCalendars;
  set: (SetlistOfflineCopy & { credits: Record<string, { writers: string[]; copyright: string | null; ccli: string | null }> }) | null;
}

import { BadRequestException, ConflictException, ForbiddenException, GoneException, Injectable, NotFoundException } from "@nestjs/common";
import { localDate, localTime, orderScreenSets, pickDaySet, SCREEN_CODE_ALPHABET, SCREEN_CODE_LENGTH, SCREEN_SWITCHABLE_LAYERS, composeBuiltInTemplate, normalizeScreenCode, screenPairingEnds, type ScreenPairingLength, type ScreenTheme, type SetItemPassage, readScreenReport, screenTier, type ScreenMode, type ScreenReport, type ScreenTier, type ScreenOwnerRequest, type ScreenSwitchableLayer, type SetScreenLooks, SCREEN_LOOK_KINDS, type ScreenLookKind, type ScreenTemplateChoices, type ScreenTemplateRef } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { redis } from "../jobs/redis.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { capabilitiesIn, capabilitiesOf, screenManagerScope } from "../roles/capabilities.js";
import { bookingsOf } from "../locations/bookings.js";
import { DeckCalendarsService } from "../decks/deck-calendars.service.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { announceSetChanged } from "../setlists/set-announce.js";
import { SetlistsService } from "../setlists/setlists.service.js";

/** How long a pairing code waits to be confirmed. */
export const PAIRING_TTL_S = 10 * 60;
/** A screen on wheels (issue #566) goes to the event its resource is booked for this long before it starts. */
const WHEELED_LEAD_MINUTES = 60;
import { SCREEN_CHANNEL, screenOnlineKey, screenReportKey, screenStandbyKey } from "./screen-channel.js";
import { presentedByOther, shownInstead } from "./pairings-shown.js";
import { giveBackScreen, NOT_BORROWED, type BorrowedFrom } from "./borrowed-screens.js";
import { templateLayout, templateLook, TEMPLATE_PARTS_SELECT, type TemplateParts } from "./screen-templates.js";
import { changedTempLook, LOOK_COLUMNS, readTempLook, withTempLooks } from "./screen-temp-look.js";
import { ScreenThemesService } from "./screen-themes.service.js";
import { QuizRunsService } from "../quizzes/quiz-runs.service.js";
import { grantedScreens, teamAllowed, type ScreenTeams } from "./screen-use.js";

export { SCREEN_CHANNEL };
const codeKey = (code: string) => `songverse:screen:code:${code}`;
const pairingKey = (id: string) => `songverse:screen:pairing:${id}`;

interface Pairing {
  code: string;
  secretHash: string;
  /** A Oneverse Pulse's code (issue #320), or a screen's (left out before). */
  kind?: ScreenKind;
  /** Set once someone's confirmed it, until the screen claims it. */
  token?: string;
  screenId?: string;
}

type ScreenKind = "SCREEN" | "PULSE";
type SetMode = "FIXED" | "DAY" | "LOCATION";

/** The most other pairings a screen is asked about (issue #786): far more than one has. */
const MAX_OTHER_PAIRINGS = 20;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** A temporary pairing that has ended (issue #284). */
const ended = (screen: { expiresAt: Date | null }, now = new Date()) => !!screen.expiresAt && screen.expiresAt <= now;
/** Screens still paired: unlimited, or not ended yet. */
const notEnded = () => ({ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });

const SCREEN_SELECT = {
  id: true,
  name: true,
  mode: true,
  setlistId: true,
  themeId: true,
  themeTemplate: true,
  scriptureThemeId: true,
  scriptureThemeTemplate: true,
  slidesThemeId: true,
  slidesThemeTemplate: true,
  hiddenLayers: true,
  effects: true,
  remoteKeys: true,
  blackOut: true,
  expiresAt: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  setByUserId: true,
  setMode: true,
  setlistPickedOn: true,
  kind: true,
  locationId: true,
  location: { select: { id: true, name: true, timeZone: true } },
  roomId: true,
  room: { select: { id: true, name: true } },
  resourceId: true,
  resource: { select: { id: true, name: true } },
  owner: { select: { displayName: true } },
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
  lastSeenAt: true,
  createdAt: true,
  borrowedUntil: true,
  setBy: { select: { displayName: true } },
  // An organisation's screen (issue #623): who uses it, who answers requests.
  approvingTeamId: true,
  approvingTeam: { select: { id: true, name: true } },
  allowedTeams: { select: { id: true, name: true }, orderBy: { name: "asc" } },
  setlist: { select: { id: true, name: true, eventDate: true, eventDates: { select: { id: true }, take: 1 } } },
} as const;

/**
 * A screen's look (issues #194, #281), worked out: its template, else its
 * built-in one, else the default - its effects on or off - and the files
 * its parts refer to. A screen paired to show the chart before templates
 * were built for one use (mode CHART) keeps showing it.
 */
function screenLook(screen: { themeTemplate: string | null; mode: ScreenMode; effects: boolean; theme: TemplateParts | null }) {
  const options = { effects: screen.effects };
  const look = screen.theme ? templateLook(screen.theme, options) : { theme: composeBuiltInTemplate(screen.themeTemplate, options) ?? composeBuiltInTemplate("classic", options)!, assets: [] };
  return screen.mode === "CHART" ? { ...look, theme: { ...look.theme, shows: "chart" as const } } : look;
}

/**
 * A screen's template as asked for: one or the other (picking one clears
 * the other); left out, as it was. A template picked is built for its use:
 * the screen shows what it shows, not the chart it was paired to show.
 */
function lookChange(change: { themeId?: string | null; themeTemplate?: string | null; mode?: ScreenMode }) {
  const picked = change.themeId !== undefined || change.themeTemplate !== undefined;
  const mode = change.mode === undefined && picked ? { mode: "LYRICS" as const } : {};
  if (change.themeId) return { themeId: change.themeId, themeTemplate: null, ...mode };
  if (change.themeTemplate) return { themeId: null, themeTemplate: change.themeTemplate, ...mode };
  return { ...(change.themeId === null && { themeId: null }), ...(change.themeTemplate === null && { themeTemplate: null }), ...mode };
}

/** A screen's template for Bible passages (issue #402) as asked for: one or the other, or (both null) its look for songs; left out, as it was. */
function scriptureLookChange(change: { scriptureThemeId?: string | null; scriptureThemeTemplate?: string | null }) {
  if (change.scriptureThemeId) return { scriptureThemeId: change.scriptureThemeId, scriptureThemeTemplate: null };
  if (change.scriptureThemeTemplate) return { scriptureThemeId: null, scriptureThemeTemplate: change.scriptureThemeTemplate };
  return { ...(change.scriptureThemeId === null && { scriptureThemeId: null }), ...(change.scriptureThemeTemplate === null && { scriptureThemeTemplate: null }) };
}

/** A screen's template for decks of slides (issue #682), the same way. */
function slidesLookChange(change: { slidesThemeId?: string | null; slidesThemeTemplate?: string | null }) {
  if (change.slidesThemeId) return { slidesThemeId: change.slidesThemeId, slidesThemeTemplate: null };
  if (change.slidesThemeTemplate) return { slidesThemeId: null, slidesThemeTemplate: change.slidesThemeTemplate };
  return { ...(change.slidesThemeId === null && { slidesThemeId: null }), ...(change.slidesThemeTemplate === null && { slidesThemeTemplate: null }) };
}

/** A screen's templates, with what they're made of, and those picked for its set alone (issue #1025). */
const THEME_SELECT = { select: { id: true, name: true, ...TEMPLATE_PARTS_SELECT } } as const;
const LOOKS_SELECT = { setlistId: true, tempLook: true, themeTemplate: true, scriptureThemeTemplate: true, slidesThemeTemplate: true, theme: THEME_SELECT, scriptureTheme: THEME_SELECT, slidesTheme: THEME_SELECT } as const;

/** A screen's template of one kind by name; null: the same as for songs. */
function templateRef(screen: Record<"theme" | "scriptureTheme" | "slidesTheme", { id: string; name: string } | null> & Record<"themeTemplate" | "scriptureThemeTemplate" | "slidesThemeTemplate", string | null>, kind: ScreenLookKind): ScreenTemplateRef | null {
  const { theme, builtIn } = LOOK_COLUMNS[kind];
  const saved = screen[theme];
  if (saved) return { id: saved.id, name: saved.name, builtIn: null };
  const id = screen[builtIn] ?? (kind === "songs" ? "classic" : null);
  return id ? { id: null, name: null, builtIn: id } : null;
}

/** A screen's own look for passages or decks: its saved template, else a built-in one; null, its look for songs. */
function kindLook(saved: Parameters<typeof templateLook>[0] | null, builtIn: string | null, effects: boolean) {
  return saved ? templateLook(saved, { effects }) : builtIn ? { theme: composeBuiltInTemplate(builtIn, { effects }) ?? null, assets: [] } : null;
}

/**
 * Screens (issue #186). A screen asks for a pairing code (no sign-in); someone
 * who leads a set confirms it from their phone, choosing the set and what's
 * shown; the screen, asking meanwhile, gets its own token: it reads that set
 * as the person who paired it would, and joins its sync session to follow
 * what's presented. Only a hash of the token is kept.
 */
@Injectable()
export class ScreensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SetlistAccessService,
    private readonly setlists: SetlistsService,
    private readonly themes: ScreenThemesService,
    private readonly quizRunsService: QuizRunsService,
    private readonly calendars: DeckCalendarsService,
  ) {}

  /** The quizzes its set plays from Live (issue #709): what its Quiz slides show of them. */
  async quizRuns(token: string) {
    const screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    return screen.setlistId ? this.quizRunsService.ofSet(screen.setlistId) : [];
  }

  /** A new code for a screen to show, and the secret it claims its token with. */
  async startPairing(kind: ScreenKind = "SCREEN"): Promise<{ pairingId: string; code: string; secret: string; expiresAt: string }> {
    const pairingId = randomUUID();
    const secret = randomBytes(24).toString("base64url");
    for (let tries = 0; tries < 10; tries++) {
      const code = Array.from({ length: SCREEN_CODE_LENGTH }, () => SCREEN_CODE_ALPHABET[randomInt(SCREEN_CODE_ALPHABET.length)]).join("");
      // A code is someone else's until it expires.
      const taken = await redis().set(codeKey(code), pairingId, "EX", PAIRING_TTL_S, "NX");
      if (!taken) continue;
      const pairing: Pairing = { code, secretHash: hash(secret), kind };
      await redis().set(pairingKey(pairingId), JSON.stringify(pairing), "EX", PAIRING_TTL_S);
      return { pairingId, code, secret, expiresAt: new Date(Date.now() + PAIRING_TTL_S * 1000).toISOString() };
    }
    throw new Error("No pairing code free");
  }

  /** A code waiting to be confirmed, for the phone's page; 404 when it isn't (mistyped, expired, used). */
  async checkCode(input: string): Promise<{ code: string; expiresAt: string; kind: ScreenKind }> {
    const { code, pairing } = await this.waiting(input);
    const ttl = await redis().ttl(codeKey(code));
    return { code, expiresAt: new Date(Date.now() + Math.max(0, ttl) * 1000).toISOString(), kind: pairing.kind ?? "SCREEN" };
  }

  /**
   * Confirmed by someone who leads `setlistId`: the screen's made - theirs,
   * or (issue #222) a team's or an organisation's they run - its token
   * waiting for it to claim.
   */
  async confirm(user: AuthenticatedUser, input: string, change: { owner?: ScreenOwnerRequest; name: string; mode?: ScreenMode; setMode?: SetMode; setlistId?: string; locationId?: string; roomId?: string; themeId?: string | null; themeTemplate?: string | null; scriptureThemeId?: string | null; scriptureThemeTemplate?: string | null; slidesThemeId?: string | null; slidesThemeTemplate?: string | null; lasts?: ScreenPairingLength; blackOut?: boolean }) {
    const { code, pairingId, pairing } = await this.waiting(input);
    if (change.setlistId) await this.assertCanPresent(user, change.setlistId);
    if (change.themeId) await this.themes.assertCanUse(user, change.themeId);
    if (change.scriptureThemeId) await this.themes.assertCanUse(user, change.scriptureThemeId);
    if (change.slidesThemeId) await this.themes.assertCanUse(user, change.slidesThemeId);
    const owner = await this.ownerFor(user, change.owner, true);
    // Following a location (issue #320): one its owner's events can take.
    const locationId = change.setMode === "LOCATION" ? await this.assertLocation(owner, change.locationId) : null;
    // ...maybe in one of its rooms (issue #566).
    const roomId = locationId && change.roomId ? await this.assertRoom(locationId, change.roomId) : null;
    const token = `scr_${randomBytes(32).toString("base64url")}`;
    let screen = await this.prisma.client.screen.create({
      data: { name: change.name, kind: pairing.kind ?? "SCREEN", mode: change.mode ?? "LYRICS", setMode: change.setMode ?? "FIXED", setlistId: locationId ? null : (change.setlistId ?? null), locationId, roomId, setByUserId: user.id, ...owner, tokenHash: hash(token), expiresAt: screenPairingEnds(change.lasts ?? "unlimited"), blackOut: change.blackOut ?? true, ...lookChange(change), ...scriptureLookChange(change), ...slidesLookChange(change) },
      select: SCREEN_SELECT,
    });
    if (locationId) screen = await this.followLocation(screen);
    const ttl = Math.max(30, await redis().ttl(pairingKey(pairingId)));
    await redis().set(pairingKey(pairingId), JSON.stringify({ ...pairing, token, screenId: screen.id } satisfies Pairing), "EX", ttl);
    // The code's done with: nobody else confirms it.
    await redis().del(codeKey(code));
    return present(screen, true);
  }

  /** The screen asking for its token: null until it's confirmed; 410 once it expired (or was claimed). */
  async claim(pairingId: string, secret: string): Promise<{ token: string; screen: ReturnType<typeof present> } | null> {
    const raw = typeof pairingId === "string" && pairingId.length <= 64 ? await redis().get(pairingKey(pairingId)) : null;
    if (!raw) throw new GoneException("This code has expired: show a new one");
    const pairing = JSON.parse(raw) as Pairing;
    const given = Buffer.from(hash(String(secret)));
    if (!timingSafeEqual(given, Buffer.from(pairing.secretHash))) throw new ForbiddenException("Not this screen's code");
    if (!pairing.token || !pairing.screenId) return null;
    await redis().del(pairingKey(pairingId));
    const screen = await this.prisma.client.screen.findUnique({ where: { id: pairing.screenId }, select: SCREEN_SELECT });
    if (!screen) throw new GoneException("This screen was disconnected");
    return { token: pairing.token, screen: present(screen) };
  }

  /** The screen a token signs in, or null - also once its pairing has ended (issue #284): it's gone then, and the screen shows a new code. */
  async byToken(token: string) {
    if (typeof token !== "string" || !token.startsWith("scr_") || token.length > 100) return null;
    let screen = await this.prisma.client.screen.findUnique({ where: { tokenHash: hash(token) }, select: SCREEN_SELECT });
    // Borrowed for a set whose time is up (issue #480): back to what it showed, without waiting for the Worker.
    if (screen?.borrowedUntil && screen.borrowedUntil <= new Date() && (await giveBackScreen(this.prisma, screen.id))) screen = await this.prisma.client.screen.findUnique({ where: { id: screen.id }, select: SCREEN_SELECT });
    if (!screen || !ended(screen)) return screen;
    await this.prisma.client.screen.deleteMany({ where: { id: screen.id, expiresAt: { lte: new Date() } } });
    return null;
  }

  /** The pairings a screen keeps besides the one it shows (issue #786), from their tokens, in that order; null for one that's gone, or a Pulse. */
  async pairingsOf(tokens: unknown): Promise<(string | null)[]> {
    if (!Array.isArray(tokens)) return [];
    const hashes = tokens.slice(0, MAX_OTHER_PAIRINGS).map((token) => (typeof token === "string" && token.startsWith("scr_") && token.length <= 100 ? hash(token) : null));
    const known = hashes.filter((one): one is string => !!one);
    if (known.length === 0) return [];
    const screens = await this.prisma.client.screen.findMany({ where: { tokenHash: { in: known }, kind: "SCREEN", ...notEnded() }, select: { id: true, tokenHash: true } });
    return hashes.map((one) => screens.find((screen) => screen.tokenHash === one)?.id ?? null);
  }

  /** What a screen shows: itself, and its set as the person who paired it reads it (null without one, or when they no longer can). */
  async current(token: string, day: { today?: string; time?: string; held?: string } = {}) {
    let screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    // Its owner's set of the day (issue #274): worked out now, from the screen's own day and time.
    if (screen.setMode === "DAY" && day.today) screen = await this.followDay(screen, day.today, day.time ?? "12:00");
    if (screen.setMode === "LOCATION") screen = await this.followLocation(screen);
    const stored = await this.prisma.client.screen.update({
      where: { id: screen.id },
      data: { lastSeenAt: new Date() },
      select: { mode: true, effects: true, ...LOOKS_SELECT },
    });
    // The templates picked for this set alone, in the operator's console (issue #1025).
    const [shown] = await withTempLooks(this.prisma, [stored]) as [typeof stored];
    let set = null;
    if (screen.setlistId) {
      for (const reader of await this.readersFor(screen, screen.setlistId)) {
        try {
          // Passages the screen has already aren't asked of YouVersion again on each reload (issue #485).
          const held = new Set((day.held ?? "").split("|").filter(Boolean));
          const copy = await this.setlists.offlineCopy(reader, screen.setlistId, { withNotes: false, passages: "screen", held });
          set = { ...copy, credits: await this.credits(copy.songs.flatMap((song) => (song.song ? [song.song.id] : []))) };
          break;
        } catch {
          // Not theirs to read: the next one; nobody, and the screen waits for another set.
        }
      }
    }
    // Its template's pictures, videos and fonts (issues #194, #281), at addresses a screen can load without a session.
    const look = screenLook(shown);
    // Its look for passages (issue #402), when it has one: a saved template, or a built-in one.
    const scripture = kindLook(shown.scriptureTheme, shown.scriptureThemeTemplate, shown.effects);
    // ...and for decks (issue #682).
    const slides = kindLook(shown.slidesTheme, shown.slidesThemeTemplate, shown.effects);
    // Its passages' own templates (issue #310), by item, else its look for passages or decks: what it shows while one of them is presented.
    const items = await this.itemLooks(set?.songs ?? [], { effects: shown.effects, scripture: scripture?.theme ?? null, slides: slides?.theme ?? null });
    const assets = [...look.assets];
    for (const asset of [...(scripture?.assets ?? []), ...(slides?.assets ?? []), ...items.assets]) if (!assets.some((one) => one.id === asset.id)) assets.push(asset);
    // Their calendars' events (issue #291).
    const calendars = await this.calendars.forThemes([look.theme, ...Object.values(items.themes)]);
    return { screen: present(screen), theme: look.theme, assets, itemThemes: items.themes, calendars, set };
  }

  /**
   * How each screen showing a set looks (issue #358), for the operator's
   * console to draw them as they are: each one's template - its effects on or
   * off - and its items' own, the files they refer to, and the songs'
   * credits. For who leads the set, or runs its screens by a role.
   */
  async looks(user: AuthenticatedUser, setlistId: string): Promise<SetScreenLooks> {
    await this.assertCanWatch(user, setlistId);
    const own = await this.prisma.client.screen.findMany({
      where: { setlistId, kind: "SCREEN", ...notEnded() },
      select: { id: true, mode: true, effects: true, hiddenLayers: true, blackOut: true, ...LOOKS_SELECT },
      orderBy: { createdAt: "asc" },
    });
    const screens = await withTempLooks(this.prisma, own);
    // Only the items' templates and the songs' credits are needed: not the passages' verses (issue #485).
    const copy = await this.setlists.offlineCopy(user, setlistId, { withNotes: false, passages: "list" });
    const assets: SetScreenLooks["assets"] = [];
    const keep = (more: SetScreenLooks["assets"]) => {
      for (const asset of more) if (!assets.some((one) => one.id === asset.id)) assets.push(asset);
    };
    const looks: SetScreenLooks["screens"] = [];
    for (const [index, screen] of screens.entries()) {
      const look = screenLook(screen);
      const temp = readTempLook(screen);
      const scripture = kindLook(screen.scriptureTheme, screen.scriptureThemeTemplate, screen.effects);
      const slides = kindLook(screen.slidesTheme, screen.slidesThemeTemplate, screen.effects);
      const items = await this.itemLooks(copy.songs, { effects: screen.effects, scripture: scripture?.theme ?? null, slides: slides?.theme ?? null });
      keep(look.assets);
      keep(scripture?.assets ?? []);
      keep(slides?.assets ?? []);
      keep(items.assets);
      looks.push({ id: screen.id, theme: look.theme, template: { name: screen.theme?.name ?? null, builtIn: screen.theme ? null : (screen.themeTemplate ?? "classic") }, templates: Object.fromEntries(SCREEN_LOOK_KINDS.map((kind) => [kind, templateRef(screen, kind)])) as Record<ScreenLookKind, ScreenTemplateRef | null>, ...(temp && { changed: Object.fromEntries(SCREEN_LOOK_KINDS.filter((kind) => temp[kind]).map((kind) => [kind, templateRef(own[index]!, kind)])) }), effects: screen.effects, itemThemes: items.themes, hiddenLayers: screen.hiddenLayers.filter((layer): layer is ScreenSwitchableLayer => (SCREEN_SWITCHABLE_LAYERS as readonly string[]).includes(layer)), blackOut: screen.blackOut });
    }
    const calendars = await this.calendars.forThemes(looks.flatMap((look) => [look.theme, ...Object.values(look.itemThemes)]));
    return { screens: looks, assets, calendars, credits: await this.credits(copy.songs.flatMap((song) => (song.song ? [song.song.id] : []))) };
  }

  /** The looks of a set's items that have a template of their own (issue #310), and the files they refer to. */
  private async itemLooks(views: { item: { id: string }; passage: SetItemPassage | null; deck?: unknown }[], options: { effects: boolean; scripture: ScreenTheme | null; slides: ScreenTheme | null }) {
    const themes: Record<string, ScreenTheme> = {};
    const assets: ReturnType<typeof templateLook>["assets"] = [];
    const saved = new Map<string, ReturnType<typeof templateLook> | null>();
    for (const view of views) {
      const template = view.passage?.template;
      if (template?.builtIn) {
        const theme = composeBuiltInTemplate(template.builtIn, options);
        if (theme) themes[view.item.id] = theme;
      } else if (template?.id) {
        if (!saved.has(template.id)) {
          const row = await this.prisma.client.screenTheme.findUnique({ where: { id: template.id }, select: TEMPLATE_PARTS_SELECT });
          const look = row ? templateLook(row, options) : null;
          saved.set(template.id, look);
          for (const asset of look?.assets ?? []) if (!assets.some((one) => one.id === asset.id)) assets.push(asset);
        }
        const look = saved.get(template.id);
        if (look) themes[view.item.id] = look.theme;
      } else if (view.passage && options.scripture) {
        themes[view.item.id] = options.scripture;
      } else if (view.deck && options.slides) {
        // A deck in the screen's look for decks (issue #682).
        themes[view.item.id] = options.slides;
      }
    }
    return { themes, assets };
  }

  /**
   * The sets a screen offers to pick from (issue #274): its owner's -
   * upcoming by date, then undated, then past ones - with the one it shows.
   */
  async sets(token: string, today: string) {
    const screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    const { upcoming, undated, archive } = orderScreenSets(await this.ownerSets(screen), today);
    const strip = ({ startTime: _startTime, ...set }: Awaited<ReturnType<ScreensService["ownerSets"]>>[number]) => set;
    return {
      setMode: screen.setMode,
      setlistId: screen.setlistId,
      picked: screen.setlistPickedOn === today,
      upcoming: upcoming.slice(0, 60).map(strip),
      undated: undated.slice(0, 30).map(strip),
      archive: archive.slice(0, 60).map(strip),
    };
  }

  /** A set picked on the screen (issue #274): its owner's, for the rest of the day; null goes back to the day's own. */
  async pick(token: string, setlistId: string | null, today: string) {
    const screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    if (screen.setMode !== "DAY") throw new ForbiddenException("This screen shows the set put on it: change it from Screens");
    if (setlistId && !(await this.ownerSets(screen)).some((set) => set.id === setlistId)) throw new NotFoundException("Set not found");
    const updated = await this.prisma.client.screen.update({
      where: { id: screen.id },
      data: setlistId ? { setlistId, setlistPickedOn: today } : { setlistPickedOn: null },
      select: SCREEN_SELECT,
    });
    const followed = setlistId ? updated : await this.followDay(updated, today, new Date().toTimeString().slice(0, 5));
    await redis().publish(SCREEN_CHANNEL, screen.id);
    return present(followed);
  }

  /** The themes a screen offers (issue #276): its owner's saved ones - a person's, a team's, its organisation's teams' - and the one it has. */
  async themeOptions(token: string) {
    const screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    const themes = await this.ownerThemes(screen);
    return {
      themeId: screen.themeId,
      themeTemplate: screen.themeTemplate,
      scriptureThemeId: screen.scriptureThemeId,
      scriptureThemeTemplate: screen.scriptureThemeTemplate,
      slidesThemeId: screen.slidesThemeId,
      slidesThemeTemplate: screen.slidesThemeTemplate,
      themes: themes.map((one) => ({ id: one.id, name: one.name, teamName: one.team?.name ?? null, tags: templateLayout(one).tags, madeFor: templateLayout(one).madeFor })),
    };
  }

  /** A theme picked on the screen (issue #276): kept on it, as if set from Screens. */
  async pickTheme(token: string, pick: { themeId: string | null; themeTemplate: string | null; for?: "songs" | "scripture" | "slides" }) {
    const screen = await this.byToken(token);
    if (!screen) throw new NotFoundException("This screen was disconnected");
    if (pick.themeId && !(await this.ownerThemes(screen)).some((one) => one.id === pick.themeId)) throw new NotFoundException("Theme not found");
    // Its template for passages (issue #402), or for songs.
    const data =
      pick.for === "scripture"
        ? scriptureLookChange(pick.themeId ? { scriptureThemeId: pick.themeId } : { scriptureThemeId: null, scriptureThemeTemplate: pick.themeTemplate })
        : pick.for === "slides"
          ? slidesLookChange(pick.themeId ? { slidesThemeId: pick.themeId } : { slidesThemeId: null, slidesThemeTemplate: pick.themeTemplate })
          : lookChange(pick.themeId ? { themeId: pick.themeId } : { themeId: null, themeTemplate: pick.themeTemplate });
    const updated = await this.prisma.client.screen.update({
      where: { id: screen.id },
      data,
      select: SCREEN_SELECT,
    });
    await redis().publish(SCREEN_CHANNEL, screen.id);
    return present(updated);
  }

  /**
   * The templates a screen of the set offers in the operator's console
   * (issue #1025), as they look: its owner's saved ones. For who sees the
   * set's screens there.
   */
  async templateChoices(user: AuthenticatedUser, screenId: string, setlistId: string): Promise<ScreenTemplateChoices> {
    const { screen, canManage } = await this.operated(user, screenId, setlistId);
    const listed = await this.ownerThemes(screen);
    const rows = await this.prisma.client.screenTheme.findMany({ where: { id: { in: listed.map((one) => one.id) } }, select: { id: true, name: true, ...TEMPLATE_PARTS_SELECT }, orderBy: { name: "asc" } });
    const looks = rows.map((row) => ({ row, look: templateLook(row, { effects: screen.effects }) }));
    return { templates: looks.map(({ row, look }) => ({ id: row.id, name: row.name, madeFor: templateLayout(row).madeFor, theme: look.theme })), assets: looks.flatMap(({ look }) => look.assets), canKeep: canManage };
  }

  /**
   * A template picked for a screen from the operator's console (issue
   * #1025), at once: for the set it shows alone (Screen.tempLook), or kept
   * as the screen's own by whoever manages it; with neither template, its
   * own again.
   */
  async setTemplate(user: AuthenticatedUser, screenId: string, change: { setlistId: string; for: ScreenLookKind; themeId?: string | null; themeTemplate?: string | null; keep?: boolean }): Promise<void> {
    const { screen, canManage } = await this.operated(user, screenId, change.setlistId);
    if (change.keep && !canManage) throw new ForbiddenException("Only whoever manages this screen changes its template for good");
    if (change.themeId && !(await this.ownerThemes(screen)).some((one) => one.id === change.themeId)) throw new NotFoundException("Template not found");
    const pick = change.themeId || change.themeTemplate ? { themeId: change.themeId ?? null, themeTemplate: change.themeTemplate ?? null } : null;
    const temp = changedTempLook(screen, change.setlistId, change.for, change.keep ? null : pick);
    const { id, builtIn } = LOOK_COLUMNS[change.for];
    await this.prisma.client.screen.update({
      where: { id: screen.id },
      data: {
        tempLook: (temp as object | null) ?? Prisma.DbNull,
        ...(change.keep && pick && { [id]: pick.themeId, [builtIn]: pick.themeTemplate, ...(change.for === "songs" && { mode: "LYRICS" as const }) }),
      },
    });
    await redis().publish(SCREEN_CHANNEL, screen.id);
    // The set's other consoles draw its screens as they look now.
    await announceSetChanged(change.setlistId);
  }

  /** A screen showing the set, for who runs that set's screens (issue #1025), and whether they manage it. */
  private async operated(user: AuthenticatedUser, screenId: string, setlistId: string) {
    await this.assertCanWatch(user, setlistId);
    const screen = await this.prisma.client.screen.findUnique({ where: { id: screenId }, select: { ...SCREEN_SELECT, tempLook: true } });
    if (!screen || ended(screen) || screen.kind !== "SCREEN" || screen.setlistId !== setlistId) throw new NotFoundException("Screen not found");
    return { screen, canManage: manages(user, await this.scopeOf(user), screen) };
  }

  private async ownerThemes(screen: { themeId: string | null; scriptureThemeId: string | null; slidesThemeId: string | null } & Owned) {
    const owners = screen.ownerTeamId
      ? [{ ownerTeamId: screen.ownerTeamId }]
      : screen.ownerOrganizationId
        ? [{ team: { organizationId: screen.ownerOrganizationId } }]
        : [{ ownerUserId: screen.ownerUserId ?? "-" }];
    return this.prisma.client.screenTheme.findMany({
      where: { OR: [...owners, ...(screen.themeId ? [{ id: screen.themeId }] : []), ...(screen.scriptureThemeId ? [{ id: screen.scriptureThemeId }] : []), ...(screen.slidesThemeId ? [{ id: screen.slidesThemeId }] : [])] },
      select: { id: true, name: true, document: true, team: { select: { name: true } } },
      orderBy: { name: "asc" },
      take: 100,
    });
  }

  /**
   * A screen (or a Pulse) following a location (issue #320): the set of the
   * event there that's on now, or the next one today - as pickDaySet picks
   * the set of the day - in the location's time zone; moved there (and told)
   * when it changed. Without a location (removed since), no set.
   * In a room (issue #566): the events taking that room, or no room (the
   * whole venue). A screen on wheels, while its resource is held for an
   * event (from an hour before): that event's set, wherever it is.
   */
  async followLocation<T extends { id: string; setlistId: string | null; setMode: SetMode; locationId: string | null; location: { timeZone: string } | null; roomId?: string | null; resourceId?: string | null; setlist: unknown }>(screen: T, now = new Date()): Promise<T> {
    if (screen.setMode !== "LOCATION") return screen;
    let target: string | null = null;
    if (screen.locationId && screen.location) {
      const today = localDate(now, screen.location.timeZone);
      const wheeled = screen.resourceId ? await this.bookedSet(screen.resourceId, today, now) : undefined;
      if (wheeled !== undefined) target = wheeled;
      else {
        const inRoom = screen.roomId ? { OR: [{ rooms: { some: { id: screen.roomId } } }, { rooms: { none: {} } }] } : {};
        const rows = await this.prisma.client.teamEventDate.findMany({
          where: { date: new Date(`${today}T00:00:00.000Z`), cancelled: false, setlistId: { not: null }, event: { locationId: screen.locationId, ...inRoom } },
          select: { setlistId: true, startTime: true, event: { select: { startTime: true } } },
        });
        target = pickDaySet(
          rows.map((row) => ({ id: row.setlistId!, name: null, eventDate: today, startTime: row.startTime ?? row.event.startTime, fromEvent: true, teamName: null })),
          today,
          localTime(now, screen.location.timeZone),
        );
      }
    }
    if (target === screen.setlistId) return screen;
    const updated = await this.prisma.client.screen.update({ where: { id: screen.id }, data: { setlistId: target, setlistPickedOn: null }, select: SCREEN_SELECT });
    await redis().publish(SCREEN_CHANNEL, screen.id);
    return { ...screen, setlistId: updated.setlistId, setlist: updated.setlist };
  }

  /**
   * A screen on wheels (issue #566): the set of the event its resource is
   * held for now - from WHEELED_LEAD_MINUTES before until it ends - or null
   * when that event has no set; undefined when it isn't held (it's in its room).
   * An organisation's event: the first of its groups' sets that date.
   */
  private async bookedSet(resourceId: string, today: string, now: Date): Promise<string | null | undefined> {
    const at = now.getTime();
    const held = (await bookingsOf(this.prisma.client, [], [resourceId], today, today)).find(
      (one) => new Date(one.heldFrom).getTime() - WHEELED_LEAD_MINUTES * 60_000 <= at && at < new Date(one.heldUntil).getTime(),
    );
    if (!held) return undefined;
    const date = new Date(`${held.date}T00:00:00.000Z`);
    const row = await this.prisma.client.teamEventDate.findFirst({
      where: { date, cancelled: false, setlistId: { not: null }, event: held.eventKind === "team" ? { id: held.eventId } : { organizationEventId: held.eventId } },
      select: { setlistId: true },
      orderBy: { event: { createdAt: "asc" } },
    });
    return row?.setlistId ?? null;
  }

  /** followLocation for a screen by its id: one in LOCATION mode moves to the event on now. */
  async followLocationOf(screenId: string) {
    const screen = await this.prisma.client.screen.findUnique({ where: { id: screenId }, select: SCREEN_SELECT });
    if (screen?.setMode === "LOCATION") await this.followLocation(screen);
  }

  /** The location a screen of this owner may follow (issue #320): a team's own or its organisation's, an organisation's own. */
  private async assertLocation(owner: Owned, locationId: string | undefined): Promise<string> {
    if (!locationId) throw new BadRequestException(["locationId must name the location it follows when setMode is LOCATION"]);
    const location = await this.prisma.client.location.findUnique({ where: { id: locationId }, select: { ownerTeamId: true, ownerOrganizationId: true } });
    if (!location || !(await this.usableBy(owner, location))) throw new BadRequestException(["locationId must be one of the screen's team's or organisation's locations"]);
    return locationId;
  }

  /** A room a screen in LOCATION mode is in (issue #566): one of the location's. */
  private async assertRoom(locationId: string, roomId: string): Promise<string> {
    const room = await this.prisma.client.room.findUnique({ where: { id: roomId }, select: { locationId: true } });
    if (!room || room.locationId !== locationId) throw new BadRequestException(["roomId must be one of the rooms of the location it follows"]);
    return roomId;
  }

  /** The resource a screen on wheels is (issue #566): its owner's (a team's own or its organisation's, an organisation's own), and no other screen's. */
  private async assertResource(owner: Owned, resourceId: string, screenId: string): Promise<string> {
    const resource = await this.prisma.client.resource.findUnique({ where: { id: resourceId }, select: { ownerTeamId: true, ownerOrganizationId: true, screen: { select: { id: true } } } });
    if (!resource || !(await this.usableBy(owner, resource))) throw new BadRequestException(["resourceId must be one of the screen's team's or organisation's resources"]);
    if (resource.screen && resource.screen.id !== screenId) throw new BadRequestException(["resourceId is another screen already"]);
    return resourceId;
  }

  /** Whether a screen of this owner may use something a team or an organisation owns: its team's own or its organisation's, an organisation's own. */
  private async usableBy(owner: Owned, owned: { ownerTeamId: string | null; ownerOrganizationId: string | null }): Promise<boolean> {
    if (owner.ownerTeamId) {
      const team = await this.prisma.client.team.findUnique({ where: { id: owner.ownerTeamId }, select: { organizationId: true } });
      return owned.ownerTeamId === owner.ownerTeamId || (!!owned.ownerOrganizationId && owned.ownerOrganizationId === team?.organizationId);
    }
    return !!owner.ownerOrganizationId && owned.ownerOrganizationId === owner.ownerOrganizationId;
  }

  /** A screen on its owner's set of the day: picked on it today, else pickDaySet's; moved there (and told) when it changed. */
  private async followDay<T extends { id: string; setlistId: string | null; setlistPickedOn: string | null } & Owned>(screen: T, today: string, time: string): Promise<T> {
    if (screen.setlistPickedOn === today && screen.setlistId) return screen;
    const target = pickDaySet(await this.ownerSets(screen, today), today, time);
    if (target === screen.setlistId && !screen.setlistPickedOn) return screen;
    const updated = await this.prisma.client.screen.update({ where: { id: screen.id }, data: { setlistId: target, setlistPickedOn: null }, select: SCREEN_SELECT });
    if (target !== screen.setlistId) await redis().publish(SCREEN_CHANNEL, screen.id);
    return { ...screen, setlistId: updated.setlistId, setlistPickedOn: null, setlist: updated.setlist };
  }

  /**
   * Its owner's sets (issue #274), with their dates and start times: a
   * team's, its organisation's teams', or (issue #786) its person's own and
   * those of their teams - made by the team, or for one of its dates. Only
   * one day's with `on`.
   */
  private async ownerSets(screen: Owned, on?: string) {
    const where = screen.ownerTeamId
      ? { ownerTeamId: screen.ownerTeamId }
      : screen.ownerOrganizationId
        ? { ownerTeam: { organizationId: screen.ownerOrganizationId } }
        : await this.personSets(screen.ownerUserId ?? "-");
    const sets = await this.prisma.client.setlist.findMany({
      where: on ? { AND: [where, { eventDate: new Date(`${on}T00:00:00.000Z`) }] } : where,
      select: { id: true, name: true, eventDate: true, ownerTeam: { select: { name: true } }, eventDates: { select: { startTime: true, event: { select: { startTime: true } } }, take: 1 } },
      orderBy: { eventDate: "desc" },
      take: 300,
    });
    return sets.map((set) => ({
      id: set.id,
      name: set.name,
      eventDate: set.eventDate ? set.eventDate.toISOString().slice(0, 10) : null,
      startTime: set.eventDates[0]?.startTime ?? set.eventDates[0]?.event.startTime ?? null,
      fromEvent: set.eventDates.length > 0,
      teamName: set.ownerTeam?.name ?? null,
    }));
  }

  /** A person's own sets and their teams' (issue #786): what their screen follows and offers. */
  private async personSets(userId: string) {
    const teams = (await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true } })).map((one) => one.teamId);
    return { OR: [{ ownerUserId: userId }, { ownerTeamId: { in: teams } }, { eventDates: { some: { event: { teamId: { in: teams } } } } }] };
  }

  /**
   * Who a screen reads its set as: whoever put it on (issue #222), its
   * person, then the admins of the set's team and of the screen's team or
   * organisation - for a set of the day nobody put on it (issue #274).
   */
  private async readersFor(screen: { setByUserId: string | null } & Owned, setlistId: string): Promise<AuthenticatedUser[]> {
    const set = await this.prisma.client.setlist.findUnique({ where: { id: setlistId }, select: { ownerTeamId: true } });
    const teams = [set?.ownerTeamId, screen.ownerTeamId].filter((one): one is string => !!one);
    const [teamAdmins, organizationAdmins] = await Promise.all([
      teams.length ? this.prisma.client.teamMembership.findMany({ where: { teamId: { in: teams }, role: "ADMIN" }, select: { userId: true }, take: 5 }) : [],
      screen.ownerOrganizationId ? this.prisma.client.organizationMembership.findMany({ where: { organizationId: screen.ownerOrganizationId, role: "ADMIN" }, select: { userId: true }, take: 5 }) : [],
    ]);
    const ids = [...new Set([screen.setByUserId, screen.ownerUserId, ...teamAdmins.map((one) => one.userId), ...organizationAdmins.map((one) => one.userId)].filter((one): one is string => !!one))];
    const readers = await Promise.all(ids.map((id) => this.reader(id)));
    return readers.filter((one): one is AuthenticatedUser => !!one);
  }

  /** The screens of a set its leaders see, or those the user may use: their own, their teams', their organisations' (issue #222). */
  async list(user: AuthenticatedUser, setlistId?: string) {
    const scope = await this.scopeOf(user);
    if (setlistId) {
      await this.assertCanWatch(user, setlistId);
      const screens = await this.prisma.client.screen.findMany({ where: { setlistId, ...notEnded() }, select: SCREEN_SELECT, orderBy: { createdAt: "asc" } });
      const shown = await withOnline(screens.map((screen) => present(screen, true)));
      // Someone's own screen that follows their teams' sets by itself (issue #786) is one of the set's only while it shows it.
      return shown.filter((screen) => screen.online || !followsAlone(user, screen.owner.kind === "user" ? screen.owner.id : null, screen.setMode));
    }
    const screens = await this.prisma.client.screen.findMany({
      where: { AND: [{ OR: [{ ownerUserId: user.id }, { ownerTeamId: { in: [...scope.teams, ...scope.managedTeams] } }, { ownerOrganizationId: { in: [...scope.organizations, ...scope.managedOrganizations] } }] }, notEnded()] },
      select: SCREEN_SELECT,
      orderBy: { createdAt: "asc" },
    });
    // An organisation's screen the user's teams aren't allowed on (issue #623): the teams they'd ask as, and what they asked.
    const askable = screens.filter((screen) => screen.ownerOrganizationId && !manages(user, scope, screen) && !usesAlways(scope, screen));
    const theirTeams = askable.length
      ? await this.prisma.client.team.findMany({ where: { id: { in: [...scope.teams] }, organizationId: { in: askable.map((screen) => screen.ownerOrganizationId!) } }, select: { id: true, name: true, organizationId: true }, orderBy: { name: "asc" } })
      : [];
    const asked = askable.length
      ? await this.prisma.client.screenRequest.findMany({
          where: { screenId: { in: askable.map((screen) => screen.id) }, teamId: { in: [...scope.teams] }, date: { gte: new Date(Date.now() - 2 * 86_400_000) } },
          select: { id: true, screenId: true, teamId: true, eventId: true, date: true, status: true, note: true, team: { select: { name: true } }, event: { select: { title: true } } },
          orderBy: { date: "asc" },
        })
      : [];
    return withOnline(
      screens.map((screen) => {
        const canManage = manages(user, scope, screen);
        const shown = present(screen, canManage, canManage || uses(user, scope, screen));
        if (!askable.includes(screen)) return shown;
        return {
          ...shown,
          askAs: theirTeams.filter((team) => team.organizationId === screen.ownerOrganizationId).map(({ id, name }) => ({ id, name })),
          requests: asked.filter((one) => one.screenId === screen.id).map((one) => ({ id: one.id, teamId: one.teamId, teamName: one.team.name, eventId: one.eventId, event: one.event.title, date: one.date.toISOString().slice(0, 10), status: one.status, note: one.note })),
        };
      }),
    );
  }

  /**
   * A screen changed. Its managers change anything; whoever may use it, or
   * leads the set it shows, gives it another set (one they can edit) - it
   * then reads that set as them.
   */
  async update(user: AuthenticatedUser, screenId: string, change: { owner?: ScreenOwnerRequest; name?: string; mode?: ScreenMode; setMode?: SetMode; setlistId?: string | null; locationId?: string | null; roomId?: string | null; resourceId?: string | null; themeId?: string | null; themeTemplate?: string | null; scriptureThemeId?: string | null; scriptureThemeTemplate?: string | null; slidesThemeId?: string | null; slidesThemeTemplate?: string | null; hiddenLayers?: string[]; effects?: boolean; remoteKeys?: boolean; blackOut?: boolean; lasts?: ScreenPairingLength; allowedTeamIds?: string[]; approvingTeamId?: string | null }) {
    const { screen, canManage } = await this.changeable(user, screenId);
    const onlySet = Object.entries(change).every(([key, value]) => value === undefined || key === "setlistId" || key === "setMode" || key === "locationId" || key === "roomId");
    if (!canManage && !onlySet) throw new ForbiddenException("Only whoever manages this screen changes more than its set");
    if (change.setlistId) await this.assertCanPresent(user, change.setlistId);
    if (change.themeId) await this.themes.assertCanUse(user, change.themeId);
    if (change.scriptureThemeId) await this.themes.assertCanUse(user, change.scriptureThemeId);
    if (change.slidesThemeId) await this.themes.assertCanUse(user, change.slidesThemeId);
    // Who owns it is its owners' to change, not someone who manages it by a role (issue #322).
    if (change.owner && !manages(user, { ...(await this.scopeOf(user)), managedTeams: new Set(), managedOrganizations: new Set() }, screen)) throw new ForbiddenException("Only the screen's owners give it to someone else");
    const owner = change.owner ? await this.ownerFor(user, change.owner) : null;
    // Following a location (issue #320): the one given, or the one it had; checked against its owner (maybe the new one).
    const setMode = change.setMode ?? (change.setlistId ? "FIXED" : screen.setMode);
    const locationId = setMode === "LOCATION" ? await this.assertLocation(owner ?? screen, change.locationId ?? screen.locationId ?? undefined) : change.locationId === null ? null : undefined;
    // Its room (issue #566): one of that location's; another location (or none) leaves the old room behind.
    const roomId =
      change.roomId === null || locationId === null
        ? null
        : change.roomId !== undefined
          ? await this.assertRoom(locationId ?? screen.locationId ?? "", change.roomId)
          : locationId !== undefined && locationId !== screen.locationId
            ? null
            : undefined;
    // A screen on wheels (issue #566): one of its owner's resources, and no other screen's.
    const resourceId = change.resourceId ? await this.assertResource(owner ?? screen, change.resourceId, screen.id) : change.resourceId;
    const teams = await this.teamsChange(screen, owner, change);
    let updated = await this.prisma.client.screen.update({
      where: { id: screen.id },
      data: {
        ...(owner ?? {}),
        ...(change.name !== undefined && { name: change.name }),
        ...(change.mode !== undefined && { mode: change.mode }),
        ...(change.hiddenLayers !== undefined && { hiddenLayers: [...new Set(change.hiddenLayers)] }),
        ...(change.effects !== undefined && { effects: change.effects }),
        ...(change.remoteKeys !== undefined && { remoteKeys: change.remoteKeys }),
        ...(change.blackOut !== undefined && { blackOut: change.blackOut }),
        // Extended (issue #284): for this long from now.
        ...(change.lasts !== undefined && { expiresAt: screenPairingEnds(change.lasts) }),
        ...(change.setlistId !== undefined && { setlistId: change.setlistId, setByUserId: change.setlistId ? user.id : null, setlistPickedOn: null }),
        // A set put on it is fixed; the day's set is worked out when it next loads (issue #274).
        ...(change.setMode !== undefined ? { setMode: change.setMode, ...(change.setMode === "DAY" && change.setlistId === undefined && { setlistPickedOn: null }) } : change.setlistId ? { setMode: "FIXED" as const } : {}),
        ...(locationId !== undefined && { locationId }),
        ...(roomId !== undefined && { roomId }),
        ...(resourceId !== undefined && { resourceId }),
        // Its set changed in its settings while borrowed (issue #480): that's what it shows now, nothing to give back.
        ...((change.setlistId !== undefined || change.setMode !== undefined || change.locationId !== undefined || change.roomId !== undefined) && NOT_BORROWED),
        ...lookChange(change),
        ...scriptureLookChange(change),
        ...slidesLookChange(change),
        ...teams,
      },
      select: SCREEN_SELECT,
    });
    if (updated.setMode === "LOCATION") updated = await this.followLocation(updated);
    await redis().publish(SCREEN_CHANNEL, screen.id);
    return present(updated, canManage, true);
  }

  /**
   * Who uses an organisation's screen (issue #623), as changed: its allowed
   * teams and approving team, the organisation's own. Given to an
   * organisation by a team, that team stays allowed; given to anyone else,
   * it has none.
   */
  private async teamsChange(screen: Owned & { id: string }, owner: Owned | null, change: { allowedTeamIds?: string[]; approvingTeamId?: string | null }) {
    const organizationId = (owner ?? screen).ownerOrganizationId;
    if (!organizationId) {
      if (change.allowedTeamIds?.length || change.approvingTeamId) throw new BadRequestException(["Only an organisation's screen has allowed teams and an approving team"]);
      return owner && screen.ownerOrganizationId ? { allowedTeams: { set: [] }, approvingTeamId: null } : {};
    }
    const asked = [...new Set([...(change.allowedTeamIds ?? []), ...(change.approvingTeamId ? [change.approvingTeamId] : [])])];
    if (asked.length) {
      const found = await this.prisma.client.team.count({ where: { id: { in: asked }, organizationId } });
      if (found !== asked.length) throw new BadRequestException(["allowedTeamIds and approvingTeamId must be the organisation's teams"]);
    }
    const allowed = change.allowedTeamIds ?? (owner && screen.ownerTeamId ? [screen.ownerTeamId] : undefined);
    return {
      ...(allowed !== undefined && { allowedTeams: { set: [...new Set(allowed)].map((id) => ({ id })) } }),
      ...(change.approvingTeamId !== undefined && { approvingTeamId: change.approvingTeamId }),
    };
  }

  /**
   * The screens the user may borrow for a set (issue #480): those they may
   * use or manage - theirs, their teams' and organisations' - that show
   * another set now, or none. Not a Pulse: it runs its set's session. With
   * `all` (issue #786, Show on a screen), also those showing it already.
   */
  async borrowable(user: AuthenticatedUser, setlistId: string, all = false) {
    await this.assertCanPresent(user, setlistId);
    const scope = await this.scopeOf(user);
    const screens = await this.prisma.client.screen.findMany({
      where: {
        AND: [
          { OR: [{ ownerUserId: user.id }, { ownerTeamId: { in: [...scope.teams, ...scope.managedTeams] } }, { ownerOrganizationId: { in: [...scope.organizations, ...scope.managedOrganizations] } }] },
          { kind: "SCREEN" },
          notEnded(),
        ],
      },
      select: SCREEN_SELECT,
      orderBy: { name: "asc" },
    });
    // An organisation's: only those its teams are allowed on, or asked for now (issue #623).
    const usable = screens.filter((screen) => manages(user, scope, screen) || uses(user, scope, screen));
    const found = await withOnline(usable.map((screen) => present(screen, manages(user, scope, screen), true)));
    // Kept on a screen that shows another of its pairings (issue #786), it isn't showing the set, whatever set it's on.
    return all ? found : found.filter((screen) => screen.setlistId !== setlistId || screen.standby);
  }

  /**
   * A screen borrowed for a set (issue #480): it shows the set, read as the
   * user, for `hours`, then what it showed before - kept, even when it's
   * borrowed again meanwhile. Whoever may put a set on it (its managers, its
   * team's or organisation's members), for a set they can edit.
   * On a screen showing another of its pairings (issue #786), it switches to
   * this one. While someone else presents on that screen, it's refused
   * (SCREEN_BUSY) unless `takeOver`; never saying who or what, which may be
   * another pairing's.
   */
  async borrow(user: AuthenticatedUser, screenId: string, { setlistId, hours = 3, takeOver = false }: { setlistId: string; hours?: number; takeOver?: boolean }) {
    const screen = await this.prisma.client.screen.findUnique({ where: { id: screenId }, select: { ...SCREEN_SELECT, borrowedFrom: true } });
    if (!screen || ended(screen)) throw new NotFoundException("Screen not found");
    const scope = await this.scopeOf(user);
    if (!manages(user, scope, screen) && !uses(user, scope, screen)) throw new NotFoundException("Screen not found");
    if (screen.kind === "PULSE") throw new BadRequestException(["A Pulse runs its own set's session: it isn't borrowed"]);
    await this.assertCanPresent(user, setlistId);
    const instead = await shownInstead(screen.id);
    if (!takeOver && (await this.busy(user, screen, instead, setlistId))) throw new ConflictException({ code: "SCREEN_BUSY", message: "Someone else is presenting on this screen" });
    const from: BorrowedFrom = screen.borrowedUntil && screen.borrowedFrom ? (screen.borrowedFrom as unknown as BorrowedFrom) : { setlistId: screen.setlistId, setMode: screen.setMode, setByUserId: screen.setByUserId, locationId: screen.locationId, setlistPickedOn: screen.setlistPickedOn };
    const updated = await this.prisma.client.screen.update({
      where: { id: screen.id },
      data: { setlistId, setMode: "FIXED", setByUserId: user.id, setlistPickedOn: null, borrowedUntil: new Date(Date.now() + hours * 3600_000), borrowedFrom: from as unknown as object },
      select: SCREEN_SELECT,
    });
    await redis().publish(SCREEN_CHANNEL, screen.id);
    if (instead) await redis().publish(SCREEN_CHANNEL, `show:${screen.id}`);
    return present(updated, manages(user, scope, screen), true);
  }

  /** Whether someone else presents another set on the screen now (issue #786): the pairing it shows - `instead` of this one, or this one while it's connected. */
  private async busy(user: AuthenticatedUser, screen: { id: string; setlistId: string | null }, instead: string | null, setlistId: string): Promise<boolean> {
    const online = !!instead || !!(await redis().get(screenOnlineKey(screen.id)));
    if (!online) return false;
    const shown = instead ? (await this.prisma.client.screen.findUnique({ where: { id: instead }, select: { setlistId: true } }))?.setlistId : screen.setlistId;
    return !!shown && shown !== setlistId && presentedByOther(shown, user.id);
  }

  /** A borrowed screen given back now (issue #480): by whoever may use it, or present the set it was borrowed for. */
  async giveBack(user: AuthenticatedUser, screenId: string): Promise<void> {
    const { screen } = await this.changeable(user, screenId);
    if (!screen.borrowedUntil) return;
    await giveBackScreen(this.prisma, screen.id);
  }

  /**
   * Shown a pairing code again (issue #284), on the screen itself: someone
   * else pairs it to a profile of their own, kept beside this one; the screen
   * switches between them from its menu.
   */
  async pairAgain(user: AuthenticatedUser, screenId: string): Promise<void> {
    const { screen, canManage } = await this.changeable(user, screenId);
    if (!canManage) throw new ForbiddenException("Only whoever manages this screen shows a code on it again");
    if (screen.kind === "PULSE") throw new BadRequestException("A Pulse is paired to one owner: pair another Pulse");
    await redis().publish(SCREEN_CHANNEL, `pair:${screen.id}`);
  }

  async remove(user: AuthenticatedUser, screenId: string): Promise<void> {
    const { screen, canManage } = await this.changeable(user, screenId);
    if (!canManage) throw new ForbiddenException("Only whoever manages this screen disconnects it");
    await this.prisma.client.screen.delete({ where: { id: screen.id } });
    await redis().publish(SCREEN_CHANNEL, screen.id);
  }

  /** The teams and organisations the user is in, and those they run. */
  private async scopeOf(user: AuthenticatedUser): Promise<Scope> {
    const [teams, organizations] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id }, select: { teamId: true, role: true } }),
      this.prisma.client.organizationMembership.findMany({ where: { userId: user.id }, select: { organizationId: true, role: true } }),
    ]);
    const memberOf = { teams: new Set(teams.map((one) => one.teamId)), organizations: new Set(organizations.map((one) => one.organizationId)) };
    // A role that manages screens (issue #322): theirs to manage as their admins' are.
    const managed = await screenManagerScope(this.prisma.client, user.id, memberOf);
    return {
      ...memberOf,
      // An organisation's screens their teams asked for, approved for now (issue #623).
      granted: await grantedScreens(this.prisma.client, [...memberOf.teams]),
      adminTeams: new Set(teams.filter((one) => one.role === "ADMIN").map((one) => one.teamId)),
      adminOrganizations: new Set(organizations.filter((one) => one.role === "ADMIN").map((one) => one.organizationId)),
      managedTeams: managed.teams,
      managedOrganizations: managed.organizations,
    };
  }

  /** The teams and organisations a screen paired by the user can be given (issue #322): theirs to run, or whose screens they manage by a role. */
  async pairingOwners(user: AuthenticatedUser): Promise<{ teams: { id: string; name: string }[]; organizations: { id: string; name: string }[] }> {
    const scope = await this.scopeOf(user);
    const [teams, organizations] = await Promise.all([
      this.prisma.client.team.findMany({ where: { id: { in: [...scope.adminTeams, ...scope.managedTeams] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.client.organization.findMany({ where: { id: { in: [...scope.adminOrganizations, ...scope.managedOrganizations] } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return { teams, organizations };
  }

  /**
   * The owner a screen is given: the user, or a team or organisation they
   * run - or, when it's paired, one whose screens they manage by a role
   * (issue #322), who never move a screen to another owner.
   */
  private async ownerFor(user: AuthenticatedUser, owner: ScreenOwnerRequest | undefined, pairing = false) {
    if (!owner || owner.kind === "user") return { ownerUserId: user.id, ownerTeamId: null, ownerOrganizationId: null };
    const scope = await this.scopeOf(user);
    if (owner.kind === "team") {
      if (!user.isGlobalAdmin && !scope.adminTeams.has(owner.id!) && !(pairing && scope.managedTeams.has(owner.id!))) throw new ForbiddenException("Only a team's admins, or whoever manages its screens, give it a screen");
      return { ownerUserId: null, ownerTeamId: owner.id!, ownerOrganizationId: null };
    }
    if (!user.isGlobalAdmin && !scope.adminOrganizations.has(owner.id!) && !(pairing && scope.managedOrganizations.has(owner.id!))) throw new ForbiddenException("Only an organisation's admins, or whoever manages its screens, give it a screen");
    return { ownerUserId: null, ownerTeamId: null, ownerOrganizationId: owner.id! };
  }

  /** A screen the user may change: one they may use (its managers, its team's or organisation's members), or that shows a set they lead. */
  private async changeable(user: AuthenticatedUser, screenId: string) {
    const screen = await this.prisma.client.screen.findUnique({ where: { id: screenId }, select: SCREEN_SELECT });
    if (!screen || ended(screen)) throw new NotFoundException("Screen not found");
    const scope = await this.scopeOf(user);
    const canManage = manages(user, scope, screen);
    if (canManage || uses(user, scope, screen)) return { screen, canManage };
    if (screen.setlistId && !followsAlone(user, screen.ownerUserId, screen.setMode) && (await this.canPresent(user, screen.setlistId))) return { screen, canManage: false };
    throw new NotFoundException("Screen not found");
  }

  private async canPresent(user: AuthenticatedUser, setlistId: string): Promise<boolean> {
    const set = await this.prisma.client.setlist.findUnique({ where: { id: setlistId }, select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    return !!set && (await this.access.access(user, set)).canEdit;
  }

  /** Who sees a set's screens (issue #358): who leads it, or runs its screens by a role. */
  /** Whoever edits the set, or runs its screens by a role. */
  async assertCanWatch(user: AuthenticatedUser, setlistId: string) {
    const { set, access } = await this.access.findViewable(user, setlistId);
    if (access.canEdit || (await capabilitiesIn(this.prisma.client, user.id, set.ownerTeamId)).canOperateScreens) return;
    throw new ForbiddenException("Only someone who can edit the set, or runs its screens, sees them");
  }

  /** Who leads the set - can edit it - shows it on screens (they lead its sync session too). */
  private async assertCanPresent(user: AuthenticatedUser, setlistId: string) {
    if (!(await this.canPresent(user, setlistId))) throw new ForbiddenException("Only someone who can edit the set shows it on a screen");
  }

  private async waiting(input: string): Promise<{ code: string; pairingId: string; pairing: Pairing }> {
    const code = normalizeScreenCode(String(input ?? ""));
    if (!code) throw new BadRequestException("code must be 6 letters and digits, as the screen shows it");
    const pairingId = await redis().get(codeKey(code));
    const raw = pairingId ? await redis().get(pairingKey(pairingId)) : null;
    if (!pairingId || !raw) throw new NotFoundException("No screen is showing this code: check it, or show a new one");
    return { code, pairingId, pairing: JSON.parse(raw) as Pairing };
  }

  /** Someone a set is read as, for a screen or a phone; null once banned or deleted. */
  async reader(userId: string | null): Promise<AuthenticatedUser | null> {
    if (!userId) return null;
    const user = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { id: true, email: true, isGlobalAdmin: true, bannedAt: true, deletedAt: true } });
    if (!user || user.bannedAt || user.deletedAt) return null;
    const { canReview } = await capabilitiesOf(this.prisma.client, user.id);
    return { id: user.id, email: user.email, isGlobalAdmin: user.isGlobalAdmin, isReviewer: canReview };
  }

  /** Each song's credits, for its first and last slides: who wrote it, its copyright and CCLI number. */
  async credits(songVersionIds: string[]) {
    const songs = await this.prisma.client.songVersion.findMany({
      where: { id: { in: songVersionIds } },
      select: {
        id: true,
        copyright: true,
        copyrightYear: true,
        ccli: true,
        contributors: { where: { roles: { hasSome: ["AUTHOR", "COMPOSER", "LYRICIST", "TRANSLATOR", "ADAPTOR"] } }, orderBy: { displayOrder: "asc" }, select: { source: true, user: { select: { displayName: true } } } },
      },
    });
    return Object.fromEntries(
      songs.map((song) => [
        song.id,
        {
          writers: song.contributors.map((contributor) => contributor.source ?? contributor.user?.displayName ?? "").filter(Boolean),
          copyright: song.copyright ? `© ${song.copyrightYear ? `${song.copyrightYear} ` : ""}${song.copyright}` : null,
          ccli: song.ccli ?? null,
        },
      ]),
    );
  }
}

interface Scope {
  teams: Set<string>;
  adminTeams: Set<string>;
  organizations: Set<string>;
  adminOrganizations: Set<string>;
  /** Those whose screens they manage by a role (issue #322): as their admins do, but never giving one to another owner. */
  managedTeams: Set<string>;
  managedOrganizations: Set<string>;
  /** An organisation's screens they use now by a request approved for one of their teams' dates (issue #623). */
  granted: Set<string>;
}
type Owned = { ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null };

/** Its person, its team's admins, its organisation's admins, whoever manages them by a role (issue #322), global admins. */
const manages = (user: AuthenticatedUser, scope: Scope, screen: Owned) =>
  user.isGlobalAdmin ||
  screen.ownerUserId === user.id ||
  (!!screen.ownerTeamId && scope.adminTeams.has(screen.ownerTeamId)) ||
  (!!screen.ownerOrganizationId && scope.adminOrganizations.has(screen.ownerOrganizationId)) ||
  (!!screen.ownerTeamId && scope.managedTeams.has(screen.ownerTeamId)) ||
  (!!screen.ownerOrganizationId && scope.managedOrganizations.has(screen.ownerOrganizationId));

/**
 * Who puts their sets on it: its team's members; an organisation's screen
 * (issue #623), the members of its allowed teams and of its approving team,
 * and those of a team whose request is approved for a date on now.
 */
const uses = (_user: AuthenticatedUser, scope: Scope, screen: Owned & ScreenTeams & { id: string }) =>
  (!!screen.ownerTeamId && scope.teams.has(screen.ownerTeamId)) || (!!screen.ownerOrganizationId && (usesAlways(scope, screen) || scope.granted.has(screen.id)));

/** Someone else's own screen on its day's set (issue #786): it follows their teams' sets by itself, so leading one of those sets doesn't make it one's to change. */
const followsAlone = (user: AuthenticatedUser, ownerUserId: string | null, setMode: SetMode) => setMode === "DAY" && !!ownerUserId && ownerUserId !== user.id;

/** An organisation's screen one of their teams is allowed on, without asking (issue #623). */
const usesAlways = (scope: Scope, screen: ScreenTeams) => [...scope.teams].some((teamId) => teamAllowed(screen, teamId));

/**
 * Which of the screens are connected now (issue #267), and, for who manages
 * them, each one's latest report about itself with its tier (issue #286).
 */
async function withOnline<T extends { id: string; canManage: boolean }>(screens: T[]): Promise<(T & { online: boolean; standby: boolean; report: (ScreenReport & { at: string; tier: ScreenTier }) | null })[]> {
  if (screens.length === 0) return [];
  const keys = [...screens.map((screen) => screenOnlineKey(screen.id)), ...screens.map((screen) => screenReportKey(screen.id)), ...screens.map((screen) => screenStandbyKey(screen.id))];
  const values = await redis()
    .mget(keys)
    .catch(() => [] as (string | null)[]);
  return screens.map((screen, i) => ({ ...screen, online: values[i] === "1", standby: !!values[2 * screens.length + i], report: screen.canManage ? storedReport(values[screens.length + i]) : null }));
}

function storedReport(json: string | null | undefined): (ScreenReport & { at: string; tier: ScreenTier }) | null {
  if (!json) return null;
  try {
    const stored = JSON.parse(json) as { at?: unknown };
    const report = readScreenReport(stored);
    return report && typeof stored.at === "string" ? { ...report, at: stored.at, tier: screenTier(report) } : null;
  } catch {
    return null;
  }
}

function present(
  screen: Owned & {
    id: string;
    name: string;
    mode: ScreenMode;
    setlistId: string | null;
    themeId: string | null;
    themeTemplate: string | null;
    scriptureThemeId: string | null;
    scriptureThemeTemplate: string | null;
    slidesThemeId?: string | null;
    slidesThemeTemplate?: string | null;
    hiddenLayers: string[];
    effects: boolean;
    remoteKeys?: boolean;
    blackOut?: boolean;
    expiresAt: Date | null;
    lastSeenAt: Date | null;
    setMode: SetMode;
    kind: ScreenKind;
    location: { id: string; name: string } | null;
    room?: { id: string; name: string } | null;
    resource?: { id: string; name: string } | null;
    createdAt: Date;
    borrowedUntil?: Date | null;
    setBy?: { displayName: string } | null;
    owner: { displayName: string } | null;
    ownerTeam: { name: string } | null;
    ownerOrganization: { name: string } | null;
    setlist: { id: string; name: string | null; eventDate: Date | null; eventDates?: { id: string }[] } | null;
    approvingTeam?: { id: string; name: string } | null;
    allowedTeams?: { id: string; name: string }[];
  },
  canManage = false,
  canUse = canManage,
) {
  const owner = screen.ownerTeamId
    ? { kind: "team" as const, id: screen.ownerTeamId, name: screen.ownerTeam?.name ?? "" }
    : screen.ownerOrganizationId
      ? { kind: "organization" as const, id: screen.ownerOrganizationId, name: screen.ownerOrganization?.name ?? "" }
      : { kind: "user" as const, id: screen.ownerUserId ?? "", name: screen.owner?.displayName ?? "" };
  return {
    id: screen.id,
    owner,
    canManage,
    name: screen.name,
    mode: screen.mode,
    setlistId: screen.setlistId,
    setlist: screen.setlist ? { id: screen.setlist.id, name: screen.setlist.name, eventDate: screen.setlist.eventDate ? screen.setlist.eventDate.toISOString().slice(0, 10) : null, fromEvent: (screen.setlist.eventDates ?? []).length > 0 } : null,
    lastSeenAt: screen.lastSeenAt?.toISOString() ?? null,
    setMode: screen.setMode,
    kind: screen.kind,
    location: screen.location ? { id: screen.location.id, name: screen.location.name } : null,
    room: screen.room ?? null,
    resource: screen.resource ?? null,
    createdAt: screen.createdAt.toISOString(),
    themeId: screen.themeId,
    themeTemplate: screen.themeTemplate,
    scriptureThemeId: screen.scriptureThemeId,
    scriptureThemeTemplate: screen.scriptureThemeTemplate,
    slidesThemeId: screen.slidesThemeId ?? null,
    slidesThemeTemplate: screen.slidesThemeTemplate ?? null,
    hiddenLayers: SCREEN_SWITCHABLE_LAYERS.filter((layer) => screen.hiddenLayers.includes(layer)),
    effects: screen.effects,
    remoteKeys: !!screen.remoteKeys,
    blackOut: screen.blackOut !== false,
    expiresAt: screen.expiresAt?.toISOString() ?? null,
    // Borrowed for its set (issue #480): until when, and by whom.
    borrowed: screen.borrowedUntil ? { until: screen.borrowedUntil.toISOString(), by: screen.setBy?.displayName ?? "" } : null,
    // An organisation's (issue #623): whether the viewer may put a set on it now, its allowed teams and approving team.
    canUse,
    allowedTeams: screen.ownerOrganizationId ? (screen.allowedTeams ?? []) : [],
    approvingTeam: screen.ownerOrganizationId ? (screen.approvingTeam ?? null) : null,
  };
}

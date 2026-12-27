import { SCREEN_LOOK_KINDS, type ScreenLookKind } from "@oneverse/core";
import type { PrismaService } from "../prisma/prisma.service.js";
import { TEMPLATE_PARTS_SELECT, type TemplateParts } from "./screen-templates.js";

/** A template a screen has: a saved one, or a built-in one by its id; neither, its default for that kind. */
export interface TemplatePick {
  themeId: string | null;
  themeTemplate: string | null;
}

/** A screen's templates for one set alone (issue #1025), as `Screen.tempLook` keeps them. */
export type TempLook = { setlistId: string; until: string } & Partial<Record<ScreenLookKind, TemplatePick>>;

/** They last this long at most: over by the next service, whoever forgot them. */
const TEMP_LOOK_MS = 12 * 3600_000;

/** Which columns hold a screen's own template for each kind of item. */
export const LOOK_COLUMNS = {
  songs: { id: "themeId", builtIn: "themeTemplate", theme: "theme" },
  scripture: { id: "scriptureThemeId", builtIn: "scriptureThemeTemplate", theme: "scriptureTheme" },
  slides: { id: "slidesThemeId", builtIn: "slidesThemeTemplate", theme: "slidesTheme" },
} as const satisfies Record<ScreenLookKind, { id: string; builtIn: string; theme: string }>;

/** What's changed for the set the screen shows now; null when nothing is, it shows another, or it's been long enough. */
export function readTempLook(screen: { setlistId: string | null; tempLook: unknown }, now = Date.now()): TempLook | null {
  const look = screen.tempLook as TempLook | null;
  if (!look || typeof look !== "object" || look.setlistId !== screen.setlistId || !(Date.parse(look.until) > now)) return null;
  return SCREEN_LOOK_KINDS.some((kind) => look[kind]) ? look : null;
}

/** The screen's changes with one more: its template of that kind for this set, or (null) its own again. Null: none left. */
export function changedTempLook(screen: { setlistId: string | null; tempLook: unknown }, setlistId: string, kind: ScreenLookKind, pick: TemplatePick | null, now = Date.now()): TempLook | null {
  const { [kind]: _before, ...rest } = readTempLook(screen, now) ?? { setlistId, until: "" };
  const next = { ...rest, setlistId, until: new Date(now + TEMP_LOOK_MS).toISOString(), ...(pick && { [kind]: pick }) } as TempLook;
  return SCREEN_LOOK_KINDS.some((one) => next[one]) ? next : null;
}

type Theme = TemplateParts & { name: string };
type Looks = { setlistId: string | null; tempLook: unknown; themeTemplate: string | null; scriptureThemeTemplate: string | null; slidesThemeTemplate: string | null; theme: Theme | null; scriptureTheme: Theme | null; slidesTheme: Theme | null };

/** Each screen with the templates changed for its set in place of its own; a saved one deleted since is the screen's own again. */
export async function withTempLooks<T extends Looks>(prisma: PrismaService, screens: T[]): Promise<T[]> {
  const looks = screens.map((screen) => readTempLook(screen));
  const ids = [...new Set(looks.flatMap((look) => SCREEN_LOOK_KINDS.flatMap((kind) => look?.[kind]?.themeId ?? [])))];
  const saved = new Map((ids.length ? await prisma.client.screenTheme.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, ...TEMPLATE_PARTS_SELECT } }) : []).map((theme) => [theme.id, theme]));
  return screens.map((screen, index) => {
    const look = looks[index];
    if (!look) return screen;
    const changed: Record<string, unknown> = {};
    for (const kind of SCREEN_LOOK_KINDS) {
      const pick = look[kind];
      const theme = pick?.themeId ? saved.get(pick.themeId) : null;
      if (!pick || (pick.themeId && !theme)) continue;
      changed[LOOK_COLUMNS[kind].theme] = theme;
      changed[LOOK_COLUMNS[kind].builtIn] = pick.themeTemplate;
      // One paired to show the chart shows the template picked instead.
      if (kind === "songs") changed.mode = "LYRICS";
    }
    return { ...screen, ...changed };
  });
}

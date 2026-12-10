import "../zod-config.js";
import { z } from "zod";
import {
  SCREEN_CONTENT_SHOWS,
  SCREEN_MASKS_MAX,
  SCREEN_THEME_TEMPLATES,
  ScreenMaskSchema,
  ScreenThemeRequestSchema,
  ScreenThemeSchema,
  resolveEffects,
  resolveGrid,
  resolveScreenTheme,
  screenEffectsSchema,
  screenReactsSchema,
  screenTitleWidgets,
  type ScreenTheme,
} from "./theme.js";

/**
 * A template's parts (issue #281), each saved and edited on its own: the
 * content theme (what the words look like and how they come and go, the
 * lyrics or the chord chart), the background theme (the base, the video
 * input, the background and how much each of its inputs answers effects)
 * and effects (the background's reactions to the words, the words' own
 * animation). A template combines one of each with its tags and layout
 * (widgets, masks); composeScreenTheme makes what a screen draws.
 */

export const SCREEN_CONTENT_SCHEMA = "screen-content/v1";
export const SCREEN_BACKGROUND_SCHEMA = "screen-background/v1";
export const SCREEN_EFFECTS_SCHEMA = "screen-effects/v1";
export const SCREEN_TEMPLATE_SCHEMA = "screen-template/v1";

/** What a template is for, to find it (issue #281); its names are in the locale files (`screens.tags.<tag>`). */
export const SCREEN_TEMPLATE_TAGS = ["audience", "stage", "presentation", "lyrics", "chords", "signage", "scripture"] as const;
/** What a template is made for (issue #402): what the editor offers and previews with, and which templates come first where one is picked. None: anything. */
export const SCREEN_CONTENT_KINDS = ["songs", "scripture", "slides"] as const;
export type ScreenContentKind = (typeof SCREEN_CONTENT_KINDS)[number];
/** How many verses of a passage a template puts on a slide (issue #310), at most. */
export const SCREEN_VERSES_PER_SLIDE_MAX = 10;

/** How a passage is cut into slides (issue #485): a number of verses a slide, or as many whole verses as fill one. */
export const PASSAGE_SPLITS = ["verses", "fill"] as const;
/** When a passage's slide shows its verses' numbers (issue #485): with several verses on it (as before), always, never. */
export const PASSAGE_NUMBERS = ["several", "always", "never"] as const;
export const PASSAGE_LINES_LIMITS = { min: 1, max: 12 } as const;
export const PASSAGE_LINE_LENGTH_LIMITS = { min: 16, max: 90 } as const;

/**
 * How a template cuts a passage into slides (issue #485), beside its verses
 * per slide. Every client cuts a passage the same way from these
 * (passageSlides), so only "this item, slide N" crosses the network.
 */
function passageLayoutSchema(strict: boolean) {
  const object = strict ? z.strictObject : z.object;
  return object({
    split: z.enum(PASSAGE_SPLITS).default("verses"),
    /** Lines on a slide, at most; null: 4 a verse, 10 at most (by verses), 6 (filling). */
    lines: z.number().int().min(PASSAGE_LINES_LIMITS.min).max(PASSAGE_LINES_LIMITS.max).nullable().default(null),
    /** Characters on a line, at most (a longer word keeps its own line). */
    lineLength: z.number().int().min(PASSAGE_LINE_LENGTH_LIMITS.min).max(PASSAGE_LINE_LENGTH_LIMITS.max).default(44),
    /** Each verse starts a line of its own. */
    verseLines: z.boolean().default(false),
    /** A verse too long for a slide goes on at the end of a sentence, when there's one late enough on it. */
    sentences: z.boolean().default(false),
    numbers: z.enum(PASSAGE_NUMBERS).default("several"),
  });
}
export const PassageLayoutSchema = passageLayoutSchema(false);
export type PassageLayout = z.output<typeof PassageLayoutSchema>;
export type ScreenTemplateTag = (typeof SCREEN_TEMPLATE_TAGS)[number];
export const SCREEN_PART_KINDS = ["content", "background", "effects"] as const;
export type ScreenPartKind = (typeof SCREEN_PART_KINDS)[number];

/**
 * A template's tweaks to its parts (issue #428): what it sets differently
 * from the content theme, the background theme or the effects it uses,
 * without changing them - two levels deep, as the part is written
 * (`{ text: { color } }`, `{ background: { colors, motion } }`); a setting it
 * doesn't name stays the part's, and follows it when the part changes.
 */
const tweak = z.record(z.string().max(40), z.unknown());
const screenTweaksSchema = z
  .strictObject({ content: tweak.optional(), background: tweak.optional(), effects: tweak.optional() })
  .refine((tweaks) => JSON.stringify(tweaks).length <= 20_000, "tweaks must be at most 20 KB")
  .prefault({});
export type ScreenTweaks = Partial<Record<"content" | "background" | "effects", Record<string, unknown>>>;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

/** A part with a template's tweaks over it (issue #428): a group's settings one by one, anything else whole. */
export function applyScreenTweaks(part: unknown, tweaks: unknown): unknown {
  if (!isRecord(tweaks) || Object.keys(tweaks).length === 0) return part;
  const merged: Record<string, unknown> = { ...(isRecord(part) ? part : {}) };
  for (const [key, value] of Object.entries(tweaks)) {
    if (key === "$schema" || value === undefined) continue;
    merged[key] = isRecord(value) && isRecord(merged[key]) ? { ...(merged[key] as Record<string, unknown>), ...value } : value;
  }
  return merged;
}

/** What a part as it's set now differs by from the part it started as (issue #428): the tweaks that, applied to the second, give the first. Both read the same way (every setting there). */
export function screenTweaksBetween(now: unknown, part: unknown): Record<string, unknown> {
  const tweaks: Record<string, unknown> = {};
  if (!isRecord(now)) return tweaks;
  const before = isRecord(part) ? part : {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const [key, value] of Object.entries(now)) {
    if (key === "$schema" || value === undefined || same(value, before[key])) continue;
    const old = before[key];
    if (isRecord(value) && isRecord(old)) {
      const group: Record<string, unknown> = {};
      for (const [name, one] of Object.entries(value)) if (one !== undefined && !same(one, old[name])) group[name] = one;
      // A setting the part has and this hasn't can't be said setting by setting: the whole group then.
      tweaks[key] = Object.keys(old).some((name) => old[name] !== undefined && value[name] === undefined) ? value : group;
    } else tweaks[key] = value;
  }
  return tweaks;
}

function contentSchema(strict: boolean) {
  const theme = strict ? ScreenThemeRequestSchema.shape : ScreenThemeSchema.shape;
  const object = strict ? z.strictObject : z.object;
  return object({
    $schema: z.literal(SCREEN_CONTENT_SCHEMA).default(SCREEN_CONTENT_SCHEMA),
    shows: z.enum(SCREEN_CONTENT_SHOWS).default("lyrics"),
    text: theme.text,
    lines: theme.lines,
    layout: theme.layout,
    title: theme.title,
    credits: theme.credits,
    motion: theme.motion,
    chords: theme.chords,
    verses: theme.verses,
    display: theme.display,
    sections: theme.sections,
  });
}

function backgroundSchema(strict: boolean) {
  const theme = strict ? ScreenThemeRequestSchema.shape : ScreenThemeSchema.shape;
  const object = strict ? z.strictObject : z.object;
  return object({
    $schema: z.literal(SCREEN_BACKGROUND_SCHEMA).default(SCREEN_BACKGROUND_SCHEMA),
    base: theme.base,
    video: theme.video,
    background: theme.background,
    reacts: screenReactsSchema(strict).prefault({}),
  });
}

function effectsSchema(strict: boolean) {
  return screenEffectsSchema(strict).extend({ $schema: z.literal(SCREEN_EFFECTS_SCHEMA).default(SCREEN_EFFECTS_SCHEMA) });
}

/**
 * A template's own document: its tags and layout - the widget grid and the
 * masks - and how many verses of a passage go on a slide (issue #310). Its
 * parts are referred to beside it.
 */
function templateSchema(strict: boolean) {
  const theme = strict ? ScreenThemeRequestSchema.shape : ScreenThemeSchema.shape;
  const object = strict ? z.strictObject : z.object;
  return object({
    $schema: z.literal(SCREEN_TEMPLATE_SCHEMA).default(SCREEN_TEMPLATE_SCHEMA),
    tags: z.array(z.enum(SCREEN_TEMPLATE_TAGS)).max(SCREEN_TEMPLATE_TAGS.length).default([]),
    grid: theme.grid,
    masks: theme.masks,
    versesPerSlide: z.number().int().min(1).max(SCREEN_VERSES_PER_SLIDE_MAX).default(1),
    /** How it cuts a passage into slides beyond that (issue #485). */
    passages: passageLayoutSchema(strict).prefault({}),
    /**
     * The song's title and credits are widgets in the grid (issue #398). A
     * template from before has its content theme's made widgets when it's
     * read (screenTitleWidgets); saved again, it has them as widgets.
     */
    titleWidgets: z.boolean().default(false),
    /** What it's made for (issue #402); none: anything. It never stops a screen showing something else with it. */
    madeFor: z.array(z.enum(SCREEN_CONTENT_KINDS)).max(SCREEN_CONTENT_KINDS.length).default([]),
    /** What it sets differently from its parts (issue #428), without changing them. */
    tweaks: screenTweaksSchema,
    /**
     * Its parts as they were when it was saved, tweaks included (issue #428):
     * what its screens draw, whatever happens to the parts afterwards. Left
     * out (a template from before, a part just picked): the part as it is.
     */
    look: object({ content: contentSchema(strict).optional(), background: backgroundSchema(strict).optional(), effects: effectsSchema(strict).optional() }).prefault({}),
  });
}

export const ScreenContentThemeSchema = contentSchema(false);
export const ScreenContentThemeRequestSchema = contentSchema(true);
export const ScreenBackgroundThemeSchema = backgroundSchema(false);
export const ScreenBackgroundThemeRequestSchema = backgroundSchema(true);
export const ScreenEffectsSchema = effectsSchema(false);
export const ScreenEffectsRequestSchema = effectsSchema(true);
export const ScreenTemplateSchema = templateSchema(false);
export const ScreenTemplateRequestSchema = templateSchema(true);

export type ScreenContentTheme = z.output<typeof ScreenContentThemeSchema>;
export type ScreenBackgroundTheme = z.output<typeof ScreenBackgroundThemeSchema>;
export type ScreenEffects = z.output<typeof ScreenEffectsSchema>;
export type ScreenTemplateLayout = z.output<typeof ScreenTemplateSchema>;
export type ScreenPart = ScreenContentTheme | ScreenBackgroundTheme | ScreenEffects;

/** A part's document as the API takes it, by kind. */
export const SCREEN_PART_REQUEST_SCHEMAS = { content: ScreenContentThemeRequestSchema, background: ScreenBackgroundThemeRequestSchema, effects: ScreenEffectsRequestSchema } as const;

/** Reads a document part by part: one it can't read falls back to that part's defaults, the rest stays. Never throws. */
function readByPart<T>(schema: z.ZodType<T>, shape: Record<string, z.ZodType>, input: unknown, special: Record<string, (value: unknown) => unknown> = {}): T {
  const whole = schema.safeParse(input && typeof input === "object" ? input : {});
  if (whole.success) return whole.data;
  const parts = input as Record<string, unknown>;
  const read: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) {
    if (key === "$schema" || parts[key] === undefined) continue;
    if (special[key]) {
      read[key] = special[key](parts[key]);
      continue;
    }
    const one = shape[key]!.safeParse(parts[key]);
    if (one.success) read[key] = one.data;
  }
  return schema.parse(read);
}

/** A content theme as a client reads it: a part it can't read falls back to its defaults. Never throws. */
export function readScreenContentTheme(input: unknown): ScreenContentTheme {
  return readByPart(ScreenContentThemeSchema, ScreenContentThemeSchema.shape, input);
}

/** A background theme as a client reads it. Never throws. */
export function readScreenBackgroundTheme(input: unknown): ScreenBackgroundTheme {
  return readByPart(ScreenBackgroundThemeSchema, ScreenBackgroundThemeSchema.shape, input);
}

/** Effects as a client reads them: a reaction it can't read (a trigger from a later version) is left out, the others stay. Never throws. */
export function readScreenEffects(input: unknown): ScreenEffects {
  return ScreenEffectsSchema.parse(resolveEffects(input));
}

/** A template's tweaks as a client reads them: each part's, when it's an object. */
function readTweaks(input: unknown): ScreenTweaks {
  if (!isRecord(input)) return {};
  const tweaks: ScreenTweaks = {};
  for (const kind of SCREEN_PART_KINDS) if (isRecord(input[kind]) && Object.keys(input[kind]).length > 0) tweaks[kind] = input[kind];
  return screenTweaksSchema.safeParse(tweaks).success ? tweaks : {};
}

/** A template's kept parts as a client reads them, each read like the part it is; one that isn't an object is left out. */
function readLook(input: unknown): ScreenTemplateLayout["look"] {
  if (!isRecord(input)) return {};
  return {
    ...(isRecord(input.content) && { content: readScreenContentTheme(input.content) }),
    ...(isRecord(input.background) && { background: readScreenBackgroundTheme(input.background) }),
    ...(isRecord(input.effects) && { effects: readScreenEffects(input.effects) }),
  };
}

/** A template's passage layout as a client reads it (issue #485): a setting it can't read (a later version's) is its default. Never throws. */
export function readPassageLayout(input: unknown): PassageLayout {
  return readByPart(PassageLayoutSchema, PassageLayoutSchema.shape, input);
}

/** A template's layout as a client reads it: a widget or a mask it can't read is left out, the rest stays. Never throws. */
export function readScreenTemplate(input: unknown): ScreenTemplateLayout {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const tags = Array.isArray(raw.tags) ? [...new Set(raw.tags)].filter((tag): tag is ScreenTemplateTag => (SCREEN_TEMPLATE_TAGS as readonly unknown[]).includes(tag)) : [];
  const masks = Array.isArray(raw.masks)
    ? raw.masks.flatMap((one) => {
        const mask = ScreenMaskSchema.safeParse(one);
        return mask.success ? [mask.data] : [];
      })
    : [];
  const verses = ScreenTemplateSchema.shape.versesPerSlide.safeParse(raw.versesPerSlide);
  const madeFor = Array.isArray(raw.madeFor) ? [...new Set(raw.madeFor)].filter((kind): kind is ScreenContentKind => (SCREEN_CONTENT_KINDS as readonly unknown[]).includes(kind)) : [];
  return ScreenTemplateSchema.parse({
    tags,
    grid: resolveGrid(raw.grid),
    masks: masks.slice(0, SCREEN_MASKS_MAX),
    versesPerSlide: verses.success ? verses.data : undefined,
    passages: readPassageLayout(raw.passages),
    titleWidgets: raw.titleWidgets === true,
    madeFor,
    tweaks: readTweaks(raw.tweaks),
    look: readLook(raw.look),
  });
}

/**
 * A template's part as it's kept (issue #428): the part with the template's
 * tweaks, every setting there. And whether a kept one is behind its part: the
 * part has changed since, and the template set nothing of its own on it.
 */
export function screenPartKept(kind: ScreenPartKind, part: unknown, tweaks?: Record<string, unknown>): ScreenPart {
  if (kind === "content") return tweaked(ScreenContentThemeSchema, readScreenContentTheme(part), tweaks);
  if (kind === "background") return tweaked(ScreenBackgroundThemeSchema, readScreenBackgroundTheme(part), tweaks);
  return tweaked(ScreenEffectsSchema, readScreenEffects(part), tweaks);
}

/** A part with a template's tweaks, group by group: one the part can't be read with (from a later version) is left out, the part's own kept. */
function tweaked<T>(schema: z.ZodType<T>, part: T, tweaks: Record<string, unknown> | undefined): T {
  let now = part;
  for (const [key, value] of Object.entries(tweaks ?? {})) {
    const next = schema.safeParse(applyScreenTweaks(now, { [key]: value }));
    if (next.success) now = next.data;
  }
  return now;
}

/**
 * What a screen draws (issue #281): a template's content theme, background
 * theme, effects and layout, made into one screen theme. With effects off
 * (a screen that can't keep up), none: the background keeps its own motion
 * but doesn't answer the words, and the words don't move beyond their
 * transitions.
 */
export function composeScreenTheme(
  parts: { content: unknown; background: unknown; effects?: unknown | null; template?: unknown },
  options: { effects?: boolean } = {},
): ScreenTheme {
  const template = readScreenTemplate(parts.template);
  // Each part as the template kept it (issue #428); else the part as it is, with the template's tweaks over it.
  const content = template.look.content ?? tweaked(ScreenContentThemeSchema, readScreenContentTheme(parts.content), template.tweaks.content);
  const background = template.look.background ?? tweaked(ScreenBackgroundThemeSchema, readScreenBackgroundTheme(parts.background), template.tweaks.background);
  const effects = parts.effects && options.effects !== false ? (template.look.effects ?? tweaked(ScreenEffectsSchema, readScreenEffects(parts.effects), template.tweaks.effects)) : null;
  const { $schema: _content, ...words } = content;
  const { $schema: _background, ...look } = background;
  void _content;
  void _background;
  return ScreenThemeSchema.parse({
    ...words,
    ...look,
    // The pulse and the warmer chorus that came with "reactive" before effects: on when the effects make the background react.
    background: { ...look.background, reactive: !!effects && effects.reactions.length > 0 },
    effects: effects ? { reactions: effects.reactions, text: effects.text } : null,
    // The title and credits are widgets (issue #398): the content theme's, made ones for a template from before.
    title: { ...words.title, show: false },
    credits: { ...words.credits, show: false },
    grid: template.titleWidgets ? template.grid : screenTitleWidgets(template.grid, words.title, words.credits),
    masks: template.masks,
  });
}

/**
 * A screen theme split into its parts (issue #281): how the themes made
 * before parts are read again - their words, their background, effects
 * (a background that "moved with the song" pulses with each slide and
 * brightens in a chorus) and their layout. Composing them again gives the
 * same look.
 */
export function splitScreenTheme(input: unknown): { content: ScreenContentTheme; background: ScreenBackgroundTheme; effects: ScreenEffects | null; template: ScreenTemplateLayout } {
  const theme = resolveScreenTheme(input);
  const content = ScreenContentThemeSchema.parse({ shows: theme.shows, text: theme.text, lines: theme.lines, layout: theme.layout, title: theme.title, credits: theme.credits, motion: theme.motion, chords: theme.chords, verses: theme.verses, display: theme.display, sections: theme.sections });
  const background = ScreenBackgroundThemeSchema.parse({ base: theme.base, video: theme.video, background: { ...theme.background, reactive: false }, reacts: theme.reacts });
  const effects = theme.effects
    ? ScreenEffectsSchema.parse(theme.effects)
    : theme.background.reactive
      ? ScreenEffectsSchema.parse({ reactions: [{ on: "slide", target: "pulse", amount: 0.6 }, { on: "chorus", target: "brightness", amount: 0.6 }] })
      : null;
  const template = ScreenTemplateSchema.parse({ grid: theme.grid, masks: theme.masks });
  return { content, background, effects, template };
}

/** A built-in part: its id, and its name in the locale files (`screens.parts.<kind>.<id>`). */
export interface ScreenBuiltInPart<T> {
  id: string;
  part: T;
  /** The built-in part this one repeats (issue #431): kept for what was saved with it, not listed. */
  sameAs?: string;
}

/** A built-in template (issue #281): its parts by their built-in ids, its tags and layout. Its name is `screens.templates.<id>`. */
export interface ScreenBuiltInTemplate {
  id: string;
  content: string;
  background: string;
  effects: string | null;
  template: ScreenTemplateLayout;
}

const TAGS: Record<string, ScreenTemplateTag[]> = {
  classic: ["audience", "lyrics"],
  concert: ["audience", "lyrics"],
  chapel: ["audience", "lyrics", "scripture"],
  sunrise: ["audience", "lyrics"],
  starlight: ["audience", "lyrics"],
  spotlight: ["audience", "lyrics"],
  stream: ["audience", "lyrics", "presentation"],
  minimal: ["audience", "lyrics"],
  "stage-display": ["stage", "lyrics"],
  "stage-monitor": ["stage", "lyrics"],
  "band-chart": ["stage", "chords"],
};

/**
 * Built-in effects are calm (issue #431): their reactions at 60% of what
 * they first were, easier on a TV and over a long service; a template turns
 * one up where it wants more.
 */
const CALM = 0.6;
const calm = (input: { reactions: ({ amount: number } & Record<string, unknown>)[] } & Record<string, unknown>): ScreenEffects =>
  ScreenEffectsSchema.parse({ ...input, reactions: input.reactions.map((one) => ({ ...one, amount: Math.round(one.amount * CALM * 100) / 100 })) });

/** The built-in effects: those of the built-in templates whose background moved with the song, and a few more to start from. */
const BUILT_IN_EFFECTS: ScreenBuiltInPart<ScreenEffects>[] = [
  { id: "pulse", part: calm({ reactions: [{ on: "slide", target: "pulse", amount: 0.6 }, { on: "chorus", target: "brightness", amount: 0.6 }] }) },
  {
    id: "concert",
    part: calm({
      reactions: [
        { on: "slide", target: "pulse", amount: 0.7 },
        { on: "word", target: "elements", amount: 0.4 },
        { on: "chorus", target: "movement", amount: 0.7 },
        { on: "chorus", target: "brightness", amount: 0.6 },
      ],
      text: { animation: "glow", amount: 0.4, speed: 1 },
    }),
  },
  {
    id: "sunrise",
    part: calm({ reactions: [{ on: "slide", target: "pulse", amount: 0.5 }, { on: "section", target: "hue", amount: 0.5 }, { on: "chorus", target: "brightness", amount: 0.5 }] }),
  },
  {
    id: "starlight",
    part: calm({ reactions: [{ on: "word", target: "elements", amount: 0.5 }, { on: "chorus", target: "brightness", amount: 0.5 }], text: { animation: "shimmer", amount: 0.4, speed: 0.8 } }),
  },
  { id: "spotlight", part: calm({ reactions: [{ on: "slide", target: "movement", amount: 0.6 }, { on: "chorus", target: "brightness", amount: 0.6 }], text: { animation: "pulse", amount: 0.3, speed: 1 } }) },
  { id: "breathe", part: calm({ reactions: [{ on: "line", target: "pulse", amount: 0.3 }], text: { animation: "breathe", amount: 0.4, speed: 0.6 } }) },
  // For shaders (issue #324): a slow background that speeds up as the words come, then settles quickly.
  { id: "ramp", part: calm({ reactions: [{ on: "slide", target: "movement", amount: 1, rise: 150, fall: 700 }] }) },
  // ...that turns a little further with each slide, and comes a little closer in a chorus.
  { id: "turn", part: calm({ reactions: [{ on: "slide", target: "rotation", amount: 0.8, rise: 200, fall: 1200 }, { on: "chorus", target: "scale", amount: 0.6 }] }) },
  // ...that quickens and glows with each line.
  { id: "nerves", part: calm({ reactions: [{ on: "line", target: "movement", amount: 0.7, rise: 100, fall: 500 }, { on: "line", target: "brightness", amount: 0.5, rise: 100, fall: 500 }] }) },
  // ...calm in the verses, livelier while a chorus lasts.
  { id: "chorus-lift", part: calm({ reactions: [{ on: "slide", target: "pulse", amount: 0.3 }, { on: "chorus", target: "movement", amount: 0.6 }, { on: "chorus", target: "brightness", amount: 0.4 }] }) },
];

const split = SCREEN_THEME_TEMPLATES.map((one) => ({ id: one.id, ...splitScreenTheme(one.theme) }));
// The chord chart for the band, in the classic look.
const chart = splitScreenTheme(SCREEN_THEME_TEMPLATES[0]!.theme);

/** The built-in content themes: each built-in template's words, and the chord chart. */
export const SCREEN_CONTENT_THEMES: ScreenBuiltInPart<ScreenContentTheme>[] = [
  ...split.map((one) => ({ id: one.id, part: one.content })),
  { id: "chart", part: ScreenContentThemeSchema.parse({ ...chart.content, shows: "chart", chords: { color: "#facc15", scale: 1.1 } }) },
];
/** The built-in background themes: each built-in template's. */
export const SCREEN_BACKGROUND_THEMES: ScreenBuiltInPart<ScreenBackgroundTheme>[] = [
  // A template's background that is another's over again (the plain blacks) keeps its id, for the templates saved with it, and isn't listed (issue #431).
  ...split.map((one, at) => {
    const first = split.findIndex((other) => JSON.stringify(other.background) === JSON.stringify(one.background));
    return first === at ? { id: one.id, part: one.background } : { id: one.id, part: one.background, sameAs: split[first]!.id };
  }),
  // The backgrounds that follow the words (issue #296).
  { id: "flow", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "flow", colors: ["#050816", "#22d3ee", "#a855f7", "#f472b6"], motion: 0.5 }, reacts: { movement: 0.7, hue: 0.4, elements: 0.6 } }) },
  { id: "strings", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "strings", colors: ["#03040a", "#38bdf8", "#f472b6", "#facc15"], motion: 0.5 }, reacts: { movement: 0.6, elements: 0.8, brightness: 0.6 } }) },
  { id: "grid", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "grid", colors: ["#020617", "#2dd4bf", "#0ea5e9"], motion: 0.4 }, reacts: { elements: 0.8, brightness: 0.6, hue: 0.2 } }) },
  { id: "bokeh", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "bokeh", colors: ["#0b0a1f", "#4f46e5", "#7c3aed", "#db2777"], motion: 0.4 }, reacts: { elements: 0.7, movement: 0.5, hue: 0.3 } }) },
  // Shaders (issue #297), drawn with WebGL.
  { id: "mesh-gradient", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", dim: 0.45, colors: ["#0b0620", "#7c3aed", "#ec4899", "#0ea5e9"], shader: { builtIn: "mesh-gradient" } }, reacts: { movement: 0.5, hue: 0.3, brightness: 0.5 } }) },
  // Ported from Paper Shaders (issue #324).
  { id: "paper-mesh", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", dim: 0.45, colors: ["#120a2e", "#241d9a", "#f75092", "#9f50d3", "#0ea5e9"], shader: { builtIn: "paper-mesh" } }, reacts: { movement: 0.5, hue: 0.2, brightness: 0.4 } }) },
  { id: "neuro-noise", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", colors: ["#000000", "#ffffff", "#47a6ff"], motion: 0.3, shader: { builtIn: "neuro-noise", values: { sv_brightness: 0.03, sv_contrast: 0.55 } } }, reacts: { movement: 0.8, brightness: 0.4 } }) },
  // Slow, for effects that speed it up (ramp) or turn it (turn).
  { id: "slow-mesh", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", dim: 0.45, colors: ["#0c0a24", "#241d9a", "#f75092", "#9f50d3", "#0ea5e9"], motion: 0.15, shader: { builtIn: "paper-mesh" } }, reacts: { movement: 1, hue: 0.2, brightness: 0.3 } }) },
  { id: "turning-mesh", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", dim: 0.45, colors: ["#06121f", "#0ea5e9", "#22d3ee", "#a855f7", "#f472b6"], motion: 0.25, spin: 3, shader: { builtIn: "paper-mesh", values: { sv_swirl: 0.35 } } }, reacts: { movement: 0.3, rotation: 1, scale: 0.8 } }) },
  { id: "glow-lines", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", dim: 0.3, colors: ["#02030a", "#22d3ee", "#a855f7", "#f43f5e"], shader: { builtIn: "glow-lines" } }, reacts: { movement: 0.6, elements: 0.7, brightness: 0.5 } }) },
  { id: "embers", part: ScreenBackgroundThemeSchema.parse({ background: { kind: "shader", colors: ["#0a0503", "#f97316", "#facc15", "#ef4444"], shader: { builtIn: "embers" } }, reacts: { movement: 0.5, elements: 0.6, brightness: 0.6 } }) },
];
export const SCREEN_EFFECTS: ScreenBuiltInPart<ScreenEffects>[] = BUILT_IN_EFFECTS;

/** The built-in templates (issue #281): the looks there were before parts, now made of them, each tagged for its use, and the band's chart. */
export const SCREEN_TEMPLATES: ScreenBuiltInTemplate[] = [
  ...split.map((one) => ({
    id: one.id,
    content: one.id,
    background: SCREEN_BACKGROUND_THEMES.find((background) => background.id === one.id)?.sameAs ?? one.id,
    effects: one.effects ? (BUILT_IN_EFFECTS.some((effects) => effects.id === one.id) ? one.id : "pulse") : null,
    template: ScreenTemplateSchema.parse({ ...one.template, tags: TAGS[one.id] ?? [], madeFor: ["songs"] }),
  })),
  { id: "band-chart", content: "chart", background: "classic", effects: null, template: ScreenTemplateSchema.parse({ tags: TAGS["band-chart"], madeFor: ["songs"] }) },
  // Shaders that move with the words (issue #324).
  { id: "drift", content: "classic", background: "slow-mesh", effects: "ramp", template: ScreenTemplateSchema.parse({ tags: ["audience", "lyrics"], madeFor: ["songs"] }) },
  { id: "turning", content: "classic", background: "turning-mesh", effects: "turn", template: ScreenTemplateSchema.parse({ tags: ["audience", "lyrics"], madeFor: ["songs"] }) },
  { id: "neural", content: "classic", background: "neuro-noise", effects: "nerves", template: ScreenTemplateSchema.parse({ tags: ["audience", "lyrics"], madeFor: ["songs"] }) },
  // For a passage (issue #310): the chapel's look, two verses a slide.
  { id: "scripture", content: "chapel", background: "chapel", effects: null, template: ScreenTemplateSchema.parse({ tags: ["audience", "scripture"], versesPerSlide: 2, madeFor: ["scripture"] }) },
  // For a passage on the singers' and speakers' screen (issue #402): the stage display's, the reference where the song was.
  {
    id: "stage-scripture",
    content: "stage-display",
    background: "classic",
    effects: null,
    template: ScreenTemplateSchema.parse({
      tags: ["stage", "scripture"],
      madeFor: ["scripture"],
      titleWidgets: true,
      grid: {
        black: "words",
        widgets: [
          { id: "current", kind: "current-slide", x: 0, y: 0, w: 8, h: 7 },
          { id: "next", kind: "next-slide", x: 0, y: 7, w: 8, h: 3, style: { color: "#a3a3a3" } },
          { id: "clock", kind: "clock", x: 8, y: 0, w: 4, h: 2, options: { seconds: true } },
          { id: "countdown", kind: "countdown", x: 8, y: 2, w: 4, h: 4, style: { opacity: 0.5, background: "#1f2937" } },
          { id: "reference", kind: "song-title", x: 8, y: 6, w: 4, h: 2, options: { when: "every" } },
          { id: "next-item", kind: "next-item", x: 8, y: 8, w: 4, h: 2, style: { color: "#a3a3a3" } },
          { id: "message", kind: "message", x: 0, y: 10, w: 12, h: 2, style: { background: "#b91c1c", opacity: 0.9, color: "#ffffff" } },
        ],
      },
    }),
  },
  // For whoever presents a deck (issue #679): its slide, the next one, its notes, the time and how far through.
  {
    id: "presenter",
    content: "stage-display",
    background: "classic",
    effects: null,
    template: ScreenTemplateSchema.parse({
      tags: ["stage", "presentation"],
      madeFor: ["slides"],
      grid: {
        black: "words",
        widgets: [
          { id: "current", kind: "current-slide", x: 0, y: 0, w: 8, h: 9, style: { background: "#262626", opacity: 1 } },
          { id: "next", kind: "next-slide", x: 8, y: 0, w: 4, h: 3, style: { color: "#a3a3a3", background: "#262626", opacity: 1 } },
          { id: "notes", kind: "notes", x: 8, y: 3, w: 4, h: 7, style: { size: 7, align: "left" } },
          { id: "clock", kind: "clock", x: 0, y: 9, w: 3, h: 1 },
          { id: "count-up", kind: "count-up", x: 3, y: 9, w: 3, h: 1, options: { source: "song" }, style: { color: "#a3a3a3" } },
          { id: "count", kind: "slide-count", x: 6, y: 9, w: 2, h: 1 },
          { id: "message", kind: "message", x: 0, y: 10, w: 12, h: 2, style: { background: "#b91c1c", opacity: 0.9, color: "#ffffff" } },
        ],
      },
    }),
  },
  // For a passage over a stream (issue #402): the stream's lower third, its reference under it.
  {
    id: "stream-scripture",
    content: "stream",
    background: "classic",
    effects: null,
    template: ScreenTemplateSchema.parse({
      tags: ["presentation", "scripture"],
      madeFor: ["scripture"],
      titleWidgets: true,
      grid: {
        widgets: [
          { id: "words", kind: "stage", x: 0, y: 0, w: 12, h: 10 },
          { id: "reference", kind: "song-title", x: 0, y: 10, w: 12, h: 1, options: { when: "every" } },
        ],
      },
    }),
  },
];

/**
 * The built-in templates shown first (issue #431), in this order: a few for
 * each use, so a team picks without wading through them all; the rest are
 * under "More templates".
 */
export const SCREEN_TEMPLATES_FIRST = ["classic", "chapel", "drift", "sunrise", "minimal", "stream", "stage-display", "stage-monitor", "presenter", "band-chart", "scripture", "stage-scripture", "stream-scripture"] as const;

/** Built-in templates in the order they're offered (issue #431): those shown first, then the rest; `more` marks the rest. */
export function orderScreenTemplates<T extends { id: string }>(templates: readonly T[]): (T & { more: boolean })[] {
  const first: readonly string[] = SCREEN_TEMPLATES_FIRST;
  const rank = (one: T) => (first.includes(one.id) ? first.indexOf(one.id) : first.length);
  return [...templates].sort((a, b) => rank(a) - rank(b)).map((one) => ({ ...one, more: !first.includes(one.id) }));
}

/**
 * Whether a template is made for a kind of content (issue #402): what it
 * says it's made for, else (a template from before) its Scripture tag for
 * passages, and none for decks (issue #682); one made for nothing in
 * particular is for anything.
 */
export function screenTemplateFor(template: { tags?: readonly string[]; madeFor?: readonly string[] }, kind: ScreenContentKind): boolean {
  if (template.madeFor?.length) return template.madeFor.includes(kind);
  if (kind === "slides") return false;
  return kind === "scripture" ? !!template.tags?.includes("scripture") : !template.tags?.includes("scripture");
}

/**
 * What a screen is for (issue #402), picked when it's paired: the built-in
 * templates it starts with, for songs and for Bible passages (null: the
 * default look), and whether Black covers it (issue #637: not the stage's
 * or the band's). Changed afterwards in its settings.
 */
export const SCREEN_ROLES = {
  audience: { songs: null, scripture: "scripture", slides: null, blackOut: true },
  stage: { songs: "stage-display", scripture: "stage-scripture", slides: "presenter", blackOut: false },
  stream: { songs: "stream", scripture: "stream-scripture", slides: null, blackOut: true },
  band: { songs: "band-chart", scripture: "stage-scripture", slides: "presenter", blackOut: false },
} as const satisfies Record<string, { songs: string | null; scripture: string; slides: string | null; blackOut: boolean }>;
export type ScreenRole = keyof typeof SCREEN_ROLES;

export function screenBuiltInPart(kind: "content", id: string | null | undefined): ScreenContentTheme | undefined;
export function screenBuiltInPart(kind: "background", id: string | null | undefined): ScreenBackgroundTheme | undefined;
export function screenBuiltInPart(kind: "effects", id: string | null | undefined): ScreenEffects | undefined;
export function screenBuiltInPart(kind: ScreenPartKind, id: string | null | undefined): ScreenPart | undefined {
  const list: ScreenBuiltInPart<ScreenPart>[] = kind === "content" ? SCREEN_CONTENT_THEMES : kind === "background" ? SCREEN_BACKGROUND_THEMES : SCREEN_EFFECTS;
  return list.find((one) => one.id === id)?.part;
}

export function screenBuiltInTemplate(id: string | null | undefined): ScreenBuiltInTemplate | undefined {
  return SCREEN_TEMPLATES.find((one) => one.id === id);
}

/** A built-in template, composed: what a screen using it draws. */
export function composeBuiltInTemplate(id: string | null | undefined, options: { effects?: boolean } = {}): ScreenTheme | undefined {
  const template = screenBuiltInTemplate(id);
  if (!template) return undefined;
  return composeScreenTheme(
    { content: screenBuiltInPart("content", template.content), background: screenBuiltInPart("background", template.background), effects: screenBuiltInPart("effects", template.effects), template: template.template },
    options,
  );
}

/** Templates with all of these tags (issue #281); none, all of them. */
export function filterScreenTemplates<T extends { tags: readonly string[] }>(templates: T[], tags: readonly string[]): T[] {
  return templates.filter((one) => tags.every((tag) => one.tags.includes(tag)));
}

/** The built-in presets to offer in a list (issue #431): all of them but a background that is another's over again, unless it's the one in use. */
export function screenPresetsListed<T extends ScreenBuiltInPart<ScreenPart>>(presets: readonly T[], current?: string | null): T[] {
  return presets.filter((one) => !one.sameAs || one.id === current);
}

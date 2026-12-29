import type { DeckChanges } from "./history.js";
import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { DECK_LIMITS } from "./limits.js";
import type { SetMedia } from "./set-media.js";
import type { BrandColor, BrandFontRole, BrandLogoKind } from "../brands/index.js";
import type { ScreenSlide } from "../screens/index.js";
import type { DeckCalendars } from "./calendar.js";
import type { DeckPassages } from "./passages.js";
import { DeckAnimationSchema, DeckTransitionSchema, deckSlideSteps } from "./animations.js";
import { DeckCanvasSchema, DeckPlaceSchema } from "./canvas.js";
import { quizStep, quizSteps, type DeckQuizzes } from "../quizzes/index.js";
import { HTML_DECK_LIMITS, HtmlPartSchema } from "./html.js";
import { DECK_WIDGETS, DeckWidgetOptionsSchema } from "./widgets.js";
import { mediaPart } from "./media-use.js";
import { renameTracks, videoTracks, type VideoTracks } from "./video-tracks.js";
export * from "./fonts.js";
export * from "./contrast.js";
export * from "./light.js";
export * from "./fly-through.js";
export { DECK_CANVAS_LAYOUTS, type DeckCanvasLayout } from "./canvas-layouts.js";
export * from "./text-doc.js";
export * from "./lists.js";
export * from "./edit.js";
export * from "./calendar.js";
export * from "./passages.js";
export * from "./from-text.js";
export * from "./templates.js";
export * from "./sections.js";
export * from "./animations.js";
export * from "./morph.js";
export * from "./canvas.js";
export * from "./deck-file.js";
export * from "./outline.js";
export * from "./compose.js";
export * from "./check.js";
export { deckTextSize } from "./text-size.js";
export * from "./youtube.js";
export * from "./widgets.js";
export * from "./media-use.js";
export * from "./set-media.js";
export * from "./video-tracks.js";
export * from "./captions.js";
export * from "./mp4-captions.js";
export * from "./html.js";
export { DECK_LIMITS };
export * from "./html-read.js";

/**
 * A deck (Oneverse Slides, issue #646, docs/deck-document-v1.md): an owned,
 * reusable document of slides, put in a set like a song and drawn by the
 * screens' own renderer. `Deck.documentJson` is a DeckDocument v1: the slides
 * and what's on them, never the deck's name or owner (columns).
 *
 * Places and sizes are in the deck's canvas units (`size`, 1920 × 1080 by
 * default), so a slide is drawn the same at any screen size. A colour is
 * `#rrggbb`, or a brand's colour by its id (`brand:primary`), which follows
 * the brand when it changes. Files (pictures, videos, a PDF's pages) are the
 * deck's own, by their id (`DeckFile`), never an address.
 */
export const DECK_DOCUMENT_SCHEMA = "deck-document/v1";

/** The canvas a new deck gets: 16:9, full HD. Imports keep their own (4:3, portrait). */
export const DECK_DEFAULT_SIZE = { width: 1920, height: 1080 } as const;

const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}[a-z0-9_-]{1,40}$`), `an id starting ${prefix}`);
const fileId = z.string().min(1).max(40);
/** A colour as written: `#rrggbb`, or a brand's colour by its id. */
export const DeckColorSchema = z.string().regex(/^(#[0-9a-fA-F]{6}|brand:[a-z0-9-]{1,40})$/, "a colour is written #rrggbb or brand:<colour id>");
export type DeckColor = z.infer<typeof DeckColorSchema>;

/**
 * A fill that runs from colour to colour (issue #652, as PowerPoint's): along
 * a line at `angle` (degrees, as CSS: 0 upward, 90 to the right, 180 down),
 * or out from the middle. Each stop at a share of the way, with how much of
 * it shows. Drawn over the element's `fill`, which stands in where a
 * gradient can't be drawn.
 */
export const DeckGradientSchema = z.strictObject({
  kind: z.enum(["linear", "radial"]).default("linear"),
  angle: z.number().min(-360).max(360).default(180),
  stops: z
    .array(z.strictObject({ at: z.number().min(0).max(1), color: DeckColorSchema, alpha: z.number().min(0).max(1).optional() }))
    .min(2)
    .max(10),
});
export type DeckGradient = z.infer<typeof DeckGradientSchema>;

/** A gradient as CSS, its brand colours looked up; null when none of its colours can be. */
export function deckGradientCss(gradient: DeckGradient | undefined, brandColors: Record<string, string> = {}): string | null {
  if (!gradient) return null;
  const stops = gradient.stops.flatMap((stop) => {
    const color = deckColor(stop.color, brandColors);
    if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return [];
    const alpha = Math.round((stop.alpha ?? 1) * 255)
      .toString(16)
      .padStart(2, "0");
    return [`${color}${alpha} ${Math.round(stop.at * 1000) / 10}%`];
  });
  if (stops.length < 2) return null;
  return gradient.kind === "radial" ? `radial-gradient(closest-side, ${stops.join(", ")})` : `linear-gradient(${gradient.angle}deg, ${stops.join(", ")})`;
}

/** What an element throws behind it (issue #846): how far across and down the slide (it doesn't turn with the element), how soft its edge is, all in the canvas's units, and how strong. */
export const DeckShadowSchema = z.strictObject({
  color: DeckColorSchema.default("#000000"),
  alpha: z.number().min(0).max(1).default(0.4),
  blur: z.number().min(0).max(500).default(12),
  x: z.number().min(-1000).max(1000).default(0),
  y: z.number().min(-1000).max(1000).default(6),
});
export type DeckShadow = z.infer<typeof DeckShadowSchema>;

/** Shadows ready made, for a 1080-high slide. */
export const DECK_SHADOWS = {
  soft: { color: "#000000", alpha: 0.3, blur: 24, x: 0, y: 6 },
  lifted: { color: "#000000", alpha: 0.35, blur: 48, x: 0, y: 24 },
  strong: { color: "#000000", alpha: 0.6, blur: 8, x: 8, y: 8 },
} as const satisfies Record<string, DeckShadow>;

/** A shadow as a CSS filter: thrown by what's drawn (a text's letters when it has no fill, a picture's own outline). None in a colour that isn't there. */
export function deckShadowCss(shadow: DeckShadow | undefined, brandColors: Record<string, string> = {}): string | undefined {
  const color = shadow ? deckColor(shadow.color, brandColors) : null;
  if (!shadow || !color || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  const alpha = Math.round(shadow.alpha * 255)
    .toString(16)
    .padStart(2, "0");
  return `drop-shadow(${shadow.x}px ${shadow.y}px ${shadow.blur}px ${color}${alpha})`;
}

/** A font: a family by name, or a brand's font by its role (`brand:heading`). */
const font = z.string().trim().min(1).max(80);

const share = z.number().min(-1).max(0.99);
const pathData = z.string().max(DECK_LIMITS.path).regex(/^[MLHVCSQTAZmlhvcsqtaz0-9.,eE+\-\s]*$/, "a path is SVG path data");
const pathBox = z.tuple([z.number().positive().max(100000), z.number().positive().max(100000)]);
/** An arrowhead or other mark at a line's end; how wide and long, against the line's width. */
export const DeckLineEndSchema = z.strictObject({
  kind: z.enum(["arrow", "triangle", "stealth", "diamond", "oval"]),
  width: z.enum(["small", "medium", "large"]).default("medium"),
  length: z.enum(["small", "medium", "large"]).default("medium"),
});
export type DeckLineEnd = z.infer<typeof DeckLineEndSchema>;

/** A run of words with one look: what PowerPoint calls a run, TipTap a text node with marks. */
export const DeckTextRunSchema = z.strictObject({
  text: z.string().max(DECK_LIMITS.text),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  color: DeckColorSchema.optional(),
  /** In canvas units; left out, the paragraph's. */
  size: z.number().min(1).max(1000).optional(),
  font: font.optional(),
  /** A link the words go to (shown as plain words on a screen). */
  link: z.string().max(500).optional(),
  /** Extra room between letters, in canvas units (negative tighter). */
  letterSpacing: z.number().min(-100).max(200).optional(),
  /** Words drawn as their outline in this colour, hollow inside (PowerPoint's outlined text with no fill). */
  outline: DeckColorSchema.optional(),
  /** Small and raised, or lowered: the th of 5th, the 2 of H2O. */
  script: z.enum(["super", "sub"]).optional(),
});
export type DeckTextRun = z.infer<typeof DeckTextRunSchema>;

/** How a list's numbers are written; the 1, a or i is the number. */
export const DECK_NUMBERINGS = ["1.", "1)", "(1)", "1", "a.", "a)", "(a)", "A.", "A)", "(A)", "i.", "i)", "(i)", "I.", "I)", "(I)"] as const;
export type DeckNumbering = (typeof DECK_NUMBERINGS)[number];

export const DeckParagraphSchema = z.strictObject({
  runs: z.array(DeckTextRunSchema).max(DECK_LIMITS.runs),
  align: z.enum(["left", "center", "right", "justify"]).optional(),
  /** A list's item, and how deep (0 the first level). */
  list: z.enum(["bullet", "number"]).optional(),
  level: z.number().int().min(0).max(8).optional(),
  /** Its bullet (a • when left out) or number: the bullet's sign, the deck's picture drawn instead of it (issue #865), its colour and its size against the words it's before (theirs when left out). */
  marker: z.strictObject({ char: z.string().min(1).max(8).optional(), file: fileId.optional(), color: DeckColorSchema.optional(), size: z.number().min(0.25).max(4).optional() }).optional(),
  /** How a numbered list's numbers are written ("1." when left out), and the first one; the items of a list say the same (`deckListMarkers`). */
  numbering: z.enum(DECK_NUMBERINGS).optional(),
  start: z.number().int().min(1).max(32767).optional(),
  /** Where its lines start, in canvas units from the box's left; left out, 0, or for a list's item the room its marker and level take. */
  indent: z.number().min(0).max(DECK_LIMITS.canvas).optional(),
  /** Where its first line starts from there: under 0, before the others (a list's marker takes that room). */
  firstLine: z.number().min(-DECK_LIMITS.canvas).max(DECK_LIMITS.canvas).optional(),
  /** Where its tabs stop, in canvas units from the box's left, in order, then every `tabEvery`; left out, every eight spaces. */
  tabs: z.array(z.strictObject({ at: z.number().min(0).max(DECK_LIMITS.canvas), align: z.enum(["center", "right"]).optional() })).max(32).optional(),
  tabEvery: z.number().min(1).max(DECK_LIMITS.canvas).optional(),
  /** Its lines' height, times the size of the largest words on each; left out, the text box's. */
  lineHeight: z.number().min(0.5).max(4).optional(),
  /** Its lines' height in canvas units, whatever their words' size (PowerPoint's "Exactly"); before `lineHeight`. */
  lineExact: z.number().min(1).max(2000).optional(),
  /** Room above and below it, in canvas units (none above a box's first paragraph). */
  spaceBefore: z.number().min(0).max(1000).optional(),
  spaceAfter: z.number().min(0).max(1000).optional(),
});
export type DeckParagraph = z.infer<typeof DeckParagraphSchema>;

const placed = {
  id: id(ID_PREFIXES.slideElement),
  x: z.number().min(-DECK_LIMITS.canvas).max(DECK_LIMITS.canvas),
  y: z.number().min(-DECK_LIMITS.canvas).max(DECK_LIMITS.canvas),
  w: z.number().min(0).max(DECK_LIMITS.canvas),
  h: z.number().min(0).max(DECK_LIMITS.canvas),
  /** Degrees, clockwise. */
  rotate: z.number().min(-360).max(360).optional(),
  /** 0 (invisible) to 1. */
  opacity: z.number().min(0).max(1).optional(),
  /** Thrown behind it (issue #846). */
  shadow: DeckShadowSchema.optional(),
  /** How near it is as the view flies over the canvas (issue #862): above 0 it goes by faster than its slide, below 0 slower, as things nearer or farther do; it's in its place once the view is there. */
  depth: z.number().min(-1).max(1).optional(),
  /** Mirrored across (h), upside down (v) or both, before it's turned. */
  flip: z.enum(["h", "v", "hv"]).optional(),
  /** Elements with the same group are chosen, moved and lined up as one (issue #648). */
  group: id(ID_PREFIXES.slideGroup).optional(),
  /** What pairs it with an element of the slide before or after for a Morph (issue #652): PowerPoint's name for it, or the element it was copied from. */
  morph: z.string().trim().min(1).max(DECK_LIMITS.name).optional(),
  /** Its part in the page template its slide was made from (issue #680): "title", "picture-2"; the slide laid out again for another size keeps it there. */
  slot: z.string().regex(/^[a-z0-9-]{1,40}$/, "a slot is lower-case letters, digits and dashes").optional(),
  /** Pressed by whoever presents, it goes to this slide of the deck (issue #768); one the deck no longer has, or a hidden one, does nothing. */
  goTo: id(ID_PREFIXES.slide).optional(),
};

/** What changes how a picture or a video looks (issue #327): a shader, built in (`PICTURE_FILTERS`) or one of the deck's files, and its controls' values; those left out are the shader's own. One that isn't known, or can't be drawn, leaves it as it is. */
export const DeckFilterSchema = z
  .strictObject({
    builtIn: z.string().regex(/^[a-z0-9-]{1,40}$/, "a built-in filter's name is lower-case letters, digits and dashes").optional(),
    file: fileId.optional(),
    values: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,39}$/), z.union([z.number(), z.boolean(), z.array(z.number()).max(4)])).default({}),
  })
  .refine((filter) => (filter.builtIn === undefined) !== (filter.file === undefined), "a filter is a built-in one or one of the deck's files")
  .refine((filter) => Object.keys(filter.values).length <= 40, "a filter has 40 values at most");
export type DeckFilter = z.infer<typeof DeckFilterSchema>;

export const DeckElementSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    ...placed,
    kind: z.literal("text"),
    paragraphs: z.array(DeckParagraphSchema).max(DECK_LIMITS.paragraphs),
    /** The text's look where its runs don't say: font, size in canvas units, colour. */
    font: font.optional(),
    size: z.number().min(1).max(1000).default(48),
    color: DeckColorSchema.default("#ffffff"),
    lineHeight: z.number().min(0.5).max(4).optional(),
    valign: z.enum(["top", "middle", "bottom"]).default("top"),
    fill: DeckColorSchema.optional(),
    gradient: DeckGradientSchema.optional(),
    /** Its lines run on rather than wrapping at the box's edge. */
    nowrap: z.boolean().optional(),
    /** All its words bold, and the room between their letters, where its runs don't say (a page template's heading, issue #680). */
    bold: z.boolean().optional(),
    letterSpacing: z.number().min(-100).max(200).optional(),
    /** What goes in it, shown faded in the editor while it's empty; an empty box isn't drawn on screens. */
    placeholder: z.string().max(200).optional(),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("picture"),
    file: fileId,
    fit: z.enum(["cover", "contain", "fill"]).default("cover"),
    /** Its corners rounded by this much, in canvas units; or cut to an ellipse. */
    radius: z.number().min(0).max(DECK_LIMITS.canvas).optional(),
    round: z.boolean().optional(),
    /** The part of it shown: how much is cut off each side, as a share of its width or height (negative leaves room). */
    crop: z.strictObject({ l: share, t: share, r: share, b: share }).optional(),
    /** Cut to a drawn shape (SVG path data), in a box `pathBox` wide and high stretched over the element's. */
    path: pathData.optional(),
    pathBox: pathBox.optional(),
    /** Who took it, shown on the slide (a free picture's credit, issue #648). */
    credit: z.string().max(200).optional(),
    /** A slow zoom while its slide is shown (Ken Burns, issue #909): grown to `by` times about a point of its box (shares from its top left), over `seconds`; `out`, from there back to its own size. */
    zoom: z.strictObject({ by: z.number().min(1).max(3), x: z.number().min(0).max(1).default(0.5), y: z.number().min(0).max(1).default(0.5), seconds: z.number().min(0.5).max(3605), out: z.literal(true).optional() }).optional(),
    filter: DeckFilterSchema.optional(),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("video"),
    file: fileId,
    fit: z.enum(["cover", "contain", "fill"]).default("cover"),
    loop: z.boolean().default(false),
    muted: z.boolean().default(true),
    /** Where it starts and stops, in seconds from its beginning (issue #906). */
    ...mediaPart,
    ...videoTracks,
    filter: DeckFilterSchema.optional(),
  }),
  z.strictObject({
    ...placed,
    /**
     * A sound (a PowerPoint's embedded sound, issue #722): played while its
     * slide is shown on a screen, Play or Live; never drawn there. Its box is
     * where the editor shows it.
     */
    kind: z.literal("sound"),
    file: fileId,
    loop: z.boolean().default(false),
    /** Where it starts and stops, in seconds from its beginning (issue #909). */
    ...mediaPart,
  }),
  z.strictObject({
    ...placed,
    /** A YouTube video (issue #688), played in YouTube's own player on screens that are online; never downloaded. */
    kind: z.literal("youtube"),
    /** Its ID on YouTube. */
    video: z.string().regex(/^[\w-]{6,20}$/, "video must be a YouTube video's ID"),
    /** Where it starts and stops, in seconds from its beginning. */
    start: z.number().int().min(0).max(86400).optional(),
    end: z.number().int().min(1).max(86400).optional(),
    loop: z.boolean().default(false),
    muted: z.boolean().default(false),
  }),
  z.strictObject({
    ...placed,
    /**
     * An HTML presentation (issue #768), one `.html` file shown as it is: its
     * own scripts and buttons, walled off (`htmlDeckSource`). Its `pages` are
     * its slide's steps, named by their `titles`, found when it came in.
     * One in a `box` (issue #832) is a piece of its slide instead, among its
     * other elements: a demo touched by whoever presents, its pages its own,
     * the slide showing through where it draws nothing.
     */
    kind: z.literal("html"),
    file: fileId,
    pages: z.number().int().min(1).max(HTML_DECK_LIMITS.pages),
    titles: z.array(z.string().max(HTML_DECK_LIMITS.title)).max(HTML_DECK_LIMITS.pages).default([]),
    box: z.literal(true).optional(),
    /** In a box, only a part of one of its pages, working (issue #897), its "next" done as the slide's steps go. */
    part: HtmlPartSchema.optional(),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("shape"),
    shape: z.enum(["rect", "ellipse", "line", "path"]),
    /** A path's drawing (SVG path data), in a box `pathBox` wide and high stretched over the element's. */
    path: pathData.optional(),
    pathBox: pathBox.optional(),
    fill: DeckColorSchema.optional(),
    gradient: DeckGradientSchema.optional(),
    stroke: DeckColorSchema.optional(),
    strokeWidth: z.number().min(0).max(200).optional(),
    /** A broken line rather than a solid one. */
    dash: z.enum(["dash", "dot"]).optional(),
    /** A line's ends: where it starts (its top left, before it's mirrored) and where it ends. */
    start: DeckLineEndSchema.optional(),
    end: DeckLineEndSchema.optional(),
    radius: z.number().min(0).max(DECK_LIMITS.canvas).optional(),
    /** A place for a picture or a video (a page template's, issue #680): the editor puts one there in its place and outline; not drawn on screens. */
    holds: z.enum(["picture", "video"]).optional(),
  }),
  z.strictObject({
    ...placed,
    /**
     * A Bible passage's piece (issue #648): its Bible and verses by reference,
     * never their text, which is read from the Bible whenever the deck is -
     * and shown only where its Bible allows. A passage inserted is cut into
     * slides (`deckPassagePieces`), each holding the verses it shows and, for a
     * verse too long for one, which `part` of them.
     */
    kind: z.literal("passage"),
    /** An imported Bible by its id, or a YouVersion version by its number. */
    bible: z.union([z.strictObject({ bibleId: z.string().min(1).max(40) }), z.strictObject({ youversionId: z.number().int().min(1).max(1_000_000) })]),
    /** Its verses as that Bible names the book: "John 3:16-17". */
    reference: z.string().trim().min(1).max(200),
    /** Which of the slides its verses are cut into it shows (0 unless a verse goes on over several). */
    part: z.number().int().min(0).max(100).default(0),
    /** How its verses are put on lines: lines a slide at most, characters a line at most, each verse on its own lines, cut at sentences, verse numbers. */
    lines: z.number().int().min(1).max(12).default(4),
    lineLength: z.number().int().min(16).max(90).default(44),
    verseLines: z.boolean().optional(),
    sentences: z.boolean().optional(),
    numbers: z.enum(["several", "always", "never"]).default("several"),
    font: font.optional(),
    size: z.number().min(1).max(1000).default(64),
    color: DeckColorSchema.default("#ffffff"),
    lineHeight: z.number().min(0.5).max(4).optional(),
    align: z.enum(["left", "center", "right"]).default("center"),
    valign: z.enum(["top", "middle", "bottom"]).default("middle"),
    fill: DeckColorSchema.optional(),
  }),
  /*
   * A Quiz slide's parts (issue #649), drawn from the question its step
   * shows: its words, its choices (their results in the results step), how
   * to join from a phone, and the time left. On any other slide they're
   * drawn as samples.
   */
  z.strictObject({
    ...placed,
    kind: z.literal("question"),
    font: font.optional(),
    size: z.number().min(1).max(1000).default(72),
    color: DeckColorSchema.default("#ffffff"),
    align: z.enum(["left", "center", "right"]).default("center"),
    valign: z.enum(["top", "middle", "bottom"]).default("middle"),
    bold: z.boolean().optional(),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("choices"),
    font: font.optional(),
    size: z.number().min(1).max(1000).default(40),
    /** Its words' colour, on tiles of the quiz's colours. */
    color: DeckColorSchema.default("#ffffff"),
    /** Its tiles' corners, and the room between them. */
    radius: z.number().min(0).max(500).default(16),
    gap: z.number().min(0).max(500).default(24),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("join"),
    color: DeckColorSchema.default("#ffffff"),
    fill: DeckColorSchema.optional(),
  }),
  z.strictObject({
    ...placed,
    /** A Quiz slide's place for its question's picture, sound or video (issue #700). */
    kind: z.literal("media"),
    radius: z.number().min(0).max(500).default(16),
  }),
  z.strictObject({
    ...placed,
    kind: z.literal("countdown"),
    font: font.optional(),
    size: z.number().min(1).max(1000).default(64),
    color: DeckColorSchema.default("#ffffff"),
    fill: DeckColorSchema.optional(),
  }),
  z.strictObject({
    ...placed,
    /** A widget (issue #911): a clock, a countdown, a QR code, what's next in the set, drawn as a screen template's (`deckScreenWidget`). */
    kind: z.literal("widget"),
    widget: z.enum(DECK_WIDGETS),
    options: DeckWidgetOptionsSchema.prefault({}),
    font: font.optional(),
    /** Its text's height, in the canvas's units; left out, what fits its box. */
    size: z.number().min(1).max(1000).optional(),
    color: DeckColorSchema.default("#ffffff"),
    align: z.enum(["left", "center", "right"]).default("center"),
    fill: DeckColorSchema.optional(),
    radius: z.number().min(0).max(DECK_LIMITS.canvas).optional(),
  }),
]);
export type DeckElement = z.infer<typeof DeckElementSchema>;

/** A slide's background: a colour, or one of the deck's pictures or videos over it. */
export const DeckBackgroundSchema = z.strictObject({
  color: DeckColorSchema.default("#000000"),
  gradient: DeckGradientSchema.optional(),
  file: fileId.optional(),
  kind: z.enum(["picture", "video"]).optional(),
  fit: z.enum(["cover", "contain"]).default("cover"),
  /** What changes how its picture or video looks (issue #327). */
  filter: DeckFilterSchema.optional(),
  /** How much of its picture or video shows over its colour, when not all (a PowerPoint's see-through one, issue #935). */
  opacity: z.number().min(0).max(1).optional(),
});
export type DeckBackground = z.infer<typeof DeckBackgroundSchema>;

export const DeckSlideSchema = z.strictObject({
  id: id(ID_PREFIXES.slide),
  /** Its own name in the slide list; null, its first words. */
  name: z.string().trim().max(DECK_LIMITS.name).nullable().default(null),
  /** Skipped when the deck is shown. */
  hidden: z.boolean().default(false),
  background: DeckBackgroundSchema.prefault({}),
  elements: z.array(DeckElementSchema).max(DECK_LIMITS.elements).default([]),
  /** The speaker's notes, for the stage screen and the presenter. */
  notes: z.string().max(DECK_LIMITS.notes).default(""),
  /** Words that are on the slide but not as text (a PDF page's, a picture's): searched and used for its name, never drawn. */
  words: z.string().max(DECK_LIMITS.text).default(""),
  /** How long it stays before moving on by itself, from its last click (PowerPoint's "After"; a lobby loop, #651); null: until the next click. */
  seconds: z.number().min(0).max(3600).nullable().default(null),
  /** The deck's section it's in (issue #690), by its id; left out, or one the deck no longer has, none. */
  section: id(ID_PREFIXES.deckSection).optional(),
  /** The page template it was made from (issue #680), so it's laid out again when the deck changes size. */
  layout: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(),
  /** How it comes in (issue #652); left out, as the screen's template says. */
  transition: DeckTransitionSchema.optional(),
  /** Where it is on the deck's map (issue #831), for the `canvas` transition; left out, on the path in the slides' order. */
  place: DeckPlaceSchema.optional(),
  /** An overview (issue #858): the whole canvas, every other slide where it is, under its own elements. */
  overview: z.literal(true).optional(),
  /** Its elements' animations, in the order they play (issue #652): its clicks are its steps. */
  animations: z.array(DeckAnimationSchema).max(DECK_LIMITS.elements).optional(),
  /** A Quiz slide (issue #649): the quiz it shows, drawn with its elements once per question. */
  quiz: z.strictObject({ quizId: z.string().min(1).max(40) }).optional(),
  /** Where it came from: a PDF's page, a picture, a video, a PowerPoint's slide (#647). */
  source: z
    .strictObject({ kind: z.enum(["pdf", "picture", "video", "sound", "pptx", "html"]), name: z.string().max(200).optional(), page: z.number().int().min(1).optional() })
    .nullable()
    .default(null),
});
export type DeckSlide = z.infer<typeof DeckSlideSchema>;

/** A name over a run of the deck's slides (issue #690): in the slide list, the grid and Live. Its slides say they're in it. */
export const DeckSectionSchema = z.strictObject({
  id: id(ID_PREFIXES.deckSection),
  name: z.string().trim().min(1).max(DECK_LIMITS.name),
  /** Where it is on the canvas as a topic (issue #858), as a slide's place; left out, where the canvas's layout puts it. */
  place: DeckPlaceSchema.optional(),
  /** What an overview shows in place of its slides, with its name; left out, its slides. */
  cover: DeckBackgroundSchema.optional(),
});
export type DeckSection = z.infer<typeof DeckSectionSchema>;

/**
 * A font that came with the deck (a PowerPoint's embedded font): one face of
 * a family, as its text names it, drawn from the deck's file before any
 * stand-in. Only fonts whose makers allow it are kept.
 */
export const DeckEmbeddedFontSchema = z.strictObject({
  family: font,
  weight: z.number().int().min(1).max(1000).default(400),
  /** The heaviest it's drawn at, for a variable font (issue #882): one file for every weight from `weight` to it. */
  weightTo: z.number().int().min(1).max(1000).optional(),
  italic: z.boolean().default(false),
  /** The letters it's for, as CSS's `unicode-range`, when a family's are in several files (issue #882). */
  range: z.string().max(2000).regex(/^[U0-9A-F?+,\s-]+$/i).optional(),
  file: fileId,
});
export type DeckEmbeddedFont = z.infer<typeof DeckEmbeddedFontSchema>;

/** Fonts with more of them after, each face once, up to what a deck holds. */
export function deckFontsWith(fonts: readonly DeckEmbeddedFont[], more: readonly DeckEmbeddedFont[]): DeckEmbeddedFont[] {
  const face = (one: DeckEmbeddedFont) => `${one.family.toLowerCase()}|${one.weight}|${one.weightTo ?? one.weight}|${one.italic}|${one.range ?? ""}`;
  const had = new Set(fonts.map(face));
  return [...fonts, ...more.filter((one) => !had.has(face(one)))].slice(0, DECK_LIMITS.fonts);
}

/**
 * A layout of the deck's own (issue #720: a PowerPoint's slide layouts): a
 * slide to start others from, its design's shapes and pictures with its
 * placeholders (text boxes showing what goes in them, shapes holding a
 * picture). Never shown on screens.
 */
export const DeckLayoutSchema = z.strictObject({
  id: id(ID_PREFIXES.deckLayout),
  name: z.string().trim().min(1).max(DECK_LIMITS.name),
  background: DeckBackgroundSchema.prefault({}),
  elements: z.array(DeckElementSchema).max(DECK_LIMITS.elements).default([]),
});
export type DeckLayout = z.infer<typeof DeckLayoutSchema>;

/** A deck's theme (issue #720: a PowerPoint's): colours offered beside every colour, and fonts for headings and body text. */
export const DeckThemeSchema = z.strictObject({
  colors: z.array(z.strictObject({ name: z.string().trim().min(1).max(40), color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "a theme colour is written #rrggbb") })).max(12).default([]),
  fonts: z.strictObject({ heading: font.optional(), body: font.optional() }).default({}),
});
export type DeckTheme = z.infer<typeof DeckThemeSchema>;

export const DeckDocumentSchema = z.strictObject({
  $schema: z.literal(DECK_DOCUMENT_SCHEMA),
  /** Goes up with every save: a screen showing an older one reads the deck again. */
  revision: z.number().int().min(0),
  size: z
    .strictObject({ width: z.number().int().min(16).max(DECK_LIMITS.canvas), height: z.number().int().min(16).max(DECK_LIMITS.canvas) })
    .default({ ...DECK_DEFAULT_SIZE }),
  slides: z.array(DeckSlideSchema).max(DECK_LIMITS.slides),
  /** Its sections' names (issue #690); which slides are in each, the slides say. */
  sections: z.array(DeckSectionSchema).max(DECK_LIMITS.slides).optional(),
  /** Its canvas laid out by topics, its sections (issue #858); left out, every slide on one path. */
  canvas: DeckCanvasSchema.optional(),
  /** Fonts that came with it (a PowerPoint's embedded fonts), each face once. */
  fonts: z.array(DeckEmbeddedFontSchema).max(DECK_LIMITS.fonts).optional(),
  /** Its own layouts (issue #720), offered first when adding a slide. */
  layouts: z.array(DeckLayoutSchema).max(DECK_LIMITS.layouts).optional(),
  /** Its theme's colours and fonts (issue #720). */
  theme: DeckThemeSchema.optional(),
});
export type DeckDocument = z.infer<typeof DeckDocumentSchema>;
/** A document as a client writes it: defaults left out. */
export type DeckDocumentInput = z.input<typeof DeckDocumentSchema>;

/**
 * A stored or sent deck document, checked: throws on anything that isn't a
 * DeckDocument v1 (another `$schema`, an unknown field, a slide's id twice).
 */
export function readDeckDocument(json: unknown): DeckDocument {
  const schema = (json as { $schema?: unknown } | null)?.$schema;
  if (schema !== DECK_DOCUMENT_SCHEMA) throw new Error(`Not a DeckDocument v1 (its $schema is ${JSON.stringify(schema ?? null)})`);
  const document = DeckDocumentSchema.parse(json);
  const problem = deckDocumentProblem(document);
  if (problem) throw new Error(problem);
  return document;
}

/** What's wrong with a deck that its schema can't say: an id used twice. Null when nothing. */
export function deckDocumentProblem(document: Pick<DeckDocument, "slides" | "sections" | "layouts">): string | null {
  const ids = new Set<string>();
  for (const layout of document.layouts ?? []) {
    for (const one of [layout.id, ...layout.elements.map((element) => element.id)]) {
      if (ids.has(one)) return `The id ${one} is used twice in the deck`;
      ids.add(one);
    }
  }
  for (const section of document.sections ?? []) {
    if (ids.has(section.id)) return `The id ${section.id} is used twice in the deck`;
    ids.add(section.id);
  }
  for (const slide of document.slides) {
    for (const one of [slide.id, ...slide.elements.map((element) => element.id), ...(slide.animations ?? []).map((animation) => animation.id)]) {
      if (ids.has(one)) return `The id ${one} is used twice in the deck`;
      ids.add(one);
    }
  }
  return null;
}

/** An empty deck: no slides yet, at revision 0. */
export function emptyDeckDocument(size: { width: number; height: number } = DECK_DEFAULT_SIZE): DeckDocument {
  return { $schema: DECK_DOCUMENT_SCHEMA, revision: 0, size: { width: size.width, height: size.height }, slides: [] };
}

/** A new slide, with a fresh id: a picture's, a video's or a PDF page's fills it, else a plain colour. */
export function newDeckSlide(fields: Partial<Omit<DeckSlide, "id">> = {}): DeckSlide {
  return DeckSlideSchema.parse({ id: generateId(ID_PREFIXES.slide), ...fields });
}

/** An HTML piece's working part (issue #897), over the copies (`ids`) of what it was over. */
export function deckPartOver<T extends DeckElement>(element: T, ids: ReadonlyMap<string, string>): T {
  return element.kind === "html" && element.part ? { ...element, part: { ...element.part, over: element.part.over.flatMap((id) => ids.get(id) ?? []) } } : element;
}

/** A new slide from one of the deck's own layouts (issue #720): its background and elements, with fresh ids, its placeholders to fill in. */
export function deckSlideFromLayout(layout: DeckLayout): DeckSlide {
  const groups = new Map<string, string>();
  const elements = layout.elements.map((element) => {
    const copy = { ...structuredClone(element), id: generateId(ID_PREFIXES.slideElement) };
    if (element.group) copy.group = groups.get(element.group) ?? groups.set(element.group, generateId(ID_PREFIXES.slideGroup)).get(element.group)!;
    return copy;
  });
  return newDeckSlide({ background: structuredClone(layout.background), elements });
}

/** A copy of a slide with fresh ids for it and its elements: duplicating it in a deck, or into another. */
export function copyDeckSlide(slide: DeckSlide): DeckSlide {
  const ids = new Map(slide.elements.map((element) => [element.id, generateId(ID_PREFIXES.slideElement)]));
  const copy: DeckSlide = { ...structuredClone(slide), id: generateId(ID_PREFIXES.slide), elements: slide.elements.map((element) => ({ ...deckPartOver(structuredClone(element), ids), id: ids.get(element.id)!, morph: element.morph ?? element.id })) };
  // Its elements name the ones they copy, so a Morph pairs them; its animations follow their new ids (issue #652); a group keeps its id, which is only the slide's.
  // Its place on the map stays the one it copies': the copy is on the path (issue #831).
  delete copy.place;
  if (slide.animations) copy.animations = slide.animations.map((animation) => ({ ...structuredClone(animation), id: generateId(ID_PREFIXES.deckAnimation), target: ids.get(animation.target) ?? animation.target, ...(animation.press ? { press: ids.get(animation.press) ?? animation.press } : {}) }));
  return copy;
}

/** A text box's words as plain text, a line per paragraph: what a plain editor shows. */
export function textBoxText(paragraphs: Pick<DeckParagraph, "runs">[]): string {
  return paragraphs.map(paragraphText).join("\n");
}

/**
 * Plain text back into paragraphs, a line each. A line whose words didn't
 * change keeps its paragraph as it was (its runs' looks, its list); a changed
 * one keeps its paragraph's alignment and list and its first run's look, so
 * typing in a box keeps how it looked.
 */
export function paragraphsFromText(text: string, previous: DeckParagraph[] = []): DeckParagraph[] {
  return text.split(/\r?\n/).map((line, index) => {
    const before = previous[index] ?? previous[previous.length - 1];
    if (before && previous[index] && paragraphText(before) === line) return before;
    // The paragraph's own fields and its first run's look, the words replaced.
    return { ...before, runs: [{ ...before?.runs[0], text: line }] };
  });
}

/** A paragraph's words, as read. */
export function paragraphText(paragraph: Pick<DeckParagraph, "runs">): string {
  return paragraph.runs.map((run) => run.text).join("");
}

/**
 * A slide's words, line by line, as a stage screen or a search reads them:
 * its text boxes' paragraphs (a passage's reference) in reading order (top to bottom, then left to
 * right), then the words it holds as a picture. Spaces are evened out and
 * empty lines dropped.
 */
export function deckSlideLines(slide: Pick<DeckSlide, "elements" | "words">): string[] {
  const boxes = slide.elements
    .filter((element): element is Extract<DeckElement, { kind: "text" | "passage" }> => element.kind === "text" || element.kind === "passage")
    .slice()
    .sort((a, b) => a.y - b.y || a.x - b.x);
  // A passage by its reference: its words aren't in the deck (issue #648).
  const lines = boxes.flatMap((box) => (box.kind === "passage" ? [box.reference] : box.paragraphs.flatMap((paragraph) => paragraphText(paragraph).split(/\r?\n/))));
  lines.push(...slide.words.split(/\r?\n/));
  return lines.map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** A slide's name in a list: its own, else its first line, else "Slide N" (`fallback`). */
export function deckSlideName(slide: Pick<DeckSlide, "name" | "elements" | "words">, fallback: string): string {
  return slide.name?.trim() || deckSlideLines(slide)[0]?.slice(0, 80) || fallback;
}

/**
 * A deck as the screens cut it (Oneverse Slides, #646): one slide each,
 * hidden ones skipped, in order, and one a step for a slide whose
 * animations wait for clicks (issue #652). The hidden ones a button opens
 * (issue #844, `deckOpenedSlides`) come after them, each an `aside`: Next
 * goes from it to the next slide shown after it, or back to the last one. `lines` are the slide's words, so
 * `slideKey` changes when they do; `passId` is the slide's id, which a screen
 * draws with `DeckSlide`, and `deck` says which of the document's slides it is.
 */
export function deckSlides(document: Pick<DeckDocument, "slides"> & { quizzes?: DeckQuizzes }): ScreenSlide[] {
  const shown = document.slides.filter((slide) => !slide.hidden);
  const cut = shown.flatMap((slide, index) => cutSlide(document, slide, index));
  const ordered = cut.length;
  deckOpenedSlides(document).forEach((slide, index) => {
    const place = document.slides.indexOf(slide);
    const after = shown.findIndex((one) => document.slides.indexOf(one) > place);
    const next = after < 0 ? ordered - 1 : cut.findIndex((one) => one.passIndex === after);
    const previous = after < 0 ? ordered - 1 : Math.max(0, next - 1);
    const steps = cutSlide(document, slide, shown.length + index);
    const from = cut.length;
    cut.push(...steps.map((one, step) => ({ ...one, aside: { before: step === 0 ? previous : from + step - 1, after: step === steps.length - 1 ? next : from + step + 1 } })));
  });
  return cut;
}

/** One slide as the screens cut it: a screen slide a step. */
function cutSlide(document: { quizzes?: DeckQuizzes }, slide: DeckSlide, index: number): ScreenSlide[] {
  const one = { passIndex: index, passId: slide.id, label: slide.name?.trim() || null, lines: deckSlideLines(slide) };
  // A Quiz slide is a screen slide a step of its quiz (issue #649): people joining (#700), then each question asked, then its results.
  const quiz = slide.quiz ? document.quizzes?.[slide.quiz.quizId] : null;
  if (quiz && quiz.document.questions.length) {
    return Array.from({ length: quizSteps(quiz.document) }, (_, step) => {
      const { question, phase } = quizStep(quiz.document, step)!;
      const lines = phase === "join" || phase === "podium" ? [quiz.name] : phase === "leaderboard" ? [question.prompt] : [question.prompt, ...question.choices.map((choice) => choice.text)];
      return { ...one, lines: lines.filter(Boolean), part: step, deck: { slideId: slide.id, step } };
    });
  }
  // A slide with clicks is a screen slide a step (issue #652): Next plays its next one, and `part` is the step.
  // Its last step moves on by itself after the slide's `seconds`, when it has some.
  // An HTML presentation's slide is a screen slide a page (issue #768), each named by its title.
  const html = deckHtmlElement(slide);
  if (html) {
    return Array.from({ length: html.pages }, (_, step) => {
      const title = html.titles[step]?.trim();
      return { ...one, lines: title ? [title] : one.lines, part: step, deck: { slideId: slide.id, step } };
    });
  }
  const steps = deckSlideSteps(slide);
  const advance = typeof slide.seconds === "number" ? { advance: slide.seconds } : {};
  const played = deckPlayed(slide);
  const plays = played ? { plays: played } : {};
  if (steps === 1) return [{ ...one, part: 0, deck: { slideId: slide.id, ...advance, ...plays } }];
  return Array.from({ length: steps }, (_, step) => ({ ...one, part: step, deck: { slideId: slide.id, step, ...(step === steps - 1 ? advance : {}), ...plays } }));
}

/** What's played on a slide, as its controls need it (issue #995). */
export interface DeckPlayed {
  /** The element's. */
  id: string;
  kind: "video" | "youtube" | "sound";
  start?: number;
  end?: number;
  loop?: true;
  muted?: true;
  /** A video file's languages and subtitles (issue #996), when it has any. */
  tracks?: VideoTracks;
}

/** The video or the sound of a slide whoever presents runs (issue #995): its first video, one that isn't only there to move behind the words before one that is, else its first sound. */
export function deckPlayed(slide: Pick<DeckSlide, "elements">): DeckPlayed | null {
  const media = slide.elements.filter((element) => element.kind === "video" || element.kind === "youtube" || element.kind === "sound");
  const behind = (element: (typeof media)[number]) => element.loop && element.kind !== "sound" && element.muted;
  const element = media.find((one) => one.kind !== "sound" && !behind(one)) ?? media.find((one) => one.kind === "sound") ?? media[0];
  if (!element) return null;
  return { id: element.id, kind: element.kind, ...(element.start && { start: element.start }), ...(element.end && { end: element.end }), ...(element.loop && { loop: true as const }), ...(element.kind !== "sound" && element.muted && { muted: true as const }), ...(element.kind === "video" && (element.audio || element.captions) && { tracks: { language: element.language, audio: element.audio, captions: element.captions } }) };
}

/** The slides a slide's elements go to when pressed (issue #768), by the element: only those the deck has, hidden ones too (issue #844). */
export function deckGoTos(document: Pick<DeckDocument, "slides">, slide: Pick<DeckSlide, "id" | "elements">): Map<string, string> {
  const others = new Set(document.slides.filter((one) => one.id !== slide.id).map((one) => one.id));
  return new Map(slide.elements.flatMap((element) => (element.goTo && others.has(element.goTo) ? [[element.id, element.goTo] as const] : [])));
}

/** The hidden slides something pressed opens (issue #844), from a slide shown or from another of them, in the deck's order. */
export function deckOpenedSlides(document: Pick<DeckDocument, "slides">): DeckSlide[] {
  const hidden = new Map(document.slides.filter((slide) => slide.hidden).map((slide) => [slide.id, slide]));
  if (hidden.size === 0) return [];
  const opened = new Set<string>();
  const from = document.slides.filter((slide) => !slide.hidden);
  for (const slide of from) {
    for (const id of deckGoTos(document, slide).values()) {
      const target = hidden.get(id);
      if (!target || opened.has(id)) continue;
      opened.add(id);
      from.push(target);
    }
  }
  return document.slides.filter((slide) => opened.has(slide.id));
}

/**
 * A deck as anyone with its public link gets it (issue #905): what its slides
 * show and nothing else - not the speaker's notes, the hidden slides nothing
 * opens, the files' names it was made from, nor its own layouts.
 */
export function publicDeckDocument(document: DeckDocument): DeckDocument {
  const opened = new Set(deckOpenedSlides(document));
  const slides = document.slides.filter((slide) => !slide.hidden || opened.has(slide)).map((slide) => ({ ...slide, notes: "", source: null }));
  const sections = document.sections?.filter((section) => slides.some((slide) => slide.section === section.id));
  return { ...document, slides, sections, layouts: undefined };
}

/** The HTML presentation a slide is (issue #768), its pages the slide's steps; one in a box on it isn't (issue #832). */
export function deckHtmlElement(slide: Pick<DeckSlide, "elements">): Extract<DeckElement, { kind: "html" }> | null {
  return (slide.elements.find((element) => element.kind === "html" && !element.box) as Extract<DeckElement, { kind: "html" }> | undefined) ?? null;
}

/** A colour as a screen draws it: a brand's from `brandColors` (by id), else as written; an unknown brand colour is null. */
export function deckColor(color: DeckColor | undefined, brandColors: Record<string, string> = {}): string | null {
  if (!color) return null;
  if (color.startsWith("brand:")) return brandColors[color.slice(6)] ?? null;
  return color;
}

/** The quizzes a deck's Quiz slides show (issue #649), each once, in the order they come. */
export function deckQuizIds(document: Pick<DeckDocument, "slides">): string[] {
  return [...new Set(document.slides.flatMap((slide) => (slide.quiz ? [slide.quiz.quizId] : [])))];
}

/** The files a deck uses, each once: what's kept with it offline and copied with it. */
export function deckFileIds(document: Pick<DeckDocument, "slides" | "fonts" | "layouts"> & Partial<Pick<DeckDocument, "sections">>): string[] {
  const ids = new Set<string>();
  for (const { cover } of document.sections ?? []) for (const id of [cover?.file, cover?.filter?.file]) if (id) ids.add(id);
  for (const face of document.fonts ?? []) ids.add(face.file);
  for (const slide of [...document.slides, ...(document.layouts ?? [])]) {
    if (slide.background.file) ids.add(slide.background.file);
    if (slide.background.filter?.file) ids.add(slide.background.filter.file);
    for (const element of slide.elements) {
      if (element.kind === "picture" || element.kind === "video" || element.kind === "sound" || element.kind === "html") ids.add(element.file);
      if ((element.kind === "picture" || element.kind === "video") && element.filter?.file) ids.add(element.filter.file);
      if (element.kind === "video") for (const track of [...(element.audio ?? []), ...(element.captions ?? [])]) ids.add(track.file);
      if (element.kind === "text") for (const { marker } of element.paragraphs) if (marker?.file) ids.add(marker.file);
    }
  }
  return [...ids];
}

/** The files a deck uses as its videos' subtitles (issue #996): read, never shown themselves. */
export function deckCaptionFileIds(document: Pick<DeckDocument, "slides" | "layouts">): Set<string> {
  return new Set([...document.slides, ...(document.layouts ?? [])].flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "video" ? (element.captions ?? []).map((one) => one.file) : []))));
}

/** The files a deck uses as filters (issue #327): shaders, never shown themselves. */
export function deckFilterFileIds(document: Pick<DeckDocument, "slides" | "layouts"> & Partial<Pick<DeckDocument, "sections">>): Set<string> {
  const filters = [...document.slides, ...(document.layouts ?? [])].flatMap((slide) => [slide.background.filter, ...slide.elements.map((element) => (element.kind === "picture" || element.kind === "video" ? element.filter : undefined))]);
  filters.push(...(document.sections ?? []).map((section) => section.cover?.filter));
  return new Set(filters.flatMap((filter) => (filter?.file ? [filter.file] : [])));
}

/**
 * The deck with its files' ids changed (a copy's, an archive's import): each
 * file is `rename`d, and a picture or video whose file has no new id is taken
 * off its slide (a background keeps its colour), a font or a filter without one dropped.
 */
export function renameDeckFiles(document: DeckDocument, rename: (fileId: string) => string | null | undefined): DeckDocument {
  const fonts = document.fonts?.flatMap((face) => {
    const file = rename(face.file);
    return file ? [{ ...face, file }] : [];
  });
  const refiltered = <T extends { filter?: DeckFilter }>(one: T): T => {
    if (!one.filter?.file) return one;
    const { filter, ...rest } = one;
    const file = rename(filter.file!);
    return (file ? { ...rest, filter: { ...filter, file } } : rest) as T;
  };
  const behind = (background: DeckBackground): DeckBackground => {
    if (!background.file) return background;
    const file = rename(background.file);
    return file ? refiltered({ ...background, file }) : { color: background.color, fit: background.fit };
  };
  // A bullet whose picture has no new id is its sign again.
  const rebulleted = (paragraph: DeckParagraph): DeckParagraph => {
    if (!paragraph.marker?.file) return paragraph;
    const { marker, ...rest } = paragraph;
    const { file, ...plain } = marker;
    const name = rename(file!);
    return name ? { ...rest, marker: { ...plain, file: name } } : Object.keys(plain).length ? { ...rest, marker: plain } : rest;
  };
  const renamed = <T extends Pick<DeckSlide, "background" | "elements">>(slide: T): T => {
    const background = behind(slide.background);
    const elements = slide.elements.flatMap((element): DeckElement[] => {
      if (element.kind === "text") return [{ ...element, paragraphs: element.paragraphs.map(rebulleted) }];
      if (element.kind !== "picture" && element.kind !== "video" && element.kind !== "sound" && element.kind !== "html") return [element];
      const name = rename(element.file);
      if (!name) return [];
      if (element.kind === "video") return [refiltered(renameTracks({ ...element, file: name }, rename))];
      return [element.kind === "picture" ? refiltered({ ...element, file: name }) : { ...element, file: name }];
    });
    return { ...slide, background, elements };
  };
  return {
    ...document,
    ...(fonts ? { fonts } : {}),
    ...(document.layouts ? { layouts: document.layouts.map(renamed) } : {}),
    ...(document.sections ? { sections: document.sections.map((section) => (section.cover ? { ...section, cover: behind(section.cover) } : section)) } : {}),
    slides: document.slides.map(renamed),
  };
}

/** A deck's file as clients get it (issue #646): its address signed for a day or two. */
export interface DeckFileView {
  id: string;
  kind: "picture" | "video" | "sound" | "source" | "font" | "html" | "shader" | "captions";
  mimeType: string;
  filename: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
}

/** A file being made into slides (`Deck.importing`): how far it got, or why it failed. */
export interface DeckImporting {
  fileId: string;
  name: string;
  state: "waiting" | "working" | "failed" | "done";
  done: number;
  pages: number;
  error?: string;
  /** Once done (a PowerPoint): what it held that the slides don't, counted by kind. */
  leftOut?: DeckLeftOut;
  /** And where (issue #683): the slide, and the box it took when it has one. The first 200. */
  leftOutAt?: DeckLeftOutPlace[];
}

/** Where a PowerPoint held something its slides don't (issue #683). */
export interface DeckLeftOutPlace {
  kind: keyof DeckLeftOut;
  slideId: string;
  /** Its box on the slide, in canvas units. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/** What a PowerPoint held that its slides don't: charts, videos and sounds, pictures that couldn't be read, other parts; shapes drawn as their box; words cut for length; animations and slides' transitions. Of a deck's own file (issue #848): slides whose quiz isn't here, slides over a deck's limit. */
export type DeckLeftOut = Partial<Record<"charts" | "media" | "pictures" | "shapes" | "elements" | "text" | "animations" | "transitions" | "fonts" | "outside" | "quizzes" | "slides", number>>;

interface DeckOwner {
  ownerScope: "USER" | "TEAM" | "ORGANIZATION";
  ownerUserId: string | null;
  ownerTeamId: string | null;
  ownerOrganizationId: string | null;
  /** Its team's or organisation's name, or someone else's when it's theirs (issue #921); null for one's own. */
  ownerName: string | null;
  canEdit: boolean;
  /** Deletes it, puts it away, gives it away or shares it: false for who changes it because it's shared with them, or in a set they change (issue #898). Left out by an older server: as canEdit. */
  canManage?: boolean;
  /** One's to open only because it's shared by name (issue #921) with one, or a team or an organisation of one's. Left out by an older server. */
  sharedWithYou?: boolean;
  /** …with oneself: one may leave it. */
  canLeave?: boolean;
  /** Shared by name with someone, for who manages it. */
  isShared?: boolean;
}

/** A deck in a list: its first slide shown (and the files that slide shows) for its card. */
export interface DeckSummary extends DeckOwner {
  id: string;
  name: string;
  size: DeckDocument["size"];
  slides: number;
  firstSlide: DeckSlide | null;
  firstSlideFiles: DeckFileView[];
  brand: DeckBrandView | null;
  importing: DeckImporting | null;
  /** Its Bible passages' verses (issue #648), by `deckPassageKey`: when it's opened, not with a save's answer. */
  passages?: DeckPassages;
  /** Its calendars' events (issue #650), by `deckCalendarKey`; older servers leave it out. */
  calendars?: DeckCalendars;
  /** When it was put away (issue #867); null when it wasn't. */
  archivedAt: string | null;
  /** Anyone with its public link can view it now (issue #905). Left out by an older server. */
  hasLink?: boolean;
  updatedAt: string;
}

/** A deck's public link (issue #905), for who manages the deck: its address is Slides' `/view/<token>`. */
export interface DeckLink {
  token: string;
  /** When it stops working; null, only when it's turned off. */
  expiresAt: string | null;
  createdAt: string;
}

/** A deck as its public link shows it (issue #905): `publicDeckDocument`, with the files its slides show. */
export interface PublicDeck {
  name: string;
  document: DeckDocument;
  files: DeckFileView[];
  brand: DeckBrandView | null;
  passages: DeckPassages;
  /** Its calendars' events (issue #650), by `deckCalendarKey`; older servers leave it out. */
  calendars?: DeckCalendars;
  quizzes: DeckQuizzes;
}

/** A deck opened: its document and files. */
/**
 * A deck's brand kit as its slides use it (issue #648): its colours (a slide
 * draws `brand:<id>` with the colour's dark side, as screens do), its fonts by
 * role (a built-in family, or an uploaded font's address) and its logos.
 */
/** A free picture a search found (issue #648): small enough to show in a list, with who took it. */
export interface FreePicture {
  provider: "pexels" | "pixabay";
  id: string;
  width: number;
  height: number;
  /** A small version, to show in the results (the provider's own address). */
  thumbUrl: string;
  alt: string;
  /** Who took it, and their page at the provider. */
  author: string;
  authorUrl: string | null;
  /** The picture's own page at the provider. */
  pageUrl: string;
}

export interface FreePictureResults {
  pictures: FreePicture[];
  /** Whether there's another page of them. */
  more: boolean;
}

/** Which providers can be searched now: the admin set their key, or the environment did. */
export type FreePictureProviders = Record<"pexels" | "pixabay", boolean>;

/** Admin's view of the free picture keys: where each comes from, never the key itself. */
export interface FreePictureSettings {
  pexels: { source: "database" | "env" | "none"; hasDatabaseKey: boolean };
  pixabay: { source: "database" | "env" | "none"; hasDatabaseKey: boolean };
}

/** A free picture added to a deck: the file, and the credit to show with it. */
export interface DeckFreePictureAdded {
  file: DeckFileView;
  credit: string;
}

export interface DeckBrandView {
  id: string;
  name: string;
  colors: BrandColor[];
  fonts: Partial<Record<BrandFontRole, { family: string } | { id: string; url: string }>>;
  logos: { id: string; kind: BrandLogoKind; url: string }[];
}

export interface DeckDetail extends DeckOwner {
  id: string;
  name: string;
  document: DeckDocument;
  files: DeckFileView[];
  brand: DeckBrandView | null;
  importing: DeckImporting | null;
  /** Its Bible passages' verses (issue #648), by `deckPassageKey`: when it's opened, not with a save's answer. */
  passages?: DeckPassages;
  /** Its calendars' events (issue #650), by `deckCalendarKey`; older servers leave it out. */
  calendars?: DeckCalendars;
  /** Its Quiz slides' quizzes (issue #649), by id: when it's opened, not with a save's answer. */
  quizzes?: DeckQuizzes;
  createdAt: string;
  updatedAt: string;
}

/** A save in a deck's history, or the deck as it is now. */
export interface DeckSave {
  /** "now" for the deck as it is now. */
  id: string;
  current: boolean;
  revision: number;
  name: string;
  slides: number;
  savedAt: string;
  savedBy: { id: string; displayName: string } | null;
  /** The app it was saved through for them (an AI agent, issue #751), or null. */
  viaApp: string | null;
  /** A file's slides brought in, an earlier save brought back; null: changes. */
  savedAs: "import" | "restore" | null;
}

/** One of them opened: its slides as they were, and what it changed from the one before it (null: nothing before it is kept). */
export interface DeckSaveDetail extends DeckSave {
  document: DeckDocument;
  files: DeckFileView[];
  brand: DeckBrandView | null;
  passages: DeckPassages;
  calendars?: DeckCalendars;
  quizzes?: DeckQuizzes;
  changes: DeckChanges | null;
}

/** A deck in a set (issue #646): what every screen shows, its files with their addresses. */
export interface SetItemDeck {
  id: string;
  name: string;
  document: DeckDocument;
  files: DeckFileView[];
  /** The set's own photos or video (issue #906), and what's chosen for them: nothing to open in Oneverse Slides. Left out for a presentation. */
  media?: SetMedia;
  /** Its brand kit; older servers leave it out. */
  brand?: DeckBrandView | null;
  /** Its Bible passages' verses (issue #648), by `deckPassageKey`, where their Bibles allow; older servers leave it out. */
  passages?: DeckPassages;
  /** Its calendars' events (issue #650), by `deckCalendarKey`; older servers leave it out. */
  calendars?: DeckCalendars;
  /** Its Quiz slides' quizzes (issue #709), by id; older servers leave it out. */
  quizzes?: DeckQuizzes;
}

/**
 * A quiz on its own in a set (issue #709): drawn as a deck of one Quiz slide
 * (`setItemQuizDocument`), its `id` the quiz's. Draw `view.deck ?? view.quiz`.
 */
export interface SetItemQuiz extends SetItemDeck {
  quizzes: DeckQuizzes;
}

/**
 * The deck with a placeholder where each of `places` was (issue #683): a
 * dashed box and its `label` ("Chart"), grouped, on its slide, to put a
 * picture in. A place with no box, or whose slide is gone, is skipped.
 */
export function deckMarkLeftOut<T extends Pick<DeckDocument, "slides">>(document: T, places: DeckLeftOutPlace[], label: (kind: DeckLeftOutPlace["kind"]) => string): T {
  const bySlide = new Map<string, DeckLeftOutPlace[]>();
  for (const place of places) if (place.w && place.h) bySlide.set(place.slideId, [...(bySlide.get(place.slideId) ?? []), place]);
  return {
    ...document,
    slides: document.slides.map((slide) => {
      const marks = bySlide.get(slide.id);
      if (!marks) return slide;
      const added = marks.flatMap((place): DeckElement[] => {
        const box = { x: place.x ?? 0, y: place.y ?? 0, w: place.w!, h: place.h! };
        const group = generateId(ID_PREFIXES.slideGroup);
        const size = Math.max(12, Math.min(48, Math.round(box.h / 6)));
        return [
          { ...box, id: generateId(ID_PREFIXES.slideElement), group, kind: "shape", shape: "rect", stroke: "#808080", strokeWidth: 3, dash: "dash" },
          { ...box, id: generateId(ID_PREFIXES.slideElement), group, kind: "text", paragraphs: [{ runs: [{ text: label(place.kind) }], align: "center" }], size, color: "#808080", valign: "middle" },
        ];
      });
      return { ...slide, elements: [...slide.elements, ...added].slice(0, DECK_LIMITS.elements) };
    }),
  };
}

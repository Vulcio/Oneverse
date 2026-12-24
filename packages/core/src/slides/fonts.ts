import { SCREEN_FONT_FAMILIES, SCREEN_FONT_KIND, SCREEN_FONT_KINDS, type ScreenFont } from "../screens/theme.js";
import type { DeckDocument, DeckElement, DeckTextRun } from "./index.js";

/**
 * Fonts a deck names, as screens draw them (issue #647). A deck keeps the
 * font its author picked ("Calibri", "Lato Light", "Avenir Next LT Pro"), and
 * screens only have the fonts bundled with the app - never one fetched from
 * Google or a device's own. So each name is drawn with a stand-in: the same
 * family when it's free and bundled (Lato, Montserrat), else a free font made
 * to the same widths (Carlito for Calibri, Arimo for Arial, Tinos for Times
 * New Roman), else the nearest look-alike, so words wrap where they did in
 * PowerPoint. The name comes first, so a device that has the real font uses it.
 */

/** Stand-ins bundled for decks on top of the screens' own fonts (all OFL or Apache 2.0). */
export const DECK_STAND_IN_FAMILIES = {
  carlito: '"Carlito"',
  caladea: '"Caladea"',
  arimo: '"Arimo Variable", "Arimo"',
  tinos: '"Tinos"',
  cousine: '"Cousine"',
  gelasio: '"Gelasio Variable", "Gelasio"',
  lato: '"Lato"',
  roboto: '"Roboto Variable", "Roboto"',
  "roboto-condensed": '"Roboto Condensed Variable", "Roboto Condensed"',
  "roboto-slab": '"Roboto Slab Variable", "Roboto Slab"',
  "nunito-sans": '"Nunito Sans Variable", "Nunito Sans"',
  "noto-sans": '"Noto Sans Variable", "Noto Sans"',
  /** With a width axis: a condensed serif's stand-in (Bodoni MT Condensed). */
  "noto-serif": '"Noto Serif Variable", "Noto Serif"',
  "bodoni-moda": '"Bodoni Moda Variable", "Bodoni Moda"',
  "libre-franklin": '"Libre Franklin Variable", "Libre Franklin"',
  mulish: '"Mulish Variable", "Mulish"',
  figtree: '"Figtree Variable", "Figtree"',
  barlow: '"Barlow"',
  "pt-sans": '"PT Sans"',
  ubuntu: '"Ubuntu"',
  questrial: '"Questrial"',
  "fira-sans": '"Fira Sans"',
  archivo: '"Archivo Variable", "Archivo"',
  "comic-relief": '"Comic Relief"',
  jost: '"Jost Variable", "Jost"',
} as const;
export type DeckStandIn = keyof typeof DECK_STAND_IN_FAMILIES;
/** A font a screen loads to draw a deck: one of its own, or a deck's stand-in. */
export type DeckFontSource = ScreenFont | DeckStandIn;

/** Families by their name in lower case, without weight words: what stands in for each. */
const STAND_INS: Record<string, DeckFontSource> = {
  // Metric-compatible: the same widths, so words wrap where they did.
  calibri: "carlito",
  carlito: "carlito",
  cambria: "caladea",
  caladea: "caladea",
  arial: "arimo",
  "arial nova": "arimo",
  arimo: "arimo",
  helvetica: "arimo",
  "helvetica neue": "arimo",
  "liberation sans": "arimo",
  "times new roman": "tinos",
  times: "tinos",
  tinos: "tinos",
  "liberation serif": "tinos",
  "courier new": "cousine",
  courier: "cousine",
  cousine: "cousine",
  georgia: "gelasio",
  gelasio: "gelasio",
  // The same family, free and bundled.
  lato: "lato",
  roboto: "roboto",
  "roboto condensed": "roboto-condensed",
  "roboto slab": "roboto-slab",
  "nunito sans": "nunito-sans",
  nunito: "rounded",
  "noto sans": "noto-sans",
  "bodoni moda": "bodoni-moda",
  "libre franklin": "libre-franklin",
  mulish: "mulish",
  muli: "mulish",
  figtree: "figtree",
  barlow: "barlow",
  "pt sans": "pt-sans",
  ubuntu: "ubuntu",
  questrial: "questrial",
  "fira sans": "fira-sans",
  archivo: "archivo",
  jost: "jost",
  inter: "sans",
  montserrat: "geometric",
  lora: "serif",
  "playfair display": "elegant",
  playfair: "elegant",
  oswald: "condensed",
  "bebas neue": "display",
  "atkinson hyperlegible": "hyperlegible",
  "atkinson hyperlegible next": "hyperlegible",
  "dm sans": "dm-sans",
  manrope: "manrope",
  outfit: "outfit",
  poppins: "poppins",
  raleway: "raleway",
  "open sans": "open-sans",
  "work sans": "work-sans",
  "source sans": "source-sans",
  "source sans 3": "source-sans",
  "space grotesk": "space-grotesk",
  "josefin sans": "josefin",
  merriweather: "merriweather",
  "eb garamond": "garamond",
  "cormorant garamond": "cormorant",
  cormorant: "cormorant",
  "libre baskerville": "baskerville",
  "crimson pro": "crimson",
  // "Pro" is read as a maker's word and taken off.
  crimson: "crimson",
  "crimson text": "crimson",
  anton: "anton",
  "abril fatface": "abril",
  "dancing script": "dancing",
  caveat: "caveat",
  "jetbrains mono": "jetbrains",
  // Look-alikes, for fonts that aren't free.
  aptos: "sans",
  "aptos display": "sans",
  "segoe ui": "open-sans",
  tahoma: "noto-sans",
  verdana: "noto-sans",
  trebuchet: "fira-sans",
  "arial black": "archivo",
  "gill sans": "lato",
  avenir: "nunito-sans",
  "avenir next": "nunito-sans",
  futura: "jost",
  "century gothic": "questrial",
  "franklin gothic": "libre-franklin",
  "arial narrow": "roboto-condensed",
  bodoni: "bodoni-moda",
  garamond: "garamond",
  "book antiqua": "gelasio",
  palatino: "gelasio",
  "palatino linotype": "gelasio",
  "bookman old style": "gelasio",
  "century schoolbook": "gelasio",
  baskerville: "baskerville",
  "baskerville old face": "baskerville",
  didot: "bodoni-moda",
  impact: "anton",
  "sf pro": "sans",
  "sf pro display": "sans",
  "sf pro text": "sans",
  "proxima nova": "figtree",
  gotham: "geometric",
  consolas: "cousine",
  "lucida console": "cousine",
  "lucida sans": "noto-sans",
  corbel: "carlito",
  candara: "carlito",
  constantia: "caladea",
  "brush script mt": "dancing",
  "segoe script": "caveat",
  "segoe print": "comic-relief",
  "bradley hand": "caveat",
  chalkboard: "comic-relief",
  "comic sans": "comic-relief",
  "comic sans ms": "comic-relief",
  "comic relief": "comic-relief",
};

/** Words in a font's name that say its weight or width rather than its family, and what they mean. */
const WEIGHTS: [RegExp, number][] = [
  [/^(thin|hairline)$/, 100],
  [/^(extra ?light|ultra ?light)$/, 200],
  [/^(light|book)$/, 300],
  [/^(regular|normal)$/, 400],
  [/^medium$/, 500],
  [/^(semi ?bold|demi ?bold|demi)$/, 600],
  [/^bold$/, 700],
  [/^(extra ?bold|ultra ?bold|heavy)$/, 800],
  [/^(black|ultra)$/, 900],
];
/** Words that only say whose cut it is (Avenir Next LT Pro, Bodoni MT, Futura PT). */
const MAKERS = /^(lt|pro|std|mt|pt|ef|itc|com|w0[0-9]|w1g|ce|cyr|bt|ms)$/;
const NARROW = /^(condensed|cond|narrow|compressed|cn)$/;

export interface DeckFont {
  /** The family's name as written, then its stand-in's and the default's, as CSS. */
  css: string;
  /** The bundled font that stands in, to load. */
  standIn: DeckFontSource;
  /** Its weight when its name says one ("Lato Light": 300). */
  weight?: number;
  italic?: boolean;
  /** How narrow to draw it (CSS `font-stretch`): a narrow cut drawn by a stand-in that narrows. */
  stretch?: "condensed" | "extra-condensed";
  /** The stand-in's name, to say what draws it ("Carlito"). */
  drawnWith: string;
  /** How close the stand-in is (issue #683): the font itself, a font made to its widths, or a look-alike. */
  match: DeckFontMatch;
  /** Its kind: sans serif, serif, display, script or mono. */
  kind: DeckFontKind;
}
export type DeckFontMatch = "itself" | "widths" | "look-alike";
export type DeckFontKind = (typeof SCREEN_FONT_KINDS)[number];

/** How a deck's font name is drawn on screens: `name` as written, a bundled stand-in, and the weight its name says. */
export function deckFont(name: string): DeckFont {
  const written = name.replace(/["\\]/g, "").trim();
  const words = written.toLowerCase().replace(/[-_]+/g, " ").split(/\s+/).filter(Boolean);
  let weight: number | undefined;
  let italic = false;
  let condensed = false;
  // Weight and width words come after the family: take them off the end.
  while (words.length > 1) {
    // A family of its own, much wider than Arial.
    if (words.join(" ") === "arial black") {
      weight = 900;
      break;
    }
    const last = words[words.length - 1]!;
    const pair = words.length > 2 ? `${words[words.length - 2]} ${last}` : "";
    const both = pair ? WEIGHTS.find(([pattern]) => pattern.test(pair)) : undefined;
    const one = WEIGHTS.find(([pattern]) => pattern.test(last));
    if (both) {
      weight ??= both[1];
      words.splice(-2);
    } else if (one) {
      weight ??= one[1];
      words.pop();
    } else if (last === "italic" || last === "oblique") {
      italic = true;
      words.pop();
    } else if (NARROW.test(last)) {
      condensed = true;
      words.pop();
    } else if (MAKERS.test(last)) words.pop();
    else break;
  }
  const family = words.join(" ");
  const found = (condensed ? STAND_INS[`${family} condensed`] : undefined) ?? STAND_INS[family] ?? STAND_INS[words.slice(0, 2).join(" ")] ?? STAND_INS[words[0] ?? ""] ?? guess(family, condensed);
  // A narrow cut of a font whose stand-in has none: a font that narrows (Noto Serif's width axis), or a condensed sans.
  const standIn = condensed && !NARROW_STAND_INS.has(found) ? (SERIF_STAND_INS.has(found) ? "noto-serif" : "roboto-condensed") : found;
  const families = DECK_STAND_IN_FAMILIES[standIn as DeckStandIn] ?? SCREEN_FONT_FAMILIES[standIn as ScreenFont];
  const drawnWith = /^"([^"]+)"/.exec(families)?.[1]?.replace(/ Variable$/, "") ?? "Inter";
  const widths = condensed ? `${family} narrow` : (SAME_LETTERS[family] ?? family);
  const match: DeckFontMatch = drawnWith.toLowerCase() === family ? "itself" : SAME_WIDTHS.has(family) && !condensed ? "widths" : "look-alike";
  // A family whose weights are one font (issue #882: one the deck carries) is asked for by its own name too.
  const plain = weight !== undefined && !condensed ? deckFontFamily(written).family : written;
  return {
    css: `"${written}", ${plain !== written ? `"${plain}", ` : ""}${widths in DECK_FONT_WIDTHS ? `"${deckWidthFamily(widths)}", ` : ""}${families}, ${SCREEN_FONT_FAMILIES.sans}`,
    standIn,
    drawnWith,
    match,
    kind: (SCREEN_FONT_KIND as Record<string, DeckFontKind>)[standIn] ?? STAND_IN_KIND[standIn as DeckStandIn],
    ...(weight ? { weight } : {}),
    ...(italic ? { italic } : {}),
    // A condensed serif (Bodoni MT Condensed) is narrower than a condensed sans.
    ...(condensed ? { stretch: standIn === "noto-serif" ? ("extra-condensed" as const) : ("condensed" as const) } : {}),
  };
}

/** Fonts whose stand-in is made to the same widths, so words wrap where they did. */
const SAME_WIDTHS = new Set(["calibri", "cambria", "arial", "helvetica", "liberation sans", "times new roman", "times", "liberation serif", "courier new", "courier", "georgia", "comic sans", "comic sans ms"]);

/**
 * How wide a stand-in is drawn, against its own width, to take the room of the font it stands in for (issue #863):
 * regular and bold, from the two fonts' own letter widths weighed by how often a text uses each letter. The name is
 * the font's, as `deckFont` reads it. A screen makes a family of each (`deckWidthFamily`), the stand-in's files
 * drawn at that size.
 */
export const DECK_FONT_WIDTHS: Record<string, { regular: number; bold: number }> = {
  verdana: { regular: 1.082, bold: 1.137 },
  tahoma: { regular: 0.946, bold: 1.012 },
  trebuchet: { regular: 0.995, bold: 1.036 },
  "arial black": { regular: 1.048, bold: 1.048 },
  "arial narrow": { regular: 0.922, bold: 0.976 },
  palatino: { regular: 1.002, bold: 0.886 },
  "century gothic": { regular: 1.098, bold: 1.098 },
  "bookman old style": { regular: 1.112, bold: 1.02 },
  "century schoolbook": { regular: 1.048, bold: 1.01 },
};
/** The same letters under another name. */
const SAME_LETTERS: Record<string, string> = { "book antiqua": "palatino", "palatino linotype": "palatino" };

/** The family a screen makes of a stand-in drawn as wide as the font it stands in for. */
export const deckWidthFamily = (font: string) => `Oneverse ${font}`;

const STAND_IN_KIND: Record<DeckStandIn, DeckFontKind> = {
  carlito: "sans",
  caladea: "serif",
  arimo: "sans",
  tinos: "serif",
  cousine: "mono",
  gelasio: "serif",
  lato: "sans",
  roboto: "sans",
  "roboto-condensed": "display",
  "roboto-slab": "serif",
  "nunito-sans": "sans",
  "noto-sans": "sans",
  "noto-serif": "serif",
  "bodoni-moda": "serif",
  "libre-franklin": "sans",
  mulish: "sans",
  figtree: "sans",
  barlow: "sans",
  "pt-sans": "sans",
  ubuntu: "sans",
  questrial: "sans",
  "fira-sans": "sans",
  archivo: "sans",
  "comic-relief": "script",
  jost: "sans",
};

/** Stand-ins that are narrow already, or narrow with `font-stretch`. */
const NARROW_STAND_INS = new Set<DeckFontSource>(["roboto-condensed", "condensed", "display", "anton", "noto-serif", "noto-sans"]);
const SERIF_STAND_INS = new Set<DeckFontSource>(["caladea", "tinos", "gelasio", "bodoni-moda", "roboto-slab", "serif", "elegant", "merriweather", "garamond", "cormorant", "baskerville", "crimson", "abril"]);

/** A font nothing names: the stand-in its name hints at, else Inter. */
function guess(family: string, condensed: boolean): DeckFontSource {
  if (condensed || /narrow|compressed|condensed/.test(family)) return "roboto-condensed";
  if (/mono|code|courier|console|typewriter/.test(family)) return "cousine";
  if (/script|hand|brush|marker|signature|callig/.test(family)) return "dancing";
  if (/slab|egyptian|rockwell|clarendon/.test(family)) return "roboto-slab";
  if (/serif|times|roman|garamond|bodoni|didot|caslon|minion|georgia|book|antiqua|old style/.test(family) && !/sans/.test(family)) return "gelasio";
  return "sans";
}

/**
 * The fonts the slide editor offers (issue #648): free families bundled with
 * the app, each drawn as itself on every screen. A deck can name any other
 * (an imported PowerPoint's); those are drawn with a stand-in.
 */
export const DECK_FONT_CHOICES = [
  "Inter",
  "Lato",
  "Roboto",
  "Open Sans",
  "Montserrat",
  "Poppins",
  "Nunito",
  "Raleway",
  "Work Sans",
  "Source Sans 3",
  "DM Sans",
  "Manrope",
  "Outfit",
  "Figtree",
  "Jost",
  "Barlow",
  "Ubuntu",
  "Fira Sans",
  "Space Grotesk",
  "Josefin Sans",
  "Atkinson Hyperlegible",
  "Oswald",
  "Bebas Neue",
  "Anton",
  "Lora",
  "Merriweather",
  "Playfair Display",
  "EB Garamond",
  "Cormorant Garamond",
  "Libre Baskerville",
  "Crimson Pro",
  "Roboto Slab",
  "Abril Fatface",
  "Dancing Script",
  "Caveat",
  "JetBrains Mono",
] as const;

/**
 * A few of the editor's fonts by kind (issue #683): what the import summary
 * offers in place of a font that isn't drawn as itself, its own kind first.
 */
export const DECK_FONT_SWAPS: Record<DeckFontKind, readonly (typeof DECK_FONT_CHOICES)[number][]> = {
  sans: ["Inter", "Lato", "Open Sans", "Montserrat", "Poppins", "Figtree"],
  serif: ["Lora", "Merriweather", "Playfair Display", "EB Garamond", "Libre Baskerville"],
  display: ["Oswald", "Bebas Neue", "Anton", "Abril Fatface"],
  script: ["Dancing Script", "Caveat"],
  mono: ["JetBrains Mono"],
};

/** A font a deck names, where it's used (issue #683). */
export interface DeckFontUse {
  /** As the deck writes it (the first way it's written, when it's written several ways). */
  name: string;
  /** How many text boxes, passages and runs name it. */
  uses: number;
  /** The slides it's on, by id, in order. */
  slideIds: string[];
}

const fontKey = (name: string) => name.trim().toLowerCase();

/** The fonts a deck names, the most used first; a brand's (`brand:…`) left out, as they're the brand kit's. */
export function deckFontsUsed(document: Pick<DeckDocument, "slides">): DeckFontUse[] {
  const found = new Map<string, DeckFontUse>();
  const add = (name: string | undefined, slideId: string) => {
    if (!name || name.startsWith("brand:")) return;
    const key = fontKey(name);
    const use = found.get(key) ?? { name: name.trim(), uses: 0, slideIds: [] };
    use.uses += 1;
    if (use.slideIds[use.slideIds.length - 1] !== slideId) use.slideIds.push(slideId);
    found.set(key, use);
  };
  for (const slide of document.slides) {
    for (const element of slide.elements) {
      if (element.kind === "passage" || element.kind === "widget") add(element.font, slide.id);
      if (element.kind !== "text") continue;
      add(element.font, slide.id);
      for (const paragraph of element.paragraphs) for (const run of paragraph.runs) add(run.font, slide.id);
    }
  }
  return [...found.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
}

/** A font's name in two: its family, and the words after it that say its weight or that it leans ("Gotham", "Bold Italic"). */
export function deckFontFamily(name: string): { family: string; style: string } {
  const words = name.trim().replace(/[-_]+/g, " ").split(/\s+/).filter(Boolean);
  let family = words.length;
  while (family > 1) {
    const last = words[family - 1]!.toLowerCase();
    const pair = family > 2 ? `${words[family - 2]!.toLowerCase()} ${last}` : "";
    if (pair && WEIGHTS.some(([pattern]) => pattern.test(pair))) family -= 2;
    else if (last === "italic" || last === "oblique" || WEIGHTS.some(([pattern]) => pattern.test(last))) family -= 1;
    else break;
  }
  if (family === words.length) return { family: name.trim(), style: "" };
  return { family: words.slice(0, family).join(" "), style: words.slice(family).filter((word) => !/^(regular|normal)$/i.test(word)).join(" ") };
}

/** The fonts a deck names by family (issue #685): "Gotham", its bold and its book are one font to choose. */
export function deckFontFamiliesUsed(document: Pick<DeckDocument, "slides">): DeckFontUse[] {
  const found = new Map<string, DeckFontUse>();
  const order = new Map(document.slides.map((slide, index) => [slide.id, index]));
  for (const use of deckFontsUsed(document)) {
    const { family } = deckFontFamily(use.name);
    const had = found.get(fontKey(family));
    found.set(fontKey(family), had ? { ...had, uses: had.uses + use.uses, slideIds: [...new Set([...had.slideIds, ...use.slideIds])].sort((a, b) => order.get(a)! - order.get(b)!) } : { ...use, name: family });
  }
  return [...found.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
}

/** Those of a deck's fonts screens draw with another; one the deck carries (a PowerPoint's embedded one) is drawn as itself. */
export function deckFontsReplaced(document: Pick<DeckDocument, "slides" | "fonts">): DeckFontUse[] {
  const carried = new Set((document.fonts ?? []).map((face) => face.family.trim().toLowerCase()));
  return deckFontFamiliesUsed(document).filter((use) => deckFont(use.name).match !== "itself" && !carried.has(use.name.toLowerCase()));
}

/**
 * The deck with every text box, passage and run in the family `from` (in any
 * case, any weight) in `to` instead, each keeping its weight ("Gotham Light"
 * becomes "Lato Light"). A brand's font (`brand:heading`) has no weight in
 * its name: words that were semi-bold or more are made bold.
 */
export function deckReplaceFont<T extends Pick<DeckDocument, "slides">>(document: T, from: string, to: string): T {
  const key = fontKey(deckFontFamily(from).family);
  const brand = to.startsWith("brand:");
  const named = (font: string | undefined) => (font && !font.startsWith("brand:") && fontKey(deckFontFamily(font).family) === key ? font : null);
  const next = (font: string) => {
    const { style } = deckFontFamily(font);
    return brand || !style ? to : `${to} ${style}`;
  };
  const strong = (font: string | null) => !!font && brand && (deckFont(font).weight ?? 400) >= 600;
  const element = (one: DeckElement): DeckElement => {
    if (one.kind !== "text" && one.kind !== "passage" && one.kind !== "widget") return one;
    const box = named(one.font);
    const swapped = box ? { ...one, font: next(box) } : one;
    if (swapped.kind !== "text") return swapped;
    return {
      ...swapped,
      paragraphs: swapped.paragraphs.map((paragraph) => ({
        ...paragraph,
        runs: paragraph.runs.map((run: DeckTextRun) => {
          const own = named(run.font);
          if (!own && !(box && !run.font)) return run;
          return { ...run, ...(own ? { font: next(own) } : {}), ...(strong(own ?? box) ? { bold: true } : {}) };
        }),
      })),
    };
  };
  return { ...document, slides: document.slides.map((slide) => ({ ...slide, elements: slide.elements.map(element) })) };
}

/** A font's vertical measures, in ems: above its baseline, below it, and the gap it asks between lines. */
export interface DeckFontMetrics {
  ascent: number;
  descent: number;
  gap: number;
}

/**
 * How far a text box's lines move so its first line sits where PowerPoint puts it (issue #723), in the slide's
 * units: PowerPoint gives a line its spacing (1.2 times the size when single) and splits it at the baseline as the
 * font's ascent and line gap weigh against its descent, where a browser splits the room left over evenly above and
 * below - and lifts the line to the box's own font's baseline when that one sits lower. Measured on PowerPoint's own
 * PDFs, a font with a large line gap (Poppins) sat 4% of its size too low without it; one with none (Inter) moves
 * by a fraction of a pixel.
 */
export function deckFirstLineLift({ size, runSize, lineHeight, lineExact, box, run }: { size: number; runSize: number; lineHeight: number; lineExact?: number; box: DeckFontMetrics; run: DeckFontMetrics }): number {
  const above = (metrics: DeckFontMetrics, at: number) => (lineExact ?? at * lineHeight) / 2 + (at * (metrics.ascent - metrics.descent)) / 2;
  // Lines of an exact height are the paragraph's own: its words take no room in them.
  const browser = lineExact === undefined ? Math.max(above(box, size), above(run, runSize)) : above(box, size);
  const whole = run.ascent + run.descent + run.gap;
  if (!(whole > 0)) return 0;
  const powerPoint = (lineExact ?? runSize * lineHeight) * ((run.ascent + run.gap) / whole);
  const lift = powerPoint - browser;
  return Number.isFinite(lift) ? Math.round(lift * 10) / 10 : 0;
}

import { contrastRatio } from "../screens/theme.js";
import { deckColor, type DeckColor, type DeckElement, type DeckSlide } from "./index.js";

/**
 * Whether a slide's words can be read (issue #686): each text box's and
 * passage's colours against what's under them - its own fill, the shapes,
 * text boxes and pictures beneath, the slide's background - with WCAG 2's
 * contrast ratio. Words on a projector lose contrast as the room's light
 * washes the screen out, so only big words (a title's size) get WCAG's
 * 3:1 for large text; the rest need 4.5:1.
 */

/** Reads a deck's pictures: how wide for its height, and the colours of its pixels in a part of it (fractions of the whole picture). Null while it isn't loaded, or can't be read. */
export interface DeckPictureSampler {
  aspect(fileId: string): number | null;
  colors(fileId: string, region: { x0: number; y0: number; x1: number; y1: number }): string[] | null;
}

export interface DeckTextContrast {
  /** The lowest contrast between its words and what's under them, 1 to 21. */
  ratio: number;
  /** What it needs: 3 for big words, 4.5 for the rest. */
  needs: number;
  /** Its words' colours, the one that stands out least first, and the colours under them, as `#rrggbb`. */
  colors: string[];
  under: string[];
}

/** WCAG's 4.5:1, and 3:1 for big words: a title's size, a fifteenth of the slide's height or more. */
export const DECK_CONTRAST = { text: 4.5, large: 3 } as const;

const HEX = /^#[0-9a-f]{6}$/;
type Box = { x: number; y: number; w: number; h: number };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const covers = (outer: Box, inner: Box) => outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;

/** Whether a rounded box or an ellipse, turned or not, is under all of a box (turned its own way): its four corners in the outline. */
function coversTurned(outer: Box & { rotate?: number }, round: "ellipse" | number, box: Box & { rotate?: number }): boolean {
  const turned = (x: number, y: number, about: Box, degrees: number) => {
    const [cx, cy, angle] = [about.x + about.w / 2, about.y + about.h / 2, (degrees * Math.PI) / 180];
    return [cx + (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle), cy + (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle)] as const;
  };
  return [box.x, box.x + box.w].every((x) =>
    [box.y, box.y + box.h].every((y) => {
      const [px, py] = turned(...turned(x, y, box, box.rotate ?? 0), outer, -(outer.rotate ?? 0));
      const [dx, dy] = [Math.abs(px - outer.x - outer.w / 2), Math.abs(py - outer.y - outer.h / 2)];
      if (round === "ellipse") return (dx / (outer.w / 2)) ** 2 + (dy / (outer.h / 2)) ** 2 <= 1.001;
      const radius = Math.min(round, outer.w / 2, outer.h / 2);
      const [ex, ey] = [dx - (outer.w / 2 - radius), dy - (outer.h / 2 - radius)];
      return dx <= outer.w / 2 + 0.5 && dy <= outer.h / 2 + 0.5 && (ex <= 0 || ey <= 0 || Math.hypot(ex, ey) <= radius + 0.5);
    }),
  );
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function hexOf(values: number[]): string {
  return `#${values.map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0")).join("")}`;
}
/** `top` seen `alpha` over `bottom`. */
function blend(top: string, bottom: string, alpha: number): string {
  const a = channels(top);
  const b = channels(bottom);
  return hexOf(a.map((value, i) => value * alpha + b[i]! * (1 - alpha)));
}

/** The part of a picture drawn under `area`, as fractions of the picture: through its crop and how it fits its box (its turn left aside). */
function pictureRegion(box: Box, area: Box, fit: "cover" | "contain" | "fill", aspect: number, crop?: { l: number; t: number; r: number; b: number }) {
  // What's shown of it, after its crop, in fractions of the whole picture.
  let sx0 = crop?.l ?? 0;
  let sx1 = 1 - (crop?.r ?? 0);
  let sy0 = crop?.t ?? 0;
  let sy1 = 1 - (crop?.b ?? 0);
  // Where on the box it's drawn: all of it (fill), cut to fill the box (cover), or inside it (contain).
  let dx = box.x;
  let dy = box.y;
  let dw = box.w;
  let dh = box.h;
  const shown = ((sx1 - sx0) * aspect) / Math.max(1e-6, sy1 - sy0);
  const boxAspect = box.w / Math.max(1e-6, box.h);
  if (fit === "cover") {
    if (shown > boxAspect) {
      const keep = ((sx1 - sx0) * boxAspect) / shown;
      sx0 += (sx1 - sx0 - keep) / 2;
      sx1 = sx0 + keep;
    } else {
      const keep = ((sy1 - sy0) * shown) / boxAspect;
      sy0 += (sy1 - sy0 - keep) / 2;
      sy1 = sy0 + keep;
    }
  } else if (fit === "contain") {
    if (shown > boxAspect) {
      dh = box.w / shown;
      dy = box.y + (box.h - dh) / 2;
    } else {
      dw = box.h * shown;
      dx = box.x + (box.w - dw) / 2;
    }
  }
  const x0 = Math.max(area.x, dx);
  const y0 = Math.max(area.y, dy);
  const x1 = Math.min(area.x + area.w, dx + dw);
  const y1 = Math.min(area.y + area.h, dy + dh);
  if (x1 <= x0 || y1 <= y0) return null;
  const across = (value: number) => sx0 + ((value - dx) / dw) * (sx1 - sx0);
  const down = (value: number) => sy0 + ((value - dy) / dh) * (sy1 - sy0);
  return { x0: across(x0), y0: down(y0), x1: across(x1), y1: down(y1) };
}

type Resolve = (color: DeckColor | undefined) => string | null;

/** A text box's or passage's words' colours, and the smallest size they're in. */
function wordColors(element: Extract<DeckElement, { kind: "text" | "passage" }>, resolve: Resolve): { colors: Set<string>; smallest: number } {
  const colors = new Set<string>();
  let smallest = element.size;
  const own = resolve(element.color);
  if (element.kind === "passage") {
    if (own) colors.add(own);
    return { colors, smallest };
  }
  for (const paragraph of element.paragraphs) {
    for (const run of paragraph.runs) {
      if (!run.text.trim()) continue;
      const color = resolve(run.color) ?? own;
      if (color) colors.add(color);
      smallest = Math.min(smallest, run.size ?? element.size);
    }
  }
  return { colors, smallest };
}

/** What the slide's background shows under `area`: its colour, its picture's colours there, or null when it can't be told. */
function backgroundUnder(background: DeckSlide["background"], area: Box, size: { width: number; height: number }, resolve: Resolve, pictures?: DeckPictureSampler): string[] | null {
  const color = resolve(background.color) ?? "#000000";
  if (!background.file) return [color];
  // A video, or what a filter draws (issue #327), can't be told from the picture's own colours.
  if (background.kind === "video" || background.filter) return null;
  const aspect = pictures?.aspect(background.file);
  const region = aspect ? pictureRegion({ x: 0, y: 0, w: size.width, h: size.height }, area, background.fit, aspect) : null;
  const sampled = region ? pictures!.colors(background.file, region) : null;
  // A picture that doesn't reach under the words (contained): the colour around it.
  if (aspect && !region) return [color];
  if (!sampled?.length) return null;
  return background.fit === "contain" ? [...sampled, color] : sampled;
}

/** An element under the words: its colours there (null: can't be told, [] none), and whether it covers all of them. */
function layerUnder(below: DeckElement, area: Box, rotate: number | undefined, resolve: Resolve, pictures?: DeckPictureSampler): { colors: string[] | null; whole: boolean } {
  if (below.kind === "shape" && below.shape !== "line") {
    const fill = resolve(below.fill);
    return { colors: fill ? [fill] : [], whole: below.shape !== "path" && coversTurned(below, below.shape === "ellipse" ? "ellipse" : (below.radius ?? 0), { ...area, rotate }) };
  }
  if (below.kind === "text" || below.kind === "passage") {
    const fill = resolve(below.fill);
    return { colors: fill ? [fill] : [], whole: !below.rotate && covers(below, area) };
  }
  if (below.kind === "picture" && below.filter) return { colors: null, whole: !below.round && !below.path && !below.rotate && covers(below, area) };
  if (below.kind === "picture") {
    const aspect = pictures?.aspect(below.file);
    const region = aspect ? pictureRegion(below, area, below.fit, aspect, below.crop) : null;
    return {
      colors: region ? pictures!.colors(below.file, region) : aspect ? [] : null,
      whole: below.fit !== "contain" && !below.round && !below.path && !below.rotate && covers(below, area),
    };
  }
  if (below.kind === "video" || below.kind === "youtube") return { colors: null, whole: covers(below, area) };
  return { colors: [], whole: false };
}

/** What shows under the words once `layer` is laid over `under`, seen `alpha` through. */
function laidOver(under: string[] | null, layer: { colors: string[] | null; whole: boolean }, alpha: number): string[] | null {
  // Can't be told: unless something whole covers it later.
  if (layer.colors === null) return null;
  const mine = layer.colors;
  if (!mine.length) return under;
  const seen = under ?? [];
  const blended = alpha >= 0.99 || !seen.length ? mine : mine.flatMap((top) => seen.map((bottom) => blend(top, bottom, alpha)));
  // Covering the words: what shows is it (mixed with what was under, when see-through); over part of them, one more colour.
  if (layer.whole && (alpha >= 0.99 || under !== null)) return blended;
  return under === null ? null : [...under, ...blended];
}

/**
 * How well a text box's or passage's words stand out from what's under them
 * on `slide`: null for another kind of element, words with no colour, or
 * when what's under them can't be told yet (a video, a picture not loaded).
 */
export function deckTextContrast(slide: Pick<DeckSlide, "elements" | "background">, element: DeckElement, size: { width: number; height: number }, brandColors: Record<string, string> = {}, pictures?: DeckPictureSampler): DeckTextContrast | null {
  if (element.kind !== "text" && element.kind !== "passage") return null;
  const resolve: Resolve = (color) => {
    const value = deckColor(color, brandColors)?.toLowerCase();
    return value && HEX.test(value) ? value : null;
  };
  const { colors, smallest } = wordColors(element, resolve);
  if (!colors.size) return null;

  const area: Box = { x: element.x, y: element.y, w: Math.max(1, element.w), h: Math.max(1, element.h) };
  // From the bottom up: what shows under some part of the words.
  let under = backgroundUnder(slide.background, area, size, resolve, pictures);
  const index = slide.elements.findIndex((one) => one.id === element.id);
  for (const below of slide.elements.slice(0, index < 0 ? slide.elements.length : index)) {
    if (overlaps(below, area)) under = laidOver(under, layerUnder(below, area, element.rotate, resolve, pictures), below.opacity ?? 1);
  }
  // Its own fill, under all its words.
  const fill = resolve(element.fill);
  if (fill) under = under?.length ? under.map((bottom) => blend(fill, bottom, 1)) : [fill];
  if (!under?.length) return null;

  const unique = [...new Set(under)];
  // Each colour by how little it stands out, the least first.
  const worst = (color: string) => Math.min(...unique.map((bottom) => contrastRatio(color, bottom)));
  const ranked = [...colors].sort((a, b) => worst(a) - worst(b));
  const needs = smallest >= size.height / 15 ? DECK_CONTRAST.large : DECK_CONTRAST.text;
  return { ratio: worst(ranked[0]!), needs, colors: ranked, under: unique };
}

/**
 * Colours for words that would stand out enough from `under` (issue #686):
 * the brand's first, by id (`brand:<id>`), then the words' own colour made
 * lighter or darker as little as it takes, then white or black. At most `count`.
 */
export function deckContrastFixes(color: string, under: string[], needs: number, brand: { id: string; color: string }[] = [], count = 4): DeckColor[] {
  const passes = (hex: string) => under.every((bottom) => contrastRatio(hex, bottom) >= needs);
  const found: DeckColor[] = [];
  for (const one of brand) if (HEX.test(one.color.toLowerCase()) && passes(one.color.toLowerCase())) found.push(`brand:${one.id}`);
  // The same colour, mixed towards white or black a step at a time: the first that passes each way, the nearer first.
  const towards = (target: string) => {
    for (let step = 1; step <= 20; step++) {
      const mixed = blend(target, color, step / 20);
      if (passes(mixed)) return { mixed, step };
    }
    return null;
  };
  const shades = [towards("#ffffff"), towards("#000000")].filter((one): one is { mixed: string; step: number } => !!one).sort((a, b) => a.step - b.step);
  for (const shade of shades) if (!found.includes(shade.mixed)) found.push(shade.mixed);
  for (const plain of ["#ffffff", "#000000"]) if (passes(plain) && !found.includes(plain)) found.push(plain);
  return found.slice(0, count);
}

/** The text box or passage with `color` in place of each of its colours that doesn't stand out enough from `under` (its own, its runs'). */
export function deckFixContrast<T extends DeckElement>(element: T, color: DeckColor, under: string[], needs: number, brandColors: Record<string, string> = {}): T {
  const fails = (value: DeckColor | undefined) => {
    const hex = deckColor(value, brandColors)?.toLowerCase();
    return !!hex && HEX.test(hex) && under.some((bottom) => contrastRatio(hex, bottom) < needs);
  };
  if (element.kind === "passage") return fails(element.color) ? { ...element, color } : element;
  if (element.kind !== "text") return element;
  return {
    ...element,
    ...(fails(element.color) ? { color } : {}),
    paragraphs: element.paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map((run) => (run.color && fails(run.color) ? { ...run, color } : run)) })),
  };
}

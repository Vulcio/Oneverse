import { deckBuildStates, deckSlideBuild, deckStateKey } from "./animations.js";
import { deckMeetings } from "./canvas.js";
import { deckElementName } from "./compose.js";
import { deckTextContrast, type DeckTextContrast } from "./contrast.js";
import { deckFontsReplaced } from "./fonts.js";
import { deckTextArea, deckTextSize } from "./text-size.js";
import { textBoxText, type DeckDocument, type DeckElement, type DeckSlide } from "./index.js";

/** Something to look at in a deck (issue #860), in words for whoever made it: an AI agent, which can't see the slides. */
export interface DeckProblem {
  /** The slide's number, from 1; none for the whole deck. */
  slide?: number;
  what: "text-too-long" | "off-slide" | "on-top" | "covered" | "contrast" | "small-text" | "dead-button" | "empty-place" | "canvas-overlap" | "font";
  says: string;
}

type Box = { x: number; y: number; w: number; h: number };
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const area = (box: Box) => box.w * box.h;
const quoted = (element: DeckElement) => (element.kind === "text" ? `"${deckElementName(element)}" (${textBoxText(element.paragraphs).replace(/\s+/g, " ").trim().slice(0, 40)})` : `"${deckElementName(element)}"`);

/** What hides words put under it: a filled box, a picture or a video, that isn't seen through. */
function solid(element: DeckElement): boolean {
  if ((element.opacity ?? 1) < 0.5) return false;
  if (element.kind === "shape") return !element.holds && element.shape !== "line" && element.shape !== "path" && !!(element.fill || element.gradient);
  return element.kind === "picture" || element.kind === "video" || element.kind === "youtube" || (element.kind === "text" && !!element.fill);
}

/**
 * What may be wrong on a slide, worked out from where things are and how long
 * their words are: words are measured without their font, so it's an estimate.
 * Two things are on top of each other only if some step shows both.
 */
function slideProblems(slide: DeckSlide, number: number, deck: DeckDocument, brandColors: Record<string, string>): DeckProblem[] {
  const found: DeckProblem[] = [];
  const say = (what: DeckProblem["what"], says: string) => found.push({ slide: number, what, says });
  const { width, height } = deck.size;
  const texts = slide.elements.filter((one): one is Extract<DeckElement, { kind: "text" }> => one.kind === "text" && !!textBoxText(one.paragraphs).trim());
  // Signs that say nothing (a big quotation mark, an arrow) are drawn, not read.
  const signs = new Set<DeckElement>(texts.filter((one) => !/[\p{L}\p{N}]/u.test(textBoxText(one.paragraphs))));
  // Which steps show each element, and where.
  const build = deckSlideBuild(slide);
  const steps = Array.from({ length: build.steps }, (_, step) => deckBuildStates(build, step, true));
  const at = (element: DeckElement, step: number) => {
    const state = steps[step]!.get(deckStateKey(element.id));
    return state && !state.shown ? null : { dx: state?.dx ?? 0, dy: state?.dy ?? 0 };
  };
  /** The slide as a step leaves it: what's shown, where it is by then. */
  const seen = steps.map((_, step) =>
    slide.elements.flatMap((element) => {
      const moved = at(element, step);
      return moved ? [{ ...element, x: element.x + moved.dx, y: element.y + moved.dy }] : [];
    }),
  );
  const small: string[] = [];
  let smallest = Infinity;
  for (const text of texts) {
    if (signs.has(text)) continue;
    // Room for the estimate to be a little wide: a line wrapped too soon would count for a whole one.
    const size = deckTextSize({ ...text, w: text.w * 1.06 });
    // A line's own height is more than its letters': a little over shows nothing.
    if (size.h > text.h + Math.max(text.h * 0.1, text.size * 0.2) && !text.rotate) say("text-too-long", `${quoted(text)}: its words take about ${Math.round(size.h)} high, its box is ${Math.round(text.h)}. Make it higher, or its words smaller or fewer`);
    if (!text.nowrap && size.w > text.w * 1.08 + text.size * 0.3) say("text-too-long", `${quoted(text)}: a word in it takes about ${Math.round(size.w)} across, its box is ${Math.round(text.w)}`);
    const words = deckTextArea(text);
    if (area(words) && shared(words, { x: 0, y: 0, w: width, h: height }) < area(words) * 0.95 && !text.rotate) say("off-slide", `${quoted(text)}: some of its words are off the slide (${width} × ${height})`);
    const least = Math.min(...text.paragraphs.flatMap((one) => one.runs.filter((run) => run.text.trim()).map((run) => run.size ?? text.size)));
    if (least < height / 54) {
      small.push(quoted(text));
      smallest = Math.min(smallest, least);
    }
    // Its letters against what's under them, at the step where they're hardest to read.
    let worst: { step: number; contrast: DeckTextContrast } | null = null;
    seen.forEach((elements, step) => {
      const shown = elements.find((one) => one.id === text.id);
      if (!shown || shown.kind !== "text") return;
      const letters = { ...shown, ...deckTextArea(shown) };
      const contrast = deckTextContrast({ background: slide.background, elements: elements.map((one) => (one === shown ? letters : one)) }, letters, deck.size, brandColors);
      if (contrast && contrast.ratio < contrast.needs && contrast.ratio < (worst?.contrast.ratio ?? Infinity)) worst = { step, contrast };
    });
    if (worst) {
      const { step, contrast } = worst as { step: number; contrast: DeckTextContrast };
      say("contrast", `${quoted(text)}: ${contrast.colors[0]} on ${contrast.under.slice(0, 3).join(", ")} is ${contrast.ratio.toFixed(1)}:1, it needs ${contrast.needs}:1${steps.length > 1 ? ` (at step ${step})` : ""}`);
    }
  }
  if (small.length) say("small-text", `${small.slice(0, 5).join(", ")}${small.length > 5 ? ` and ${small.length - 5} more` : ""}: words ${Math.round(smallest)} high are hard to read from the back of a room; ${Math.round(height / 45)} or more reads better`);
  const said = new Set<string>();
  slide.elements.forEach((over, index) => {
    for (const text of texts) {
      if (signs.has(text) || slide.elements.indexOf(text) >= index || said.has(`${text.id} ${over.id}`)) continue;
      const words = deckTextArea(text);
      const top = over.kind === "text" && !over.fill ? (texts.includes(over) && !signs.has(over) ? deckTextArea(over) : null) : solid(over) ? over : null;
      if (!top || over.rotate || text.rotate) continue;
      const step = steps.findIndex((_, one) => {
        const [a, b] = [at(text, one), at(over, one)];
        return a && b && shared({ ...words, x: words.x + a.dx, y: words.y + a.dy }, { x: top.x + b.dx, y: top.y + b.dy, w: top.w, h: top.h }) > Math.min(area(words), area(top)) * 0.12;
      });
      if (step < 0) continue;
      said.add(`${text.id} ${over.id}`);
      const when = steps.length > 1 ? ` (at step ${step})` : "";
      if (top === over) say("covered", `${quoted(over)} covers words of ${quoted(text)}${when}: put it under them, or elsewhere`);
      else say("on-top", `${quoted(over)} is on top of ${quoted(text)}${when}`);
    }
  });
  for (const element of slide.elements) {
    if (element.goTo && (element.goTo === slide.id || !deck.slides.some((one) => one.id === element.goTo))) say("dead-button", `${quoted(element)} opens a slide the presentation doesn't have`);
    if (element.kind === "text" && element.placeholder && !texts.includes(element)) say("empty-place", `${quoted(element)} is empty (${element.placeholder}): it isn't shown on screens. Fill it, or remove it`);
    if (element.kind === "shape" && element.holds) say("empty-place", `${quoted(element)} is a place for a ${element.holds}, not shown on screens until it has one`);
  }
  return found;
}

/** What may be wrong in a deck, slide by slide (`only` those, by id), then on its canvas and with its fonts. */
export function deckProblems(deck: DeckDocument, brandColors: Record<string, string> = {}, only?: ReadonlySet<string>): DeckProblem[] {
  const found = deck.slides.flatMap((slide, index) => (only && !only.has(slide.id) ? [] : slideProblems(slide, index + 1, deck, brandColors)));
  if (deck.slides.some((slide) => slide.transition?.effect === "canvas" || slide.overview)) {
    for (const [a, b] of deckMeetings(deck)) {
      if (only && !only.has(a.id) && !only.has(b.id)) continue;
      const [first, second] = [deck.slides.indexOf(a) + 1, deck.slides.indexOf(b) + 1];
      found.push({ slide: first, what: "canvas-overlap", says: `Slides ${first} and ${second} are on top of each other on the canvas: move one (place), or leave both to the layout` });
    }
  }
  if (!only) for (const font of deckFontsReplaced(deck)) found.push({ what: "font", says: `The font ${font.name} is drawn with another on screens` });
  return found;
}

import { DECK_TEMPLATES, deckTemplateSlides, type DeckTemplateInput } from "./templates.js";
import type { DeckElement, DeckParagraph, DeckSlide } from "./index.js";

/**
 * Slides written as an outline (issue #751, step 5): what an AI agent sends
 * to make a deck - for each slide, one of the page templates (a layout,
 * issue #680) and the words for its places, by slot ("title", "body",
 * "point-2"). The slides are the templates' own, drawn with the deck's look;
 * a place left out keeps its placeholder, which only the editor shows.
 */
export interface DeckOutlineSlide {
  /** A page template's id (deckOutlineLayouts); "title-text" when left out. */
  layout?: string;
  /** The words for its places, by slot - or, on a slide made otherwise, by the element's id. New lines split paragraphs. */
  texts?: Record<string, string>;
  notes?: string;
  hidden?: boolean;
}

/** A place of a layout where words go. */
export interface DeckOutlineSlot {
  slot: string;
  /** What goes there (the placeholder's words), or the words it starts with (a number, an arrow). */
  says: string;
  /** Its lines are bullets. */
  list?: boolean;
}

export interface DeckOutlineLayout {
  id: string;
  group: string;
  slots: DeckOutlineSlot[];
  /** Places for a picture or a video, left for the person to fill in Oneverse Slides. */
  pictures: number;
}

/** A mistake in an outline: an unknown layout or place, in words for the agent. */
export class DeckOutlineError extends Error {}

export const DECK_OUTLINE_DEFAULT_LAYOUT = "title-text";

/** The layouts an outline can use: the one-slide page templates, with their places. */
export function deckOutlineLayouts(words?: DeckTemplateInput["words"]): DeckOutlineLayout[] {
  return DECK_TEMPLATES.filter((template) => template.slides === 1).map((template) => {
    const [slide] = deckTemplateSlides(template.id, { words });
    const elements = slide?.elements ?? [];
    return {
      id: template.id,
      group: template.group,
      slots: elements.flatMap((element) => (element.kind === "text" && element.slot ? [{ slot: element.slot, says: element.placeholder ?? element.paragraphs.map((one) => one.runs.map((run) => run.text).join("")).join("\n"), ...(element.paragraphs[0]?.list ? { list: true } : {}) }] : [])),
      pictures: elements.filter((element) => element.kind === "shape" && element.holds).length,
    };
  });
}

/** A text box's paragraphs for `text`: a line each, in the look its first paragraph had (alignment, bullets). */
function paragraphsFor(element: Extract<DeckElement, { kind: "text" }>, text: string): DeckParagraph[] {
  const { runs: firstRuns, ...look } = element.paragraphs[0] ?? { runs: [] };
  const style = firstRuns[0] ? { ...firstRuns[0], text: "" } : null;
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => ({ ...look, runs: line ? [{ ...(style ?? {}), text: line }] : [] }));
}

/** A slide with new words in its places (by slot, or by element id); an unknown place is refused, naming the ones it has. */
export function deckSlideWithTexts(slide: DeckSlide, texts: Record<string, string>): DeckSlide {
  const boxes = slide.elements.filter((element): element is Extract<DeckElement, { kind: "text" }> => element.kind === "text");
  const unknown = Object.keys(texts).filter((key) => !boxes.some((box) => box.slot === key || box.id === key));
  if (unknown.length > 0) {
    const known = boxes.map((box) => box.slot ?? box.id);
    throw new DeckOutlineError(`This slide has no place ${unknown.map((key) => `"${key}"`).join(", ")}: its places are ${known.length > 0 ? known.join(", ") : "none"}`);
  }
  return {
    ...slide,
    elements: slide.elements.map((element) => {
      if (element.kind !== "text") return element;
      const key = element.slot !== undefined && texts[element.slot] !== undefined ? element.slot : texts[element.id] !== undefined ? element.id : null;
      return key === null ? element : { ...element, paragraphs: paragraphsFor(element, texts[key]!) };
    }),
  };
}

/** An outline's slides, drawn from the page templates with `input`'s size, look and words. */
export function deckOutlineSlides(outline: DeckOutlineSlide[], input: DeckTemplateInput = {}): DeckSlide[] {
  const layouts = new Set(DECK_TEMPLATES.filter((template) => template.slides === 1).map((template) => template.id));
  return outline.map((entry, index) => {
    const layout = entry.layout ?? DECK_OUTLINE_DEFAULT_LAYOUT;
    if (!layouts.has(layout)) throw new DeckOutlineError(`Slide ${index + 1}: there's no layout "${layout}" (list_slide_layouts has them)`);
    const [drawn] = deckTemplateSlides(layout, input);
    let slide: DeckSlide;
    try {
      slide = deckSlideWithTexts(drawn!, entry.texts ?? {});
    } catch (error) {
      throw error instanceof DeckOutlineError ? new DeckOutlineError(`Slide ${index + 1} (${layout}): ${error.message}`) : error;
    }
    return { ...slide, ...(entry.notes ? { notes: entry.notes } : {}), ...(entry.hidden ? { hidden: true } : {}) };
  });
}

import { generateId, ID_PREFIXES } from "../ids/index.js";
import type { DeckDocument, DeckSection, DeckSlide } from "./index.js";

/**
 * A deck's sections (issue #690): a name over a run of its slides, as Figma
 * Slides has them. A slide says which section it's in (`DeckSlide.section`);
 * the deck keeps their names (`DeckDocument.sections`). A section's slides
 * stay together: moving a slide among another section's moves it into that
 * section. A section with no slides left is gone.
 */

/** A run of the deck's slides in one section (or in none, before the first), with where each one is in the deck. */
export interface DeckSectionRun {
  section: DeckSection | null;
  slides: { slide: DeckSlide; index: number }[];
}

/** The section a slide is in: null when none, or one the deck doesn't have. */
export function deckSlideSection(document: Pick<DeckDocument, "sections">, slide: Pick<DeckSlide, "section">): DeckSection | null {
  return (slide.section && document.sections?.find((one) => one.id === slide.section)) || null;
}

/** The deck's slides in runs, a run for each section in order (and one for the slides before the first, when there are any). */
export function deckSectionRuns(document: Pick<DeckDocument, "slides" | "sections">): DeckSectionRun[] {
  const runs: DeckSectionRun[] = [];
  document.slides.forEach((slide, index) => {
    const section = deckSlideSection(document, slide);
    const last = runs.at(-1);
    if (last && last.section?.id === section?.id) last.slides.push({ slide, index });
    else runs.push({ section, slides: [{ slide, index }] });
  });
  return runs;
}

/** The deck with only the sections a slide is in, each slide in one it has: after slides are taken away. */
export function deckTidySections(document: DeckDocument): DeckDocument {
  const known = new Set((document.sections ?? []).map((one) => one.id));
  const slides = document.slides.map((slide) => (slide.section && !known.has(slide.section) ? withSection(slide, null) : slide));
  const used = new Set(slides.map((slide) => slide.section).filter(Boolean));
  const sections = (document.sections ?? []).filter((one) => used.has(one.id));
  const next: DeckDocument = { ...document, slides, sections };
  if (!sections.length) delete next.sections;
  return next;
}

function withSection(slide: DeckSlide, section: string | null): DeckSlide {
  if ((slide.section ?? null) === section) return slide;
  const next: DeckSlide = { ...slide };
  if (section) next.section = section;
  else delete next.section;
  return next;
}

/**
 * A new section starting at a slide: that slide and the ones after it in its
 * run move into it. Gives the deck and the new section's id.
 */
export function deckAddSection(document: DeckDocument, fromSlideId: string, name: string): { document: DeckDocument; sectionId: string } {
  const sectionId = generateId(ID_PREFIXES.deckSection);
  const from = document.slides.findIndex((slide) => slide.id === fromSlideId);
  if (from < 0) return { document, sectionId };
  const was = deckSlideSection(document, document.slides[from]!)?.id ?? null;
  let moving = true;
  const slides = document.slides.map((slide, index) => {
    if (index < from || !moving) return slide;
    if ((deckSlideSection(document, slide)?.id ?? null) !== was) {
      moving = false;
      return slide;
    }
    return withSection(slide, sectionId);
  });
  return { document: deckTidySections({ ...document, slides, sections: [...(document.sections ?? []), { id: sectionId, name: name.trim() || "Section" }] }), sectionId };
}

/** A section given another name. */
export function deckRenameSection(document: DeckDocument, sectionId: string, name: string): DeckDocument {
  const trimmed = name.trim();
  if (!trimmed) return document;
  return { ...document, sections: (document.sections ?? []).map((one) => (one.id === sectionId ? { ...one, name: trimmed } : one)) };
}

/** A section taken away, its slides kept: they join the section before them (or none). */
export function deckRemoveSection(document: DeckDocument, sectionId: string): DeckDocument {
  const runs = deckSectionRuns(document);
  const slides = [...document.slides];
  runs.forEach((run, at) => {
    if (run.section?.id !== sectionId) return;
    const before = runs[at - 1]?.section?.id ?? null;
    for (const { slide, index } of run.slides) slides[index] = withSection(slide, before === sectionId ? null : before);
  });
  return deckTidySections({ ...document, slides, sections: (document.sections ?? []).filter((one) => one.id !== sectionId) });
}

/**
 * Slides moved before another slide (null: to the end), into a section:
 * `section` names it (null: none); left out, the one of the slide they go
 * before, else the one of the slide that ends up before them.
 */
export function deckMoveSlides(document: DeckDocument, slideIds: readonly string[], beforeSlideId: string | null, section?: string | null): DeckDocument {
  const moving = new Set(slideIds);
  if (beforeSlideId && moving.has(beforeSlideId)) return document;
  const moved = document.slides.filter((slide) => moving.has(slide.id));
  if (!moved.length) return document;
  const rest = document.slides.filter((slide) => !moving.has(slide.id));
  const at = beforeSlideId ? rest.findIndex((slide) => slide.id === beforeSlideId) : rest.length;
  const to = at < 0 ? rest.length : at;
  const into = section !== undefined ? section : ((rest[to] ? deckSlideSection(document, rest[to]) : null)?.id ?? (rest[to - 1] ? deckSlideSection(document, rest[to - 1]!) : null)?.id ?? null);
  const slides = [...rest.slice(0, to), ...moved.map((slide) => withSection(slide, into)), ...rest.slice(to)];
  return deckTidySections({ ...document, slides });
}

/** A whole section moved a place up or down, past the run beside it. */
export function deckMoveSection(document: DeckDocument, sectionId: string, direction: "up" | "down"): DeckDocument {
  const runs = deckSectionRuns(document);
  const at = runs.findIndex((run) => run.section?.id === sectionId);
  const other = direction === "up" ? at - 1 : at + 1;
  if (at < 0 || other < 0 || other >= runs.length) return document;
  const order = [...runs];
  [order[at], order[other]] = [order[other]!, order[at]!];
  return { ...document, slides: order.flatMap((run) => run.slides.map(({ slide }) => slide)) };
}

/** Slides put in after one of the deck's (null: at the end), in its section. */
export function deckInsertSlides(document: DeckDocument, afterSlideId: string | null, added: DeckSlide[]): DeckDocument {
  if (!added.length) return document;
  const at = afterSlideId ? document.slides.findIndex((slide) => slide.id === afterSlideId) : -1;
  const index = at < 0 ? document.slides.length : at + 1;
  const before = document.slides[index - 1];
  const section = before ? (deckSlideSection(document, before)?.id ?? null) : null;
  const slides = [...document.slides];
  slides.splice(index, 0, ...added.map((slide) => withSection(slide, section)));
  return { ...document, slides };
}

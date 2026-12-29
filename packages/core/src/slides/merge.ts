import { mergeParts, mergeValue, sameContent, type ClashChoice, type Merged, type MergeSides } from "../saving/merge.js";
import { copyDeckSlide, DeckDocumentSchema, type DeckDocument, type DeckSection, type DeckSlide } from "./index.js";
import { deckTidySections } from "./sections.js";
import { deckFitSlides } from "./templates.js";

/**
 * A deck saved by someone else while it was changed here (issue #776): the
 * slides each of them changed, added, moved or deleted, together. A slide
 * both changed is a clash (see `ClashChoice`). Which section a slide is in
 * isn't part of what's on it: whoever moved it, it moves.
 */
export function mergeDeckDocuments(sides: MergeSides<DeckDocument>, choice?: ClashChoice): Merged<DeckDocument> {
  let whole = false;
  const clashed = () => {
    whole = true;
  };
  const read = { base: completeDeck(sides.base), mine: completeDeck(sides.mine), theirs: completeDeck(sides.theirs), sent: sides.sent ? completeDeck(sides.sent) : null };
  const value = <T>(get: (document: DeckDocument) => T) => mergeValue<T>(each(read, get), choice, clashed);
  // One of them changed the slides' size: every slide is laid out for the one kept, so only what's really changed counts.
  const size = value((document) => document.size);
  const fitted = each(read, (document) => (sameContent(document.size, size) ? document : { ...document, size, slides: deckFitSlides(document.slides, document.size, size, "layout") }));

  const { parts, clashes } = mergeParts(
    each(fitted, (document) => document.slides.map(apart)),
    choice,
    copyDeckSlide,
  );
  // The sections of both: `deckTidySections` takes away those no slide is in any more.
  const sections = new Map<string, DeckSection>();
  for (const { id } of [...(fitted.theirs.sections ?? []), ...(fitted.mine.sections ?? [])]) {
    const find = (document: DeckDocument) => document.sections?.find((one) => one.id === id);
    const [mine, theirs] = [find(fitted.mine), find(fitted.theirs)];
    sections.set(id, mine && theirs ? mergeValue<DeckSection>({ base: find(fitted.base) ?? theirs, mine, theirs }, choice, clashed) : (mine ?? theirs)!);
  }
  const sectionOf = (document: DeckDocument, id: string) => document.slides.find((one) => one.id === id)?.section;
  let last: string | undefined;
  const slides = parts.map((slide): DeckSlide => {
    const mine = fitted.mine.slides.some((one) => one.id === slide.id);
    const theirs = fitted.theirs.slides.some((one) => one.id === slide.id);
    // A copy goes in the section of the slide it's after.
    if (mine && theirs) {
      const [before, my, their] = [sectionOf(fitted.base, slide.id), sectionOf(fitted.mine, slide.id), sectionOf(fitted.theirs, slide.id)];
      last = my === before ? their : my;
    } else if (mine || theirs) last = sectionOf(mine ? fitted.mine : fitted.theirs, slide.id);
    return last ? { ...slide, section: last } : slide;
  });
  const layouts = mergeParts(
    each(fitted, (document) => document.layouts ?? []),
    choice === "both" ? "theirs" : choice,
    (layout) => layout,
  );
  if (layouts.clashes.length) whole = true;
  const document: DeckDocument = { ...sides.theirs, size, slides };
  document.sections = [...sections.values()];
  set(document, "layouts", layouts.parts.length ? layouts.parts : undefined);
  set(document, "fonts", value((one) => one.fonts));
  set(document, "canvas", value((one) => one.canvas));
  set(document, "theme", value((one) => one.theme));
  return { document: deckTidySections(document), clashes, whole };
}

/** With the schema's defaults filled in, as the server keeps it: a field left out is the same as its default. */
export function completeDeck(document: DeckDocument): DeckDocument {
  const read = DeckDocumentSchema.safeParse(document);
  return read.success ? read.data : document;
}

function each<A, B>(sides: { base: A; mine: A; theirs: A; sent?: A | null }, get: (one: A) => B): { base: B; mine: B; theirs: B; sent: B | null } {
  return { base: get(sides.base), mine: get(sides.mine), theirs: get(sides.theirs), sent: sides.sent ? get(sides.sent) : null };
}

/** The slide without its section, which is merged on its own. */
function apart(slide: DeckSlide): DeckSlide {
  if (!slide.section) return slide;
  const rest = { ...slide };
  delete rest.section;
  return rest;
}

function set<K extends "layouts" | "fonts" | "theme" | "canvas">(document: DeckDocument, key: K, value: DeckDocument[K]) {
  if (value === undefined) delete document[key];
  else document[key] = value;
}

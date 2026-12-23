import { generateId, ID_PREFIXES, type IdPrefix } from "../ids/index.js";
import { deckPlaces, deckTopics, readPlace, type DeckPlace } from "./canvas.js";
import type { DeckBrandView, DeckDocument, DeckEmbeddedFont, DeckLayout, DeckSlide } from "./index.js";
import { DECK_LIMITS } from "./limits.js";
import { deckTidySections } from "./sections.js";
import { deckFitSlides } from "./templates.js";

/**
 * A deck as a file of its own (issue #848): everything it has - its slides,
 * the files they show, its quizzes - to open again in Slides, here or on
 * another server. The same zip as an archive (issue #351), holding one deck.
 */
export const DECK_FILE_EXTENSION = ".oneverse";

/** What a deck's file keeps of its brand kit: its colours, and its built-in fonts, for a server that doesn't have it. */
export interface DeckFileBrand {
  id: string;
  /** `#rrggbb` by the colour's id. */
  colors: Record<string, string>;
  /** A family by role. */
  fonts: Record<string, string>;
}

export function deckFileBrand(brand: DeckBrandView): DeckFileBrand {
  return {
    id: brand.id,
    colors: Object.fromEntries(brand.colors.map((color) => [color.id, color.dark])),
    fonts: Object.fromEntries(Object.entries(brand.fonts).flatMap(([role, font]) => (font && "family" in font ? [[role, font.family]] : []))),
  };
}

/** Where a slide names a brand's colour or font; never its words. */
const BRANDED = new Set(["color", "fill", "stroke", "outline", "font"]);

/** The deck with its brand's colours and fonts written as themselves: it looks the same without the brand. One the brand doesn't have stays as it is. */
export function deckWithoutBrand(document: DeckDocument, brand: Pick<DeckFileBrand, "colors" | "fonts">): DeckDocument {
  const written = (key: string, value: unknown): unknown => {
    if (typeof value === "string") {
      if (!BRANDED.has(key) || !value.startsWith("brand:")) return value;
      const id = value.slice("brand:".length);
      return (key === "font" ? brand.fonts[id] : brand.colors[id]) ?? value;
    }
    if (Array.isArray(value)) return value.map((one) => written(key, one));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, one]) => [name, written(name, one)]));
    return value;
  };
  return written("", document) as DeckDocument;
}

/** A copy of the whole deck with fresh ids, what refers to them following: buttons that go to a slide, groups, animations, pairs for Morph, sections. */
export function deckWithFreshIds(document: DeckDocument): DeckDocument {
  const ids = new Map<string, string>();
  const fresh = (id: string, prefix: IdPrefix) => ids.get(id) ?? ids.set(id, generateId(prefix)).get(id)!;
  for (const slide of [...document.slides, ...(document.layouts ?? [])]) for (const element of slide.elements) fresh(element.id, ID_PREFIXES.slideElement);
  for (const slide of document.slides) fresh(slide.id, ID_PREFIXES.slide);
  const elements = (slide: Pick<DeckSlide, "elements">) =>
    slide.elements.map((element) => ({
      ...element,
      id: ids.get(element.id)!,
      ...(element.group ? { group: fresh(element.group, ID_PREFIXES.slideGroup) } : {}),
      ...(element.morph ? { morph: ids.get(element.morph) ?? element.morph } : {}),
      ...(element.goTo ? { goTo: ids.get(element.goTo) ?? element.goTo } : {}),
    }));
  return {
    ...document,
    slides: document.slides.map((slide) => ({
      ...slide,
      id: ids.get(slide.id)!,
      elements: elements(slide),
      ...(slide.section ? { section: fresh(slide.section, ID_PREFIXES.deckSection) } : {}),
      ...(slide.animations ? { animations: slide.animations.map((animation) => ({ ...animation, id: generateId(ID_PREFIXES.deckAnimation), target: ids.get(animation.target) ?? animation.target })) } : {}),
    })),
    ...(document.sections ? { sections: document.sections.map((section) => ({ ...section, id: fresh(section.id, ID_PREFIXES.deckSection) })) } : {}),
    ...(document.layouts ? { layouts: document.layouts.map((layout): DeckLayout => ({ ...layout, id: generateId(ID_PREFIXES.deckLayout), elements: elements(layout) })) } : {}),
  };
}

/** Room left between what's on the map and what's added under it, in slides. */
const MAP_GAP = 0.35;

/**
 * `added`, a whole deck, at the end of `deck`: an empty one becomes it, as
 * it was. Beside slides already there it comes with fresh ids, laid out for
 * the deck's size, its map under the deck's; the deck keeps its theme, and
 * takes the fonts and layouts it doesn't have.
 */
export function appendDeck(deck: DeckDocument, added: DeckDocument): DeckDocument {
  if (deck.slides.length === 0 && !deck.layouts?.length) return { ...added, revision: deck.revision };
  const copy = deckWithFreshIds(added);
  const sameSize = !deck.slides.length || (deck.size.width === copy.size.width && deck.size.height === copy.size.height);
  const size = deck.slides.length ? deck.size : copy.size;
  const under = placedUnder({ ...deck, size }, { ...copy, size, slides: sameSize ? copy.slides : deckFitSlides(copy.slides, copy.size, size, "layout") });
  const slides = [...deck.slides, ...under.slides].slice(0, DECK_LIMITS.slides);
  const face = (font: DeckEmbeddedFont) => `${font.family.toLowerCase()}|${font.weight}|${font.italic}`;
  const had = new Set((deck.fonts ?? []).map(face));
  const fonts = [...(deck.fonts ?? []), ...(copy.fonts ?? []).filter((font) => !had.has(face(font)))].slice(0, DECK_LIMITS.fonts);
  const layouts = [...(deck.layouts ?? []), ...(copy.layouts ?? [])].slice(0, DECK_LIMITS.layouts);
  const sections = [...(deck.sections ?? []), ...(under.sections ?? [])];
  const theme = deck.theme ?? copy.theme;
  return deckTidySections({ ...deck, size, slides, ...(fonts.length ? { fonts } : {}), ...(layouts.length ? { layouts } : {}), ...(sections.length ? { sections } : {}), ...(theme ? { theme } : {}) });
}

/** Slides laid out on a map of their own, or by topics, keep how they're laid out, all moved under those already there; none of them placed, they go where the deck puts them. */
function placedUnder(there: DeckDocument, added: DeckDocument): Pick<DeckDocument, "slides" | "sections"> {
  if (there.slides.length === 0 || !(added.canvas || added.slides.some((slide) => slide.place))) return added;
  const places = deckPlaces(added);
  const bottom = Math.max(...[...deckPlaces(there).values()].map((place) => place.y + place.scale / 2));
  const top = Math.min(...[...places.values()].map((place) => place.y - place.scale / 2));
  const down = (place: DeckPlace) => readPlace({ ...place, y: place.y + bottom + MAP_GAP - top });
  const topics = new Map(deckTopics(added).map((topic) => [topic.section?.id, topic.place]));
  return {
    slides: added.slides.map((slide) => (slide.overview ? slide : { ...slide, place: down(places.get(slide.id)!) })),
    sections: added.sections?.map((section) => (topics.has(section.id) ? { ...section, place: down(topics.get(section.id)!) } : section)),
  };
}

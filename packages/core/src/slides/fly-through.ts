import type { DeckBackground, DeckDocument, DeckSlide } from "./index.js";
import type { DeckCanvasLayout } from "./canvas-layouts.js";
import { DECK_LIMITS, emptyDeckDocument, newDeckSlide } from "./index.js";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { deckLit, deckSlideOn, type DeckLight } from "./light.js";

/** How long a flight over the canvas takes, unless someone chose. */
export const DECK_FLIGHT_SECONDS = 1.6;

/** A deck to fill in (issue #859): a topic for each name, laid out on its canvas, each starting with a slide that says it, flown to one after the other. */
export function deckFlyThrough({ size, layout, topics, light }: { size: DeckDocument["size"]; layout: DeckCanvasLayout; topics: string[]; light: DeckLight }): DeckDocument {
  const named = topics
    .map((name) => name.trim().slice(0, DECK_LIMITS.name))
    .filter(Boolean)
    .map((name) => ({ id: generateId(ID_PREFIXES.deckSection), name }));
  const slides = named.map(({ id, name }, index) => {
    // The details of a dive are along the foot of the first slide: its words are above them.
    const top = layout === "dive" && index === 0 ? 0.2 : 0.35;
    return newDeckSlide({
      section: id,
      ...(index ? { transition: { effect: "canvas", duration: DECK_FLIGHT_SECONDS } } : {}),
      elements: [
        {
          id: generateId(ID_PREFIXES.slideElement),
          kind: "text",
          x: Math.round(size.width * 0.08),
          y: Math.round(size.height * top),
          w: Math.round(size.width * 0.84),
          h: Math.round(size.height * 0.3),
          paragraphs: [{ runs: [{ text: name }], align: "center" }],
          size: Math.round(size.height * 0.12),
          bold: true,
          color: "#ffffff",
          valign: "middle",
          font: "brand:heading",
        },
      ] as DeckSlide["elements"],
    });
  });
  return deckLit({ ...emptyDeckDocument(size), canvas: { layout }, sections: named, slides }, light);
}

/** Slides about to go in after one of a deck laid out by topics: on the same background as it, and flown to like it. */
export function deckJoinTopic(deck: DeckDocument, afterSlideId: string | null, added: DeckSlide[], brandColors: Record<string, string> = {}): DeckSlide[] {
  const before = deck.slides.find((slide) => slide.id === afterSlideId) ?? deck.slides.at(-1);
  if (!deck.canvas || !before) return added;
  const background: DeckBackground = before.background;
  const flies = deck.slides.some((slide) => slide.transition?.effect === "canvas");
  return added.map((slide) => (slide.overview ? slide : { ...deckSlideOn(slide, background, deck.size, brandColors), ...(flies && !slide.transition ? { transition: { effect: "canvas" as const, duration: DECK_FLIGHT_SECONDS } } : {}) }));
}

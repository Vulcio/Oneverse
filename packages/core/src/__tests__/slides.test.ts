import { describe, expect, it } from "vite-plus/test";
import { emptyDeckDocument, newDeckSlide, readDeckDocument, setItemSlides } from "../index.js";

// What conformance/slides.json doesn't cover: fresh decks and slides, and a deck in a set (#646).
describe("decks", () => {
  it("starts empty at 1920×1080 and reads back", () => {
    const deck = emptyDeckDocument();
    expect(deck.size).toEqual({ width: 1920, height: 1080 });
    expect(readDeckDocument(JSON.parse(JSON.stringify(deck)))).toEqual(deck);
  });

  it("gives a new slide its own id and defaults", () => {
    const a = newDeckSlide({ words: "Welcome" });
    const b = newDeckSlide();
    expect(a.id).toMatch(/^sld_/);
    expect(a.id).not.toBe(b.id);
    expect(a.background.color).toBe("#000000");
    expect(a.elements).toEqual([]);
  });

  it("cuts a deck in a set into its slides", () => {
    const shown = newDeckSlide({ words: "Coffee after" });
    const hidden = newDeckSlide({ hidden: true });
    const slides = setItemSlides({ deck: { slides: [shown, hidden] } });
    expect(slides).toHaveLength(1);
    expect(slides[0]).toMatchObject({ passId: shown.id, lines: ["Coffee after"], deck: { slideId: shown.id } });
  });

  it("refuses a paragraph past its runs limit", () => {
    const deck = emptyDeckDocument();
    const runs = Array.from({ length: 201 }, () => ({ text: "a" }));
    const slide = { id: "sld_x", elements: [{ id: "el_x", kind: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs }] }] };
    expect(() => readDeckDocument({ ...deck, slides: [slide] })).toThrow();
  });
});

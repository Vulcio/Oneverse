import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, emptyDeckDocument, newDeckSlide, paragraphsFromText, readDeckDocument, setItemSlides, textBoxText } from "../index.js";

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

  it("copies a slide with fresh ids", () => {
    const slide = newDeckSlide({ elements: [{ id: "el_a", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10 }] });
    const copy = copyDeckSlide(slide);
    expect(copy.id).not.toBe(slide.id);
    expect(copy.elements[0]!.id).not.toBe("el_a");
    expect(copy.elements[0]).toMatchObject({ kind: "shape", w: 10 });
  });

  it("edits a text box as plain text, keeping its looks", () => {
    const before = [
      { runs: [{ text: "Welcome ", bold: true }, { text: "home", italic: true }], align: "center" as const },
      { runs: [{ text: "Sunday", color: "#ff0000" }], list: "bullet" as const },
    ];
    expect(textBoxText(before)).toBe("Welcome home\nSunday");
    const after = paragraphsFromText("Welcome home\nSunday 10am\nCoffee", before);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toEqual({ runs: [{ text: "Sunday 10am", color: "#ff0000" }], list: "bullet" });
    expect(after[2]).toEqual({ runs: [{ text: "Coffee", color: "#ff0000" }], list: "bullet" });
    expect(paragraphsFromText("")).toEqual([{ runs: [{ text: "" }] }]);
  });
});

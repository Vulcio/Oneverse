import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, deckMorphPairs, newDeckSlide, type DeckElement, type DeckSlide } from "../index.js";

const text = (id: string, words: string, fields: Partial<Extract<DeckElement, { kind: "text" }>> = {}): DeckElement => ({ id, kind: "text", x: 0, y: 0, w: 100, h: 50, paragraphs: [{ runs: [{ text: words }] }], size: 40, color: "#ffffff", valign: "top", ...fields });
const shape = (id: string, fields: Partial<Extract<DeckElement, { kind: "shape" }>> = {}): DeckElement => ({ id, kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10, fill: "#ff0000", ...fields });
const slide = (elements: DeckElement[], fields: Partial<DeckSlide> = {}): DeckSlide => ({ ...newDeckSlide(), elements, ...fields });

describe("Morph's pairs (issue #652)", () => {
  it("pairs the same words, whatever their look, each element of the slide before once", () => {
    const before = slide([text("el_a", "SYSTEM"), text("el_b", "DEUCE", { color: "#000000" })]);
    const after = slide([text("el_c", "Deuce", { x: 500 }), text("el_d", "system"), text("el_e", "SYSTEM")]);
    expect([...deckMorphPairs(before, after)]).toEqual([
      ["el_c", "el_b"],
      ["el_d", "el_a"],
    ]);
  });

  it("pairs a \"!!\" name first, then shapes by their PowerPoint name or the same drawing, pictures by their file", () => {
    const before = slide([shape("el_a", { morph: "Freeform 5" }), shape("el_b", { shape: "path", path: "M0 0L1 1", pathBox: { w: 1, h: 1 } }), text("el_c", "Old", { morph: "!!title" }), { id: "el_p", kind: "picture", file: "file_1", x: 0, y: 0, w: 5, h: 5, fit: "cover" }]);
    const after = slide([text("el_t", "New", { morph: "!!title" }), shape("el_s", { morph: "Freeform 5", x: 300 }), shape("el_u", { shape: "path", path: "M0 0L1 1", pathBox: { w: 1, h: 1 } }), shape("el_v", { morph: "Other" }), { id: "el_q", kind: "picture", file: "file_1", x: 9, y: 9, w: 50, h: 50, fit: "cover" }]);
    expect(Object.fromEntries(deckMorphPairs(before, after))).toEqual({ el_t: "el_c", el_s: "el_a", el_u: "el_b", el_q: "el_p" });
  });

  it("pairs a copied slide's elements with the ones they copy", () => {
    const before = slide([shape("el_a"), shape("el_b", { fill: "#00ff00" })]);
    const copy = copyDeckSlide(before);
    expect([...deckMorphPairs(before, copy).values()]).toEqual(["el_a", "el_b"]);
    expect(copy.elements[0]!.morph).toBe("el_a");
  });

  it("leaves out what an animation brings in", () => {
    const before = slide([text("el_a", "Hello")]);
    const after = slide([text("el_b", "Hello")], { animations: [{ id: "anm_1", target: "el_b", kind: "entrance", effect: "fade", start: "click", delay: 0, duration: 0.5 }] });
    expect(deckMorphPairs(before, after).size).toBe(0);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { deckChanges, readDeckDocument, type DeckDocument } from "../index.js";

const deck = (slides: object[], rest: object = {}): DeckDocument => readDeckDocument({ $schema: "deck-document/v1", revision: 0, slides, ...rest });
const words = (id: string, text: string, rest: object = {}) => ({ id, elements: [{ id: `el_${id}`, kind: "text", x: 0, y: 0, w: 100, h: 50, size: 20, paragraphs: [{ runs: [{ text }] }] }], ...rest });

describe("what a save changed in a presentation (issue #1049)", () => {
  const before = deck([words("sld_a", "One"), words("sld_b", "Two"), words("sld_c", "Three")]);

  it("names the slides added and changed, and counts those removed", () => {
    expect(deckChanges(before, deck([words("sld_a", "One"), words("sld_new", "New"), words("sld_b", "Two, changed")]))).toEqual({ added: ["sld_new"], changed: ["sld_b"], removed: 1, moved: false, design: false });
  });

  it("says when they're in another order, or section, without calling them changed", () => {
    expect(deckChanges(before, deck([words("sld_c", "Three"), words("sld_a", "One"), words("sld_b", "Two")]))).toMatchObject({ changed: [], moved: true });
    const cut = deck([words("sld_a", "One"), words("sld_b", "Two", { section: "dsec_1" }), words("sld_c", "Three", { section: "dsec_1" })], { sections: [{ id: "dsec_1", name: "Songs" }] });
    expect(deckChanges(before, cut)).toMatchObject({ changed: [], moved: true });
  });

  it("says when the whole presentation's design changed, or nothing did", () => {
    expect(deckChanges(before, { ...before, size: { width: 1440, height: 1080 } })).toMatchObject({ changed: [], design: true });
    expect(deckChanges(before, { ...before, revision: 4 })).toEqual({ added: [], changed: [], removed: 0, moved: false, design: false });
  });
});

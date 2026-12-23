import { describe, expect, it } from "vite-plus/test";
import { appendDeck, deckPlaces, deckWithFreshIds, deckWithoutBrand, readDeckDocument, type DeckDocument } from "../slides/index.js";

const box = (id: string, more: object = {}) => ({ id, kind: "text", x: 0, y: 0, w: 960, h: 100, paragraphs: [{ runs: [{ text: "brand:primary" }] }], ...more });
const deck = (more: object = {}): DeckDocument =>
  readDeckDocument({
    $schema: "deck-document/v1",
    revision: 4,
    slides: [
      { id: "sld_a", section: "dsec_one", place: { x: 0, y: 0 }, elements: [box("el_a", { group: "grp_g", goTo: "sld_b", color: "brand:primary", font: "brand:heading" })], animations: [{ id: "anm_a", target: "grp_g", kind: "entrance", effect: "fade" }] },
      { id: "sld_b", section: "dsec_one", place: { x: 2, y: -1 }, elements: [box("el_b", { morph: "el_a" })] },
    ],
    sections: [{ id: "dsec_one", name: "Welcome" }],
    ...more,
  });

describe("a deck's file", () => {
  it("copies a deck with fresh ids, what refers to them following", () => {
    const copy = readDeckDocument(deckWithFreshIds(deck()));
    const [first, second] = copy.slides;
    expect([first!.id, second!.id, first!.elements[0]!.id, copy.sections![0]!.id].some((id) => ["sld_a", "sld_b", "el_a", "dsec_one"].includes(id))).toBe(false);
    expect(first!.elements[0]!.goTo).toBe(second!.id);
    expect(second!.elements[0]!.morph).toBe(first!.elements[0]!.id);
    expect(first!.animations![0]!.target).toBe(first!.elements[0]!.group);
    expect(first!.section).toBe(copy.sections![0]!.id);
  });

  it("becomes an empty deck as it was, at the deck's own revision", () => {
    const empty = readDeckDocument({ $schema: "deck-document/v1", revision: 1, slides: [] });
    expect(appendDeck(empty, deck())).toEqual({ ...deck(), revision: 1 });
  });

  it("goes after the slides of a deck that has some, its map under theirs", () => {
    const both = readDeckDocument(appendDeck(deck(), deck()));
    expect(both.slides).toHaveLength(4);
    expect(both.sections).toHaveLength(2);
    const [, , third, fourth] = [...deckPlaces(both.slides).values()];
    expect(third!.y - 0.5).toBeGreaterThan(0.5);
    // Laid out as they were, among themselves.
    expect([fourth!.x - third!.x, Math.round((fourth!.y - third!.y) * 100) / 100]).toEqual([2, -1]);
    expect(fourth!.y - 0.5).toBeGreaterThan(0.5);
  });

  it("is laid out for the deck's own size", () => {
    const narrow = deck({ size: { width: 960, height: 540 } });
    expect(appendDeck(narrow, deck()).slides[2]!.elements[0]!.w).toBe(480);
  });

  it("writes a brand's colours and fonts as themselves, never in its words", () => {
    const element = deckWithoutBrand(deck(), { colors: { primary: "#112233" }, fonts: { heading: "Lora" } }).slides[0]!.elements[0]! as { color: string; font: string; paragraphs: { runs: { text: string }[] }[] };
    expect([element.color, element.font, element.paragraphs[0]!.runs[0]!.text]).toEqual(["#112233", "Lora", "brand:primary"]);
  });
});

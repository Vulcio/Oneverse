import { describe, expect, it } from "vite-plus/test";
import { DECK_CANVAS_LAYOUTS, deckFlyThrough, deckJoinTopic, deckLayOut, deckLightColors, deckLit, deckOnBackground, deckPlaces, deckSlideOn, deckTextContrast, deckTopicLines, deckTopics, DeckDocumentSchema, emptyDeckDocument, newDeckSlide, type DeckDocument, type DeckElement, type DeckPlace } from "../slides/index.js";

const deckOf = (...counts: number[]): DeckDocument => ({
  ...emptyDeckDocument(),
  sections: counts.map((_, index) => ({ id: `dsec_t${index + 1}`, name: `Topic ${index + 1}` })),
  slides: counts.flatMap((count, topic) => Array.from({ length: count }, (_, index) => ({ ...newDeckSlide(), id: `sld_${topic + 1}_${index + 1}`, section: `dsec_t${topic + 1}` }))),
});

/** How far two places overlap, in slides (0: they don't), turned ones by the box around them. */
const overlap = (a: DeckPlace, b: DeckPlace) => {
  const half = ({ scale, turn }: DeckPlace) => {
    const [sin, cos] = [Math.abs(Math.sin((turn * Math.PI) / 180)), Math.abs(Math.cos((turn * Math.PI) / 180))];
    return [(scale * (cos + (sin * 9) / 16)) / 2, (scale * (cos + (sin * 16) / 9)) / 2] as const;
  };
  const [[aw, ah], [bw, bh]] = [half(a), half(b)];
  return Math.max(0, Math.min(aw + bw - Math.abs(a.x - b.x), ah + bh - Math.abs(a.y - b.y)));
};
const pairs = <T>(all: T[]) => all.flatMap((one, index) => all.slice(index + 1).map((other) => [one, other] as const));

describe("the layouts of a canvas (issue #859)", () => {
  for (const layout of DECK_CANVAS_LAYOUTS) {
    it(`${layout}: no topic or slide over another, for any number of them`, () => {
      for (let count = 1; count <= 14; count++) {
        const deck = deckLayOut(deckOf(...Array.from({ length: count }, (_, index) => (index % 5) + 1)), layout);
        const topics = deckTopics(deck);
        expect(topics).toHaveLength(count);
        const places = deckPlaces(deck);
        // Diving in, the others are on the first one's big slide.
        const beside = layout === "dive" ? topics.slice(1) : topics;
        for (const [one, other] of pairs(beside)) expect(overlap(one.place, other.place), `${count} topics`).toBe(0);
        if (layout === "dive") for (const { place } of beside) expect(Math.abs(place.x) + place.scale / 2 <= 2 && Math.abs(place.y) + place.scale / 2 <= 2).toBe(true);
        for (const topic of topics) for (const [one, other] of pairs(topic.slides)) expect(overlap(places.get(one.id)!, places.get(other.id)!), `${topic.slides.length} slides`).toBeLessThan(0.05);
        for (const place of places.values()) expect([place.x, place.y, place.scale, place.turn].every(Number.isFinite)).toBe(true);
      }
    });
  }

  it("is swapped without touching the slides, and draws its lines where there are some", () => {
    const deck = deckOf(2, 1, 3);
    for (const layout of DECK_CANVAS_LAYOUTS) {
      const laid = deckLayOut(deck, layout);
      expect(DeckDocumentSchema.parse(laid).slides).toEqual(deck.slides);
      expect(deckTopicLines(laid).length > 0).toBe(!["board", "dive"].includes(layout));
    }
    expect(deckTopicLines(deck)).toEqual([]);
  });
});

describe("the light of a canvas (issue #859)", () => {
  const words = (color: string): DeckElement => ({ id: "el_w", kind: "text", x: 100, y: 100, w: 800, h: 200, color, size: 60, paragraphs: [{ runs: [{ text: "Words" }] }] }) as DeckElement;
  const luma = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16) + parseInt(hex.slice(5, 7), 16);

  it("goes from bright to dark and back, or stays", () => {
    const [first, , middle, , last] = deckLightColors("dusk", 5);
    expect(first).toBe(last);
    expect(luma(first!)).toBeGreaterThan(luma(middle!) * 3);
    expect(luma(deckLightColors("dusk", 2)[1]!)).toBeLessThan(luma(deckLightColors("dusk", 2)[0]!));
    expect(new Set(deckLightColors("dark", 4)).size).toBe(1);
    expect(deckLightColors("bright", 1, "#ff0000")[0]).not.toBe(deckLightColors("bright", 1)[0]);
  });

  it("keeps the words readable on every topic's light, and doesn't touch what reads well", () => {
    const deck = deckLayOut(deckOf(1, 1, 1, 1, 1), "journey");
    for (const slide of deck.slides) slide.elements = [words("#ffffff")];
    const lit = deckLit(deck, "dusk");
    for (const slide of lit.slides) {
      const seen = deckTextContrast(slide, slide.elements[0]!, deck.size)!;
      expect(seen.ratio).toBeGreaterThanOrEqual(seen.needs);
    }
    expect(lit.slides[2]!.elements).toEqual(deck.slides[2]!.elements);
    expect(DeckDocumentSchema.safeParse(lit).success).toBe(true);
  });

  it("puts one background behind them all; a picture leaves the words as they are", () => {
    const deck = deckOf(1, 2);
    deck.slides[0]!.elements = [words("#ffffff")];
    const picture = { color: "#ffffff", file: "f1", kind: "picture", fit: "cover" } as const;
    const next = deckOnBackground(deck, picture);
    expect(next.slides.every((slide) => slide.background === picture)).toBe(true);
    expect(next.slides[0]!.elements).toEqual(deck.slides[0]!.elements);
    expect(deckSlideOn(deck.slides[0]!, { color: "#ffffff", fit: "cover" }, deck.size).elements).not.toEqual(deck.slides[0]!.elements);
  });
});

describe("a fly-through to fill in (issue #859)", () => {
  it("has a topic a name, flown to, on its light; a slide added joins it", () => {
    const deck = deckFlyThrough({ size: { width: 1920, height: 1080 }, layout: "center", topics: ["Grace", " ", "Given", "Received"], light: "dusk" });
    expect(DeckDocumentSchema.safeParse(deck).success).toBe(true);
    expect(deckTopics(deck).map((topic) => topic.section?.name)).toEqual(["Grace", "Given", "Received"]);
    expect(deck.slides.map((slide) => slide.transition?.effect)).toEqual([undefined, "canvas", "canvas"]);
    const [joined] = deckJoinTopic(deck, deck.slides[1]!.id, [newDeckSlide()]);
    expect(joined).toMatchObject({ background: deck.slides[1]!.background, transition: { effect: "canvas" } });
    expect(deckJoinTopic({ ...deck, canvas: undefined }, null, [joined!])).toEqual([joined]);
  });
});

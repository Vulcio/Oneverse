import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, deckFlight, deckOverview, deckPlaces, DeckSlideSchema, deckSeenFrom, newDeckSlide, type DeckPlace } from "../index.js";

const size = { width: 1920, height: 1080 };
const at = (x: number, y: number, fields: Partial<DeckPlace> = {}): DeckPlace => ({ x, y, scale: 1, turn: 0, ...fields });
const still = "rotate(0deg) scale(1) translate(0px, 0px) rotate(0deg) scale(1)";

describe("a deck's canvas (issue #831)", () => {
  it("puts slides without a place on a path, there and back, each next to the one before", () => {
    const slides = Array.from({ length: 9 }, () => newDeckSlide());
    const places = [...deckPlaces(slides).values()];
    expect(places.slice(0, 5).map(({ x, y }) => [x, y])).toEqual([[0, 0], [1.35, 0], [2.7, 0], [4.050000000000001, 0], [4.050000000000001, 1.35]]);
    for (let i = 1; i < places.length; i++) expect(Math.abs(places[i]!.x - places[i - 1]!.x) + Math.abs(places[i]!.y - places[i - 1]!.y)).toBeCloseTo(1.35);
  });

  it("keeps a slide's own place, and the others where they were", () => {
    const slides = [newDeckSlide(), newDeckSlide({ place: at(9, 9, { scale: 0.2, turn: 90 }) }), newDeckSlide()];
    expect([...deckPlaces(slides).values()]).toEqual([at(0, 0), at(9, 9, { scale: 0.2, turn: 90 }), at(2.7, 0)]);
    expect(copyDeckSlide(slides[1]!).place).toBeUndefined();
    expect(DeckSlideSchema.safeParse({ ...slides[1], place: { x: 0, y: 0, scale: 0 } }).success).toBe(false);
  });

  it("flies from one place to the other, backing off on the way, and never jumps", () => {
    for (const [from, to] of [[at(0, 0), at(1.35, 0)], [at(0, 0), at(30, -20, { scale: 0.1, turn: 170 })], [at(2, 2, { scale: 5, turn: -170 }), at(2, 2, { scale: 0.05 })], [at(0, 0), at(500, 900)], [at(1, 1), at(1, 1)]] as const) {
      const views = Array.from({ length: 401 }, (_, i) => deckFlight(from, to, size, i / 400));
      expect(views[0]).toEqual(from);
      expect(views[400]).toEqual(to);
      for (let i = 1; i < views.length; i++) {
        const [a, b] = [views[i - 1]!, views[i]!];
        // Seen from the view, a step is a small part of the screen.
        expect(Math.hypot(b.x - a.x, b.y - a.y) / Math.min(a.scale, b.scale)).toBeLessThan(0.3);
        expect(Math.max(a.scale / b.scale, b.scale / a.scale)).toBeLessThan(1.3);
      }
    }
    expect(deckFlight(at(0, 0), at(10, 0), size, 0.5).scale).toBeGreaterThan(3);
    expect(deckFlight(at(0, 0), at(10, 0), size, 0.5).x).toBeCloseTo(5);
  });

  it("turns the short way round", () => {
    const turns = [0.25, 0.5, 0.75].map((t) => deckFlight(at(0, 0, { turn: 170 }), at(0, 0, { turn: -170 }), size, t).turn);
    for (const turn of turns) expect(turn).toBeGreaterThan(169);
    expect(turns[1]).toBeCloseTo(180);
  });

  it("shows a slide as it is from its own place, wherever that is", () => {
    expect(deckSeenFrom(at(0, 0), at(0, 0), size)).toBe(still);
    expect(deckSeenFrom(at(3, 4), at(4, 4), size)).toBe("rotate(0deg) scale(1) translate(1920px, 0px) rotate(0deg) scale(1)");
    expect(deckSeenFrom(at(3, 4, { scale: 0.5, turn: 30 }), at(3, 4, { scale: 0.5, turn: 30 }), size)).toBe("rotate(-30deg) scale(2) translate(0px, 0px) rotate(30deg) scale(0.5)");
  });

  it("shows them all from the overview, turned ones too", () => {
    expect(deckOverview([], size)).toEqual(at(0, 0));
    const view = deckOverview([at(0, 0), at(3, 0)], size);
    expect(view).toMatchObject({ x: 1.5, y: 0, turn: 0 });
    expect(view.scale).toBeCloseTo(4.4);
    // On its side, a wide slide is taller than its width across.
    expect(deckOverview([at(0, 0, { turn: 90 })], size).scale).toBeCloseTo((1920 / 1080) * 1.1);
  });
});

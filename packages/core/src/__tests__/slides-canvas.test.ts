import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, deckAddOverviews, deckFileIds, deckFlight, deckLayOut, deckOverview, deckOverviewStops, deckPassed, deckPlaces, deckPlaceTopic, deckSectionRuns, DeckSlideSchema, deckSeenFrom, deckSlidesOn, deckTopics, emptyDeckDocument, newDeckSlide, readDeckDocument, renameDeckFiles, type DeckDocument, type DeckPlace } from "../index.js";

const size = { width: 1920, height: 1080 };
const at = (x: number, y: number, fields: Partial<DeckPlace> = {}): DeckPlace => ({ x, y, scale: 1, turn: 0, ...fields });
const still = "rotate(0deg) scale(1) translate(0px, 0px) rotate(0deg) scale(1)";

describe("a deck's canvas (issue #831)", () => {
  it("puts slides without a place on a path, there and back, each next to the one before", () => {
    const slides = Array.from({ length: 9 }, () => newDeckSlide());
    const places = [...deckPlaces({ slides }).values()];
    expect(places.slice(0, 5).map(({ x, y }) => [x, y])).toEqual([[0, 0], [1.35, 0], [2.7, 0], [4.050000000000001, 0], [4.050000000000001, 1.35]]);
    for (let i = 1; i < places.length; i++) expect(Math.abs(places[i]!.x - places[i - 1]!.x) + Math.abs(places[i]!.y - places[i - 1]!.y)).toBeCloseTo(1.35);
  });

  it("keeps a slide's own place, and the others where they were", () => {
    const slides = [newDeckSlide(), newDeckSlide({ place: at(9, 9, { scale: 0.2, turn: 90 }) }), newDeckSlide()];
    expect([...deckPlaces({ slides }).values()]).toEqual([at(0, 0), at(9, 9, { scale: 0.2, turn: 90 }), at(2.7, 0)]);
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
    // Each way of flying backs off and leans its own amount (issue #862).
    const [direct, glide, high, swoop] = (["direct", "glide", "high", "swoop"] as const).map((style) => deckFlight(at(0, 0), at(3, 0), size, 0.5, { flight: style }));
    expect(direct!.scale).toBeLessThan(glide!.scale);
    expect(high!.scale).toBeGreaterThan(swoop!.scale);
    expect([direct!.turn, swoop!.turn]).toEqual([0, 14]);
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

describe("topics on the canvas (issue #858)", () => {
  /** A deck of topics with this many slides each, "t1" to "tn". */
  const deckOf = (...counts: number[]): DeckDocument => ({
    ...emptyDeckDocument(),
    canvas: { layout: "board" },
    sections: counts.map((_, index) => ({ id: `dsec_t${index + 1}`, name: `Topic ${index + 1}` })),
    slides: counts.flatMap((count, topic) => Array.from({ length: count }, (_, index) => ({ ...newDeckSlide(), id: `sld_${topic + 1}${index + 1}`, section: `dsec_t${topic + 1}` }))),
  });
  const box = ({ x, y, scale }: DeckPlace) => ({ left: x - scale / 2, right: x + scale / 2, top: y - scale / 2, bottom: y + scale / 2 });

  it("puts each topic's slides inside it, and no topic over another", () => {
    const deck = deckOf(1, 2, 3, 4, 7);
    const places = deckPlaces(deck);
    const topics = deckTopics(deck);
    for (const topic of topics) {
      const outer = box(topic.place);
      for (const slide of topic.slides) {
        const inner = box(places.get(slide.id)!);
        expect(inner.left).toBeGreaterThanOrEqual(outer.left);
        expect(inner.right).toBeLessThanOrEqual(outer.right);
        expect(inner.top).toBeGreaterThanOrEqual(outer.top);
        expect(inner.bottom).toBeLessThanOrEqual(outer.bottom);
      }
      for (const other of topics) if (other !== topic) expect(Math.abs(other.place.x - topic.place.x) >= 1 || Math.abs(other.place.y - topic.place.y) >= 1).toBe(true);
    }
  });

  it("moves, grows and turns a topic with its slides, those placed by hand too", () => {
    const deck = deckOf(2, 2);
    deck.slides[1]!.place = at(3, 3, { scale: 0.4 });
    const before = deckPlaces(deck);
    const [topic] = deckTopics(deck);
    const moved = deckPlaceTopic(deck, "dsec_t1", at(topic!.place.x + 10, topic!.place.y - 2, { scale: 2, turn: 90 }));
    const after = deckPlaces(moved);
    // A quarter turn: what was to the right is below, twice as far.
    const [was, now] = [before.get("sld_12")!, after.get("sld_12")!];
    expect(now.scale).toBeCloseTo(0.8);
    expect(now.turn).toBe(90);
    expect(now.x).toBeCloseTo(10 - (was.y * 2 * 9) / 16, 2);
    expect(now.y).toBeCloseTo(-2 + (was.x * 2 * 16) / 9, 2);
    expect(after.get("sld_11")!.turn).toBe(90);
    expect(after.get("sld_21")).toEqual(before.get("sld_21"));
    expect(readDeckDocument(JSON.parse(JSON.stringify(moved)))).toEqual(moved);
  });

  it("goes back to one path, or to the topics' own places", () => {
    const deck = deckOf(2, 1);
    const moved = deckPlaceTopic(deck, "dsec_t1", at(9, 9));
    expect(deckPlaces(deckLayOut(moved, "board"))).toEqual(deckPlaces(deck));
    const path = deckLayOut(moved, null);
    expect(path.canvas).toBeUndefined();
    expect([...deckPlaces(path).values()].map(({ x }) => x)).toEqual([0, 1.35, 2.7]);
  });

  it("puts overviews first, last or between topics, once, and out of the way of the others", () => {
    const deck = deckOf(2, 1, 1);
    const make = () => newDeckSlide({ overview: true });
    const ids = (one: DeckDocument) => one.slides.map((slide) => (slide.overview ? "o" : slide.id.slice(4)));
    expect(ids(deckAddOverviews(deck, "first", make))).toEqual(["o", "11", "12", "21", "31"]);
    const between = deckAddOverviews(deck, "between", make);
    expect(ids(between)).toEqual(["11", "12", "o", "21", "o", "31"]);
    expect(ids(deckAddOverviews(between, "between", make))).toEqual(ids(between));
    expect(ids(deckAddOverviews(deckAddOverviews(deck, "last", make), "last", make))).toEqual(["11", "12", "21", "31", "o"]);
    expect(deckSectionRuns(between)).toHaveLength(3);
    const [places, plain] = [deckPlaces(between), deckPlaces(deck)];
    for (const slide of deck.slides) expect(places.get(slide.id)).toEqual(plain.get(slide.id));
    const overview = between.slides.find((slide) => slide.overview)!;
    expect(places.get(overview.id)!.scale).toBeGreaterThan(2);
    expect(deckSlidesOn(between, overview).map((slide) => slide.id)).toEqual(deck.slides.map((slide) => slide.id));
    // Each topic, then each slide over it; a covered topic is pressed whole.
    const stops = (one: DeckDocument) => deckOverviewStops(one).map(({ topic, slide }) => `${topic ? "topic" : "slide"} ${slide.id.slice(4)}`);
    expect(stops(between)).toEqual(["topic 11", "topic 21", "topic 31", "slide 11", "slide 12", "slide 21", "slide 31"]);
    between.sections![0]!.cover = { color: "#112233", fit: "cover" };
    expect(stops(between)).toEqual(["topic 11", "topic 21", "topic 31", "slide 21", "slide 31"]);
  });

  it("draws the slides a flight passes, and the one its ends are details of, under them", () => {
    const deck = deckOf(1, 1, 1);
    deck.slides[0]!.place = at(0, 0);
    deck.slides[1]!.place = at(1.5, 0);
    deck.slides[2]!.place = at(3, 0);
    const passed = deckPassed(deck, deck.slides[0]!, deck.slides[2]!);
    expect(passed.beside.map((slide) => slide.id)).toEqual(["sld_21"]);
    deck.slides[1]!.place = at(0.2, 0.2, { scale: 0.2 });
    expect(deckSlidesOn(deck, deck.slides[0]!).map((slide) => slide.id)).toEqual(["sld_21"]);
    expect(deckPassed(deck, deck.slides[1]!, deck.slides[2]!)).toEqual({ beside: [], under: [deck.slides[0]] });
    expect(deckPassed({ slides: deck.slides }, deck.slides[1]!, deck.slides[2]!)).toEqual({ beside: [], under: [] });
  });

  it("keeps a cover's picture with the deck's files, and follows a copy's", () => {
    const deck = deckOf(1);
    deck.sections![0]!.cover = { color: "#112233", file: "cover1", fit: "cover" };
    expect(deckFileIds(deck)).toEqual(["cover1"]);
    expect(renameDeckFiles(deck, () => "cover2").sections![0]!.cover!.file).toBe("cover2");
    expect(renameDeckFiles(deck, () => null).sections![0]!.cover).toEqual({ color: "#112233", fit: "cover" });
  });
});

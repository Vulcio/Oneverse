import { z } from "zod";
import type { DeckFlightStyle, DeckTransition } from "./animations.js";
import type { DeckDocument, DeckSection, DeckSlide } from "./index.js";
import { DECK_CANVAS_LAYOUTS, inRows, layOutLines, layOutSlides, layOutTopics } from "./canvas-layouts.js";
import { deckSectionRuns } from "./sections.js";

/**
 * A deck laid out on one canvas (issue #831): every slide has a place on a
 * map, and the `canvas` transition flies the view from one to the next. The
 * same maths draws the flight on screens, the map in the editor and the
 * overview in Play.
 */

const place = z.number().min(-1000).max(1000);

/** Where a slide is on the deck's map. Left out, on a path in the slides' order (deckPlaces). */
export const DeckPlaceSchema = z.strictObject({
  /** Its middle, counted in slides: 1 is a slide's width across, a slide's height down, so the map holds when the deck changes size. */
  x: place,
  y: place,
  /** How big it is there; coming to a small one goes closer. */
  scale: z.number().min(0.05).max(20).default(1),
  /** Turned by, in degrees, clockwise; the view turns with it. */
  turn: z.number().min(-180).max(180).default(0),
});
export type DeckPlace = z.infer<typeof DeckPlaceSchema>;

/**
 * How a deck's sections are laid out as topics on its canvas (issues #858,
 * #859; canvas-layouts.ts). Left out: no topics, every slide on one path.
 */
export const DeckCanvasSchema = z.strictObject({ layout: z.enum(DECK_CANVAS_LAYOUTS) });
export type DeckCanvas = z.infer<typeof DeckCanvasSchema>;

/** What of a deck says where its slides are on the map. */
export type DeckOnCanvas = Pick<DeckDocument, "slides"> & Partial<Pick<DeckDocument, "sections" | "canvas" | "size">>;

/** A topic on the canvas: a section (null: the slides in none), its place as a slide's, and its slides. An overview is in no topic. */
export interface DeckTopic {
  section: DeckSection | null;
  place: DeckPlace;
  slides: DeckSlide[];
}

/** The path of the slides without a place: rows of four, there and back, with room between them. */
const PATH = { across: 4, step: 1.35 } as const;

/** The deck's topics, where they are on its canvas: none when it isn't laid out by topics. */
export function deckTopics(deck: DeckOnCanvas): DeckTopic[] {
  if (!deck.canvas) return [];
  const topics: Omit<DeckTopic, "place">[] = [];
  for (const run of deckSectionRuns(deck)) {
    const slides = run.slides.map(({ slide }) => slide).filter((slide) => !slide.overview);
    if (slides.length) topics.push({ section: run.section, slides });
  }
  const places = layOutTopics(deck.canvas.layout, topics.length);
  return topics.map((topic, index) => ({ ...topic, place: topic.section?.place ?? places[index]! }));
}

/** The lines between the topics an overview draws (issue #859), where the layout has some: each a list of points on the map. Topics moved by hand keep theirs. */
export function deckTopicLines(deck: DeckOnCanvas): [x: number, y: number][][] {
  return deck.canvas ? layOutLines(deck.canvas.layout, deckTopics(deck).map((topic) => topic.place)) : [];
}

/** A place inside another, given as if that one were at the middle of the map, straight and a slide wide. */
function placeInside(outer: DeckPlace, inner: DeckPlace, ratio: number): DeckPlace {
  const angle = (outer.turn * Math.PI) / 180;
  const [x, y] = [inner.x * outer.scale, inner.y * outer.scale * ratio];
  return {
    x: outer.x + x * Math.cos(angle) - y * Math.sin(angle),
    y: outer.y + (x * Math.sin(angle) + y * Math.cos(angle)) / ratio,
    scale: inner.scale * outer.scale,
    turn: halfTurn(outer.turn + inner.turn),
  };
}

const halfTurn = (turn: number) => ((((turn + 180) % 360) + 360) % 360) - 180;
const ratioOf = (deck: DeckOnCanvas) => (deck.size ? deck.size.height / deck.size.width : 9 / 16);

/**
 * Where every slide is on the map, by its id: its own place, or its turn in
 * its topic, or on the path when the deck has no topics. An overview is
 * where every slide shown can be seen.
 */
export function deckPlaces(deck: DeckOnCanvas): Map<string, DeckPlace> {
  const places = new Map<string, DeckPlace>();
  const onMap = deck.slides.filter((slide) => !slide.overview);
  if (deck.canvas) {
    const ratio = ratioOf(deck);
    deckTopics(deck).forEach(({ place, slides }, topic) => {
      const inside = layOutSlides(deck.canvas!.layout, slides.length, topic === 0);
      slides.forEach((slide, index) => places.set(slide.id, slide.place ?? placeInside(place, inside[index]!, ratio)));
    });
  } else {
    onMap.forEach((slide, index) => {
      const [column, row] = inRows(index, PATH.across);
      places.set(slide.id, slide.place ?? { x: column * PATH.step, y: row * PATH.step, scale: 1, turn: 0 });
    });
  }
  if (onMap.length < deck.slides.length) {
    const overview = deckCanvasView(deck, places);
    for (const slide of deck.slides) if (slide.overview) places.set(slide.id, overview);
  }
  return places;
}

/** The view of the whole canvas: every slide shown (all of them when none is), and the topics they're in. */
export function deckCanvasView(deck: DeckOnCanvas, places = deckPlaces(deck)): DeckPlace {
  const onMap = deck.slides.filter((slide) => !slide.overview);
  const shown = onMap.filter((slide) => !slide.hidden);
  const topics = deckTopics(deck).filter((topic) => topic.slides.some((slide) => !slide.hidden));
  return deckOverview([...(shown.length ? shown : onMap).map((slide) => places.get(slide.id)!), ...topics.map((topic) => ({ ...topic.place, y: topic.place.y - topic.place.scale * TOPIC_NAME, scale: topic.place.scale }))], deck.size ?? { width: 16, height: 9 });
}

/** Room above a topic for its name, in its own height. */
export const TOPIC_NAME = 0.14;

/** A topic moved, resized or turned: the slides placed by hand in it go along. */
export function deckPlaceTopic<T extends DeckOnCanvas>(deck: T, sectionId: string, to: DeckPlace): T {
  const topic = deckTopics(deck).find((one) => one.section?.id === sectionId);
  if (!topic) return deck;
  const ratio = ratioOf(deck);
  const from = topic.place;
  const grow = to.scale / from.scale;
  const angle = ((to.turn - from.turn) * Math.PI) / 180;
  const mine = new Set(topic.slides.map((slide) => slide.id));
  const along = (place: DeckPlace): DeckPlace => {
    const [x, y] = [(place.x - from.x) * grow, (place.y - from.y) * grow * ratio];
    return readPlace({ x: to.x + x * Math.cos(angle) - y * Math.sin(angle), y: to.y + (x * Math.sin(angle) + y * Math.cos(angle)) / ratio, scale: place.scale * grow, turn: place.turn + to.turn - from.turn });
  };
  return {
    ...deck,
    slides: deck.slides.map((slide) => (slide.place && mine.has(slide.id) ? { ...slide, place: along(slide.place) } : slide)),
    sections: deck.sections?.map((section) => (section.id === sectionId ? { ...section, place: readPlace(to) } : section)),
  };
}

/** A place the map can hold: rounded, on the map, not too small or big, turned the short way round. */
export function readPlace(place: DeckPlace): DeckPlace {
  const held = (value: number, min: number, max: number) => Math.round(Math.min(max, Math.max(min, value)) * 1000) / 1000 + 0;
  return { x: held(place.x, -1000, 1000), y: held(place.y, -1000, 1000), scale: held(place.scale, 0.05, 20), turn: held(halfTurn(place.turn), -180, 180) };
}

/** The deck laid out by its topics (`layout`), or on one path (null): every place given by hand goes. */
export function deckLayOut(deck: DeckDocument, layout: DeckCanvas["layout"] | null): DeckDocument {
  const next: DeckDocument = { ...deck, slides: deck.slides.map(withoutPlace) };
  if (deck.sections) next.sections = deck.sections.map(withoutPlace);
  if (layout) next.canvas = { layout };
  else delete next.canvas;
  return next;
}

function withoutPlace<T extends { place?: DeckPlace }>(one: T): T {
  if (!one.place) return one;
  const rest = { ...one };
  delete rest.place;
  return rest;
}

/** The slides seen on another one at rest: small ones placed on it, when the deck has topics. On an overview, all of them. */
export function deckSlidesOn(deck: DeckOnCanvas, slide: DeckSlide, places = deckPlaces(deck)): DeckSlide[] {
  const others = deck.slides.filter((one) => one.id !== slide.id && !one.overview && !one.hidden);
  if (slide.overview) return others;
  const here = places.get(slide.id);
  if (!deck.canvas || !here) return [];
  return others.filter((one) => isInside(places.get(one.id)!, here, ratioOf(deck)));
}

/** Whether a place is a detail of another: under two thirds of its size, its middle on it. */
function isInside(small: DeckPlace, big: DeckPlace, ratio: number): boolean {
  if (small.scale > big.scale * 0.66) return false;
  const angle = (-big.turn * Math.PI) / 180;
  const [x, y] = [small.x - big.x, (small.y - big.y) * ratio];
  return Math.abs(x * Math.cos(angle) - y * Math.sin(angle)) <= big.scale / 2 && Math.abs(x * Math.sin(angle) + y * Math.cos(angle)) <= (big.scale * ratio) / 2;
}

/** The slides shown that lie over one another on the map without one being a detail of the other (issue #860): places given by hand that clash. */
export function deckMeetings(deck: DeckOnCanvas, places = deckPlaces(deck)): [DeckSlide, DeckSlide][] {
  const size = deck.size ?? { width: 16, height: 9 };
  const shown = deck.slides.filter((slide) => !slide.overview && !slide.hidden);
  return shown.flatMap((a, index) =>
    shown.slice(index + 1).flatMap((b): [DeckSlide, DeckSlide][] => {
      const [one, other] = [places.get(a.id)!, places.get(b.id)!];
      // In the very same place, one takes the other's: something changes there.
      if (one.x === other.x && one.y === other.y && one.scale === other.scale && one.turn === other.turn) return [];
      if (isInside(one, other, ratioOf(deck)) || isInside(other, one, ratioOf(deck))) return [];
      // Turned a little, their corners may cross in the boxes around them and not on the map.
      const [p, q] = [boundsOf({ ...one, turn: 0 }, size), boundsOf({ ...other, turn: 0 }, size)];
      const [across, down] = [Math.min(p.right, q.right) - Math.max(p.left, q.left), Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top)];
      return across > 0 && down > 0 && across * down > 0.08 * Math.min(one.scale, other.scale) ** 2 ? [[a, b]] : [];
    }),
  );
}

/** The most slides a flight draws besides the two it's between: a TV has to keep up. */
const PASSED = 12;

/**
 * The slides a flight passes (issue #858), when the deck has topics: those
 * the view sees on its way, the nearest first. `under`: the ones the view
 * comes to or leaves a detail of, drawn beneath it. A slide lying over
 * either end without being its detail is left out.
 */
export function deckPassed(deck: DeckOnCanvas, from: DeckSlide, to: DeckSlide, places = deckPlaces(deck)): { beside: DeckSlide[]; under: DeckSlide[] } {
  const [a, b] = [places.get(from.id), places.get(to.id)];
  if (!deck.canvas || !a || !b || from.overview || to.overview) return { beside: [], under: [] };
  const ratio = ratioOf(deck);
  const size = deck.size ?? { width: 16, height: 9 };
  const views = Array.from({ length: 9 }, (_, step) => boundsOf(deckFlight(a, b, size, step / 8, to.transition), size));
  const [endA, endB] = [boundsOf(a, size), boundsOf(b, size)];
  const beside: { slide: DeckSlide; away: number }[] = [];
  const under: DeckSlide[] = [];
  for (const slide of deck.slides) {
    if (slide.id === from.id || slide.id === to.id || slide.hidden || slide.overview) continue;
    const place = places.get(slide.id)!;
    if (isInside(a, place, ratio) || isInside(b, place, ratio)) under.push(slide);
    else {
      const box = boundsOf(place, size);
      if (meet(box, endA) || meet(box, endB) || !views.some((view) => meet(box, view))) continue;
      beside.push({ slide, away: Math.min(Math.hypot(place.x - a.x, place.y - a.y), Math.hypot(place.x - b.x, place.y - b.y)) });
    }
  }
  beside.sort((one, other) => one.away - other.away);
  return { beside: beside.slice(0, PASSED).map(({ slide }) => slide), under };
}

type Bounds = ReturnType<typeof boundsOf>;
const meet = (a: Bounds, b: Bounds) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** What's pressed on an overview, the ones on top last: each topic, for its first slide shown, and each slide seen (none on a topic with a cover). */
export function deckOverviewStops(deck: DeckOnCanvas): { topic: DeckTopic | null; slide: DeckSlide }[] {
  const topics = deckTopics(deck);
  const covered = new Set(topics.flatMap((topic) => (topic.section?.cover ? topic.slides : [])));
  return [
    ...topics.flatMap((topic) => topic.slides.filter((slide) => !slide.hidden).slice(0, 1).map((slide) => ({ topic, slide }))),
    ...deck.slides.filter((slide) => !slide.hidden && !slide.overview && !covered.has(slide)).map((slide) => ({ topic: null, slide })),
  ];
}

/** Overviews put in the deck (issue #858): first, last, or between its topics. One already there stays the only one. */
export function deckAddOverviews(deck: DeckDocument, where: "first" | "last" | "between", make: () => DeckSlide): DeckDocument {
  const slides: DeckSlide[] = [];
  const add = (section: string | undefined) => {
    if (!slides.at(-1)?.overview) slides.push({ ...make(), ...(section ? { section } : {}) });
  };
  if (where === "first" && !deck.slides[0]?.overview) add(deck.slides[0]?.section);
  deck.slides.forEach((slide, index) => {
    const before = deck.slides[index - 1];
    // At the end of the topic before: the next one starts with its own first slide.
    if (where === "between" && before && !slide.overview && (before.section ?? null) !== (slide.section ?? null)) add(before.section);
    slides.push(slide);
  });
  if (where === "last") add(deck.slides.at(-1)?.section);
  return { ...deck, slides };
}

/** The box around a slide on the map, turned as it is, in units of slides. */
function boundsOf(place: DeckPlace, size: { width: number; height: number }) {
  const [sin, cos] = [Math.abs(Math.sin((place.turn * Math.PI) / 180)), Math.abs(Math.cos((place.turn * Math.PI) / 180))];
  const ratio = size.width / size.height;
  const [w, h] = [(place.scale * (cos + sin / ratio)) / 2, (place.scale * (cos + sin * ratio)) / 2];
  return { left: place.x - w, right: place.x + w, top: place.y - h, bottom: place.y + h };
}

/** The view that shows all of them, with a little room around: a place, as a slide's. */
export function deckOverview(places: Iterable<DeckPlace>, size: { width: number; height: number }): DeckPlace {
  const all = [...places].map((one) => boundsOf(one, size));
  if (all.length === 0) return { x: 0, y: 0, scale: 1, turn: 0 };
  const [left, right, top, bottom] = [Math.min(...all.map((one) => one.left)), Math.max(...all.map((one) => one.right)), Math.min(...all.map((one) => one.top)), Math.max(...all.map((one) => one.bottom))];
  return { x: (left + right) / 2, y: (top + bottom) / 2, scale: Math.max(right - left, bottom - top) * 1.1, turn: 0 };
}

/** What of a transition says how the view flies. */
export type DeckFlying = Partial<Pick<DeckTransition, "flight" | "curve" | "lean">>;

/** How much the view backs off on a long way, and how far it leans into the turn (degrees). */
export const DECK_FLIGHT_SHAPES: Record<DeckFlightStyle, { curve: number; lean: number }> = {
  direct: { curve: 0.9, lean: 0 },
  glide: { curve: 1.45, lean: 2.5 },
  high: { curve: 2.1, lean: 4 },
  swoop: { curve: 1.7, lean: 14 },
};

/**
 * The view on its way from one place to another, at `t` (0 to 1): it backs
 * off, travels and comes in, so near and far move at a pace that's easy to
 * follow (van Wijk and Nuij, "Smooth and efficient zooming and panning").
 * `how` says how far it backs off and leans (issue #862).
 */
export function deckFlight(from: DeckPlace, to: DeckPlace, size: { width: number; height: number }, t: number, how?: DeckFlying): DeckPlace {
  const own = DECK_FLIGHT_SHAPES[how?.flight ?? "glide"];
  const p = how?.curve ?? own.curve;
  if (t <= 0) return from;
  if (t >= 1) return to;
  // Slow at both ends, and never quite still between them.
  const eased = t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;
  const along = t * 0.35 + eased * 0.65;
  // Across and down in the same unit (a slide's width), as the view's own width is.
  const ratio = size.height / size.width;
  const distance = Math.hypot(to.x - from.x, (to.y - from.y) * ratio);
  const [w0, w1] = [from.scale, to.scale];
  let share = along;
  let scale = w0 * (w1 / w0) ** along;
  if (distance > 1e-3) {
    const b = (w: number, sign: 1 | -1) => (w1 * w1 - w0 * w0 + sign * p ** 4 * distance * distance) / (2 * w * p * p * distance);
    // asinh, the same as the paper's ln(-b + sqrt(b² + 1)) without losing its digits when b is large.
    const [r0, r1] = [-Math.asinh(b(w0, 1)), -Math.asinh(b(w1, -1))];
    const s = along * (r1 - r0) + r0;
    share = (w0 * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0))) / (p * p * distance);
    scale = (w0 * Math.cosh(r0)) / Math.cosh(s);
  }
  // The short way round.
  const turn = ((((to.turn - from.turn) % 360) + 540) % 360) - 180;
  const lean = Math.sin(Math.PI * along) * (how?.lean ?? own.lean * Math.sign(Math.round((to.x - from.x) * 10)));
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, scale, turn: from.turn + turn * along + lean };
}

/** What a view does to a slide at its place, as a CSS transform about the middle of the slide's box, in the deck's canvas units: nothing, seen from its own place. */
export function deckSeenFrom(view: DeckPlace, place: DeckPlace, size: { width: number; height: number }): string {
  const [dx, dy] = [(place.x - view.x) * size.width, (place.y - view.y) * size.height];
  return `rotate(${round(-view.turn)}deg) scale(${round(1 / view.scale)}) translate(${round(dx)}px, ${round(dy)}px) rotate(${round(place.turn)}deg) scale(${round(place.scale)})`;
}

const round = (value: number) => Math.round(value * 1e4) / 1e4 + 0;

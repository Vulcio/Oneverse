import { z } from "zod";
import type { DeckSlide } from "./index.js";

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

/** The path of the slides without a place: rows of four, there and back, with room between them. */
const PATH = { across: 4, step: 1.35 } as const;

/** Where every slide is on the map, by its id: its own place, or its turn on the path. */
export function deckPlaces(slides: Pick<DeckSlide, "id" | "place">[]): Map<string, DeckPlace> {
  return new Map(
    slides.map((slide, index) => {
      if (slide.place) return [slide.id, slide.place];
      const row = Math.floor(index / PATH.across);
      const along = index % PATH.across;
      return [slide.id, { x: (row % 2 ? PATH.across - 1 - along : along) * PATH.step, y: row * PATH.step, scale: 1, turn: 0 }];
    }),
  );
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

/** How much the view backs off on a long way, and how far it leans into the turn (degrees). */
const FLIGHT = { curve: 1.45, lean: 2.5 } as const;

/**
 * The view on its way from one place to another, at `t` (0 to 1): it backs
 * off, travels and comes in, so near and far move at a pace that's easy to
 * follow (van Wijk and Nuij, "Smooth and efficient zooming and panning").
 */
export function deckFlight(from: DeckPlace, to: DeckPlace, size: { width: number; height: number }, t: number): DeckPlace {
  if (t <= 0) return from;
  if (t >= 1) return to;
  // Slow at both ends, and never quite still between them.
  const eased = t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2;
  const along = t * 0.35 + eased * 0.65;
  // Across and down in the same unit (a slide's width), as the view's own width is.
  const ratio = size.height / size.width;
  const distance = Math.hypot(to.x - from.x, (to.y - from.y) * ratio);
  const [w0, w1, p] = [from.scale, to.scale, FLIGHT.curve];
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
  const lean = Math.sin(Math.PI * along) * FLIGHT.lean * Math.sign(Math.round((to.x - from.x) * 10));
  return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, scale, turn: from.turn + turn * along + lean };
}

/** What a view does to a slide at its place, as a CSS transform about the middle of the slide's box, in the deck's canvas units: nothing, seen from its own place. */
export function deckSeenFrom(view: DeckPlace, place: DeckPlace, size: { width: number; height: number }): string {
  const [dx, dy] = [(place.x - view.x) * size.width, (place.y - view.y) * size.height];
  return `rotate(${round(-view.turn)}deg) scale(${round(1 / view.scale)}) translate(${round(dx)}px, ${round(dy)}px) rotate(${round(place.turn)}deg) scale(${round(place.scale)})`;
}

const round = (value: number) => Math.round(value * 1e4) / 1e4 + 0;

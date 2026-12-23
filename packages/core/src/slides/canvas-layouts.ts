import type { DeckPlace } from "./canvas.js";

/**
 * The ways a deck's topics are laid out on its canvas (issues #858, #859),
 * for any number of topics and slides. Each says where the topics go and
 * where a topic's slides go inside it; nothing else of the deck depends on
 * which one is chosen, so it can be swapped at any time.
 *
 * - `board`: side by side in rows.
 * - `journey`: along a winding way, each a little turned.
 * - `center`: the first in the middle, the others around it.
 * - `dive`: the first is one big slide, the others details on it.
 * - `timeline`: along a line, above and below it in turn.
 * - `branches`: the first on top, the others under it, each one's first
 *   slide over the rest of its own.
 */
export const DECK_CANVAS_LAYOUTS = ["board", "journey", "center", "dive", "timeline", "branches"] as const;
export type DeckCanvasLayout = (typeof DECK_CANVAS_LAYOUTS)[number];

/** How much of its share of a topic a slide fills. */
const FILL = 0.88;
/** From one topic to the next on a board, with room for its name above. */
const STEP = { across: 1.3, down: 1.45 } as const;

const at = (x: number, y: number, scale = 1, turn = 0): DeckPlace => ({ x, y, scale, turn });

/** There and back in rows: each next to the one before. Of `count`, a last row that isn't full is in the middle. */
export function inRows(index: number, across: number, count = Infinity): [column: number, row: number] {
  const row = Math.floor(index / across);
  const along = index % across;
  const inRow = Math.min(across, count - row * across);
  return [(across - inRow) / 2 + (row % 2 ? inRow - 1 - along : along), row];
}

const numbered = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index));

/** Where `count` topics go, a slide wide and a slide high at scale 1. */
export function layOutTopics(layout: DeckCanvasLayout, count: number): DeckPlace[] {
  switch (layout) {
    case "journey": {
      const steps = [at(0, 0, 1, -4), at(0, 0.55, 0.85, 5), at(0, -0.1, 0.95, -3), at(0, -0.6, 0.8, 4)];
      return numbered(count, (index) => ({ ...steps[index % steps.length]!, x: index * 1.25 }));
    }
    case "center": {
      const around = numbered(count - 1, (index) => onSquare(index / (count - 1)));
      // As close as they can be without touching, whatever their number.
      const nearest = Math.min(1, ...around.flatMap((one, index) => around.slice(index + 1).map((other) => Math.max(Math.abs(one[0] - other[0]), Math.abs(one[1] - other[1])))));
      const far = Math.max(1.4, 1.2 / nearest);
      return [at(0, 0, 1.4), ...around.map(([x, y]) => at(x * far, y * far))].slice(0, count);
    }
    case "dive": {
      // Along the foot of the big slide, up a row when one is full.
      const across = Math.min(6, count - 1);
      const each = Math.min(0.2, 0.86 / across / 1.12);
      return numbered(count, (index) => {
        if (index === 0) return at(0, 0, 4);
        const [column, row] = inRows(index - 1, across, count - 1);
        return at((column - (across - 1) / 2) * each * 1.12 * 4, (0.44 - each / 2 - row * each * 1.3) * 4, each * 4);
      });
    }
    case "timeline":
      return numbered(count, (index) => at(index * 0.75, index % 2 ? 0.72 : -0.72));
    case "branches": {
      const across = Math.max(1, Math.min(5, count - 1));
      return numbered(count, (index) => {
        if (index === 0) return at(((across - 1) / 2) * STEP.across, 0, 1.2);
        const row = Math.floor((index - 1) / across);
        const inRow = Math.min(across, count - 1 - row * across);
        return at(((index - 1) % across + (across - inRow) / 2) * STEP.across, 1.65 + row * STEP.down);
      });
    }
    default: {
      const across = Math.ceil(Math.sqrt(count));
      return numbered(count, (index) => {
        const [column, row] = inRows(index, across, count);
        return at(column * STEP.across, row * STEP.down);
      });
    }
  }
}

/** Once around a square from the middle of its top, clockwise: 1 is its half side. */
function onSquare(share: number): [x: number, y: number] {
  const way = (share * 8 + 1) % 8;
  const along = (way % 2) - 1;
  if (way < 2) return [along, -1];
  if (way < 4) return [1, along];
  if (way < 6) return [-along, 1];
  return [-1, -along];
}

/** Where a topic's `count` slides go in it, given as if it were in the middle of the map, straight and a slide wide. */
export function layOutSlides(layout: DeckCanvasLayout, count: number, first: boolean): DeckPlace[] {
  if (layout === "dive" && first) {
    // The big slide itself; any others beside it.
    return numbered(count, (index) => (index === 0 ? at(0, 0) : at(0.72, -0.5 + (index - 0.5) * 0.36, 0.33)));
  }
  if (layout === "branches" && count > 1) {
    const each = Math.min(0.3, 0.96 / (count - 1));
    return numbered(count, (index) => (index === 0 ? at(0, -0.2, 0.55) : at((index - 1 - (count - 2) / 2) * each, 0.31, each * FILL)));
  }
  const across = Math.ceil(Math.sqrt(count));
  const down = Math.ceil(count / across);
  return numbered(count, (index) => {
    const [column, row] = inRows(index, across, count);
    return at((column - (across - 1) / 2) / across, (row - (down - 1) / 2) / across, FILL / across);
  });
}

type Point = [x: number, y: number];

/** Where a line from a place's middle towards a point leaves its box, with a little air. */
function edge(from: DeckPlace, to: Point): Point {
  const [x, y] = [to[0] - from.x, to[1] - from.y];
  const share = Math.min(1, (from.scale * 0.53) / Math.max(Math.abs(x), Math.abs(y), 1e-6));
  return [from.x + x * share, from.y + y * share];
}
const between = (a: DeckPlace, b: DeckPlace): Point[] => [edge(a, [b.x, b.y]), edge(b, [a.x, a.y])];

/** The lines a layout draws between its topics on an overview, from edge to edge: each a list of points. */
export function layOutLines(layout: DeckCanvasLayout, places: DeckPlace[]): Point[][] {
  const [first, ...others] = places;
  if (!first || !others.length) return [];
  if (layout === "center") return others.map((one) => between(first, one));
  if (layout === "journey") return others.map((one, index) => between(places[index]!, one));
  if (layout === "branches") {
    return others.map((one) => {
      const half = (first.y + first.scale / 2 + one.y - one.scale / 2) / 2;
      return [edge(first, [first.x, half]), [first.x, half], [one.x, half], edge(one, [one.x, half])];
    });
  }
  if (layout === "timeline") {
    const last = others.at(-1)!;
    return [[[first.x - first.scale / 2, 0], [last.x + last.scale / 2, 0]], ...places.map((one) => [edge(one, [one.x, 0]), [one.x, 0] as Point])];
  }
  return [];
}

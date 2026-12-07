import { generateId, ID_PREFIXES } from "../ids/index.js";
import type { DeckElement } from "./index.js";

/**
 * The slide editor's geometry (issue #648): moving, resizing and turning
 * elements, a line's two ends, snapping to the slide and to one another,
 * stacking order and copies. Canvas units throughout.
 */

export interface DeckBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Which way a resize handle pulls: -1 the left or top edge, 1 the right or bottom, 0 neither. */
export interface DeckHandle {
  x: -1 | 0 | 1;
  y: -1 | 0 | 1;
}

const SMALLEST = 1;
const round = (value: number) => Math.round(value * 100) / 100;

/**
 * A box resized by a handle dragged `dx`, `dy` on the slide: the drag read
 * along the box's own turned sides, the opposite side or corner kept where it
 * is. With `keepRatio` (Shift, or a corner of a picture) its shape is kept.
 */
export function resizeDeckBox(box: DeckBox & { rotate?: number }, handle: DeckHandle, dx: number, dy: number, keepRatio = false): DeckBox {
  const turn = ((box.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  // The drag along the box's own sides.
  const along = dx * cos + dy * sin;
  const down = -dx * sin + dy * cos;
  let w = Math.max(SMALLEST, box.w + handle.x * along);
  let h = Math.max(SMALLEST, box.h + handle.y * down);
  if (keepRatio && box.w > 0 && box.h > 0) {
    const ratio = box.w / box.h;
    if (handle.x && handle.y) {
      // A corner: whichever side moved more leads.
      if (Math.abs(w - box.w) / box.w >= Math.abs(h - box.h) / box.h) h = w / ratio;
      else w = h * ratio;
    } else if (handle.x) h = w / ratio;
    else w = h * ratio;
  }
  // The middle moves half what the pulled side did (along the box's sides), turned back onto the slide.
  const shiftX = (handle.x * (w - box.w)) / 2;
  const shiftY = (handle.y * (h - box.h)) / 2;
  const cx = box.x + box.w / 2 + shiftX * cos - shiftY * sin;
  const cy = box.y + box.h / 2 + shiftX * sin + shiftY * cos;
  return { x: round(cx - w / 2), y: round(cy - h / 2), w: round(w), h: round(h) };
}

/** The turn (degrees, -180 to 180) that points a box's top at a point; with `step`, the nearest multiple of it. */
export function deckTurnTowards(box: DeckBox, px: number, py: number, step?: number): number {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  let angle = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
  if (step) angle = Math.round(angle / step) * step;
  angle = ((((angle + 180) % 360) + 360) % 360) - 180;
  return round(angle) || 0;
}

/** The box a turned element covers on the slide. */
export function deckBounds(element: DeckBox & { rotate?: number }): DeckBox {
  if (!element.rotate) return { x: element.x, y: element.y, w: element.w, h: element.h };
  const turn = (element.rotate * Math.PI) / 180;
  const cos = Math.abs(Math.cos(turn));
  const sin = Math.abs(Math.sin(turn));
  const w = element.w * cos + element.h * sin;
  const h = element.w * sin + element.h * cos;
  return { x: element.x + element.w / 2 - w / 2, y: element.y + element.h / 2 - h / 2, w, h };
}

/** A line's two ends: it starts at its box's top left and ends at the bottom right, unless mirrored. */
export function deckLineEnds(line: DeckBox & { flip?: "h" | "v" | "hv" }): { start: [number, number]; end: [number, number] } {
  const h = line.flip?.includes("h") ?? false;
  const v = line.flip?.includes("v") ?? false;
  return {
    start: [h ? line.x + line.w : line.x, v ? line.y + line.h : line.y],
    end: [h ? line.x : line.x + line.w, v ? line.y : line.y + line.h],
  };
}

/** A line's box and mirroring from its two ends. */
export function deckLineFromEnds(start: [number, number], end: [number, number]): DeckBox & { flip?: "h" | "v" | "hv" } {
  const h = end[0] < start[0];
  const v = end[1] < start[1];
  const flip = h && v ? "hv" : h ? "h" : v ? "v" : undefined;
  return { x: round(Math.min(start[0], end[0])), y: round(Math.min(start[1], end[1])), w: round(Math.abs(end[0] - start[0])), h: round(Math.abs(end[1] - start[1])), ...(flip ? { flip } : {}) };
}

/** An end moved from `from` to `to` held to the nearest 45° (Shift while dragging a line's end). */
export function deckLineAngle(from: [number, number], to: [number, number]): [number, number] {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return [round(from[0] + Math.cos(angle) * length), round(from[1] + Math.sin(angle) * length)];
}

/** Where things snap to on a slide: its edges and middle, and the other elements' edges and middles. */
export interface DeckSnapTargets {
  x: number[];
  y: number[];
}

export function deckSnapTargets(elements: DeckElement[], size: { width: number; height: number }, leave: ReadonlySet<string>): DeckSnapTargets {
  const x = [0, size.width / 2, size.width];
  const y = [0, size.height / 2, size.height];
  for (const element of elements) {
    if (leave.has(element.id)) continue;
    const box = deckBounds(element);
    x.push(box.x, box.x + box.w / 2, box.x + box.w);
    y.push(box.y, box.y + box.h / 2, box.y + box.h);
  }
  return { x, y };
}

/**
 * The shift that brings the nearest of `edges` onto a target within
 * `threshold`, and the target it lands on (a guide is drawn there); null when
 * none is near enough.
 */
export function deckSnap(edges: number[], targets: number[], threshold: number): { shift: number; at: number } | null {
  let best: { shift: number; at: number } | null = null;
  for (const edge of edges) {
    for (const target of targets) {
      const shift = target - edge;
      if (Math.abs(shift) <= threshold && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, at: target };
    }
  }
  return best;
}

/** A box moved by `dx`, `dy`, then snapped by its edges and middle; the guides it lines up on. */
export function deckSnapMove(box: DeckBox, dx: number, dy: number, targets: DeckSnapTargets, threshold: number): { dx: number; dy: number; guides: { x: number[]; y: number[] } } {
  const left = box.x + dx;
  const top = box.y + dy;
  const sx = deckSnap([left, left + box.w / 2, left + box.w], targets.x, threshold);
  const sy = deckSnap([top, top + box.h / 2, top + box.h], targets.y, threshold);
  const nx = left + (sx?.shift ?? 0);
  const ny = top + (sy?.shift ?? 0);
  // Every target the moved box now lines up on, not only the nearest.
  const on = (edges: number[], list: number[]) => [...new Set(list.filter((target) => edges.some((edge) => Math.abs(edge - target) < 0.5)))];
  return {
    dx: round(nx - box.x),
    dy: round(ny - box.y),
    guides: { x: sx ? on([nx, nx + box.w / 2, nx + box.w], targets.x) : [], y: sy ? on([ny, ny + box.h / 2, ny + box.h], targets.y) : [] },
  };
}

/** Elements brought forward or sent back: one step, or all the way. Their order among themselves is kept. */
export function deckArrange(elements: DeckElement[], ids: ReadonlySet<string>, to: "front" | "back" | "forward" | "backward"): DeckElement[] {
  const chosen = elements.filter((element) => ids.has(element.id));
  const rest = elements.filter((element) => !ids.has(element.id));
  if (!chosen.length) return elements;
  if (to === "front") return [...rest, ...chosen];
  if (to === "back") return [...chosen, ...rest];
  const list = [...elements];
  if (to === "forward") {
    for (let index = list.length - 2; index >= 0; index--) {
      if (ids.has(list[index]!.id) && !ids.has(list[index + 1]!.id)) [list[index], list[index + 1]] = [list[index + 1]!, list[index]!];
    }
  } else {
    for (let index = 1; index < list.length; index++) {
      if (ids.has(list[index]!.id) && !ids.has(list[index - 1]!.id)) [list[index], list[index - 1]] = [list[index - 1]!, list[index]!];
    }
  }
  return list;
}

/** Copies of elements with new ids, moved by `offset` (a pasted copy lands beside what it copies). */
export function deckCopies(elements: DeckElement[], offset = 0): DeckElement[] {
  return elements.map((element) => ({ ...structuredClone(element), id: generateId(ID_PREFIXES.slideElement), x: element.x + offset, y: element.y + offset }));
}

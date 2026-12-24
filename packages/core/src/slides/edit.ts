import { generateId, ID_PREFIXES } from "../ids/index.js";
import { deckPartOver, type DeckElement } from "./index.js";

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
  // Copies of a group make a group of their own.
  const groups = new Map<string, string>();
  const groupOf = (group: string) => groups.get(group) ?? groups.set(group, generateId(ID_PREFIXES.slideGroup)).get(group)!;
  const ids = new Map(elements.map((element) => [element.id, generateId(ID_PREFIXES.slideElement)]));
  return elements.map((element) => ({ ...deckPartOver(structuredClone(element), ids), id: ids.get(element.id)!, x: element.x + offset, y: element.y + offset, ...(element.group ? { group: groupOf(element.group) } : {}) }));
}

/** What's moved as one: an element alone, or its whole group. */
const unitOf = (element: DeckElement) => element.group ?? element.id;

/** The elements `ids` stand for with their groups: choosing one of a group chooses all of it. */
export function deckWithGroups(elements: DeckElement[], ids: Iterable<string>): string[] {
  const wanted = new Set(ids);
  const units = new Set(elements.filter((element) => wanted.has(element.id)).map(unitOf));
  return elements.filter((element) => units.has(unitOf(element))).map((element) => element.id);
}

/**
 * The chosen elements made one group (any groups they were in are merged into
 * it), gathered in the stack just below the frontmost of them so they stay
 * together when it's brought forward or sent back.
 */
export function deckGroup(elements: DeckElement[], ids: ReadonlySet<string>): DeckElement[] {
  const chosen = elements.filter((element) => ids.has(element.id));
  if (chosen.length < 2) return elements;
  const group = generateId(ID_PREFIXES.slideGroup);
  let last = elements.length - 1;
  while (last >= 0 && !ids.has(elements[last]!.id)) last--;
  const before = elements.slice(0, last + 1).filter((element) => !ids.has(element.id));
  const after = elements.slice(last + 1);
  return [...before, ...chosen.map((element) => ({ ...element, group })), ...after];
}

/** The groups the chosen elements are in undone: each element is on its own again. */
export function deckUngroup(elements: DeckElement[], ids: ReadonlySet<string>): DeckElement[] {
  const groups = new Set(elements.filter((element) => ids.has(element.id) && element.group).map((element) => element.group));
  return elements.map((element) => {
    if (!element.group || !groups.has(element.group)) return element;
    const alone = { ...element };
    delete alone.group;
    return alone;
  });
}

/** The chosen elements as what moves as one (an element, or a group), each with the box round it. */
function units(elements: DeckElement[], ids: ReadonlySet<string>) {
  const found = new Map<string, DeckElement[]>();
  for (const element of elements) {
    if (!ids.has(element.id)) continue;
    const key = unitOf(element);
    found.set(key, [...(found.get(key) ?? []), element]);
  }
  return [...found.values()].map((members) => ({ ids: new Set(members.map((member) => member.id)), box: deckUnion(members.map(deckBounds)) }));
}

/** The box round several boxes. */
export function deckUnion(boxes: DeckBox[]): DeckBox {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** Each moved by its own shift; a group's members by their group's. */
function shifted(elements: DeckElement[], shifts: Map<string, [number, number]>): DeckElement[] {
  return elements.map((element) => {
    const shift = shifts.get(element.id);
    return shift && (shift[0] || shift[1]) ? { ...element, x: round(element.x + shift[0]), y: round(element.y + shift[1]) } : element;
  });
}

export type DeckAlign = "left" | "center" | "right" | "top" | "middle" | "bottom";

/**
 * The chosen elements lined up on one side or the middle of the box round
 * them all; one element (or one group) alone is lined up on the slide. Each
 * is placed by the box it covers as drawn (turned), a group as one.
 */
export function deckAlign(elements: DeckElement[], ids: ReadonlySet<string>, to: DeckAlign, size: { width: number; height: number }): DeckElement[] {
  const list = units(elements, ids);
  if (!list.length) return elements;
  const area = list.length === 1 ? { x: 0, y: 0, w: size.width, h: size.height } : deckUnion(list.map((unit) => unit.box));
  const shifts = new Map<string, [number, number]>();
  for (const { ids: members, box } of list) {
    const dx = to === "left" ? area.x - box.x : to === "center" ? area.x + area.w / 2 - (box.x + box.w / 2) : to === "right" ? area.x + area.w - (box.x + box.w) : 0;
    const dy = to === "top" ? area.y - box.y : to === "middle" ? area.y + area.h / 2 - (box.y + box.h / 2) : to === "bottom" ? area.y + area.h - (box.y + box.h) : 0;
    for (const id of members) shifts.set(id, [dx, dy]);
  }
  return shifted(elements, shifts);
}

/**
 * Three or more chosen elements (or groups) spread evenly across (`x`) or
 * down (`y`): the first and last stay, the ones between are moved so the
 * gaps between them are the same.
 */
export function deckDistribute(elements: DeckElement[], ids: ReadonlySet<string>, axis: "x" | "y"): DeckElement[] {
  const list = units(elements, ids);
  if (list.length < 3) return elements;
  const start = (box: DeckBox) => (axis === "x" ? box.x : box.y);
  const length = (box: DeckBox) => (axis === "x" ? box.w : box.h);
  list.sort((a, b) => start(a.box) - start(b.box) || start(a.box) + length(a.box) - start(b.box) - length(b.box));
  const first = list[0]!.box;
  const last = list[list.length - 1]!.box;
  const span = start(last) + length(last) - start(first);
  const gap = (span - list.reduce((sum, unit) => sum + length(unit.box), 0)) / (list.length - 1);
  const shifts = new Map<string, [number, number]>();
  let at = start(first);
  for (const { ids: members, box } of list) {
    const move = at - start(box);
    for (const id of members) shifts.set(id, axis === "x" ? [move, 0] : [0, move]);
    at += length(box) + gap;
  }
  return shifted(elements, shifts);
}

type DeckPicture = Extract<DeckElement, { kind: "picture" }>;

/**
 * A picture made ready to crop by hand: shown whole and stretched to its
 * part (`fit: "fill"` with a crop), looking as it did. What `cover` cut off
 * becomes its crop; with `contain` the box shrinks to the picture.
 * `natural` is the picture's own width and height.
 */
export function deckPictureForCrop(picture: DeckPicture, natural: { width: number; height: number }): DeckPicture {
  if (picture.fit === "fill" || !natural.width || !natural.height || !picture.w || !picture.h) return picture.fit === "fill" ? picture : { ...picture, fit: "fill" };
  const { l = 0, t = 0, r = 0, b = 0 } = picture.crop ?? {};
  // The box the whole picture is fitted into, and how the picture sits in it.
  const fullW = picture.w / (1 - l - r);
  const fullH = picture.h / (1 - t - b);
  const ratio = natural.width / natural.height;
  const boxRatio = fullW / fullH;
  if (picture.fit === "cover") {
    // Wider than its box: its sides are cut off; taller: its top and bottom.
    const shownW = ratio > boxRatio ? fullH * ratio : fullW;
    const shownH = ratio > boxRatio ? fullH : fullW / ratio;
    const cutX = (shownW - fullW) / 2;
    const cutY = (shownH - fullH) / 2;
    const crop = { l: shareOf(cutX + l * fullW, shownW), t: shareOf(cutY + t * fullH, shownH), r: shareOf(cutX + r * fullW, shownW), b: shareOf(cutY + b * fullH, shownH) };
    return { ...picture, fit: "fill", crop };
  }
  // Contain: the picture inside its box, the rest empty; the box becomes the picture.
  const shownW = ratio > boxRatio ? fullW : fullH * ratio;
  const shownH = ratio > boxRatio ? fullW / ratio : fullH;
  const fullX = picture.x - l * fullW;
  const fullY = picture.y - t * fullH;
  const rest = { ...picture };
  delete rest.crop;
  return { ...rest, fit: "fill", x: round(fullX + (fullW - shownW) / 2), y: round(fullY + (fullH - shownH) / 2), w: round(shownW), h: round(shownH) };
}

/**
 * Where a whole picture sits in the box that shows it, in the box's units:
 * fitted (`cover` past its sides, `contain` within them, `fill` stretched)
 * and cropped, as a screen's styles place it. A filter (issue #327) draws
 * it there before changing it.
 */
export function deckPictureRect(box: { w: number; h: number }, natural: { width: number; height: number }, fit: DeckPicture["fit"], crop?: DeckPicture["crop"]): { x: number; y: number; w: number; h: number } {
  const { l = 0, t = 0, r = 0, b = 0 } = crop ?? {};
  const w = box.w / (1 - l - r);
  const h = box.h / (1 - t - b);
  const whole = { x: 0 - l * w, y: 0 - t * h, w, h };
  if (fit === "fill" || !natural.width || !natural.height) return whole;
  const scale = (fit === "cover" ? Math.max : Math.min)(w / natural.width, h / natural.height);
  const shown = { w: natural.width * scale, h: natural.height * scale };
  return { x: whole.x + (w - shown.w) / 2, y: whole.y + (h - shown.h) / 2, ...shown };
}

const shareOf = (part: number, whole: number) => Math.round((part / whole) * 10000) / 10000;

/** A drag on the slide read along a box's own turned sides. */
function along(rotate: number | undefined, dx: number, dy: number): [number, number] {
  const angle = ((rotate ?? 0) * Math.PI) / 180;
  return [dx * Math.cos(angle) + dy * Math.sin(angle), -dx * Math.sin(angle) + dy * Math.cos(angle)];
}

/**
 * A picture's crop changed by a handle dragged `dx`, `dy`: the side pulled
 * shows more or less of the picture, which stays where it is; a side can't
 * go past the picture's edge.
 */
export function deckCropResize(picture: DeckPicture, handle: DeckHandle, dx: number, dy: number): DeckPicture {
  const crop = { l: 0, t: 0, r: 0, b: 0, ...picture.crop };
  const fullW = picture.w / (1 - crop.l - crop.r);
  const fullH = picture.h / (1 - crop.t - crop.b);
  const [ux, uy] = along(picture.rotate, dx, dy);
  const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  let { w, h } = picture;
  let left = 0;
  let top = 0;
  if (handle.x === -1) {
    const move = clamp(ux, -crop.l * fullW, w - SMALLEST);
    left = move;
    w -= move;
    crop.l += move / fullW;
  } else if (handle.x === 1) {
    const move = clamp(ux, -(w - SMALLEST), crop.r * fullW);
    w += move;
    crop.r -= move / fullW;
  }
  if (handle.y === -1) {
    const move = clamp(uy, -crop.t * fullH, h - SMALLEST);
    top = move;
    h -= move;
    crop.t += move / fullH;
  } else if (handle.y === 1) {
    const move = clamp(uy, -(h - SMALLEST), crop.b * fullH);
    h += move;
    crop.b -= move / fullH;
  }
  // The new box's middle, from the old one's, turned with it.
  const angle = ((picture.rotate ?? 0) * Math.PI) / 180;
  const ox = left + w / 2 - picture.w / 2;
  const oy = top + h / 2 - picture.h / 2;
  const cx = picture.x + picture.w / 2 + ox * Math.cos(angle) - oy * Math.sin(angle);
  const cy = picture.y + picture.h / 2 + ox * Math.sin(angle) + oy * Math.cos(angle);
  return { ...picture, x: round(cx - w / 2), y: round(cy - h / 2), w: round(w), h: round(h), crop: cleanCrop(crop) };
}

/** A cropped picture moved inside its box by a drag of `dx`, `dy`: the box stays, a different part shows. */
export function deckCropMove(picture: DeckPicture, dx: number, dy: number): DeckPicture {
  const crop = { l: 0, t: 0, r: 0, b: 0, ...picture.crop };
  const fullW = picture.w / (1 - crop.l - crop.r);
  const fullH = picture.h / (1 - crop.t - crop.b);
  const [ux, uy] = along(picture.rotate, dx, dy);
  // Dragged right, the picture moves right: less is cut on the left.
  const sx = Math.min(crop.r, Math.max(-crop.l, -ux / fullW));
  const sy = Math.min(crop.b, Math.max(-crop.t, -uy / fullH));
  return { ...picture, crop: cleanCrop({ l: crop.l + sx, r: crop.r - sx, t: crop.t + sy, b: crop.b - sy }) };
}

function cleanCrop(crop: { l: number; t: number; r: number; b: number }) {
  const share = (value: number) => Math.min(0.99, Math.max(0, Math.round(value * 10000) / 10000));
  return { l: share(crop.l), t: share(crop.t), r: share(crop.r), b: share(crop.b) };
}

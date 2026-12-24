import { z } from "zod";

/**
 * How one use of a photo, a video or a sound shows its file, which is never
 * changed: kept where it's used (a set's item, issue #909), in shares of the
 * whole picture and in seconds. Anything else that keeps such choices for a
 * file says them the same way, so they can be copied into its uses.
 */

const cut = z.number().min(0).max(0.98);

/** What's cut off each side, as shares of the picture's width and height. */
export const MediaCropSchema = z.strictObject({ l: cut, t: cut, r: cut, b: cut }).refine((crop) => crop.l + crop.r < 0.99 && crop.t + crop.b < 0.99, "a crop leaves some of the picture");
export type MediaCrop = z.output<typeof MediaCropSchema>;

/** Its point of interest, from the whole picture's top left: what stays in view when its edges are cut, and what a slow zoom goes to. */
export const MediaFocusSchema = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type MediaFocus = z.output<typeof MediaFocusSchema>;

/** Where a video or a sound starts (its in point) and stops (its out point), in seconds from its beginning. */
export const mediaPosition = z.number().min(0).max(86_400);
export const mediaPart = { start: mediaPosition.optional().describe("Where it starts, in seconds from its beginning"), end: mediaPosition.min(0.1).optional().describe("Where it stops") };

export const MediaPhotoUseSchema = z.strictObject({ crop: MediaCropSchema.optional(), focus: MediaFocusSchema.optional() });
export type MediaPhotoUse = z.output<typeof MediaPhotoUseSchema>;

interface Size {
  width: number;
  height: number;
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places + 0;
const held = (value: number, min: number, max: number) => Math.min(Math.max(min, max), Math.max(min, value));
const WHOLE: MediaCrop = { l: 0, t: 0, r: 0, b: 0 };
const tidy = (crop: MediaCrop): MediaCrop => ({ l: round(crop.l, 4), t: round(crop.t, 4), r: round(crop.r, 4), b: round(crop.b, 4) });
const isWhole = (crop: MediaCrop) => crop.l + crop.t + crop.r + crop.b < 0.0005;

/** Its point of interest as a share of what its crop leaves: the middle when none is set, the nearest edge when it was cut off. */
export function focusInCrop({ crop = WHOLE, focus }: MediaPhotoUse): MediaFocus {
  if (!focus) return { x: 0.5, y: 0.5 };
  return { x: round(held((focus.x - crop.l) / (1 - crop.l - crop.r), 0, 1), 4), y: round(held((focus.y - crop.t) / (1 - crop.t - crop.b), 0, 1), 4) };
}

/**
 * Where a photo goes in `frame`, and the part of it shown there: whole (what
 * its crop leaves, as big as fits), or filling the frame, its point of
 * interest as near the middle as its edges let it. `size`: its own, as it's
 * seen (a phone's photos are often turned).
 */
export function placePhoto(size: Size, use: MediaPhotoUse, fit: "contain" | "cover", frame: Box): Box & { crop?: MediaCrop } {
  const crop = use.crop ?? WHOLE;
  const [w, h] = [size.width * (1 - crop.l - crop.r), size.height * (1 - crop.t - crop.b)];
  if (fit === "contain") {
    const scale = Math.min(frame.w / w, frame.h / h);
    const [across, down] = [round(w * scale, 2), round(h * scale, 2)];
    return { x: round(frame.x + (frame.w - across) / 2, 2), y: round(frame.y + (frame.h - down) / 2, 2), w: across, h: down, ...(!isWhole(crop) && { crop: tidy(crop) }) };
  }
  const cropped = cropToShape(size, frame.w / frame.h, use);
  return { ...frame, ...(cropped && { crop: cropped }) };
}

/** The largest part of a photo `ratio` wide for its height, inside its crop, around its point of interest; undefined when that's all of it. */
export function cropToShape(size: Size, ratio: number, use: MediaPhotoUse): MediaCrop | undefined {
  const crop = use.crop ?? WHOLE;
  const [across, down] = [1 - crop.l - crop.r, 1 - crop.t - crop.b];
  // `ratio` in shares of the picture, which needn't be square.
  const shape = (ratio * size.height) / size.width;
  const w = Math.min(across, down * shape);
  const h = Math.min(down, w / shape);
  const focus = use.focus ?? { x: crop.l + across / 2, y: crop.t + down / 2 };
  const l = held(focus.x - w / 2, crop.l, 1 - crop.r - w);
  const t = held(focus.y - h / 2, crop.t, 1 - crop.b - h);
  const made = { l, t, r: Math.max(0, 1 - l - w), b: Math.max(0, 1 - t - h) };
  return isWhole(made) ? undefined : tidy(made);
}

/** The least of a photo a crop leaves, across and down. */
const SMALLEST = 0.05;

/** A crop's side or corner being dragged: "n", "se"... */
export type CropHandle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

/** A crop with a handle dragged by shares of the picture; kept `ratio` wide for its height (of the picture's pixels) when one is chosen, the opposite side or corner staying. */
export function resizeCrop(size: Size, crop: MediaCrop, handle: CropHandle, dx: number, dy: number, ratio?: number | null): MediaCrop {
  const next = { ...crop };
  if (handle.includes("w")) next.l = held(crop.l + dx, 0, 1 - crop.r - SMALLEST);
  if (handle.includes("e")) next.r = held(crop.r - dx, 0, 1 - crop.l - SMALLEST);
  if (handle.includes("n")) next.t = held(crop.t + dy, 0, 1 - crop.b - SMALLEST);
  if (handle.includes("s")) next.b = held(crop.b - dy, 0, 1 - crop.t - SMALLEST);
  if (!ratio) return tidy(next);
  const shape = (ratio * size.height) / size.width;
  const [left, top] = [handle.includes("w"), handle.includes("n")];
  // From the side that stays; a side's own handle grows it the same both ways.
  const [cx, cy] = [(crop.l + 1 - crop.r) / 2, (crop.t + 1 - crop.b) / 2];
  const [sideways, upright] = [handle === "e" || handle === "w", handle === "n" || handle === "s"];
  const roomX = upright ? 2 * Math.min(cx, 1 - cx) : left ? 1 - crop.r : 1 - crop.l;
  const roomY = sideways ? 2 * Math.min(cy, 1 - cy) : top ? 1 - crop.b : 1 - crop.t;
  const asked = upright ? (1 - next.t - next.b) * shape : sideways ? 1 - next.l - next.r : Math.max(1 - next.l - next.r, (1 - next.t - next.b) * shape);
  const w = Math.min(Math.max(asked, SMALLEST, SMALLEST * shape), roomX, roomY * shape);
  const h = w / shape;
  const l = upright ? cx - w / 2 : left ? 1 - crop.r - w : crop.l;
  const t = sideways ? cy - h / 2 : top ? 1 - crop.b - h : crop.t;
  return tidy({ l: held(l, 0, 1), t: held(t, 0, 1), r: held(1 - l - w, 0, 1), b: held(1 - t - h, 0, 1) });
}

/** A crop moved over the picture, the same size. */
export function moveCrop(crop: MediaCrop, dx: number, dy: number): MediaCrop {
  const x = held(dx, -crop.l, crop.r);
  const y = held(dy, -crop.t, crop.b);
  return tidy({ l: crop.l + x, r: crop.r - x, t: crop.t + y, b: crop.b - y });
}

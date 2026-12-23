import { z } from "zod";

/**
 * Pointing at a presentation's slide while it's shown (issue #890): a laser
 * pointer, a highlighter, and where whoever presents pressed. Passed on to the
 * set's screens as it happens and never kept: not in the session, nor in its
 * record. Places are fractions of the slide, across and down.
 */

/** How often a pointer's places are sent (ms), and the most of them at once. */
export const POINT_EVERY_MS = 80;
export const POINTS_MAX = 64;

const place = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
export type PointPlace = z.infer<typeof place>;

export const SyncPointSchema = z.discriminatedUnion("kind", [
  /** Where the laser went since the last one; none: it's gone. */
  z.strictObject({ kind: z.literal("laser"), places: z.array(place).max(POINTS_MAX) }),
  /** More of a highlighter's line, by the line's own id. */
  z.strictObject({ kind: z.literal("line"), line: z.string().min(1).max(40), places: z.array(place).min(1).max(POINTS_MAX) }),
  /** The highlighter's lines wiped. */
  z.strictObject({ kind: z.literal("wipe") }),
  /** Something pressed there: a circle shows it. */
  z.strictObject({ kind: z.literal("press"), place }),
]);
export type SyncPoint = z.infer<typeof SyncPointSchema>;

/** A point and the slide it's on, as a device sends it and a screen hears it. */
export const SyncPointedSchema = z.object({ slide: z.string().min(1).max(64), point: SyncPointSchema });
export type SyncPointed = z.infer<typeof SyncPointedSchema>;

import { z } from "zod";
import type { ScreenSlide } from "../screens/index.js";
import type { SyncPresenting } from "./index.js";

/**
 * The video or the sound of a presentation's slide, run from the operator's
 * view (issue #995): where it is at a server time, playing or not. As for
 * the metronome (ADR 0009) only the timeline is shared: each screen follows
 * it on its own player, one that comes on late too, and says where it is.
 */

/** The speeds offered, all of which YouTube's player has. */
export const MEDIA_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** How often a screen says where its video is (ms), paused too: whoever opens the operator's view hears it. And how long one that says nothing more is still believed. */
export const MEDIA_PLAYED_EVERY_MS = 2_000;
const PLAYED_KEPT_MS = 7_000;

const id = z.string().min(1).max(64);
const seconds = z.number().min(0).max(864_000);
const speed = z.number().min(0.25).max(2);
const language = z.string().min(1).max(40);

export const MediaPlaybackSchema = z.object({
  /** The presentation's slide it's on, and its first and last places among the item's slides: kept while one of them shows, like what's pressed. */
  slide: id,
  from: z.int().min(0).max(9_999),
  to: z.int().min(0).max(9_999),
  /** The slide's element it's about (`ScreenSlide.deck.plays`). */
  element: id,
  playing: z.boolean(),
  /** Seconds from the file's beginning, at `at` (server time, ms). */
  position: seconds,
  at: z.number(),
  speed,
  /** Its sound, off or on whatever the slide says; left out: as the slide says. */
  muted: z.boolean().optional(),
  /** Its subtitles; left out: off. YouTube's by their language, as a screen gives them; a file's by their own file (issue #996). */
  captions: language.optional(),
  /** What a video file is heard in, by its sound's file, or `VIDEO_OWN_AUDIO`; left out: its original (issue #996). */
  audio: language.optional(),
});
export type MediaPlayback = z.output<typeof MediaPlaybackSchema>;

/** Where a screen's video is, as it says. */
export const MediaPlayedSchema = z.object({
  slide: id,
  element: id,
  playing: z.boolean(),
  position: seconds,
  /** The file's whole length; null until it's known. */
  duration: seconds.nullable(),
  speed,
  /** What was asked of it last, as it's done here (`MediaPlayback.at`); left out: nothing was. */
  follows: z.number().optional(),
  /** It has a sound this screen can't play: nobody has clicked its page yet. */
  silent: z.literal(true).optional(),
  /** The languages YouTube has subtitles in for it, once its player says. */
  captions: z.array(z.object({ language, name: z.string().max(100) })).max(200).optional(),
});
export type MediaPlayed = z.infer<typeof MediaPlayedSchema>;
/** The same as whoever presents hears it: from which screen, and when (server time, ms). */
export type ScreenPlayed = MediaPlayed & { screen: string; at: number };

/** The part of a file a slide plays. */
interface Part {
  start?: number;
  end?: number;
  loop?: boolean;
  /** The file's whole length, once known. */
  duration?: number | null;
}

/** Where a video is at `now` (server time, ms), within its part: round and round when it loops, else no further than its end. */
export function mediaPositionAt({ playing, position, at, speed }: Pick<MediaPlayback, "playing" | "position" | "at" | "speed">, { start = 0, end, loop, duration }: Part, now: number): number {
  const there = playing ? position + (Math.max(0, now - at) / 1000) * speed : position;
  const stops = Math.min(end ?? Infinity, duration || Infinity);
  if (there < stops) return there;
  return playing && loop && stops > start ? start + ((there - start) % (stops - start)) : stops;
}

/** What was asked of the slide shown's video, if anything was. */
export function playbackOn(presenting: Pick<SyncPresenting, "playback"> | null | undefined, slide: Pick<ScreenSlide, "deck"> | null | undefined): MediaPlayback | null {
  const playback = presenting?.playback;
  return playback && slide?.deck?.plays?.id === playback.element && slide.deck.slideId === playback.slide ? playback : null;
}

/** The screen whoever presents follows: the same one while it goes on saying where it is, else the one that last did. */
export function followPlayed(before: ScreenPlayed | null | undefined, next: ScreenPlayed): ScreenPlayed {
  const other = before && before.screen !== next.screen && before.slide === next.slide && before.element === next.element;
  return other && next.at - before.at < PLAYED_KEPT_MS ? before : next;
}

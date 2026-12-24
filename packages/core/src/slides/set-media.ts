import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { DECK_DEFAULT_SIZE, emptyDeckDocument, newDeckSlide, type DeckDocument, type DeckElement, type DeckSlide } from "./index.js";

/**
 * Photos or a video put in a set without making a presentation (issue #906).
 * The set's item has a deck of its own (`Deck.setMedia`), not listed in
 * Oneverse Slides: a slide a photo, or one slide the video fills. So
 * everything that shows slides - screens, Live, offline copies, archives -
 * shows it with nothing new. What's chosen for it is kept here, and its
 * slides are made from it.
 */

/** The most photos in one item. */
export const SET_PHOTOS_MAX = 100;

const fit = z.enum(["contain", "cover"]).default("contain").describe("contain: whole, black around it; cover: fills the screen, its edges cut");
const position = z.number().int().min(0).max(86_400);

export const SetPhotosSchema = z.strictObject({
  kind: z.literal("photos"),
  seconds: z.number().int().min(1).max(3600).nullable().default(null).describe("How long each photo stays; null: until someone moves on"),
  loop: z.boolean().default(false).describe("After the last photo, back to the first, until someone moves on"),
  fit,
});
export const SetVideoSchema = z.strictObject({
  kind: z.literal("video"),
  youtube: z.string().regex(/^[\w-]{6,20}$/, "youtube must be a YouTube video's ID").optional().describe("A YouTube video's ID, played in YouTube's own player; left out for a file"),
  fit,
  loop: z.boolean().default(false),
  muted: z.boolean().default(false),
  start: position.optional().describe("Where it starts, in seconds from its beginning"),
  end: position.min(1).optional().describe("Where it stops"),
  duration: z.number().min(0).max(86_400).optional().describe("A file's own length in seconds, as the browser adding it read it: what says when it's finished"),
});
const endsAfterStart = (media: { start?: number; end?: number }) => media.end === undefined || media.end > (media.start ?? 0);
const ENDS = { message: "end must be after start", path: ["end"] };

/** What an item's photos or video are shown like. */
export const SetMediaSchema = z.discriminatedUnion("kind", [SetPhotosSchema, SetVideoSchema]).refine((media) => media.kind !== "video" || endsAfterStart(media), ENDS);
export type SetMedia = z.output<typeof SetMediaSchema>;
export type SetMediaInput = z.input<typeof SetMediaSchema>;
export type SetPhotos = Extract<SetMedia, { kind: "photos" }>;
export type SetVideo = Extract<SetMedia, { kind: "video" }>;

/** A deck's `setMedia` as it's read: null for a presentation, or one that can't be read. */
export function readSetMedia(value: unknown): SetMedia | null {
  return SetMediaSchema.safeParse(value).data ?? null;
}

/** An added photo or video file, as a slide says it. */
export interface SetMediaFile {
  id: string;
  filename: string;
}

/** How long a video plays before it's finished, in seconds; null when it isn't known (YouTube's without an end), or it never is (over and over). */
export function setVideoSeconds(media: SetVideo): number | null {
  if (media.loop) return null;
  const end = Math.min(media.end ?? Infinity, media.duration || Infinity);
  // YouTube's takes a moment to start, and may show an ad first: its time can't be told from here.
  if (media.youtube || !Number.isFinite(end)) return null;
  const seconds = end - (media.start ?? 0);
  // A slide stays an hour at most by itself.
  return seconds > 0 && seconds <= 3600 ? Math.ceil(seconds) : null;
}

const named = (filename: string) => filename.replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 120) || null;
const photoLook = (slide: DeckSlide, media: SetPhotos): DeckSlide => ({ ...slide, seconds: media.seconds, background: { ...slide.background, fit: media.fit } });

function videoElement(media: SetVideo, file: string | null, size: DeckDocument["size"], id: string): DeckElement | null {
  const box = { id, x: 0, y: 0, w: size.width, h: size.height, loop: media.loop, muted: media.muted, ...(media.start ? { start: media.start } : {}), ...(media.end ? { end: media.end } : {}) };
  if (media.youtube) return { ...box, kind: "youtube", video: media.youtube };
  return file ? { ...box, kind: "video", file, fit: media.fit } : null;
}

/** The slides of `document` as `media` now says, keeping their ids: the photos' times and fit; the video, the file it had or YouTube's. */
export function setMediaDocument(document: DeckDocument | null, media: SetMedia): DeckDocument {
  const before = document ?? emptyDeckDocument({ ...DECK_DEFAULT_SIZE });
  if (media.kind === "photos") return { ...before, slides: before.slides.map((slide) => photoLook(slide, media)) };
  const slide = before.slides[0];
  const element = slide?.elements[0];
  const made = videoElement(media, element?.kind === "video" ? element.file : null, before.size, element?.id ?? generateId(ID_PREFIXES.slideElement));
  if (!made) return { ...before, slides: [] };
  return { ...before, slides: [{ ...(slide ?? newDeckSlide()), seconds: setVideoSeconds(media), elements: [made] }] };
}

/** The document with a file added: a photo at the end, or the video in the place of the one there was. */
export function setMediaWithFile(document: DeckDocument, media: SetMedia, file: SetMediaFile): DeckDocument {
  const name = named(file.filename);
  const source = { kind: media.kind === "photos" ? ("picture" as const) : ("video" as const), name: file.filename.slice(0, 200) };
  if (media.kind === "photos") return { ...document, slides: [...document.slides, photoLook(newDeckSlide({ name, source, background: { color: "#000000", kind: "picture", file: file.id, fit: media.fit } }), media)] };
  const element = videoElement({ ...media, youtube: undefined }, file.id, document.size, generateId(ID_PREFIXES.slideElement))!;
  return { ...document, slides: [newDeckSlide({ name, source, seconds: setVideoSeconds({ ...media, youtube: undefined }), elements: [element] })] };
}

/** The photos in the order `order` gives, by their slides' ids, without those in `removed`; one it doesn't name (just added by someone else) goes last. */
export function arrangeSetPhotos(document: DeckDocument, { order, removed }: { order?: readonly string[]; removed?: readonly string[] }): DeckDocument {
  const place = new Map((order ?? []).map((id, index) => [id, index]));
  const slides = document.slides.filter((slide) => !removed?.includes(slide.id));
  if (order) slides.sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
  return { ...document, slides };
}

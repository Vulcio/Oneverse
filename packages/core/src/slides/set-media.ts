import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import type { DeckTransition } from "./animations.js";
import { DECK_DEFAULT_SIZE, emptyDeckDocument, newDeckSlide, type DeckDocument, type DeckElement, type DeckSlide } from "./index.js";
import { focusInCrop, mediaPart, MediaPhotoUseSchema, placePhoto, type MediaPhotoUse } from "./media-use.js";
import type { VideoTracks } from "./video-tracks.js";

/**
 * Photos, a video or audio put in a set without making a presentation
 * (issues #906, #909). The set's item has a deck of its own
 * (`Deck.setMedia`), not listed in Oneverse Slides: a slide a photo, one
 * slide the video fills, or a slide a track. So everything that shows slides
 * - screens, Live, offline copies, archives - shows it with nothing new.
 * What's chosen for it is kept here, and its slides are made from it.
 */

/** The most photos in one item, and the most tracks. */
export const SET_PHOTOS_MAX = 100;
export const SET_TRACKS_MAX = 50;
/** A photo is seen this long at least, in seconds, however many share the gallery's time. */
export const SET_PHOTO_LEAST = 1;

const fit = z.enum(["contain", "cover"]).default("contain").describe("contain: whole, black around it; cover: fills the screen, its edges cut");
const slideKey = z.string().min(1).max(40);

/** How a gallery looks: one photo after the other; each with a slow zoom (Ken Burns); prints with white borders on a canvas, the view going from one to the next. */
export const SET_PHOTO_STYLES = ["plain", "zoom", "canvas"] as const;
export type SetPhotoStyle = (typeof SET_PHOTO_STYLES)[number];

export const SetPhotosSchema = z.strictObject({
  kind: z.literal("photos"),
  seconds: z.number().int().min(1).max(3600).nullable().default(null).describe("How long each photo stays; null: until someone moves on, unless total is given"),
  total: z.number().int().min(1).max(86_400).optional().describe("How long all of them take together, in seconds, shared between them instead of seconds; each stays 1 second at least, so a time too short takes longer"),
  loop: z.boolean().default(false).describe("After the last photo, back to the first, until someone moves on"),
  fit,
  style: z.enum(SET_PHOTO_STYLES).default("plain").describe("zoom: a slow zoom on each (Ken Burns); canvas: prints with white borders on a canvas, always whole, the view going from one to the next"),
  photos: z.record(slideKey, MediaPhotoUseSchema).optional().describe("By a photo's slide: the crop (shares cut off each side) and the point of interest (from its top left) it's shown with; its file isn't changed"),
});
export const SetVideoSchema = z.strictObject({
  kind: z.literal("video"),
  youtube: z.string().regex(/^[\w-]{6,20}$/, "youtube must be a YouTube video's ID").optional().describe("A YouTube video's ID, played in YouTube's own player; left out for a file"),
  fit,
  loop: z.boolean().default(false),
  muted: z.boolean().default(false),
  ...mediaPart,
  duration: z.number().min(0).max(86_400).optional().describe("A file's own length in seconds, as the browser adding it read it: what says when it's finished"),
});
const endsAfterStart = (part: { start?: number; end?: number }) => part.end === undefined || part.end > (part.start ?? 0);
const ENDS = { message: "end must be after start", path: ["end"] };
const SetTrackSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional().describe("Left out, its file's"),
    ...mediaPart,
    duration: z.number().min(0).max(86_400).optional().describe("The file's own length in seconds, as the browser adding it read it: with where it starts and stops, what says when it's finished"),
  })
  .refine(endsAfterStart, ENDS);
export type SetTrack = z.output<typeof SetTrackSchema>;
export const SetAudioSchema = z.strictObject({
  kind: z.literal("audio"),
  loop: z.boolean().default(false).describe("After the last track, back to the first, until someone moves on"),
  title: z.boolean().default(false).describe("The track's name on the screen; else it's black"),
  tracks: z.record(slideKey, SetTrackSchema).optional().describe("By a track's slide: its name and the part of it that's played; its file isn't changed"),
});
const PHOTOS = { message: `photos holds up to ${SET_PHOTOS_MAX}`, path: ["photos"] };
const TRACKS = { message: `tracks holds up to ${SET_TRACKS_MAX}`, path: ["tracks"] };

/** What an item's photos, video or audio are shown or played like. */
export const SetMediaSchema = z
  .discriminatedUnion("kind", [SetPhotosSchema, SetVideoSchema, SetAudioSchema])
  .refine((media) => media.kind !== "video" || endsAfterStart(media), ENDS)
  .refine((media) => media.kind !== "photos" || Object.keys(media.photos ?? {}).length <= SET_PHOTOS_MAX, PHOTOS)
  .refine((media) => media.kind !== "audio" || Object.keys(media.tracks ?? {}).length <= SET_TRACKS_MAX, TRACKS);
export type SetMedia = z.output<typeof SetMediaSchema>;
export type SetMediaInput = z.input<typeof SetMediaSchema>;
export type SetPhotos = Extract<SetMedia, { kind: "photos" }>;
export type SetVideo = Extract<SetMedia, { kind: "video" }>;
export type SetAudio = Extract<SetMedia, { kind: "audio" }>;

/** How a collection of Media (issue #910) is shown and played when it's put in a set: its photos as a gallery, its sounds as a playlist. Each photo's and track's own choices are its file's in Media. */
export const CollectionShownSchema = z.strictObject({
  photos: SetPhotosSchema.omit({ kind: true, photos: true }).prefault({ seconds: 8 }),
  audio: SetAudioSchema.omit({ kind: true, tracks: true }).prefault({}),
});
export type CollectionShown = z.output<typeof CollectionShownSchema>;
/** The most a collection holds of each: as many photos and sounds as a set's item does. */
export const COLLECTION_MAX = { photos: SET_PHOTOS_MAX, videos: 50, sounds: SET_TRACKS_MAX } as const;

/** A deck's `setMedia` as it's read: null for a presentation, or one that can't be read. */
export function readSetMedia(value: unknown): SetMedia | null {
  return SetMediaSchema.safeParse(value).data ?? null;
}

/** The kind of file each is made of. */
export const SET_MEDIA_FILES = { photos: "picture", video: "video", audio: "sound" } as const satisfies Record<SetMedia["kind"], string>;

/** An added photo, video or track, as a slide says it. */
export interface SetMediaFile {
  id: string;
  filename: string;
  /** A track's length in seconds, when whoever adds it could read it. */
  seconds?: number | null;
  /** The language of a video's own sound. */
  language?: string;
}

/** The photos' own sizes, by their files: where one goes depends on its shape. */
export type SetPhotoSizes = ReadonlyMap<string, { width: number; height: number }>;

/** Whether it goes round: from its last slide back to its first. */
export const setMediaLoops = (media: SetMedia | null) => !!media && media.kind !== "video" && media.loop;

/** How long each of `count` photos stays, in seconds; null: until someone moves on. */
export function setPhotoSeconds(media: Pick<SetPhotos, "seconds" | "total">, count: number): number | null {
  if (!media.total) return media.seconds;
  return Math.min(3600, Math.max(SET_PHOTO_LEAST, Math.round((media.total / Math.max(1, count)) * 1000) / 1000));
}

/** How long a video plays before it's finished, in seconds; null when it isn't known (YouTube's without an end), or it never is (over and over). */
export function setVideoSeconds(media: SetVideo): number | null {
  if (media.loop) return null;
  // YouTube's takes a moment to start, and may show an ad first: its time can't be told from here.
  return media.youtube ? null : partSeconds(media);
}

/** How long a file's part plays, for its slide to stay; null when its end isn't known. */
function partSeconds({ start = 0, end, duration }: { start?: number; end?: number; duration?: number }): number | null {
  const stops = Math.min(end ?? Infinity, duration || Infinity);
  return Number.isFinite(stops) ? stays(stops - start) : null;
}

/** A slide stays an hour at most by itself. */
const stays = (seconds: number) => (seconds > 0 && seconds <= 3600 ? Math.ceil(seconds) : null);

const named = (filename: string) => filename.replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 120) || null;

/** The canvas prints lie on, the light a little off its middle; how much of the slide a print takes, and its white border, against the slide's height. */
const CANVAS = {
  background: { color: "#e6dfd2", gradient: { kind: "radial", angle: 180, stops: [{ at: 0, color: "#f4efe6" }, { at: 1, color: "#d8cfbe" }] }, fit: "cover" },
  print: 0.8,
  border: 0.026,
  across: 5,
} as const;

/** A number from 0 to 1 that's always the same for a photo's place: prints laid by hand, and again the same each time. */
const chance = (index: number, of: number) => {
  const value = Math.sin(index * 127.1 + of * 311.7) * 43758.5453;
  return value - Math.floor(value);
};
const rounded = (value: number) => Math.round(value * 1000) / 1000;

/** Where the print of `index` lies: rows there and back, none quite straight. */
function printPlace(index: number) {
  const row = Math.floor(index / CANVAS.across);
  const along = index % CANVAS.across;
  const column = row % 2 ? CANVAS.across - 1 - along : along;
  return { x: rounded(column * 1.14 + (chance(index, 1) - 0.5) * 0.1), y: rounded(row * 1.16 + (chance(index, 2) - 0.5) * 0.12), scale: 1, turn: 0 };
}

/** How long a photo comes in for: a second or so, less when it's soon gone. */
const arrival = (effect: DeckTransition["effect"], seconds: number | null, most: number): DeckTransition => ({ effect, duration: rounded(Math.min(most, (seconds ?? 60) * 0.4)) });

/** A slow zoom's length when someone moves on, in seconds. */
const BY_HAND = 20;

/** A photo's slide as `media` says: its picture placed by its crop, its point of interest and the gallery's style. */
function photoSlide(slide: DeckSlide, index: number, count: number, media: SetPhotos, size: DeckDocument["size"], sizes: SetPhotoSizes): DeckSlide {
  const was = slide.elements.find((element) => element.kind === "picture");
  if (!was) return slide;
  const use: MediaPhotoUse = media.photos?.[slide.id] ?? {};
  const seconds = setPhotoSeconds(media, count);
  const canvas = media.style === "canvas";
  const border = canvas ? Math.round(size.height * CANVAS.border) : 0;
  const room = canvas ? CANVAS.print : 1;
  const frame = { x: (size.width * (1 - room)) / 2, y: (size.height * (1 - room)) / 2, w: size.width * room, h: size.height * room };
  const natural = sizes.get(was.file);
  const fit = canvas ? "contain" : media.fit;
  const placed = natural ? { ...placePhoto(natural, use, fit, frame), fit: "fill" as const } : { ...frame, fit, ...(use.crop && { crop: use.crop }) };
  // For as long as it's there, and while it goes.
  const lasts = (seconds ?? BY_HAND) + 1.5;
  const zoom = { by: rounded(1 + Math.min(0.14, lasts * 0.025)), ...focusInCrop(use), seconds: rounded(lasts), ...(index % 2 && { out: true as const }) };
  const turned = canvas ? { rotate: rounded((chance(index, 3) - 0.5) * 5) } : {};
  const picture: DeckElement = { id: was.id, kind: "picture", file: was.file, ...placed, ...turned, ...(media.style !== "plain" && { zoom }) };
  const rest = { ...slide };
  delete rest.transition;
  delete rest.place;
  const print = slide.elements.find((element) => element.kind === "shape")?.id ?? generateId(ID_PREFIXES.slideElement);
  return {
    ...rest,
    seconds,
    ...(media.style !== "plain" && { transition: arrival(canvas ? "canvas" : "fade", seconds, canvas ? 1.8 : 1.2) }),
    ...(canvas && { place: printPlace(index) }),
    background: canvas ? { ...CANVAS.background, gradient: { ...CANVAS.background.gradient, stops: [...CANVAS.background.gradient.stops] } } : { color: "#000000", fit: "cover" },
    elements: canvas
      ? [{ id: print, kind: "shape", shape: "rect", x: picture.x - border, y: picture.y - border, w: picture.w + 2 * border, h: picture.h + 2 * border, fill: "#ffffff", ...turned, shadow: { color: "#3b3226", alpha: 0.4, blur: 30, x: 0, y: 14 } }, picture]
      : [picture],
  };
}

function videoElement(media: SetVideo, file: string | null, size: DeckDocument["size"], id: string, tracks: VideoTracks = {}): DeckElement | null {
  // YouTube's player starts and stops on a second.
  const at = (seconds: number | undefined) => (media.youtube && seconds ? Math.round(seconds) : seconds);
  const [start, end] = [at(media.start), at(media.end)];
  const box = { id, x: 0, y: 0, w: size.width, h: size.height, loop: media.loop, muted: media.muted, ...(start ? { start } : {}), ...(end ? { end } : {}) };
  if (media.youtube) return { ...box, kind: "youtube", video: media.youtube };
  return file ? { ...box, kind: "video", file, fit: media.fit, ...tracks } : null;
}

/** A track's slide: heard, and its name written if that's asked. */
function trackSlide(slide: DeckSlide, count: number, media: SetAudio, size: DeckDocument["size"]): DeckSlide {
  const sound = slide.elements.find((element) => element.kind === "sound");
  if (!sound) return slide;
  const { name: called, start, end, duration }: SetTrack = media.tracks?.[slide.id] ?? {};
  const name = called ?? named(slide.source?.name ?? "") ?? slide.name;
  const words = slide.elements.find((element) => element.kind === "text")?.id ?? generateId(ID_PREFIXES.slideElement);
  const inset = Math.round(size.width * 0.08);
  return {
    ...slide,
    name,
    seconds: duration || end ? partSeconds({ start, end, duration }) : slide.seconds,
    // The only one over and over doesn't stop between two times.
    elements: [
      { id: sound.id, kind: "sound", file: sound.file, x: sound.x, y: sound.y, w: sound.w, h: sound.h, loop: media.loop && count === 1, ...(start && { start }), ...(end && { end }) },
      ...(media.title && name ? [{ id: words, kind: "text" as const, x: inset, y: Math.round(size.height * 0.35), w: size.width - 2 * inset, h: Math.round(size.height * 0.3), paragraphs: [{ runs: [{ text: name }], align: "center" as const }], size: Math.round(size.height * 0.075), color: "#ffffff", valign: "middle" as const }] : []),
    ],
  };
}

/** The slides of `document` as `media` now says, keeping their ids: the photos' times, places and looks; the video, the file it had or YouTube's; the tracks' names and parts. */
export function setMediaDocument(document: DeckDocument | null, media: SetMedia, sizes: SetPhotoSizes = new Map()): DeckDocument {
  const before = { ...(document ?? emptyDeckDocument({ ...DECK_DEFAULT_SIZE })) };
  delete before.canvas;
  const count = before.slides.length;
  // The canvas of a gallery laid on one: its prints seen as the view goes by.
  if (media.kind === "photos") return { ...before, ...(media.style === "canvas" && { canvas: { layout: "board" } }), slides: before.slides.map((slide, index) => photoSlide(slide, index, count, media, before.size, sizes)) };
  if (media.kind === "audio") return { ...before, slides: before.slides.map((slide) => trackSlide(slide, count, media, before.size)) };
  const slide = before.slides[0];
  const element = slide?.elements[0];
  const video = element?.kind === "video" ? element : null;
  const made = videoElement(media, video?.file ?? null, before.size, element?.id ?? generateId(ID_PREFIXES.slideElement), video ? tracksOf(video) : {});
  if (!made) return { ...before, slides: [] };
  return { ...before, slides: [{ ...(slide ?? newDeckSlide()), seconds: setVideoSeconds(media), elements: [made] }] };
}

/** What a video is heard in and its subtitles, without what isn't there. */
const tracksOf = ({ language, audio, captions }: VideoTracks): VideoTracks => ({ ...(language && { language }), ...(audio?.length && { audio }), ...(captions?.length && { captions }) });

/** The languages of a video item's file (issue #996); null when it has none: photos, audio, YouTube's, or its file isn't there yet. */
export function setVideoTracks(document: Pick<DeckDocument, "slides">): VideoTracks | null {
  const video = document.slides[0]?.elements.find((element) => element.kind === "video");
  return video ? tracksOf(video) : null;
}

/** The document with its video's languages changed. */
export function withVideoTracks(document: DeckDocument, tracks: VideoTracks): DeckDocument {
  return {
    ...document,
    slides: document.slides.map((slide) => ({
      ...slide,
      elements: slide.elements.map((element) => {
        if (element.kind !== "video") return element;
        const rest = { ...element };
        for (const key of ["language", "audio", "captions"] as const) delete rest[key];
        return { ...rest, ...tracksOf(tracks) };
      }),
    })),
  };
}

/** The document with a file added: a photo or a track at the end, or the video in the place of the one there was. */
export function setMediaWithFile(document: DeckDocument, media: SetMedia, file: SetMediaFile, sizes?: SetPhotoSizes): DeckDocument {
  const name = named(file.filename);
  const { width, height } = document.size;
  const id = generateId(ID_PREFIXES.slideElement);
  const filename = file.filename.slice(0, 200);
  if (media.kind === "photos") {
    const slide = newDeckSlide({ name, source: { kind: "picture", name: filename }, elements: [{ id, kind: "picture", file: file.id, fit: media.fit, x: 0, y: 0, w: width, h: height }] });
    return setMediaDocument({ ...document, slides: [...document.slides, slide] }, media, sizes);
  }
  if (media.kind === "audio") {
    // Where Slides' editor puts a sound: small, in a corner.
    const side = Math.round(height * 0.11);
    const slide = newDeckSlide({ name, source: { kind: "sound", name: filename }, seconds: file.seconds ? stays(file.seconds) : null, elements: [{ id, kind: "sound", file: file.id, loop: false, x: width - side * 1.5, y: height - side * 1.5, w: side, h: side }] });
    return setMediaDocument({ ...document, slides: [...document.slides, slide] }, media);
  }
  const shown = { ...media, youtube: undefined };
  return { ...document, slides: [newDeckSlide({ name, source: { kind: "video", name: filename }, seconds: setVideoSeconds(shown), elements: [videoElement(shown, file.id, document.size, id, tracksOf({ language: file.language }))!] })] };
}

/** `media` without what it says of photos or tracks the document no longer has. */
export function setMediaOf<T extends SetMedia>(media: T, document: Pick<DeckDocument, "slides">): T {
  const has = new Set(document.slides.map((slide) => slide.id));
  const kept = <V>(record: Record<string, V>) => Object.fromEntries(Object.entries(record).filter(([id]) => has.has(id)));
  if (media.kind === "photos" && media.photos) return { ...media, photos: kept(media.photos) };
  if (media.kind === "audio" && media.tracks) return { ...media, tracks: kept(media.tracks) };
  return media;
}

/** The photos or tracks in the order `order` gives, by their slides' ids, without those in `removed`; one it doesn't name (just added by someone else) goes last. */
export function arrangeSetMedia(document: DeckDocument, { order, removed }: { order?: readonly string[]; removed?: readonly string[] }): DeckDocument {
  const place = new Map((order ?? []).map((id, index) => [id, index]));
  const slides = document.slides.filter((slide) => !removed?.includes(slide.id));
  if (order) slides.sort((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
  return { ...document, slides };
}

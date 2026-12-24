import { describe, expect, it } from "vite-plus/test";
import { deckElementFromMedia } from "../slides/from-media.js";
import { DeckElementSchema, type DeckElement } from "../slides/index.js";

const size = { width: 1920, height: 1080 };
const photo = { kind: "picture" as const, youtube: null, width: 4000, height: 2000, use: null };
const film = { kind: "video" as const, youtube: null, width: null, height: null, use: { start: 2.5, end: 9 } };
const youtube = { kind: "youtube" as const, youtube: "dQw4w9WgXcQ", width: null, height: null, use: { start: 2.5, end: 9.2 } };
const holder = (holds: "picture" | "video") => ({ id: "el_holder", kind: "shape", shape: "rect", x: 100, y: 100, w: 500, h: 500, holds, slot: "a" }) as Extract<DeckElement, { kind: "shape" }>;
const put = (...asked: Parameters<typeof deckElementFromMedia>) => {
  const made = deckElementFromMedia(...asked);
  return made && DeckElementSchema.parse(made);
};

describe("something of Media put on a slide (issue #910)", () => {
  it("puts a photo in the middle, whole, in its own shape", () => {
    expect(put(photo, "dfil_a", size, "middle")).toMatchObject({ kind: "picture", file: "dfil_a", x: 480, y: 300, w: 960, h: 480 });
  });

  it("shows only what its crop leaves, in that shape", () => {
    const crop = { l: 0.5, t: 0, r: 0, b: 0 };
    const made = put({ ...photo, use: { crop } }, "dfil_a", size, "middle");
    expect(made).toMatchObject({ crop, w: 648, h: 648 });
  });

  it("fills the slide or a template's place around its point of interest", () => {
    const wide = { ...photo, use: { focus: { x: 0, y: 0.5 } } };
    expect(put(wide, "dfil_a", size, "fill")).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080, crop: { l: 0, t: 0, r: 0.1111, b: 0 } });
    expect(put(wide, "dfil_a", size, holder("picture"))).toMatchObject({ id: "el_holder", slot: "a", x: 100, w: 500, crop: { l: 0, r: 0.5 } });
  });

  it("plays a video from where to where it usually does; filling the slide, silently and over again", () => {
    expect(put(film, "dfil_v", size, "middle")).toMatchObject({ kind: "video", start: 2.5, end: 9, loop: false, muted: false, w: 1152, h: 648 });
    expect(put(film, "dfil_v", size, "fill")).toMatchObject({ loop: true, muted: true, w: 1920 });
    expect(put(film, "dfil_v", size, holder("video"))).toMatchObject({ id: "el_holder", kind: "video", start: 2.5, end: 9 });
  });

  it("starts and stops YouTube's on whole seconds, all of its part played", () => {
    expect(put(youtube, null, size, "middle")).toMatchObject({ kind: "youtube", video: "dQw4w9WgXcQ", start: 2, end: 10 });
    expect(put(youtube, null, size, holder("video"))).toMatchObject({ kind: "youtube", start: 2, end: 10 });
  });

  it("puts a sound in the corner, and nothing where it can't go", () => {
    const sound = { ...film, kind: "sound" as const };
    expect(put(sound, "dfil_s", size, "middle")).toMatchObject({ kind: "sound", start: 2.5, end: 9, loop: false });
    expect(put(sound, "dfil_s", size, "fill")).toBeNull();
    expect(put(film, "dfil_v", size, holder("picture"))).toBeNull();
    expect(put(photo, "dfil_a", size, holder("video"))).toBeNull();
    expect(put(photo, null, size, "middle")).toBeNull();
  });
});

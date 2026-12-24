import { describe, expect, it } from "vite-plus/test";
import { AddSetlistItemSchema, UpdateSetlistItemSchema } from "../requests/sets.js";
import { arrangeSetPhotos, readDeckDocument, readSetMedia, setMediaDocument, SetMediaSchema, setMediaWithFile, setVideoSeconds, type SetPhotos, type SetVideo } from "../slides/index.js";

const photos = (over: object = {}) => SetMediaSchema.parse({ kind: "photos", ...over }) as SetPhotos;
const video = (over: object = {}) => SetMediaSchema.parse({ kind: "video", ...over }) as SetVideo;
const file = (name: string) => ({ id: `dfil_${name}`, filename: `${name}.jpg` });

describe("photos of a set's own (issue #906)", () => {
  const media = photos({ seconds: 8 });
  const three = ["one", "two", "three"].reduce((document, name) => setMediaWithFile(document, media, file(name)), setMediaDocument(null, media));

  it("makes a slide a photo, in the order they're added", () => {
    expect(three.slides.map((slide) => [slide.name, slide.background.kind, slide.background.file, slide.background.fit, slide.seconds])).toEqual([
      ["one", "picture", "dfil_one", "contain", 8],
      ["two", "picture", "dfil_two", "contain", 8],
      ["three", "picture", "dfil_three", "contain", 8],
    ]);
    expect(readDeckDocument(three)).toEqual(three);
  });

  it("shows them all otherwise, their slides keeping their ids", () => {
    const changed = setMediaDocument(three, photos({ seconds: null, fit: "cover" }));
    expect(changed.slides.map((slide) => slide.id)).toEqual(three.slides.map((slide) => slide.id));
    expect(changed.slides.every((slide) => slide.seconds === null && slide.background.fit === "cover")).toBe(true);
  });

  it("puts them in another order, some taken out, one it isn't told of last", () => {
    const [one, two, last] = three.slides.map((slide) => slide.id) as [string, string, string];
    expect(arrangeSetPhotos(three, { order: [two, one] }).slides.map((slide) => slide.id)).toEqual([two, one, last]);
    expect(arrangeSetPhotos(three, { order: [last, two], removed: [one] }).slides.map((slide) => slide.id)).toEqual([last, two]);
  });
});

describe("a set's own video (issue #906)", () => {
  it("fills its one slide, with its sound, from where it starts to where it stops", () => {
    const media = video({ start: 5, end: 65, duration: 300.2 });
    const document = setMediaWithFile(setMediaDocument(null, media), media, { id: "dfil_v", filename: "Welcome.mp4" });
    expect(document.slides).toHaveLength(1);
    expect(document.slides[0]).toMatchObject({ name: "Welcome", seconds: 60, elements: [{ kind: "video", file: "dfil_v", muted: false, loop: false, start: 5, end: 65, x: 0, y: 0, w: document.size.width, h: document.size.height }] });
    expect(readDeckDocument(document)).toEqual(document);
  });

  it("is a YouTube video with nothing to send, and becomes one or the other", () => {
    const linked = setMediaDocument(null, video({ youtube: "dQw4w9WgXcQ", start: 10 }));
    expect(linked.slides[0]!.elements).toMatchObject([{ kind: "youtube", video: "dQw4w9WgXcQ", start: 10 }]);
    const filed = setMediaWithFile(linked, video({ duration: 12 }), { id: "dfil_v", filename: "a.webm" });
    expect(filed.slides).toHaveLength(1);
    expect(filed.slides[0]!.elements).toMatchObject([{ kind: "video", file: "dfil_v" }]);
    expect(setMediaDocument(filed, video({ loop: true })).slides[0]!.elements).toMatchObject([{ kind: "video", file: "dfil_v", loop: true }]);
  });

  it("knows when a file is finished, not a YouTube video nor one played over and over", () => {
    expect(setVideoSeconds(video({ duration: 12.3 }))).toBe(13);
    expect(setVideoSeconds(video({ duration: 100, start: 10, end: 500 }))).toBe(90);
    expect(setVideoSeconds(video({ end: 20 }))).toBe(20);
    expect(setVideoSeconds(video())).toBeNull();
    expect(setVideoSeconds(video({ duration: 12, loop: true }))).toBeNull();
    expect(setVideoSeconds(video({ youtube: "dQw4w9WgXcQ", end: 20 }))).toBeNull();
  });
});

describe("what the API takes for them", () => {
  it("reads them back, and nothing else", () => {
    expect(readSetMedia({ kind: "photos" })).toEqual({ kind: "photos", seconds: null, loop: false, fit: "contain" });
    expect(readSetMedia(null)).toBeNull();
    expect(readSetMedia({ kind: "sound" })).toBeNull();
  });
  it("refuses an end before the start, and media beside something else", () => {
    expect(SetMediaSchema.safeParse({ kind: "video", start: 20, end: 10 }).error?.issues[0]?.message).toBe("end must be after start");
    expect(AddSetlistItemSchema.safeParse({ media: { name: "Photos", shown: { kind: "photos" } } }).success).toBe(true);
    expect(AddSetlistItemSchema.safeParse({ media: { name: "Photos", shown: { kind: "photos" } }, deckId: "deck_1" }).success).toBe(false);
    expect(UpdateSetlistItemSchema.safeParse({ media: { name: "Camp" } }).success).toBe(true);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { AddSetlistItemSchema, UpdateSetlistItemSchema } from "../requests/sets.js";
import { arrangeSetMedia, readDeckDocument, readSetMedia, setMediaDocument, SetMediaSchema, setMediaWithFile, setMediaOf, setPhotoSeconds, setVideoSeconds, cropToShape, focusInCrop, moveCrop, placePhoto, resizeCrop, type SetAudio, type DeckSlide, type SetPhotos, type SetVideo } from "../slides/index.js";

const photos = (over: object = {}) => SetMediaSchema.parse({ kind: "photos", ...over }) as SetPhotos;
const video = (over: object = {}) => SetMediaSchema.parse({ kind: "video", ...over }) as SetVideo;
const picture = (slide: DeckSlide) => slide.elements.find((element) => element.kind === "picture")!;
const file = (name: string) => ({ id: `dfil_${name}`, filename: `${name}.jpg` });

describe("photos of a set's own (issue #906)", () => {
  const media = photos({ seconds: 8 });
  const three = ["one", "two", "three"].reduce((document, name) => setMediaWithFile(document, media, file(name)), setMediaDocument(null, media));

  it("makes a slide a photo, in the order they're added", () => {
    expect(three.slides.map((slide) => [slide.name, slide.elements[0]!.kind, picture(slide).file, picture(slide).fit, slide.seconds])).toEqual([
      ["one", "picture", "dfil_one", "contain", 8],
      ["two", "picture", "dfil_two", "contain", 8],
      ["three", "picture", "dfil_three", "contain", 8],
    ]);
    expect(readDeckDocument(three)).toEqual(three);
  });

  it("shows them all otherwise, their slides keeping their ids", () => {
    const changed = setMediaDocument(three, photos({ seconds: null, fit: "cover" }));
    expect(changed.slides.map((slide) => slide.id)).toEqual(three.slides.map((slide) => slide.id));
    expect(changed.slides.every((slide) => slide.seconds === null && picture(slide).fit === "cover")).toBe(true);
  });

  it("puts them in another order, some taken out, one it isn't told of last", () => {
    const [one, two, last] = three.slides.map((slide) => slide.id) as [string, string, string];
    expect(arrangeSetMedia(three, { order: [two, one] }).slides.map((slide) => slide.id)).toEqual([two, one, last]);
    expect(arrangeSetMedia(three, { order: [last, two], removed: [one] }).slides.map((slide) => slide.id)).toEqual([last, two]);
  });
});

describe("a gallery's length, looks and crops (issue #909)", () => {
  const sizes = new Map([["dfil_one", { width: 4000, height: 3000 }], ["dfil_two", { width: 1000, height: 2000 }]]);
  const of = (media: SetPhotos) => ["one", "two"].reduce((document, name) => setMediaWithFile(document, media, file(name), sizes), setMediaDocument(null, media));

  it("shares its time between its photos, each a second at least", () => {
    expect(setPhotoSeconds({ seconds: null, total: 220 }, 30)).toBe(7.333);
    expect(setPhotoSeconds({ seconds: null, total: 20 }, 40)).toBe(1);
    expect(setPhotoSeconds({ seconds: 8 }, 40)).toBe(8);
    expect(of(photos({ total: 15 })).slides.map((slide) => slide.seconds)).toEqual([7.5, 7.5]);
  });

  it("puts a photo whole in the middle, or its point of interest in view when it fills the screen", () => {
    const [one, two] = of(photos()).slides as [DeckSlide, DeckSlide];
    expect(picture(one)).toMatchObject({ x: 240, y: 0, w: 1440, h: 1080, fit: "fill" });
    expect(picture(two)).toMatchObject({ x: 690, y: 0, w: 540, h: 1080 });
    const document = of(photos());
    const media = photos({ fit: "cover", photos: { [two.id]: { focus: { x: 0.5, y: 0.1 } } } });
    const at = document.slides[1]!.id;
    const filled = setMediaDocument(document, { ...media, photos: { [at]: { focus: { x: 0.5, y: 0.1 } } } }, sizes);
    expect(picture(filled.slides[0]!)).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080, crop: { l: 0, t: 0.125, r: 0, b: 0.125 } });
    expect(picture(filled.slides[1]!).crop).toMatchObject({ l: 0, t: 0, r: 0 });
  });

  it("lays prints with white borders on a canvas, and takes them off it again", () => {
    const laid = of(photos({ style: "canvas", seconds: 5 }));
    expect(laid.canvas).toBeDefined();
    expect(laid.slides[1]).toMatchObject({ transition: { effect: "canvas" }, elements: [{ kind: "shape", fill: "#ffffff" }, { kind: "picture", zoom: { x: 0.5, y: 0.5 } }] });
    expect(readDeckDocument(laid)).toEqual(laid);
    const again = setMediaDocument(laid, photos({ style: "canvas", seconds: 5 }), sizes);
    expect(again).toEqual(laid);
    const plain = setMediaDocument(laid, photos({ seconds: 5 }), sizes);
    expect(plain.canvas).toBeUndefined();
    expect(plain.slides[1]!.transition ?? plain.slides[1]!.place).toBeUndefined();
    expect(plain.slides[1]!.elements).toHaveLength(1);
    expect(picture(plain.slides[1]!).id).toBe(picture(laid.slides[1]!).id);
  });

  it("goes no slower into a photo that's soon gone", () => {
    const quick = of(photos({ style: "zoom", total: 2 }));
    expect(quick.slides[0]!.transition).toEqual({ effect: "fade", duration: 0.4 });
  });

  it("forgets the crops of photos taken out", () => {
    const document = of(photos());
    const [one] = document.slides as [DeckSlide];
    expect(setMediaOf(photos({ photos: { [one.id]: { focus: { x: 0, y: 0 } }, sld_gone: {} } }), document).photos).toEqual({ [one.id]: { focus: { x: 0, y: 0 } } });
  });

  it("crops to a shape, by its handles and by moving it, never out of the photo", () => {
    const size = { width: 2000, height: 1000 };
    expect(cropToShape(size, 1, { focus: { x: 0, y: 0.5 } })).toEqual({ l: 0, t: 0, r: 0.5, b: 0 });
    expect(cropToShape(size, 2, {})).toBeUndefined();
    const half = { l: 0.25, t: 0, r: 0.25, b: 0 };
    expect(moveCrop(half, 1, 1)).toEqual({ l: 0.5, t: 0, r: 0, b: 0 });
    expect(resizeCrop(size, { l: 0, t: 0, r: 0, b: 0 }, "e", -0.4, 0)).toEqual({ l: 0, t: 0, r: 0.4, b: 0 });
    for (const handle of ["n", "ne", "e", "se", "s", "sw", "w", "nw"] as const)
      for (const by of [-0.9, -0.2, 0.3, 0.9]) {
        const { l, t, r, b } = resizeCrop(size, half, handle, by, by, 1);
        expect(Math.min(l, t, r, b)).toBeGreaterThanOrEqual(0);
        expect(((1 - l - r) * 2) / (1 - t - b)).toBeCloseTo(1, 1);
      }
    expect(focusInCrop({ crop: half, focus: { x: 0.5, y: 0.2 } })).toEqual({ x: 0.5, y: 0.2 });
    expect(focusInCrop({ crop: half, focus: { x: 0, y: 0.2 } })).toEqual({ x: 0, y: 0.2 });
    expect(placePhoto(size, { crop: half }, "contain", { x: 0, y: 0, w: 1920, h: 1080 })).toEqual({ x: 420, y: 0, w: 1080, h: 1080, crop: half });
  });
});

describe("a set's own audio (issue #909)", () => {
  const audio = (over: object = {}) => SetMediaSchema.parse({ kind: "audio", ...over }) as SetAudio;
  const add = (media: SetAudio, ...names: string[]) => names.reduce((document, name) => setMediaWithFile(document, media, { id: `dfil_${name}`, filename: `${name}.mp3`, seconds: 61.2 }), setMediaDocument(null, media));

  it("is a slide a track, each for as long as it lasts", () => {
    const document = add(audio(), "one", "two");
    expect(document.slides.map((slide) => [slide.name, slide.seconds, slide.elements.map((element) => element.kind)])).toEqual([["one", 62, ["sound"]], ["two", 62, ["sound"]]]);
    expect(readDeckDocument(document)).toEqual(document);
  });

  it("plays a part of a track, and shows its name when asked, as it's renamed", () => {
    const document = add(audio(), "one", "two");
    const [one] = document.slides as [DeckSlide];
    const named = setMediaDocument(document, audio({ title: true, tracks: { [one.id]: { name: "Welcome", start: 10.5, end: 40, duration: 61.2 } } }));
    expect(named.slides.map((slide) => slide.name)).toEqual(["Welcome", "two"]);
    expect(named.slides[0]).toMatchObject({ seconds: 30, elements: [{ kind: "sound", start: 10.5, end: 40 }, {}] });
    expect(readDeckDocument(named)).toEqual(named);
    expect(named.slides[0]!.elements[1]).toMatchObject({ kind: "text", paragraphs: [{ runs: [{ text: "Welcome" }] }] });
    expect(setMediaDocument(named, audio()).slides.map((slide) => [slide.name, slide.elements.length])).toEqual([["one", 1], ["two", 1]]);
  });

  it("loops one track by itself, several from the last to the first", () => {
    expect(add(audio({ loop: true }), "one").slides[0]!.elements[0]).toMatchObject({ loop: true });
    expect(add(audio({ loop: true }), "one", "two").slides.map((slide) => slide.elements[0])).toMatchObject([{ loop: false }, { loop: false }]);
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
    expect(readSetMedia({ kind: "photos" })).toEqual({ kind: "photos", seconds: null, loop: false, fit: "contain", style: "plain" });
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

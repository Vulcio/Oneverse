import { describe, expect, it } from "vite-plus/test";
import { DeckDocumentSchema, deckFillHolder, deckReadVideoTime, deckVideoTime, deckYouTubeEmbed, deckYouTubeLink, searchedYouTubeLink } from "../index.js";

// YouTube videos on slides (issue #688).
describe("deckYouTubeLink", () => {
  it("reads the addresses people paste, and where they start", () => {
    expect(deckYouTubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s")).toEqual({ video: "dQw4w9WgXcQ", start: 65 });
    expect(deckYouTubeLink("https://youtu.be/dQw4w9WgXcQ?t=42")).toEqual({ video: "dQw4w9WgXcQ", start: 42 });
    expect(deckYouTubeLink("https://www.youtube.com/embed/dQw4w9WgXcQ?feature=oembed")).toEqual({ video: "dQw4w9WgXcQ" });
    expect(deckYouTubeLink("https://youtube.com/shorts/dQw4w9WgXcQ")).toEqual({ video: "dQw4w9WgXcQ" });
    expect(deckYouTubeLink("  dQw4w9WgXcQ ")).toEqual({ video: "dQw4w9WgXcQ" });
  });

  it("in a search (issue #997), only from an address: a word of eleven letters isn't an ID", () => {
    expect(searchedYouTubeLink(" https://youtu.be/dQw4w9WgXcQ?t=42 ")).toEqual({ video: "dQw4w9WgXcQ", start: 42 });
    expect(searchedYouTubeLink("Hallelujahs")).toBeNull();
    expect(searchedYouTubeLink("youtube")).toBeNull();
  });

  it("takes nothing else", () => {
    expect(deckYouTubeLink("https://vimeo.com/1")).toBeNull();
    expect(deckYouTubeLink("Amazing grace")).toBeNull();
  });
});

describe("deckYouTubeEmbed", () => {
  it("plays in the privacy-enhanced player without controls, from its start to its end", () => {
    const url = new URL(deckYouTubeEmbed({ video: "dQw4w9WgXcQ", start: 30, end: 90, loop: false, muted: true }));
    expect(url.origin + url.pathname).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ autoplay: "1", controls: "0", mute: "1", start: "30", end: "90" });
    expect(url.searchParams.has("loop")).toBe(false);
  });

  it("loops as a playlist of itself", () => {
    const url = new URL(deckYouTubeEmbed({ video: "dQw4w9WgXcQ", loop: true, muted: false }));
    expect(url.searchParams.get("loop")).toBe("1");
    expect(url.searchParams.get("playlist")).toBe("dQw4w9WgXcQ");
    expect(url.searchParams.get("mute")).toBe("0");
  });
});

describe("video times", () => {
  it("are written and read as people do", () => {
    expect(deckVideoTime(65)).toBe("1:05");
    expect(deckVideoTime(3723)).toBe("1:02:03");
    expect(deckReadVideoTime("1:05")).toBe(65);
    expect(deckReadVideoTime("1:02:03")).toBe(3723);
    expect(deckReadVideoTime("90")).toBe(90);
    expect(deckReadVideoTime("1m5s")).toBe(65);
    expect(deckReadVideoTime("")).toBeUndefined();
    expect(deckReadVideoTime("1:75")).toBeNull();
    expect(deckReadVideoTime("soon")).toBeNull();
  });
});

describe("a YouTube element", () => {
  const document = (element: object) => ({ $schema: "deck-document/v1", revision: 1, slides: [{ id: "sld_a", background: { color: "#000000" }, elements: [{ id: "el_v", x: 0, y: 0, w: 960, h: 540, ...element }] }] });

  it("is kept in the deck with its video's ID, sound and loop off by default", () => {
    const parsed = DeckDocumentSchema.parse(document({ kind: "youtube", video: "dQw4w9WgXcQ" }));
    expect(parsed.slides[0]!.elements[0]).toMatchObject({ kind: "youtube", video: "dQw4w9WgXcQ", loop: false, muted: false });
  });

  it("refuses anything that isn't an ID", () => {
    expect(DeckDocumentSchema.safeParse(document({ kind: "youtube", video: "https://youtu.be/x\"><script>" })).success).toBe(false);
  });

  it("fills a template's video place", () => {
    const filled = deckFillHolder({ id: "el_place", kind: "shape", shape: "rect", holds: "video", slot: "video", x: 10, y: 20, w: 300, h: 200 }, { youtube: "dQw4w9WgXcQ", start: 5 });
    expect(filled).toEqual({ id: "el_place", kind: "youtube", slot: "video", x: 10, y: 20, w: 300, h: 200, video: "dQw4w9WgXcQ", start: 5, loop: false, muted: false });
  });
});

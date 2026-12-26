import { describe, expect, it } from "vite-plus/test";
import { autoTiming, type AutoItem } from "../live/auto.js";
import { deckPlayed, type DeckSlide } from "../slides/index.js";
import type { SyncPresenting } from "../sync/index.js";
import { followPlayed, mediaPositionAt, playbackOn, type MediaPlayback, type ScreenPlayed } from "../sync/playback.js";

const T = 1_000_000;
const playback = (over: Partial<MediaPlayback> = {}): MediaPlayback => ({ slide: "sld_a", from: 0, to: 0, element: "el_v", playing: true, position: 10, at: T, speed: 1, ...over });

describe("a slide's video run from the operator's view (issue #995)", () => {
  it("goes on from where it was put, at its speed, within its part", () => {
    expect(mediaPositionAt(playback(), {}, T + 3000)).toBe(13);
    expect(mediaPositionAt(playback({ speed: 2 }), {}, T + 3000)).toBe(16);
    expect(mediaPositionAt(playback({ playing: false }), {}, T + 3000)).toBe(10);
    expect(mediaPositionAt(playback(), { end: 12 }, T + 3000)).toBe(12);
    expect(mediaPositionAt(playback(), { end: 20, duration: 11 }, T + 3000)).toBe(11);
    // A clock a little behind the one that asked: not before where it was put.
    expect(mediaPositionAt(playback(), {}, T - 500)).toBe(10);
    // Over and over: from its start again.
    expect(mediaPositionAt(playback(), { start: 5, end: 12, loop: true }, T + 3000)).toBe(6);
  });

  it("is about the slide shown and what that slide plays, or nothing", () => {
    const shown = { deck: { slideId: "sld_a", plays: { id: "el_v", kind: "video" as const } } };
    expect(playbackOn({ playback: playback() }, shown)).toEqual(playback());
    expect(playbackOn({ playback: playback() }, { deck: { ...shown.deck, slideId: "sld_b" } })).toBeNull();
    expect(playbackOn({ playback: playback({ element: "el_gone" }) }, shown)).toBeNull();
    expect(playbackOn({}, shown)).toBeNull();
  });

  it("follows one screen while it goes on saying where it is, then the next", () => {
    const said = (screen: string, at: number, element = "el_v"): ScreenPlayed => ({ screen, at, slide: "sld_a", element, playing: true, position: 1, duration: 60, speed: 1 });
    const first = said("one", T);
    expect(followPlayed(null, first)).toBe(first);
    expect(followPlayed(first, said("two", T + 1000))).toBe(first);
    expect(followPlayed(first, said("one", T + 1000)).at).toBe(T + 1000);
    expect(followPlayed(first, said("two", T + 8000)).screen).toBe("two");
    expect(followPlayed(first, said("two", T + 1000, "el_other")).element).toBe("el_other");
  });

  it("is a slide's video before its sound, and not one that only moves behind the words", () => {
    const at = { x: 0, y: 0, w: 10, h: 10 };
    const video = (id: string, over = {}) => ({ id, kind: "video", file: "f", ...at, ...over });
    const sound = { id: "el_s", kind: "sound", file: "f", ...at };
    const of = (...elements: object[]) => deckPlayed({ elements } as unknown as DeckSlide);
    expect(of(sound, video("el_v", { start: 2, end: 9 }))).toEqual({ id: "el_v", kind: "video", start: 2, end: 9 });
    expect(of(video("el_bg", { loop: true, muted: true }), sound)).toEqual({ id: "el_s", kind: "sound" });
    expect(of(video("el_bg", { loop: true, muted: true }))).toEqual({ id: "el_bg", kind: "video", loop: true, muted: true });
    expect(of({ id: "el_t", kind: "text", ...at })).toBeNull();
  });

  describe("in a set that moves on by itself", () => {
    const slide = (id: string, advance: number) => ({ lines: [], deck: { slideId: id, advance, plays: { id: "el_v", kind: "video" as const } } }) as unknown as NonNullable<AutoItem["slides"]>[number];
    const item: AutoItem = { id: "deck", slides: [slide("sld_a", 20), slide("sld_b", 5)], autoplay: true, autoNext: null, timer: null, segment: null };
    const on = (over?: Partial<MediaPlayback>): SyncPresenting => ({ itemId: "deck", slide: 0, black: false, ...(over && { playback: playback(over) }) });
    const timing = (presenting: SyncPresenting, before: ReturnType<typeof autoTiming>, now: number) => autoTiming({ presenting, item, next: null, endsAt: null, before, now })!;
    const up = timing(on(), null, T);

    it("the set waits while it's paused, then has what was left of it", () => {
      expect(up.at).toBe(T + 20_000);
      const paused = timing(on({ playing: false, position: 4, at: T + 4000 }), up, T + 4000);
      expect(paused).toMatchObject({ at: null, left: 16_000 });
      expect(timing(on({ playing: true, position: 4, at: T + 60_000 }), paused, T + 60_000).at).toBe(T + 76_000);
    });

    it("moved or played faster, the slide lasts from there", () => {
      expect(timing(on({ position: 15, at: T + 2000 }), up, T + 2000).at).toBe(T + 7000);
      expect(timing(on({ position: 10, at: T + 2000, speed: 2 }), up, T + 2000).at).toBe(T + 7000);
    });
  });
});

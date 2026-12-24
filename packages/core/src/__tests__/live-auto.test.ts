import { describe, expect, it } from "vite-plus/test";
import { autoDue, autoFollowing, autoProgress, autoTiming, countdownEndsAt, type AutoItem } from "../live/auto.js";
import type { SyncPresenting } from "../sync/index.js";

const slide = (advance?: number) => ({ lines: ["x"], deck: { slideId: "s", step: 0, steps: 1, ...(advance !== undefined && { advance }) } }) as unknown as NonNullable<AutoItem["slides"]>[number];
const item = (id: string, over: Partial<AutoItem> = {}): AutoItem => ({ id, slides: [slide()], autoplay: true, autoNext: null, timer: null, segment: null, ...over });
const on = (itemId: string, at = 0, black = false): SyncPresenting => ({ itemId, slide: at, black });
const T = 1_000_000;

describe("autoTiming (issue #895)", () => {
  const deck = item("deck", { slides: [slide(5), slide(8)] });
  const song = item("song");

  it("plays a presentation by its slides' times, and stops on its last", () => {
    expect(autoTiming({ presenting: on("deck"), item: deck, next: song, endsAt: null, before: null, now: T })).toMatchObject({ at: T + 5000, to: { itemId: "deck", slide: 1 } });
    expect(autoTiming({ presenting: on("deck", 1), item: deck, next: song, endsAt: null, before: null, now: T })).toBeNull();
    expect(autoTiming({ presenting: on("deck"), item: { ...deck, autoplay: false }, next: song, endsAt: null, before: null, now: T })).toBeNull();
  });

  it("starts the next item once a presentation's last slide is over", () => {
    const finished = { ...deck, autoNext: { when: "finished" as const } };
    expect(autoTiming({ presenting: on("deck", 1), item: finished, next: song, endsAt: null, before: null, now: T })).toMatchObject({ at: T + 8000, to: { itemId: "song", slide: 0 }, item: true });
    // The last slide has no time: it waits for someone.
    expect(autoTiming({ presenting: on("deck"), item: { ...finished, slides: [slide()] }, next: song, endsAt: null, before: null, now: T })).toBeNull();
    // Nothing follows.
    expect(autoTiming({ presenting: on("deck", 1), item: finished, next: null, endsAt: null, before: null, now: T })).toBeNull();
  });

  it("goes back to the first of photos shown over and over, unless the next item starts once they're finished (issue #906)", () => {
    const photos = { ...deck, loops: true };
    expect(autoTiming({ presenting: on("deck", 1), item: photos, next: song, endsAt: null, before: null, now: T })).toMatchObject({ at: T + 8000, to: { itemId: "deck", slide: 0 } });
    expect(autoTiming({ presenting: on("deck", 1), item: { ...photos, autoNext: { when: "finished" } }, next: song, endsAt: null, before: null, now: T })).toMatchObject({ to: { itemId: "song" }, item: true });
  });

  it("starts the next item a time after this one came up, whatever its slide", () => {
    const text = item("text", { slides: [slide(), slide()], autoNext: { when: "after", seconds: 30 } });
    const first = autoTiming({ presenting: on("text"), item: text, next: song, endsAt: null, before: null, now: T })!;
    const second = autoTiming({ presenting: on("text", 1), item: text, next: song, endsAt: null, before: first, now: T + 10_000 })!;
    expect(second).toMatchObject({ at: T + 30_000, slide: 1 });
  });

  it("waits for the item's countdown, and for it to run", () => {
    const talk = item("talk", { autoNext: { when: "finished" }, timer: { kind: "countdown", duration: 60 } });
    expect(autoTiming({ presenting: on("talk"), item: talk, next: song, endsAt: T + 60_000, before: null, now: T })!.at).toBe(T + 60_000);
    expect(autoTiming({ presenting: on("talk"), item: talk, next: song, endsAt: null, before: null, now: T })).toMatchObject({ at: null, to: { itemId: "song" } });
  });

  it("held or black, the time stands still and goes on from there", () => {
    const base = { item: deck, next: song, endsAt: null };
    const up = autoTiming({ ...base, presenting: on("deck"), before: null, now: T })!;
    const black = autoTiming({ ...base, presenting: on("deck", 0, true), before: up, now: T + 2000 })!;
    expect(black).toMatchObject({ at: null, pausedAt: T + 2000 });
    expect(autoDue(black, on("deck", 0, true), T + 99_000)).toBe(false);
    const back = autoTiming({ ...base, presenting: on("deck"), before: black, now: T + 12_000 })!;
    expect(back.at).toBe(T + 15_000);
    expect(back.pausedAt).toBeUndefined();
    // Moved by hand while held: the new slide has its whole time once it goes on.
    const held = { ...up, at: null, pausedAt: T + 1000, held: true as const };
    const moved = autoTiming({ ...base, item: { ...deck, slides: [slide(5), slide(8), slide()] }, presenting: on("deck", 1), before: held, now: T + 20_000 })!;
    expect(moved).toMatchObject({ at: null, held: true });
    const goesOn = { ...moved };
    delete goesOn.held;
    expect(autoTiming({ ...base, item: { ...deck, slides: [slide(5), slide(8), slide()] }, presenting: on("deck", 1), before: goesOn, now: T + 50_000 })!.at).toBe(T + 58_000);
  });

  it("a segment that repeats goes back to its first item, one presentation to its first slide", () => {
    const loop = { id: "seg", repeats: true };
    const rows = [item("welcome"), item("a", { segment: loop }), item("b", { segment: loop }), item("song")];
    expect(autoFollowing(rows, "a")).toEqual(["b", "a"]);
    expect(autoFollowing(rows, "b")).toEqual(["a", "b"]);
    expect(autoFollowing(rows, "welcome")).toEqual(["a", "b", "song"]);
    const alone = { ...deck, segment: loop };
    expect(autoTiming({ presenting: on("deck", 1), item: alone, next: alone, endsAt: null, before: null, now: T })).toMatchObject({ at: T + 8000, to: { itemId: "deck", slide: 0 }, item: true });
    // One slide has nowhere to go.
    const one = { ...alone, slides: [slide(5)] };
    expect(autoTiming({ presenting: on("deck"), item: one, next: one, endsAt: null, before: null, now: T })).toBeNull();
  });

  it("is due once its time has come, for what's still presented", () => {
    const up = autoTiming({ presenting: on("deck"), item: deck, next: song, endsAt: null, before: null, now: T })!;
    expect(autoDue(up, on("deck"), T + 4999)).toBe(false);
    expect(autoDue(up, on("deck"), T + 5000)).toBe(true);
    expect(autoDue(up, on("deck", 1), T + 5000)).toBe(false);
    expect(autoDue(up, on("song"), T + 5000)).toBe(false);
  });
});

describe("autoProgress", () => {
  const deck = item("deck", { slides: [slide(10), slide()] });
  const base = { item: deck, next: null, endsAt: null };

  it("goes from the slide's start to its move, and stays put while held or black", () => {
    const up = autoTiming({ ...base, presenting: on("deck"), before: null, now: T })!;
    expect([T, T + 2500, T + 10_000, T + 20_000].map((now) => autoProgress(up, up.slideSince, now))).toEqual([0, 0.25, 1, 1]);
    const black = autoTiming({ ...base, presenting: on("deck", 0, true), before: up, now: T + 2500 })!;
    expect(black.left).toBe(7500);
    expect(autoProgress(black, black.slideSince, T + 60_000)).toBe(0.25);
    const back = autoTiming({ ...base, presenting: on("deck"), before: black, now: T + 60_000 })!;
    expect(back.left).toBeUndefined();
    expect(autoProgress(back, back.slideSince, T + 60_000)).toBe(0.25);
  });

  it("has nothing to count while a countdown is paused", () => {
    const talk = item("talk", { autoNext: { when: "finished" }, timer: { kind: "countdown", duration: 60 } });
    const waiting = autoTiming({ presenting: on("talk"), item: talk, next: item("song"), endsAt: null, before: null, now: T })!;
    expect(autoProgress(waiting, waiting.since, T + 5000)).toBeNull();
  });
});

describe("countdownEndsAt", () => {
  it("reads the stage's main countdown, with what already ran", () => {
    const stage = (timer: object | null) => ({ rev: 1, timer, message: null }) as never;
    expect(countdownEndsAt(stage({ kind: "countdown", duration: 60, startedAt: T, elapsed: 10_000 }))).toBe(T + 50_000);
    expect(countdownEndsAt(stage({ kind: "countdown", duration: 60, startedAt: null, elapsed: 0 }))).toBeNull();
    expect(countdownEndsAt(stage({ kind: "count-up", duration: 0, startedAt: T, elapsed: 0 }))).toBeNull();
    expect(countdownEndsAt(null)).toBeNull();
  });
});

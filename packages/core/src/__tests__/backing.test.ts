import { describe, expect, it } from "vite-plus/test";
import { BACKING_PAD_RANGE, arrangeBacking, backingBassNote, type BackingBar } from "../backing/index.js";
import { grooveBar } from "../grooves/index.js";

const bar = (index: number, chords: [number, string][], { passIndex = 0, beats = 4, start = index * 4 } = {}): BackingBar => ({
  index,
  passIndex,
  start,
  beats,
  chords: chords.map(([beat, sounding]) => ({ beat, sounding })),
});

const parts = (notes: ReturnType<typeof arrangeBacking>, part: "pad" | "keys" | "bass") => notes.filter((note) => note.part === part);

describe("backing band (issue #738)", () => {
  it("plays the bass note: the root, or the note after the slash, in the octave above E1", () => {
    expect(backingBassNote("E")).toBe(28);
    expect(backingBassNote("D#m7")).toBe(39);
    expect(backingBassNote("C")).toBe(36);
    expect(backingBassNote("G/B")).toBe(35);
    expect(backingBassNote("N.C.")).toBeNull();
  });

  it("holds each chord on the pad to the next change, voiced close and moved to the nearest notes", () => {
    const notes = arrangeBacking([bar(0, [[1, "C"]]), bar(1, [[1, "F"], [3, "G"]])]);
    const pad = parts(notes, "pad");
    const at = (start: number) => pad.filter((note) => note.start === start);
    expect(at(0).map((note) => note.midi)).toEqual([60, 64, 67]);
    expect(at(0).every((note) => note.length === 4)).toBe(true);
    // F after C: C stays, E to F, G to A.
    expect(at(4).map((note) => note.midi)).toEqual([60, 65, 69]);
    expect(at(6).map((note) => note.length)).toEqual([2, 2, 2]);
    for (const note of pad) expect(note.midi).toBeGreaterThanOrEqual(BACKING_PAD_RANGE[0]);
    for (const note of pad) expect(note.midi).toBeLessThanOrEqual(BACKING_PAD_RANGE[1]);
  });

  it("leaves the slash's bass note to the bass, and a 9th chord's 5th out", () => {
    const pad = parts(arrangeBacking([bar(0, [[1, "G/B"]]), bar(1, [[1, "Cmaj9"]])]), "pad");
    expect(pad.filter((note) => note.start === 0).map((note) => note.midi % 12)).toEqual(expect.arrayContaining([7, 11, 2]));
    expect(pad.filter((note) => note.start === 4).map((note) => note.midi % 12).sort((a, b) => a - b)).toEqual([0, 2, 4, 11]);
  });

  it("without a groove, plays the bass on 1 and the middle of the bar, and on each change", () => {
    const bass = parts(arrangeBacking([bar(0, [[1, "C"]]), bar(1, [[1, "F"], [2.5, "G"]])]), "bass");
    expect(bass.map((note) => [note.start, note.midi])).toEqual([
      [0, 36],
      [2, 36],
      [4, 29],
      // G comes before beat 3: held through it.
      [5.5, 31],
    ]);
    // Each stops a little before the next.
    expect(bass[0]!.length).toBeCloseTo(1.9);
  });

  it("plays the bass with the kick where the bar has a groove, held in a ballad and a Light section", () => {
    const bars = [bar(0, [[1, "C"]]), bar(1, [[1, "Am"]])];
    const pop = grooveBar({ styleId: "pop-rock", variant: "full" }, { index: 0, barInPass: 0, barsInPass: 2, beats: 4 }, null);
    const full = parts(arrangeBacking(bars, [pop, pop]), "bass");
    // pop-rock full's kick: x.....x.x.x..... - steps 0, 6, 8, 10 of 16.
    expect(full.filter((note) => note.bar === 0).map((note) => note.start)).toEqual([0, 1.5, 2, 2.5]);
    const ballad = grooveBar({ styleId: "ballad", variant: "full" }, { index: 0, barInPass: 0, barsInPass: 2, beats: 4 }, null);
    expect(parts(arrangeBacking(bars, [ballad, ballad]), "bass").map((note) => note.start)).toEqual([0, 4]);
    const light = grooveBar({ styleId: "pop-rock", variant: "light" }, { index: 0, barInPass: 0, barsInPass: 2, beats: 4 }, null);
    expect(parts(arrangeBacking(bars, [light, light]), "bass").map((note) => note.start)).toEqual([0, 4]);
  });

  it("plays a section again where it starts, a chord carried into it included", () => {
    const notes = arrangeBacking([bar(0, [[1, "D"]]), bar(1, [], { passIndex: 1 })]);
    expect(parts(notes, "pad").map((note) => note.start)).toEqual([0, 0, 0, 4, 4, 4]);
    expect(parts(notes, "pad").every((note) => note.length === 4)).toBe(true);
  });

  it("is silent before the first chord and on N.C., and counts a bar of its own length", () => {
    const notes = arrangeBacking([bar(0, []), bar(1, [[1, "E"]]), bar(2, [[1, "N.C."]], { beats: 2 }), bar(3, [[1, "A"]], { start: 10 })]);
    expect(notes.some((note) => note.start < 4)).toBe(false);
    expect(notes.some((note) => note.start >= 8 && note.start < 10)).toBe(false);
    expect(parts(notes, "pad").filter((note) => note.start === 4).every((note) => note.length === 4)).toBe(true);
    expect(parts(notes, "bass").map((note) => note.start)).toEqual([4, 6, 10, 12]);
  });

  it("holds a pushed chord through the beat it anticipates", () => {
    const bars = [bar(0, [[1, "C"], [4.5, "F"]]), bar(1, [])];
    const bass = parts(arrangeBacking(bars), "bass");
    expect(bass.map((note) => [note.start, note.midi])).toEqual([
      [0, 36],
      [2, 36],
      [3.5, 29],
      [6, 29],
    ]);
  });

  it("plays the keys: the chord above middle C, its bass note under it on a change, by the groove's variation", () => {
    const bars = [bar(0, [[1, "C"]]), bar(1, [[1, "G/B"]])];
    const keys = (variant?: "light" | "simple" | "full") => {
      const groove = variant ? grooveBar({ styleId: "pop-rock", variant }, { index: 0, barInPass: 0, barsInPass: 2, beats: 4 }, null) : null;
      return parts(arrangeBacking(bars, [groove, groove]), "keys");
    };
    const plain = keys();
    // Without a groove: 1 and 3; on a change, the bass note too (C3 under C, B2 under G/B).
    expect([...new Set(plain.map((note) => note.start))]).toEqual([0, 2, 4, 6]);
    expect(plain.filter((note) => note.start === 0).map((note) => note.midi)).toEqual([48, 64, 67, 72]);
    expect(plain.find((note) => note.start === 4 && note.midi < 60)?.midi).toBe(47);
    expect(plain.find((note) => note.midi === 48)?.length).toBeCloseTo(3.95);
    expect(plain.filter((note) => note.start === 2).every((note) => note.midi >= 60)).toBe(true);
    expect([...new Set(keys("light").map((note) => note.start))]).toEqual([0, 4]);
    expect([...new Set(keys("full").map((note) => note.start))]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("plays 6/8 bars on 1 and 4 without a groove", () => {
    const bass = parts(arrangeBacking([bar(0, [[1, "G"]], { beats: 6 })]), "bass");
    expect(bass.map((note) => note.start)).toEqual([0, 3]);
  });
});

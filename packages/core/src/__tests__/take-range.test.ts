import { describe, expect, it } from "vite-plus/test";
import { takeRange } from "../index.js";

// 120 BPM in 4/4: a bar is 2 s; the first beat at 0.5 s.
const beat = { tempo: 120, beatsPerBar: 4, firstBeat: 0.5 };
const base = { intoMultitrack: true, extent: "song" as const, cue: undefined, nextCueAt: null, beat, fromBar: 1, planLead: 2, barLength: 2 };

describe("takeRange (issue #365)", () => {
  it("records a new multitrack whole, after the plan's count-in", () => {
    expect(takeRange({ ...base, intoMultitrack: false, extent: "section", cue: { at: 10 } })).toEqual({ from: 0, to: null, lead: 2, named: null });
  });
  it("records a section from its cue to the next, a bar of the music before it (none at the very start)", () => {
    expect(takeRange({ ...base, extent: "section", cue: { at: 10 }, nextCueAt: 20 })).toEqual({ from: 10, to: 20, lead: 2, named: "section" });
    expect(takeRange({ ...base, extent: "section", cue: { at: 0 }, nextCueAt: null })).toEqual({ from: 0, to: null, lead: 0, named: "section" });
  });
  it("punches in from a bar, named past the first", () => {
    expect(takeRange({ ...base, extent: "bar", fromBar: 3 })).toEqual({ from: 4.5, to: null, lead: 2, named: "bar" });
    expect(takeRange({ ...base, extent: "bar", fromBar: 1 })).toEqual({ from: 0, to: null, lead: 1.5, named: null });
  });
  it("records the whole song from its first beat, or a section or bar it can't place", () => {
    expect(takeRange(base)).toEqual({ from: 0, to: null, lead: 1.5, named: null });
    expect(takeRange({ ...base, extent: "section" })).toEqual({ from: 0, to: null, lead: 1.5, named: null });
    expect(takeRange({ ...base, extent: "bar", beat: null })).toEqual({ from: 0, to: null, lead: 0, named: null });
  });
});

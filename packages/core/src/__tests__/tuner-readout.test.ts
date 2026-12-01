import { describe, expect, it } from "vite-plus/test";
import { stringLetter, tunerFlats, tunerReadout, tuningChoices } from "../tuner/index.js";

const options = { inTuneCents: 2, precision: "tenth" as const };

describe("tunerReadout", () => {
  it("shows nothing without a reading", () => {
    expect(tunerReadout(null, options)).toEqual({ inTune: false, cents: 0, centsText: "", tone: "near" });
  });

  it("is in tune within the cents given, only while live", () => {
    expect(tunerReadout({ cents: 1.5, live: true }, options)).toMatchObject({ inTune: true, tone: "inTune", centsText: "+1.5" });
    expect(tunerReadout({ cents: 1.5, live: false }, options)).toMatchObject({ inTune: false, tone: "near" });
    expect(tunerReadout({ cents: -2, live: true }, options)).toMatchObject({ inTune: false, centsText: "-2.0" });
  });

  it("holds cents within ±50 and calls past 30 far", () => {
    expect(tunerReadout({ cents: 72, live: true }, options)).toMatchObject({ cents: 50, centsText: "+50.0", tone: "far" });
    expect(tunerReadout({ cents: -30, live: true }, options)).toMatchObject({ tone: "near" });
    expect(tunerReadout({ cents: -30.1, live: true }, options)).toMatchObject({ tone: "far" });
  });

  it("rounds to whole cents when asked", () => {
    expect(tunerReadout({ cents: 12.6, live: true }, { ...options, precision: "whole" }).centsText).toBe("+13");
    expect(tunerReadout({ cents: 0, live: true }, { ...options, precision: "whole" }).centsText).toBe("0");
  });
});

describe("tunerFlats", () => {
  it("names notes in flats for flat keys or flat strings", () => {
    expect(tunerFlats(0, ["E2", "A2"])).toBe(false);
    expect(tunerFlats(3, null)).toBe(true);
    expect(tunerFlats(7, ["Eb2", "Ab2"])).toBe(true);
    expect(tunerFlats(6, undefined)).toBe(false);
  });
});

describe("stringLetter", () => {
  it("drops the octave", () => {
    expect(stringLetter("Eb4")).toBe("Eb");
    expect(stringLetter("C-1")).toBe("C");
    expect(stringLetter("G")).toBe("G");
  });
});

describe("tuningChoices", () => {
  const standard = { id: "standard" };
  const drop = { id: "drop-d" };
  it("lists the instrument's tunings, and one of the player's own after them", () => {
    expect(tuningChoices([standard, drop], drop)).toEqual([standard, drop]);
    expect(tuningChoices([standard, drop], { id: "custom:x" })).toEqual([standard, drop, { id: "custom:x" }]);
  });
});

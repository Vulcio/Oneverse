import { describe, expect, it } from "vite-plus/test";
import { POINTS_MAX, SyncPointedSchema } from "../index.js";

const ok = (point: unknown, slide: unknown = "sld_a") => SyncPointedSchema.safeParse({ slide, point }).success;

describe("Pointing at a slide (issue #890)", () => {
  it("takes places on the slide, a few at a time, and nothing else", () => {
    expect(ok({ kind: "laser", places: [[0, 1], [0.5, 0.25]] })).toBe(true);
    expect(ok({ kind: "laser", places: [] })).toBe(true);
    expect(ok({ kind: "line", line: "a", places: [] })).toBe(false);
    expect(ok({ kind: "press", place: [0.5, 1.2] })).toBe(false);
    expect(ok({ kind: "press", place: [0.5, Number.NaN] })).toBe(false);
    expect(ok({ kind: "laser", places: Array.from({ length: POINTS_MAX + 1 }, () => [0, 0]) })).toBe(false);
    expect(ok({ kind: "wipe", html: "<b>" })).toBe(false);
    expect(ok({ kind: "wipe" }, "x".repeat(65))).toBe(false);
  });
});

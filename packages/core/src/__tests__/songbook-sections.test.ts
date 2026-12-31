import { describe, expect, it } from "vite-plus/test";
import { computeSectionLabel, sectionRange, sectionsWithoutImages, validateSongbookSections } from "../songbook-sections/index.js";

describe("a songbook's volumes", () => {
  it("lets the last one have no end (issue #1065)", () => {
    const sections = validateSongbookSections([{ label: "JEM4", start: 1000, end: 1200 }, { label: "JEM5", start: 1201 }]);
    expect(sections[1]).toEqual({ label: "JEM5", start: 1201, end: null });
    expect(computeSectionLabel("1200", sections)).toBe("JEM4");
    expect(computeSectionLabel("1201", sections)).toBe("JEM5");
    expect(computeSectionLabel("99999", sections)).toBe("JEM5");
    expect(sections.map(sectionRange)).toEqual(["1000–1200", "1201+"]);
  });

  it("ends it just before the next one, in whatever order they come", () => {
    const next = { label: "JEM6", start: 1500, end: null };
    const open = { label: "JEM5", start: 1201, end: null };
    const closed = { label: "JEM5", start: 1201, end: 1499 };
    expect(validateSongbookSections([open, next])).toEqual([closed, next]);
    expect(validateSongbookSections([next, open])).toEqual([next, closed]);
  });

  it("still refuses volumes that share a number", () => {
    expect(() => validateSongbookSections([{ label: "A", start: 1, end: 10 }, { label: "B", start: 10 }])).toThrow('"A" and "B" overlap');
    expect(() => validateSongbookSections([{ label: "A", start: 5 }, { label: "B", start: 5 }])).toThrow("overlap");
    expect(() => validateSongbookSections([{ label: "A", start: 5, end: "9" }])).toThrow("end must be an integer");
  });

  it("keeps a section's picture, by its key, and leaves it out of files (issue #1075)", () => {
    const image = "a1".repeat(32);
    const sections = validateSongbookSections([{ label: "JEM1", start: 1, end: 371, image }, { label: "JEM5", start: 1201, image: null }]);
    expect(sections).toEqual([{ label: "JEM1", start: 1, end: 371, image }, { label: "JEM5", start: 1201, end: null }]);
    expect(sectionsWithoutImages(sections)[0]).toEqual({ label: "JEM1", start: 1, end: 371 });
    expect(() => validateSongbookSections([{ label: "JEM1", start: 1, end: 2, image: "https://example.org/a.png" }])).toThrow(/image/);
  });
});

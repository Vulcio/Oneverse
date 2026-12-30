import { describe, expect, it } from "vite-plus/test";
import { parseSheetReport, placesToCheck, readSheetReport, sheetStem } from "../sheet-report/index.js";

const report = {
  version: 1,
  source: "picture",
  musicxml: "0217-Nous.musicxml",
  bars: [{ bar: 0, page: 1, box: [0.07, 0.14, 0.29, 0.12] }, { bar: 1 }],
  places: [
    { kind: "bar-length", check: true, message: "bar 12: adds up to 3 beats, not 4", values: { beats: 3, expected: 4 }, part: "P1", staff: 1, bar: 11, page: 1, box: [0.4, 0.3, 0.2, 0.03] },
    { kind: "bar-changed", check: false, message: "bar 1: cut into two bars", bars: [0, 3] },
  ],
};

describe("a converter's report (issue #1057)", () => {
  it("is read, with how many places to check", () => {
    const read = readSheetReport(report)!;
    expect(read.places).toHaveLength(2);
    expect(placesToCheck(read)).toBe(1);
    expect(read.converter).toBeUndefined();
  });
  it("says what made it, its version as text", () => {
    expect(readSheetReport({ ...report, converter: { name: "jem2xml", version: 14 }, corrected: true })).toMatchObject({ converter: { name: "jem2xml", version: "14" }, corrected: true });
  });
  it("is null when it isn't one: another version, a box off the page, not JSON", () => {
    expect(readSheetReport({ ...report, version: 2 })).toBeNull();
    expect(readSheetReport({ ...report, bars: [{ bar: 0, page: 1, box: [0, 0, 2, 1] }] })).toBeNull();
    expect(parseSheetReport("{")).toBeNull();
    expect(parseSheetReport(`\uFEFF${JSON.stringify(report)}`)).not.toBeNull();
  });
  it("shares its name with its sheet, whatever the case", () => {
    expect(sheetStem("0217-Nous.Review.json")).toBe("0217-nous");
    expect(sheetStem("0217-Nous.musicxml")).toBe("0217-nous");
  });
});

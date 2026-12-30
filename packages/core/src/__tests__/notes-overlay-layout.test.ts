import { describe, expect, it } from "vite-plus/test";
import { NOTE_ROW_GAP, noteMarginWidth, placeInRows, rowsRoom, stackInMargin, type NoteRow } from "../notes/index.js";

describe("notes over a chart (issue #264)", () => {
  it("gives the margin its full width, narrower when room is short, none under 180", () => {
    expect(noteMarginWidth(1200)).toBe(256);
    expect(noteMarginWidth(600)).toBe(220);
    expect(noteMarginWidth(560)).toBe(180);
    expect(noteMarginWidth(559)).toBeNull();
  });

  it("puts notes under a line side by side, in a new row when they'd overlap", () => {
    const rows: NoteRow[] = [];
    expect(placeInRows(rows, 10, { width: 100, height: 20 }, 800)).toEqual({ x: 10, top: 0 });
    // Overlapping the first: a second row, under it.
    expect(placeInRows(rows, 50, { width: 100, height: 30 }, 800)).toEqual({ x: 50, top: 20 + NOTE_ROW_GAP });
    // Far enough right of the first: beside it, in the first row.
    expect(placeInRows(rows, 122, { width: 50, height: 24 }, 800)).toEqual({ x: 122, top: 0 });
    expect(rows).toEqual([{ right: 172, height: 24 }, { right: 150, height: 30 }]);
    expect(rowsRoom(rows)).toBe(24 + 30 + 2 * NOTE_ROW_GAP + 2);
  });

  it("keeps a note under a line on the chart", () => {
    expect(placeInRows([], 760, { width: 100, height: 20 }, 800).x).toBe(700);
    expect(placeInRows([], -5, { width: 100, height: 20 }, 800).x).toBe(0);
  });

  it("stacks margin notes level with what they're on, top to bottom, numbered in that order", () => {
    const stacked = stackInMargin([
      { id: "b", y: 100, height: 40 },
      { id: "a", y: -10, height: 30 },
      { id: "c", y: 110, height: 20 },
    ]);
    expect(stacked.map(({ id, top, number }) => ({ id, top, number }))).toEqual([
      { id: "a", top: 0, number: 1 },
      { id: "b", top: 100, number: 2 },
      { id: "c", top: 146, number: 3 },
    ]);
  });
});

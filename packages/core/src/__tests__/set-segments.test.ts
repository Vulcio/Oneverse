import { describe, expect, it } from "vite-plus/test";
import { canEditSetItem, editableSegments, reordersOnly, moveSetRow, setRowBeside, segmentsAfterReorder, setFromRows, setRows } from "../sets/segments.js";

const segments = [
  { id: "W", name: "Worship" },
  { id: "P", name: "Open prayer" },
  { id: "M", name: "Message" },
];
const items = [{ id: "a" }, { id: "b", segmentId: "W" }, { id: "c", segmentId: "W" }, { id: "d", segmentId: "M" }];
const ids = (rows: { id: string }[]) => rows.map((row) => row.id).join("");

describe("a set in segments", () => {
  it("reads as headings with their items, an empty one among them", () => {
    expect(ids(setRows({ items, segments }))).toBe("aWbcPMd");
  });
  it("is one list without any, as an older set or one whose segment is unknown", () => {
    expect(ids(setRows({ items: [{ id: "a" }, { id: "b", segmentId: "gone" }] }))).toBe("ab");
  });
  it("puts an item in the segment of the heading above it", () => {
    const rows = moveSetRow(setRows({ items, segments }), "b", "P");
    expect(ids(rows)).toBe("aWcPbMd");
    expect(setFromRows(rows).items.find((item) => item.id === "b")?.segmentId).toBe("P");
    expect(setFromRows(moveSetRow(rows, "b", "a")).items[0]).toEqual({ id: "b", segmentId: null });
  });
  it("moves a segment with everything in it, past another, never above what's in none", () => {
    const rows = setRows({ items, segments });
    expect(ids(moveSetRow(rows, "W", "d"))).toBe("aPMdWbc");
    expect(ids(moveSetRow(rows, "M", "b"))).toBe("aMdWbcP");
    expect(ids(moveSetRow(rows, "M", "a"))).toBe("aMdWbcP");
  });
  it("moves an empty segment as a line: what's under it goes in it", () => {
    const rows = moveSetRow(setRows({ items, segments }), "P", "c");
    expect(ids(rows)).toBe("aWbPcMd");
    expect(setFromRows(rows).items.find((item) => item.id === "c")?.segmentId).toBe("P");
  });
  it("one place up or down", () => {
    const rows = setRows({ items, segments });
    const step = (id: string, by: -1 | 1) => {
      const beside = setRowBeside(rows, id, by);
      return beside && ids(moveSetRow(rows, id, beside));
    };
    expect(step("d", -1)).toBe("aWbcPdM");
    expect(step("M", -1)).toBe("aWbcMdP");
    expect(step("W", 1)).toBe("aPWbcMd");
    expect(step("W", -1)).toBe(null);
    expect(step("P", -1)).toBe("aWbPcMd");
    expect(step("d", 1)).toBe(null);
  });
  it("keeps the segments of items reordered on their own, but the ones moved past others", () => {
    const of = (order: string) => segmentsAfterReorder(order.split("").map((id) => items.find((item) => item.id === id)!), segments);
    expect(of("abcd")).toEqual([null, "W", "W", "M"]);
    expect(of("acbd")).toEqual([null, "W", "W", "M"]);
    expect(of("dabc")).toEqual([null, null, "W", "W"]);
    expect(of("acdb")).toEqual([null, "W", "M", "M"]);
  });
});

describe("a segment that belongs to a team", () => {
  const segments = [{ id: "W", name: "Worship" }, { id: "N", name: "News", canEdit: true }];
  const set = { canEdit: false, segments, items: [{ id: "a", segmentId: null }, { id: "b", segmentId: "W" }, { id: "c", segmentId: "N" }, { id: "d", segmentId: "N" }] };
  const theirs = new Set(["N"]);

  it("is what its editors change", () => {
    expect(editableSegments(set).map((one) => one.id)).toEqual(["N"]);
    expect(set.items.filter((item) => canEditSetItem(set, item)).map((item) => item.id)).toEqual(["c", "d"]);
    expect(editableSegments({ ...set, canEdit: true })).toHaveLength(2);
    expect(canEditSetItem({ canEdit: true }, { segmentId: null })).toBe(true);
  });

  it("keeps what's in it when they put it in order", () => {
    const [a, b, c, d] = set.items as [Item, Item, Item, Item];
    expect(reordersOnly(set, { segments, items: [a, b, d, c] }, theirs)).toBe(true);
    expect(reordersOnly(set, { segments, items: [b, a, c, d] }, theirs)).toBe(false);
    expect(reordersOnly(set, { segments, items: [a, b, { ...c, segmentId: "W" }, d] }, theirs)).toBe(false);
    expect(reordersOnly(set, { segments, items: [a, { ...b, segmentId: "N" }, c, d] }, theirs)).toBe(false);
    expect(reordersOnly(set, { segments: [...segments].reverse(), items: [a, c, d, b] }, theirs)).toBe(false);
  });
});
type Item = { id: string; segmentId: string | null };

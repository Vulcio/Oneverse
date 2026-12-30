import { describe, expect, it } from "vite-plus/test";
import { entriesToStart, eventTypesByName, markAlreadyRecorded, missingSongNote, missingSongs, outcomeCounts, publicRow, rowRefusal, rowResult, rowsToWrite, type ImportRow, type PendingEntry } from "./play-rows.js";

const TODAY = "2026-06-01";
const fresh = (row = 1, date = "2026-05-03"): ImportRow => ({ row, date, outcome: "matched" });
const song = { id: "s1", title: "Holy Holy", workId: "w1", ccli: "123" };
const pending: PendingEntry = { songbookId: "b1", songbook: "JEM", catalogEntryId: "c1", number: "0850", title: "Alléluia" };
const types = eventTypesByName([
  { id: "org", name: "Sunday service", teamId: null },
  { id: "team", name: "Sunday Service", teamId: "t1" },
]);

describe("rowRefusal (issue #1028): rows refused before a song is looked for", () => {
  it("needs a real past date", () => {
    expect(rowRefusal({ date: "3/5/2026", title: "x" }, TODAY)).toBe("date must be YYYY-MM-DD");
    expect(rowRefusal({ date: "2026-02-31x", title: "x" }, TODAY)).toBe("date must be YYYY-MM-DD");
    expect(rowRefusal({ date: TODAY, title: "x" }, TODAY)).toBe("only past dates can be recorded");
  });
  it("needs something to find a song by", () => {
    expect(rowRefusal({ date: "2026-05-03", title: "  ", ccli: " " }, TODAY)).toBe("a row needs a songId, a songbook number, a ccli or a title");
    expect(rowRefusal({ date: "2026-05-03", songbook: "JEM 850" }, TODAY)).toBeNull();
  });
});

describe("eventTypesByName", () => {
  it("prefers the team's own type over its organisation's of the same name", () => {
    expect(types.get("sunday service")?.id).toBe("team");
  });
});

describe("rowResult: what a row comes to once its song was looked for", () => {
  it("keeps a matched song with its event type, key and position", () => {
    const result = rowResult(fresh(), { date: "2026-05-03", title: "holy holy", eventType: "sunday SERVICE", key: " G ", position: 2 }, { song, by: "title" }, types);
    expect(result).toMatchObject({ outcome: "matched", song: { id: "s1", matchedBy: "title" }, eventType: { id: "team", name: "Sunday Service" } });
    expect(result.data).toEqual({ songVersionId: "s1", workId: "w1", title: "Holy Holy", ccli: "123", typeId: "team", typeName: "Sunday Service", key: "G", position: 2, date: new Date("2026-05-03T00:00:00Z") });
  });
  it("names an event type it doesn't know as written", () => {
    expect(rowResult(fresh(), { date: "2026-05-03", title: "x", eventType: "Youth" }, { song, by: "id" }, types).eventType).toEqual({ id: null, name: "Youth" });
  });
  it("starts a catalogue entry no one has started", () => {
    const result = rowResult(fresh(), { date: "2026-05-03", songbook: "JEM 850" }, { song: null, pending }, types);
    expect(result).toMatchObject({ outcome: "fromCatalog", pending, catalogEntry: { songbookId: "b1", number: "0850", title: "Alléluia" } });
    expect(result.data?.title).toBe("Alléluia");
  });
  it("keeps an unmatched row by its title, songbook number or CCLI number", () => {
    const unmatched = (row: Parameters<typeof rowResult>[1]) => rowResult(fresh(), row, { song: null, candidates: [] }, types);
    expect(unmatched({ date: "2026-05-03", title: " Amazing ", artist: " Newton " })).toMatchObject({ outcome: "unmatched", candidates: [], asked: { artist: "Newton", songbook: null }, data: { title: "Amazing" } });
    expect(unmatched({ date: "2026-05-03", songbook: "ATG 30" }).data?.title).toBe("ATG 30");
    expect(unmatched({ date: "2026-05-03", ccli: "12-34" }).data).toMatchObject({ title: "CCLI 1234", ccli: "1234" });
  });
  it("refuses what the match refused", () => {
    expect(rowResult(fresh(), { date: "2026-05-03", songId: "nope" }, { refused: "no song nope the person can see" }, types)).toMatchObject({ outcome: "refused", reason: "no song nope the person can see" });
  });
});

describe("what's written, and what's left out", () => {
  const rows = () => {
    const a = rowResult(fresh(1), { date: "2026-05-03", title: "Holy Holy" }, { song, by: "title" }, types);
    const b = rowResult(fresh(2), { date: "2026-05-03", title: "holy holy" }, { song, by: "title" }, types);
    const c = rowResult(fresh(3, "2026-05-10"), { date: "2026-05-10", title: "Unknown song!" }, { song: null, candidates: [] }, types);
    const d = rowResult(fresh(4, "2026-05-10"), { date: "2026-05-10", songbook: "JEM 850" }, { song: null, pending }, types);
    const e = rowResult(fresh(5, "2026-05-17"), { date: "2026-05-17", title: "unknown SONG" }, { song: null, candidates: [] }, types);
    return [a, b, c, d, e];
  };
  it("leaves out what the record has, and a row twice in the import", () => {
    const results = rows();
    markAlreadyRecorded(results, [{ date: new Date("2026-05-10T00:00:00Z"), workId: null, title: "unknown song" }]);
    expect(results.map((one) => one.outcome)).toEqual(["matched", "alreadyRecorded", "alreadyRecorded", "fromCatalog", "unmatched"]);
    expect(results[1]!.data).toBeUndefined();
    expect(outcomeCounts(results)).toEqual({ matched: 1, fromCatalog: 1, unmatched: 1, alreadyRecorded: 2, refused: 0 });
  });
  it("writes unmatched rows unless skipped, and starts each catalogue entry once", () => {
    const results = rows();
    markAlreadyRecorded(results, []);
    expect(rowsToWrite(results, false).map((one) => one.row)).toEqual([1, 3, 4, 5]);
    expect(rowsToWrite(results, true).map((one) => one.row)).toEqual([1, 4]);
    expect([...entriesToStart(rowsToWrite(results, false)).keys()]).toEqual(["c1"]);
    expect(publicRow(results[3]!)).not.toHaveProperty("pending");
  });
  it("asks once for each song not in Songverse, saying how often it was sung", () => {
    const results = rows();
    markAlreadyRecorded(results, []);
    const missing = missingSongs(results);
    expect([...missing.keys()]).toEqual(["unknown song"]);
    expect(missing.get("unknown song")).toMatchObject({ title: "Unknown song!", dates: ["2026-05-10", "2026-05-17"] });
    expect(missingSongNote(missing.get("unknown song")!)).toBe("Sung 2 times, 2026-05-10 to 2026-05-17 (imported past plays)");
    expect(missingSongNote({ songbook: "JEM 12", dates: ["2026-01-04"] })).toBe("JEM 12 · Sung 1 time, 2026-01-04 (imported past plays)");
  });
});

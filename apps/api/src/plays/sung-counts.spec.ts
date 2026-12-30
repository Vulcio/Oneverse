import { describe, expect, it } from "vite-plus/test";
import { firstSungIn, monthsBefore, songDates, sungCounts, sungInOrder, type PlayCounted } from "./sung-counts.js";

const play = (workId: string | null, day: string, title = workId ?? "?"): PlayCounted => ({ workId, songVersionId: workId && `v-${workId}`, title, date: new Date(`${day}T00:00:00Z`) });
const same = (id: string) => id;

describe("songDates (issue #1077): plays put together by song", () => {
  it("counts a date once, whichever teams played it", () => {
    expect(songDates([play("a", "2026-03-01"), play("a", "2026-03-01"), play("a", "2026-02-01")], same).get("a")!.dates).toEqual(["2026-02-01", "2026-03-01"]);
  });
  it("makes one song of the copies of a catalogue number, the version sung last standing for it", () => {
    const songs = songDates([play("a", "2026-03-01"), play("b", "2026-04-01")], () => "root");
    expect([...songs.keys()]).toEqual(["root"]);
    expect(songs.get("root")).toMatchObject({ dates: ["2026-03-01", "2026-04-01"], songVersionId: "v-b" });
  });
  it("goes by title for a song that isn't in Songverse", () => {
    expect(songDates([play(null, "2026-03-01", "Reflets"), play(null, "2026-04-01", "reflets ")], same).size).toBe(1);
  });
});

describe("sungCounts", () => {
  it("counts 6 and 12 months back from the day given", () => {
    expect(sungCounts(["2024-01-07", "2026-01-04", "2026-08-02", "2026-12-20"], "2026-12-30", "2020-02-02")).toEqual({
      last6Months: 2, last12Months: 3, total: 4, first: "2024-01-07", last: "2026-12-20", isNew: false, since: "2020-02-02",
    });
  });
  it("says a song never sung is new, but not in a record that has just begun", () => {
    expect(sungCounts([], "2026-12-30", "2020-02-02").isNew).toBe(true);
    expect(sungCounts([], "2026-12-30", "2026-12-01").isNew).toBe(false);
  });
});

describe("sungInOrder", () => {
  const songs = songDates([play("often", "2026-10-04"), play("often", "2026-11-01"), play("once", "2026-12-06"), play("old", "2024-01-07"), play("old", "2024-02-04"), play("older", "2023-01-01")], same);
  it("lists the most sung in 12 months first", () => expect(sungInOrder(songs, "most", "2026-12-30")).toEqual(["often", "once"]));
  it("lists those not sung in 6 months, the most sung before first", () => expect(sungInOrder(songs, "notLately", "2026-12-30")).toEqual(["old", "older"]));
});

it("monthsBefore stays in the month it lands in", () => {
  expect(monthsBefore("2026-08-31", 6)).toBe("2026-02-28");
  expect(monthsBefore("2026-01-15", 3)).toBe("2025-10-15");
});

it("firstSungIn leaves out what was first written down as the record began", () => {
  const song = { dates: ["2020-02-09"], title: "x", songVersionId: null };
  expect(firstSungIn(song, "2020-01-01", "2020-02-02")).toBe(false);
  expect(firstSungIn({ ...song, dates: ["2020-06-07"] }, "2020-01-01", "2020-02-02")).toBe(true);
});

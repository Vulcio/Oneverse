import { describe, expect, it } from "vite-plus/test";
import type { ArchiveAttachment, ArchiveNote, ArchiveSong } from "./archive-format.js";
import { attachmentData, freeName, matchingTagIds, noteContent, noteWhere, parentsFirst, setEventDate, setFingerprint, setItemCommon, usableIdentifiers, visibilityFor, type Owner, type ServerTag } from "./archive-import-rules.js";

const mine: Owner = { ownerScope: "USER", ownerUserId: "u1", ownerTeamId: null };
const team: Owner = { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: "t1" };

describe("visibilityFor", () => {
  it("keeps what isn't a team's as it was", () => {
    expect(visibilityFor(mine, "SHARED", null, new Set())).toEqual({ visibility: "SHARED", visibleToTeamId: null });
  });
  it("gives a team's to the owner's team, else to the archive's if the importer's in it, else private", () => {
    expect(visibilityFor(team, "TEAM", "old", new Set())).toEqual({ visibility: "TEAM", visibleToTeamId: "t1" });
    expect(visibilityFor(mine, "TEAM", "t9", new Set(["t9"]))).toEqual({ visibility: "TEAM", visibleToTeamId: "t9" });
    expect(visibilityFor(mine, "TEAM", "t9", new Set())).toEqual({ visibility: "PRIVATE", visibleToTeamId: null });
  });
});

describe("matchingTagIds", () => {
  const tag = (id: string, more: Partial<ServerTag>): ServerTag => ({ id, slug: id, label: id, scope: "GLOBAL", ownerUserId: null, ownerTeamId: null, isApproved: true, ...more });
  const tags = [tag("praise", {}), tag("pending", { isApproved: false }), tag("theirs", { scope: "USER", ownerUserId: "u2" }), tag("own", { scope: "USER", ownerUserId: "u1", label: "Own Tag" })];
  it("matches approved global tags and the owner's own, by slug or label, once each", () => {
    expect(matchingTagIds(tags, mine, [{ slug: "praise", label: "x" }, { slug: "x", label: "own tag" }, { slug: "praise", label: "Praise" }])).toEqual(["praise", "own"]);
  });
  it("leaves out tags waiting for approval and someone else's", () => {
    expect(matchingTagIds(tags, mine, [{ slug: "pending", label: "pending" }, { slug: "theirs", label: "theirs" }])).toEqual([]);
  });
});

describe("usableIdentifiers", () => {
  it("keeps the first of each type the server knows", () => {
    const identifiers = [
      { type: "CCLI", value: "1" },
      { type: "CCLI", value: "2" },
      { type: "NOT_A_TYPE", value: "3" },
      { type: "ISRC", value: "4" },
    ] as ArchiveSong["identifiers"];
    expect(usableIdentifiers(identifiers).map((one) => one.value)).toEqual(["1", "4"]);
  });
});

describe("noteWhere", () => {
  const note = (more: Partial<ArchiveNote>) => ({ songId: "s1", place: "SONG", mine: true, content: "Slower", ...more }) as ArchiveNote;
  const into = { personal: false, importerTeams: new Set(["t9"]), songbookIds: new Map([["b1", "B1"]]), setIds: new Map([["x1", "X1"]]), songsHeld: new Map([["s1", "S1"]]) };
  const none = { teamId: null, songbookId: null, setlistId: null };
  it("keeps one's own notes, or anyone's into a person's own", () => {
    expect(noteWhere(note({ place: "ME" }), team, into)).toEqual({ place: "ME", ...none });
    expect(noteWhere(note({ place: "ME", mine: false }), team, into)).toBeNull();
    expect(noteWhere(note({ place: "ME", mine: false }), mine, { ...into, personal: true })).toEqual({ place: "ME", ...none });
  });
  it("puts a team's note on the owner's team, the archive's the importer is in, or the importer's own", () => {
    expect(noteWhere(note({ place: "TEAM", teamId: "old" }), team, into)).toEqual({ place: "TEAM", ...none, teamId: "t1" });
    expect(noteWhere(note({ place: "TEAM", teamId: "t9" }), mine, into)).toEqual({ place: "TEAM", ...none, teamId: "t9" });
    expect(noteWhere(note({ place: "TEAM", teamId: "t5" }), mine, into)).toEqual({ place: "ME", ...none });
  });
  it("follows a songbook, a set or a song only when the archive brought it", () => {
    expect(noteWhere(note({ place: "SONGBOOK", songbookId: "b1" }), mine, into)).toEqual({ place: "SONGBOOK", ...none, songbookId: "B1" });
    expect(noteWhere(note({ place: "SONGBOOK", songbookId: "b2" }), mine, into)).toBeNull();
    expect(noteWhere(note({ place: "SET", setId: "x1" }), mine, into)).toEqual({ place: "SET", ...none, setlistId: "X1" });
    expect(noteWhere(note({ place: "SONG" }), mine, into)).toEqual({ place: "SONG", ...none });
    expect(noteWhere(note({ place: "SONG", songId: "s2" }), mine, into)).toBeNull();
  });
  it("says who wrote another's note", () => {
    expect(noteContent(note({ mine: false, authorName: "Ana" }))).toBe("Ana: Slower");
    expect(noteContent(note({ mine: true, authorName: "Ana" }))).toBe("Slower");
  });
});

describe("sets", () => {
  it("keeps how an item moves on by itself, when it can be read (issue #895)", () => {
    const item = { transposeSteps: 0, transitionChords: [], autoplay: false };
    expect(setItemCommon({ ...item, autoNext: { when: "after", seconds: 30 } } as never)).toMatchObject({ autoplay: false, autoNext: { when: "after", seconds: 30 } });
    expect(setItemCommon({ ...item, autoNext: { when: "tomorrow" } } as never)).not.toHaveProperty("autoNext");
  });

  it("keeps only transition chords a set's own would take", () => {
    const common = setItemCommon({ transposeSteps: 0, transitionChords: ["4", "5/7", "G", "b7sus"] } as never);
    expect(common.transitionChords).toEqual(["4", "5/7", "b7sus"]);
    expect("timer" in common).toBe(false);
  });
  it("reads a date, or none", () => {
    expect(setEventDate("2026-12-06")?.toISOString()).toBe("2026-12-06T00:00:00.000Z");
    expect(setEventDate("6/12/2026")).toBeNull();
    expect(setEventDate(null)).toBeNull();
  });
  it("compares items whatever the order of their JSON's keys", () => {
    expect(setFingerprint([{ kind: "TEXT", text: { title: "A", body: "B" } }])).toBe(setFingerprint([{ kind: "TEXT", songVersionId: null, text: { body: "B", title: "A" } }]));
    expect(setFingerprint([{ kind: "SONG", songVersionId: "a" }])).not.toBe(setFingerprint([{ kind: "SONG", songVersionId: "b" }]));
  });
});

describe("names and order", () => {
  it("finds a free name", () => {
    expect(freeName("Sunday", [])).toBe("Sunday");
    expect(freeName("Sunday", ["Sunday", "Sunday (imported)"])).toBe("Sunday (imported 2)");
  });
  it("puts a song's original before it", () => {
    const songs = [{ id: "b", parentId: "a" }, { id: "a" }, { id: "c", parentId: "missing" }] as ArchiveSong[];
    expect(parentsFirst(songs).map((song) => song.id)).toEqual(["a", "b", "c"]);
  });
});

describe("attachmentData: a converted sheet's report (issue #1057)", () => {
  const sheet = { id: "a1", type: "MUSICXML", filename: "7.musicxml", mimeType: "application/xml", sha256: "a".repeat(64), sizeBytes: 3, locked: false, origin: "UPLOADED", detected: [], recordingFreeIntro: false, recordingBeats: [], recordingDownbeats: [], otherTake: false, visibility: "SONG" } as ArchiveAttachment;
  const data = (sheetReport?: unknown) => attachmentData({ ...sheet, sheetReport }, "s1", "u1", { visibility: "SONG", visibleToTeamId: null }, new Map([[sheet.sha256, 3]]));
  it("comes back with its file, corrected or checked as it was", () => {
    const report = { version: 1, source: "picture", converter: { name: "jem2xml", version: "14" }, corrected: true, checked: false, bars: [], places: [{ kind: "other", check: true, message: "look" }] };
    expect(data(report).sheetReport?.create).toMatchObject({ converter: "jem2xml", converterVersion: "14", toCheck: 1, corrected: true, checked: false });
  });
  it("is left out when there's none, or it can't be read", () => {
    expect(data()).not.toHaveProperty("sheetReport");
    expect(data({ version: 9 })).not.toHaveProperty("sheetReport");
  });
});

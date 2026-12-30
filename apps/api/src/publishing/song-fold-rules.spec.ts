import { describe, expect, it } from "vite-plus/test";
import { foldCuePoints, foldNotes, keepsOwnArrangement, keptTo, ownArrangementName, type FoldedSong } from "./song-fold-rules.js";

const song = (fields: Partial<FoldedSong> = {}): FoldedSong => ({ title: "Holy", versionName: null, notes: null, ownerScope: "USER", ownerUser: { displayName: "Ana", locale: "en" }, ownerTeam: null, ...fields });

describe("folding a song into another (issue #75): what its owner keeps", () => {
  it("keeps its own notes only when the other song's differ", () => {
    expect(foldNotes({ notes: " Capo 2 " }, { notes: "Capo 2" })).toBeNull();
    expect(foldNotes({ notes: " Slow intro " }, { notes: null })).toBe("Slow intro");
    expect(foldNotes({ notes: "   " }, { notes: "x" })).toBeNull();
  });

  it("makes an arrangement of how it was played, or of its notes, for a person or a team, with a chart", () => {
    expect(keepsOwnArrangement({ ownerScope: "USER" }, 3, true, null)).toBe(true);
    expect(keepsOwnArrangement({ ownerScope: "TEAM" }, 3, false, "notes")).toBe(true);
    expect(keepsOwnArrangement({ ownerScope: "TEAM" }, 3, false, null)).toBe(false);
    expect(keepsOwnArrangement({ ownerScope: "ORGANIZATION" }, 3, true, null)).toBe(false);
    expect(keepsOwnArrangement({ ownerScope: "USER" }, 0, true, "notes")).toBe(false);
  });

  it("names it by its version name, its team, or its owner, in their language", () => {
    expect(ownArrangementName(song({ versionName: "Acoustic" }))).toBe("Acoustic");
    expect(ownArrangementName(song({ ownerTeam: { name: "Youth band" } }))).toBe("Youth band");
    expect(ownArrangementName(song())).toBe("Ana's");
    expect(ownArrangementName(song({ ownerUser: { displayName: "Brice", locale: "fr-FR" } }))).toBe("Version de Brice");
    expect(ownArrangementName(song({ versionName: "  " }))).toBe("Holy");
  });

  it("keeps its files to the same people, its team, or who added them", () => {
    expect(keptTo({ ownerScope: "TEAM", ownerTeamId: "t1" }, true)).toBe("same");
    expect(keptTo({ ownerScope: "TEAM", ownerTeamId: "t1" }, false)).toBe("team");
    expect(keptTo({ ownerScope: "TEAM", ownerTeamId: null }, false)).toBe("adder");
    expect(keptTo({ ownerScope: "USER", ownerTeamId: null }, false)).toBe("adder");
  });

  it("moves cue points to the other song's sections, dropping those that don't map", () => {
    const sections = new Map([["sec_a", "sec_x"]]);
    expect(foldCuePoints([{ at: 1, sectionId: "sec_a" }, { at: 9, sectionId: "sec_b" }], sections)).toEqual([{ at: 1, sectionId: "sec_x" }]);
    expect(foldCuePoints([{ at: 9, sectionId: "sec_b" }], sections)).toBeNull();
    expect(foldCuePoints("not a list", sections)).toBeNull();
  });
});

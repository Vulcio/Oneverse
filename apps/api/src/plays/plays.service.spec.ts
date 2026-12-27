import { describe, expect, it } from "vite-plus/test";
import { foldText, songbookNumber } from "./plays.service.js";

describe("foldText (issue #1028): an imported title matched as the person wrote it", () => {
  it("ignores accents, case and punctuation", () => {
    expect(foldText("Alléluia !")).toBe(foldText("ALLELUIA"));
    expect(foldText("Holy, Holy, Holy")).toBe("holy holy holy");
  });
  it("keeps letters of other scripts and digits", () => {
    expect(foldText("Psaume 23 — אלי")).toBe("psaume 23 אלי");
  });
});


describe("songbookNumber (issue #1028): a song's number in a songbook, as written", () => {
  it("reads the abbreviation and the number without leading zeros", () => {
    expect(songbookNumber("JEM0850")).toEqual({ abbreviation: "jem", code: "850" });
    expect(songbookNumber("JEM 850")).toEqual({ abbreviation: "jem", code: "850" });
    expect(songbookNumber("JEMK135")).toEqual({ abbreviation: "jemk", code: "135" });
    expect(songbookNumber("ATG-030")).toEqual({ abbreviation: "atg", code: "30" });
  });
  it("is null for what isn't one", () => {
    expect(songbookNumber("Reflets")).toBeNull();
    expect(songbookNumber("850")).toBeNull();
  });
});

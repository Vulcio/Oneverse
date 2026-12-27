import { describe, expect, it } from "vite-plus/test";
import { foldText } from "./plays.service.js";

describe("foldText (issue #1028): an imported title matched as the person wrote it", () => {
  it("ignores accents, case and punctuation", () => {
    expect(foldText("Alléluia !")).toBe(foldText("ALLELUIA"));
    expect(foldText("Holy, Holy, Holy")).toBe("holy holy holy");
  });
  it("keeps letters of other scripts and digits", () => {
    expect(foldText("Psaume 23 — אלי")).toBe("psaume 23 אלי");
  });
});

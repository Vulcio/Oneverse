import { describe, expect, it } from "vite-plus/test";
import { HYMN, TIED, VERSES_AND_CHORUS } from "../conformance/sheets.js";
import { readSheetMusic, songFromSheet } from "../sheet-music/index.js";
import { lineToInlineText, songDocumentFromText } from "../song-document/text.js";

const song = (content: string, defaults = {}) => songDocumentFromText(null, { content, format: "CHORDPRO", defaults });
const sheet = readSheetMusic(VERSES_AND_CHORUS)!;
const taken = (content: string, music = sheet, defaults = {}) => {
  const found = songFromSheet(song(content, defaults), music);
  if (!found || typeof found === "string") throw new Error(`nothing taken: ${found}`);
  return found;
};
const WORDS = "{start_of_verse}\nMorning light comes round,\nBirds sing out.\n{end_of_verse}\n\n{start_of_chorus}\nRing the bells again,\n{end_of_chorus}";

// What a song takes from its sheet music without anyone to choose (issue #1099).
describe("songFromSheet", () => {
  it("makes the chart of a song without one, with the sheet's key, tempo and time", () => {
    const { took, document } = taken("");
    expect(took).toBe("chart");
    expect(document.sections.map(({ type }) => type)).toEqual(["verse", "chorus", "verse"]);
    expect(document.defaults).toMatchObject({ key: "G", tempo: 96, timeSignature: { numerator: 3, denominator: 4 } });
  });

  it("puts the chords and bars over the words a song has, its lines and their IDs kept", () => {
    const before = song(WORDS);
    const found = songFromSheet(before, sheet);
    if (!found || typeof found === "string") throw new Error("nothing taken");
    expect(found.took).toBe("chords");
    expect(found.document.sections.map((section) => section.lines.map(lineToInlineText))).toEqual([["[G]Morning light [D/F#]comes [Em]round,", "[C]Birds sing out."], ["[G]Ring the bells [D]a[G]gain,"]]);
    expect(found.document.sections.map((section) => section.lines.map(({ id, text }) => [id, text]))).toEqual(before.sections.map((section) => section.lines.map(({ id, text }) => [id, text])));
    expect(found.document.sections.map(({ rhythm }) => rhythm?.bars.length)).toEqual([4, 2]);
    expect(found.document.flow).toEqual(before.flow);
  });

  it("gives a song with its own chords the bars alone, and keeps what it says of itself", () => {
    const { took, document } = taken("{start_of_verse}\n[Gm]Morning light [C]comes round,\n[Dm]Birds sing out.\n{end_of_verse}", sheet, { key: "F", tempo: 70 });
    expect(took).toBe("bars");
    expect(document.sections[0]!.lines.map(lineToInlineText)).toEqual(["[Gm]Morning light [C]comes round,", "[Dm]Birds sing out."]);
    expect(document.sections[0]!.rhythm?.bars).toHaveLength(4);
    expect(document.defaults).toMatchObject({ key: "F", tempo: 70, timeSignature: { numerator: 3, denominator: 4 } });
  });

  it("has nothing more to take once it's taken", () => expect(songFromSheet(taken(WORDS).document, sheet)).toBeNull());

  it("takes the bars alone from a sheet without chords", () => expect(taken("One happy day sung", readSheetMusic(HYMN.replace(/<harmony>.*?<\/harmony>/g, ""))!).took).toBe("bars"));

  it("leaves a song with other words, and a sheet without any", () => {
    expect(songFromSheet(song("Something else entirely\nMorning light comes round,\nAnd nothing like it"), sheet)).toBe("different");
    expect(songFromSheet(song(""), readSheetMusic(TIED)!)).toBe("empty");
  });
});

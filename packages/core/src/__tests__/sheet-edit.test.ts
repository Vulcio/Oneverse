import { describe, expect, it } from "vite-plus/test";
import { SheetEditError, correctSheet, readSheetMusic, sheetBar, sheetKey, writeXml, type SheetEdit } from "../sheet-music/index.js";
import { keepMarks, markPlaces, moveBars, placesToCheck, readSheetReport, undoneReport } from "../sheet-report/index.js";

const note = (pitch: string, duration: number, type: string, more = "", voice = 1) => `<note>${pitch === "R" ? "<rest/>" : `<pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch>`}<duration>${duration}</duration><voice>${voice}</voice><type>${type}</type>${more}</note>`;
const word = (text: string, syllabic = "single", verse = 1) => `<lyric number="${verse}"><syllabic>${syllabic}</syllabic><text>${text}</text></lyric>`;
const chord = '<harmony><root><root-step>D</root-step></root><kind text="m7">minor-seventh</kind></harmony>';
const FILE = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
${chord}${note("D4", 2, "quarter", word("Sei", "begin"))}${note("E4", 2, "quarter", word("gneur", "end"))}${note("F4", 2, "quarter")}${note("G4", 2, "quarter", word("mon"))}
<backup><duration>8</duration></backup>${note("D3", 4, "half", "", 2)}${note("A3", 4, "half", "", 2)}</measure>
<measure number="2">${note("A4", 4, "half", word("Dieu"))}${note("R", 2, "quarter")}<barline location="right"><bar-style>light-light</bar-style></barline></measure>
<measure number="3"><barline location="left"><repeat direction="forward"/></barline>${note("B4", 8, "whole", word("roi"))}</measure></part></score-partwise>`;

const root = readSheetMusic(FILE)!.root;
/** The bars after these corrections, read back from the file they make. */
const after = (...edits: SheetEdit[]) => {
  const music = readSheetMusic(writeXml(correctSheet(root, edits).root))!;
  return { bars: music.score.bars, bar: (index: number) => sheetBar(music.root, index) };
};
const words = (voice: ReturnType<typeof sheetBar>[number] | undefined) => voice!.notes.map((one) => one.words["1"] ?? "");
const problem = (...edits: SheetEdit[]) => {
  try {
    correctSheet(root, edits);
  } catch (error) {
    return error instanceof SheetEditError ? error.problem : error;
  }
};
const at = { part: 0, bar: 0 };

describe("correctSheet (issue #1054)", () => {
  it("reads a bar's notes, words and chords", () => {
    const [high, low] = sheetBar(root, 0);
    expect(high).toMatchObject({ voice: "1", beats: 4, full: 4 });
    expect(high!.notes[0]).toMatchObject({ note: 0, names: ["D4"], length: "quarter", at: 0, beats: 1, chord: "Dm7" });
    expect(words(high)).toEqual(["Sei-", "gneur", "", "mon"]);
    expect(low!.notes.map((one) => one.note)).toEqual([4, 5]);
  });

  it("leaves the score it's given as it was", () => {
    const before = writeXml(root);
    correctSheet(root, [{ do: "remove", ...at, note: 0 }]);
    expect(writeXml(root)).toBe(before);
  });

  it("changes a syllable, and what its word is joined to", () => {
    const text = writeXml(correctSheet(root, [{ do: "words", ...at, note: 0, verse: "1", text: "Dieu" }]).root);
    expect(text).toContain("<syllabic>single</syllabic><text>Dieu</text>");
    expect(text).toContain("<syllabic>single</syllabic><text>gneur</text>");
    expect(words(after({ do: "words", ...at, note: 2, verse: "1", text: " a- " }).bar(0)[0])).toEqual(["Sei-", "gneur", "a-", "mon"]);
    expect(words(after({ do: "words", ...at, note: 1, verse: "1", text: "" }).bar(0)[0])).toEqual(["Sei-", "", "", "mon"]);
    expect(after({ do: "words", ...at, note: 2, verse: "2", text: "deux" }).bar(0)[0]!.notes[2]!.words).toEqual({ "2": "deux" });
  });

  it("moves words along, to the first note without any", () => {
    expect(words(after({ do: "moveWords", ...at, note: 0, verse: "1", by: 1 }).bar(0)[0])).toEqual(["", "Sei-", "gneur", "mon"]);
    // Over the bar line: "mon Dieu roi" has no note after it.
    expect(problem({ do: "moveWords", ...at, note: 3, verse: "1", by: 1 })).toBe("missing");
    const back = after({ do: "moveWords", ...at, note: 3, verse: "1", by: -1 });
    expect([words(back.bar(0)[0]), words(back.bar(1)[0]), words(back.bar(2)[0])]).toEqual([["Sei-", "gneur", "mon", "Dieu"], ["roi", ""], [""]]);
    expect(problem({ do: "moveWords", ...at, note: 1, verse: "1", by: -1 })).toBe("missing");
  });

  it("writes a chord as it's typed, and takes it out", () => {
    const chords = (text: string, on = 1) => after({ do: "chord", ...at, note: on, text }).bar(0)[0]!.notes.map((one) => one.chord);
    for (const text of ["F#m7/C#", "Bb", "Gsus4", "A7sus4", "Cmaj7", "Ddim7", "N.C.", "E(add9)", "Bm7b5"]) expect(chords(text)[1]).toBe(text);
    expect(chords("", 0)[0]).toBe("");
    expect(chords("G", 0)[0]).toBe("G");
    expect(problem({ do: "chord", ...at, note: 0, text: "Hello" })).toBe("chord");
  });

  it("changes a note's length, the other voice kept in its place", () => {
    const [high, low] = after({ do: "length", ...at, note: 1, length: "half", dots: 0 }).bar(0);
    expect(high).toMatchObject({ beats: 5, full: 4 });
    expect(low!.notes.map((one) => one.at)).toEqual([0, 2]);
    // Too short for the file's divisions: they're written finer.
    const short = after({ do: "length", ...at, note: 1, length: "16th", dots: 1 }).bar(0);
    expect(short[0]!.notes.map((one) => one.beats)).toEqual([1, 0.375, 1, 1]);
    expect(short[1]!.beats).toBe(4);
    expect(after({ do: "length", ...at, note: 1, length: "16th", dots: 1 }).bars[1]!.beats).toBe(3);
  });

  it("moves a note in the key, and makes a rest one", () => {
    const names = (...edits: SheetEdit[]) => after(...edits).bar(0)[0]!.notes.map((one) => one.names[0] ?? "rest");
    expect(names({ do: "move", ...at, note: 1, by: 1 })[1]).toBe("F#4");
    expect(names({ do: "move", ...at, note: 0, by: -1 })[0]).toBe("C#4");
    expect(names({ do: "move", ...at, note: 0, by: 7 })[0]).toBe("D5");
    expect(names({ do: "alter", ...at, note: 1, alter: -1 })[1]).toBe("Eb4");
    expect(names({ do: "rest", ...at, note: 1 })).toEqual(["D4", "rest", "F4", "G4"]);
    expect(names({ do: "rest", ...at, note: 1 }, { do: "move", ...at, note: 1, by: 0 })[1]).toBe("D4");
  });

  it("adds and removes a note, never a voice's last", () => {
    const more = after({ do: "add", ...at, note: 1 }).bar(0);
    expect([more[0]!.beats, more[1]!.beats, more[0]!.notes[2]!.names, more[0]!.notes[2]!.words]).toEqual([5, 4, ["E4"], {}]);
    const less = after({ do: "remove", ...at, note: 1 }).bar(0);
    expect([less[0]!.beats, less[1]!.beats]).toEqual([3, 4]);
    expect(after({ do: "remove", part: 0, bar: 2, note: 0 }).bar(2)[0]!.notes[0]).toMatchObject({ rest: true, beats: 4 });
  });

  it("puts a bar line in, in every voice, and takes it out again", () => {
    const cut = after({ do: "split", ...at, note: 2 });
    expect(cut.bars.map((bar) => [bar.number, bar.beats])).toEqual([["1", 2], ["2", 2], ["3", 3], ["4", 4]]);
    expect(cut.bar(1).map((voice) => voice.notes.map((one) => one.names[0]))).toEqual([["F4", "G4"], ["A3"]]);
    const back = after({ do: "split", ...at, note: 2 }, { do: "join", bar: 0 });
    expect(back.bars.map((bar) => [bar.number, bar.beats])).toEqual([["1", 4], ["2", 3], ["3", 4]]);
    expect(back.bar(0)).toEqual(sheetBar(root, 0));
    // A note of the lower voice is held over it; a bar's first note has a line before it.
    expect(problem({ do: "split", ...at, note: 1 })).toBe("held");
    expect(problem({ do: "split", ...at, note: 0 })).toBe("missing");
    expect(problem({ do: "join", bar: 1 })).toBe("repeat");
    expect(problem({ do: "join", bar: 2 })).toBe("missing");
  });

  it("takes a bar out, what it set and what ended there kept", () => {
    const less = after({ do: "removeBar", bar: 0 });
    expect(less.bars.map((bar) => [bar.number, bar.beats])).toEqual([["1", 3], ["2", 4]]);
    expect(less.bar(0)[0]).toMatchObject({ full: 4, notes: [{ names: ["A4"], beats: 2 }, { rest: true, beats: 1 }] });
    const parts = correctSheet(root, [{ do: "removeBar", bar: 0 }]).root;
    expect(sheetKey(parts, 0)).toBe(2);
    expect(problem({ do: "removeBar", bar: 2 })).toBe("repeat");
    expect(problem({ do: "removeBar", bar: 3 })).toBe("missing");
    // A sheet keeps a bar.
    expect(problem({ do: "removeBar", bar: 0 }, { do: "removeBar", bar: 0 }, { do: "removeBar", bar: 0 })).toBe("missing");
  });

  it("takes out an extra last bar, a note held into it and a word it cut in two", () => {
    const tied = (type: string, more = "") => note("C4", 8, "whole", more).replace("<voice>", `<tie type="${type}"/><voice>`);
    const song = (last: string) => `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name/></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>2</divisions></attributes>${tied("start", word("A", "begin"))}</measure><measure number="2">${tied("stop", word("men", "end"))}<barline location="right"><bar-style>light-heavy</bar-style></barline></measure>${last}</part></score-partwise>`;
    const text = writeXml(correctSheet(readSheetMusic(song(""))!.root, [{ do: "removeBar", bar: 1 }]).root);
    expect(text).not.toContain("<tie ");
    expect(text).toContain("light-heavy");
    const middle = writeXml(correctSheet(readSheetMusic(song(`<measure number="3">${note("D4", 8, "whole", word("roi"))}</measure>`))!.root, [{ do: "removeBar", bar: 1 }]).root);
    expect(middle).toContain("<syllabic>end</syllabic><text>roi</text>");
  });

  it("adds a bar like another after it, without its words", () => {
    const more = after({ do: "copyBar", bar: 0 });
    expect(more.bars.map((bar) => [bar.number, bar.beats])).toEqual([["1", 4], ["2", 4], ["3", 3], ["4", 4]]);
    expect(more.bar(1).map((voice) => voice.notes.map((one) => one.names[0]))).toEqual([["D4", "E4", "F4", "G4"], ["D3", "A3"]]);
    expect(more.bar(1)[0]!.notes[0]!.chord).toBe("Dm7");
    expect(words(more.bar(1)[0])).toEqual(["", "", "", ""]);
    expect(words(more.bar(0)[0])).toEqual(["Sei-", "gneur", "", "mon"]);
    // The double bar line goes with the second of them; the start of a repeat stays with the first.
    const end = writeXml(correctSheet(root, [{ do: "copyBar", bar: 1 }, { do: "copyBar", bar: 3 }]).root);
    expect(end.match(/light-light/g)).toHaveLength(1);
    expect(end.indexOf("light-light")).toBeGreaterThan(end.indexOf('number="3"'));
    expect(end.match(/forward/g)).toHaveLength(1);
  });

  it("changes the key signature from a bar on, the notes where they are on the staff", () => {
    const names = (...edits: SheetEdit[]) => { const music = after(...edits); return [0, 1, 2].map((bar) => music.bar(bar)[0]!.notes.map((one) => one.names[0] ?? "rest")); };
    // B flat on the staff was read as B: with one flat, it is one. The F, a natural in two sharps, stays.
    expect(names({ do: "key", bar: 1, fifths: -1 })).toEqual([["D4", "E4", "F4", "G4"], ["A4", "rest"], ["Bb4"]]);
    const music = correctSheet(root, [{ do: "key", bar: 1, fifths: -1 }]).root;
    expect([0, 1, 2].map((bar) => sheetKey(music, bar))).toEqual([2, -1, -1]);
    // Back to what's before it: nothing is written there any more.
    expect(writeXml(correctSheet(music, [{ do: "key", bar: 1, fifths: 2 }]).root).match(/<key>/g)).toHaveLength(1);
    expect(sheetKey(correctSheet(root, [{ do: "key", bar: 0, fifths: 0 }]).root, 2)).toBe(0);
  });
});

describe("a report under review", () => {
  const report = readSheetReport({
    version: 1,
    bars: [0, 1, 2].map((bar) => ({ bar, page: 1, box: [0.2 * bar, 0.1, 0.2, 0.1] })),
    places: [{ kind: "bar-length", check: true, message: "bar 2", bar: 1 }, { kind: "syllables", check: true, message: "verse 1", bars: [0, 1] }, { kind: "other", check: false, message: "info" }],
  })!;

  it("counts what's left to check, and keeps marks in a newer report", () => {
    const marked = markPlaces(report, [{ place: 0, mark: "right" }]);
    expect([placesToCheck(report), placesToCheck(marked), placesToCheck(markPlaces(marked, [{ place: 0, mark: null }]))]).toEqual([2, 1, 2]);
    expect(keepMarks(marked, report).places[0]!.mark).toBe("right");
    expect(keepMarks(marked, { ...report, places: [{ ...report.places[0]!, message: "bar 2: something else" }] }).places[0]!.mark).toBeUndefined();
  });

  it("follows a bar line put in, then taken out", () => {
    const cut = moveBars(report, { bar: 0, at: 0.25 });
    expect(cut.bars.map((one) => one.bar)).toEqual([0, 1, 2, 3]);
    expect(cut.bars[1]!.box![0]).toBeCloseTo(0.05);
    expect([cut.places[0]!.bar, cut.places[1]!.bars]).toEqual([2, [0, 2]]);
    const back = moveBars(cut, { bar: 0, at: null });
    expect([back.bars.length, back.places[0]!.bar, back.places[1]!.bars]).toEqual([3, 1, [0, 1]]);
    expect(back.bars[0]!.box![2]).toBeCloseTo(0.2);
  });

  it("goes back to before a correction, with what was marked since", () => {
    const now = { ...markPlaces(report, [{ place: 0, mark: "corrected" }, { place: 1, mark: "right" }]), corrected: true, revision: 1 };
    const back = undoneReport(report, now);
    expect([back.places.map((place) => place.mark), back.corrected, back.revision]).toEqual([[undefined, "right", undefined], undefined, 2]);
  });

  it("follows a bar taken out, and one added", () => {
    const less = moveBars(report, { bar: 1, at: null, gone: true });
    expect(less.bars.map((one) => [one.bar, Math.round(one.box![0] * 10)])).toEqual([[0, 0], [1, 4]]);
    expect([less.places[0]!.bar, less.places[1]!.bars]).toEqual([0, [0, 0]]);
    const more = moveBars(report, { bar: 0, at: 1 });
    expect(more.bars.map((one) => Math.round(one.box![0] * 10))).toEqual([0, 0, 2, 4]);
    expect([more.places[0]!.bar, more.places[1]!.bars]).toEqual([2, [0, 2]]);
  });
});

import { describe, expect, it } from "vite-plus/test";
import { renderChart } from "../song-document/render.js";
import { chartToChordPro, chordRows, defaultSetExportSources, printableFile, setExportFileId, setExportFileName, setExportInstruments } from "../set-export/index.js";
import type { SongDocumentV2 } from "../schemas/song-document-v2.js";

describe("chords set over their words", () => {
  it("puts each chord above its letter", () => {
    expect(chordRows({ text: "Amazing grace how sweet", chords: [{ at: 0, label: "G" }, { at: 8, label: "G7" }, { at: 18, label: "C" }] })).toEqual({
      chords: "G       G7        C",
      words: "Amazing grace how sweet",
    });
  });

  it("spreads the words where chords would touch: spaces between words, a dash inside one", () => {
    expect(chordRows({ text: "Oh yes", chords: [{ at: 0, label: "Gmaj7" }, { at: 3, label: "D/F#" }] })).toEqual({ chords: "Gmaj7 D/F#", words: "Oh    yes" });
    expect(chordRows({ text: "Alleluia", chords: [{ at: 0, label: "Asus4" }, { at: 2, label: "A" }] })).toEqual({ chords: "Asus4 A", words: "Al----leluia" });
  });

  it("leaves the words empty on a line of chords only, and skips hidden chords", () => {
    expect(chordRows({ text: "", chords: [{ at: 0, label: "G" }, { at: 0, label: "C" }] })).toEqual({ chords: "G C", words: "" });
    expect(chordRows({ text: "Yes", chords: [{ at: 0, label: "" }] })).toEqual({ chords: "", words: "Yes" });
  });
});

describe("what an item prints", () => {
  const files = [
    { id: "f1", type: "PDF" },
    { id: "f2", type: "AUDIO" },
    { id: "f3", type: "IMAGE", mimeType: "image/png" },
    { id: "f4", type: "IMAGE", mimeType: "image/webp" },
  ];
  it("prints songs from the set's choice, their files only when they have some", () => {
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files }, "chart")).toEqual(["chart"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files }, "words")).toEqual(["words"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files }, "files")).toEqual(["file:f1", "file:f3"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: [] }, "files")).toEqual(["chart"]);
  });
  it("prints one instrument's files, else the files for anyone, else the chart", () => {
    const parts = [
      { id: "lead", type: "PDF" },
      { id: "bass", type: "PDF", instrument: "Bass" },
      { id: "trumpet", type: "PDF", instrument: "Trumpet in Bb" },
      { id: "bass-audio", type: "AUDIO", instrument: "Keys" },
    ];
    expect(setExportInstruments(parts)).toEqual(["Bass", "Trumpet in Bb"]);
    expect(setExportInstruments([...parts, { id: "x", type: "PDF", instrument: " bass " }])).toEqual(["Bass", "Trumpet in Bb"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: parts }, "files")).toEqual(["file:lead", "file:bass", "file:trumpet"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: parts }, "files", "bass")).toEqual(["file:bass"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: parts }, "files", "Drums")).toEqual(["file:lead"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: [parts[1]!] }, "files", "Drums")).toEqual(["chart"]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: true, files: parts }, "chart", "Bass")).toEqual(["chart"]);
  });
  it("prints texts and passages themselves, and nothing for anything else", () => {
    expect(defaultSetExportSources({ kind: "TEXT", hasSong: false }, "words")).toEqual(["text"]);
    expect(defaultSetExportSources({ kind: "PASSAGE", hasSong: false }, "files")).toEqual(["passage"]);
    expect(defaultSetExportSources({ kind: "DECK", hasSong: false }, "chart")).toEqual([]);
    expect(defaultSetExportSources({ kind: "SONG", hasSong: false }, "chart")).toEqual([]);
  });
  it("knows which files print", () => {
    expect(files.filter(printableFile).map((file) => file.id)).toEqual(["f1", "f3"]);
    expect(setExportFileId("file:abc")).toBe("abc");
    expect(setExportFileId("chart")).toBeNull();
  });
  it("names files safely", () => {
    expect(setExportFileName(2, "Amazing Grace", "cho")).toBe("02 Amazing Grace.cho");
    expect(setExportFileName(12, 'What? / "Now"', "cho")).toBe("12 What Now.cho");
  });
});

describe("a song as the set plays it, as ChordPro", () => {
  const song: SongDocumentV2 = {
    $schema: "song-document/v2",
    revision: 1,
    defaults: { key: "G", tempo: 80, timeSignature: { numerator: 3, denominator: 4 } },
    sections: [
      { id: "s1", type: "verse", label: null, lines: [{ id: "l1", kind: "lyric", text: "Amazing grace", chords: [{ id: "c1", at: 0, raw: "G" }, { id: "c2", at: 8, raw: "C" }] }] },
      { id: "s2", type: "chorus", label: null, lines: [{ id: "l2", kind: "lyric", text: "How sweet", chords: [{ id: "c3", at: 4, raw: "D" }] }] },
    ],
    flow: [
      { id: "f1", sectionId: "s1" },
      { id: "f2", sectionId: "s2", note: "Softly {now}" },
      { id: "f3", sectionId: "s2" },
    ],
  } as unknown as SongDocumentV2;

  it("writes every pass in order, in the set's key", () => {
    const chart = renderChart(song, null, { transposeSteps: 2 });
    const text = chartToChordPro(chart, { title: "Amazing Grace", lyricists: ["John Newton"] }, (pass) => (pass.section.type === "chorus" ? "Chorus" : "Verse 1"));
    expect(text).toBe(
      [
        "{title: Amazing Grace}",
        "{lyricist: John Newton}",
        "{key: A}",
        "{tempo: 80}",
        "{time: 3/4}",
        "",
        '{start_of_verse: label="Verse 1"}',
        "[A]Amazing [D]grace",
        "{end_of_verse}",
        "",
        "{comment: Softly now}",
        '{start_of_chorus: label="Chorus"}',
        "How [E]sweet",
        "{end_of_chorus}",
        "",
        '{start_of_chorus: label="Chorus"}',
        "How [E]sweet",
        "{end_of_chorus}",
        "",
      ].join("\n"),
    );
  });
});

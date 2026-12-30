import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { HYMN } from "../conformance/sheets.js";
import { readSheetMusic, sheetMusicText, writeSheetMusic } from "../sheet-music/index.js";
import { parseXml, writeXml } from "../sheet-music/xml.js";

const container = (path: string) => strToU8(`<container><rootfiles><rootfile full-path="${path}"/></rootfiles></container>`);

describe("sheetMusicText", () => {
  it("gives a .musicxml's text as it is", () => expect(sheetMusicText(strToU8(HYMN))).toBe(HYMN));

  it("unpacks the score a .mxl names", () => {
    const file = zipSync({ "META-INF/container.xml": container("scores/hymn.musicxml"), "other.xml": strToU8("<other/>"), "scores/hymn.musicxml": strToU8(HYMN) });
    expect(sheetMusicText(file)).toBe(HYMN);
  });

  it("finds the score of a .mxl that names none", () => expect(sheetMusicText(zipSync({ "hymn.xml": strToU8(HYMN) }))).toBe(HYMN));

  it("refuses one that unpacks to more than a score holds", () => expect(sheetMusicText(zipSync({ "hymn.xml": new Uint8Array(41 * 1024 * 1024) }))).toBeNull());

  it("refuses one that lies about its size", () => {
    const file = zipSync({ "hymn.xml": new Uint8Array(1024 * 1024) });
    // The unpacked size, in the central directory: 10 bytes.
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const directory = view.getUint32(file.length - 6, true);
    view.setUint32(directory + 24, 10, true);
    const text = sheetMusicText(file);
    expect(text === null || text.length <= 10).toBe(true);
  });

  it("is null for a zip without a score, and for a broken one", () => {
    expect(sheetMusicText(zipSync({ "photo.jpg": new Uint8Array(10) }))).toBeNull();
    expect(sheetMusicText(strToU8("PK broken"))).toBeNull();
  });
});

describe("parseXml", () => {
  it("reads what writeXml wrote", () => {
    const text = '<a x="1 &amp; 2"><!-- no --><b>&lt;é&#233;&#x20AC;</b><c/><d><![CDATA[a < b]]></d></a>';
    const read = parseXml(text)!;
    expect(read.children.map((child) => child.text)).toEqual(["<éé€", "", "a < b"]);
    expect(parseXml(writeXml(read))).toEqual(read);
  });

  it("is null for what doesn't close, or nests without end", () => {
    expect(parseXml("<a><b></a>")).toBeNull();
    expect(parseXml("<a>".repeat(10_000))).toBeNull();
  });
});

it("a score written again reads the same", () => {
  const music = readSheetMusic(HYMN)!;
  const again = readSheetMusic(writeSheetMusic(music, { staves: "apart" }))!;
  expect(again.score.bars).toEqual(music.score.bars);
  expect(again.score.order).toEqual(music.score.order);
});

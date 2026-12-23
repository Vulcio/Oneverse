import { describe, expect, it } from "vite-plus/test";
import { deckFileIds, deckListItems, deckListMarkers, deckNumber, deckTabStop, deckTextDoc, deckTextParagraphs, emptyDeckDocument, newDeckSlide, renameDeckFiles, type DeckDocument, type DeckElement, type DeckParagraph } from "../index.js";

const item = (text: string, more: Partial<DeckParagraph> = {}): DeckParagraph => ({ runs: [{ text }], ...more });
const number = (text: string, more: Partial<DeckParagraph> = {}) => item(text, { list: "number", ...more });

describe("lists (issue #845)", () => {
  it("writes numbers as PowerPoint does", () => {
    expect([1, 26, 27, 53].map((one) => deckNumber(one, "a)"))).toEqual(["a)", "z)", "aa)", "aaa)"]);
    expect([1, 4, 9, 14, 1990].map((one) => deckNumber(one, "(I)"))).toEqual(["(I)", "(IV)", "(IX)", "(XIV)", "(MCMXC)"]);
    expect([deckNumber(3), deckNumber(3, "1"), deckNumber(3, "A.")]).toEqual(["3.", "3", "C."]);
  });

  it("numbers run on through deeper and empty items, and start again after anything else", () => {
    expect(deckListMarkers([number("a"), number("under", { level: 1, numbering: "a)" }), item("", { list: "number" }), number("b"), number("again", { level: 1, numbering: "a)" }), item("Words"), number("c")])).toEqual(["1.", "a)", null, "2.", "a)", null, "1."]);
  });

  it("…from the number the list starts at", () => {
    expect(deckListMarkers([number("a", { start: 4 }), number("b", { start: 4 }), number("c", { start: 2, numbering: "i." })])).toEqual(["4.", "5.", "ii."]);
  });

  it("shows a bullet's own sign", () => {
    expect(deckListMarkers([item("a", { list: "bullet" }), item("b", { list: "bullet", marker: { char: "–" } }), item("c")])).toEqual(["•", "–", null]);
  });

  it("knows the items of a list", () => {
    const list = [item("Title"), number("a"), item("under", { list: "bullet", level: 1 }), item(""), number("b"), item("Words"), number("c")];
    expect(deckListItems(list, 4)).toEqual([1, 4]);
    expect(deckListItems(list, 6)).toEqual([6]);
    expect(deckListItems(list, 0)).toEqual([]);
  });

  it("stops a tab at the paragraph's own places, its words' start, then every so far", () => {
    const paragraph = { tabs: [{ at: 300 }, { at: 700, align: "right" as const }], tabEvery: 200, indent: 100, firstLine: -100 };
    expect([0, 150, 300, 700, 1000].map((x) => deckTabStop(paragraph, x))).toEqual([{ at: 100 }, { at: 300 }, { at: 700, align: "right" }, { at: 800 }, { at: 1200 }]);
  });

  it("is kept by the text editor", () => {
    const paragraph = number("a", { marker: { color: "#ff0000", size: 0.8 }, numbering: "A)", start: 3, lineExact: 50, indent: 60, firstLine: -30, tabs: [{ at: 400, align: "center" }], tabEvery: 100 });
    paragraph.runs.push({ text: "th", script: "super" });
    expect(deckTextParagraphs(deckTextDoc([paragraph]))).toEqual([paragraph]);
  });
});

describe("a picture as a bullet (#865)", () => {
  const list = (marker: DeckParagraph["marker"]): DeckDocument => ({ ...emptyDeckDocument(), slides: [newDeckSlide({ elements: [{ id: "el_a", kind: "text", x: 0, y: 0, w: 100, h: 100, size: 48, color: "#000000", valign: "top", paragraphs: [{ runs: [{ text: "One" }], list: "bullet", ...(marker ? { marker } : {}) }] }] })] });
  const markerOf = (document: DeckDocument) => (document.slides[0]!.elements[0] as Extract<DeckElement, { kind: "text" }>).paragraphs[0]!.marker;

  it("is one of the deck's files, renamed with them, its sign again without it", () => {
    const deck = list({ file: "star", size: 1.2 });
    expect(deckFileIds(deck)).toEqual(["star"]);
    expect(markerOf(renameDeckFiles(deck, () => "new"))).toEqual({ file: "new", size: 1.2 });
    expect(markerOf(renameDeckFiles(deck, () => null))).toEqual({ size: 1.2 });
    expect(markerOf(renameDeckFiles(list({ file: "star" }), () => null))).toBeUndefined();
  });
});

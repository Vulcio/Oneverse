import { describe, expect, it } from "vite-plus/test";
import { pdfSheetVersion, pdfToConvert, type SheetFile } from "../sheet-report/pdf-sheets.js";

const pdf: SheetFile = { type: "PDF", filename: "0217 Nous.pdf" };
const sheet = (filename: string, converterVersion: string | null = "16", more = {}): SheetFile => ({ type: "MUSICXML", filename, sheetReport: { converterVersion, ...more } });

describe("a PDF's sheets", () => {
  it("go by its name, the newest's version counting", () => {
    const files = [pdf, sheet("0217 nous.musicxml", "15"), sheet("0217 Nous (16).musicxml", "16"), sheet("0217 Nous sommes.musicxml", "17")];
    expect(pdfSheetVersion(pdf, files)).toBe(16);
    expect(pdfSheetVersion(pdf, [pdf])).toBeNull();
  });

  it("are missing until there's one", () => {
    expect(pdfToConvert(pdf, [pdf], "16")).toBe("missing");
    // Another PDF's sheet says nothing of this one.
    expect(pdfToConvert(pdf, [pdf, { type: "PDF", filename: "Piano.pdf" }, sheet("Piano.musicxml")], "16")).toBe("missing");
  });

  it("aren't made for a song whose MusicXML came from elsewhere", () => {
    expect(pdfToConvert(pdf, [pdf, { type: "MUSICXML", filename: "Nous (hymnal).mxl" }], "16")).toBeNull();
    expect(pdfToConvert(pdf, [pdf, { type: "MUSICXML", filename: "0217 Nous.mxl" }], "16")).toBeNull();
  });

  it("are made again by a newer converter, but not over someone's work", () => {
    expect(pdfToConvert(pdf, [pdf, sheet("0217 Nous.musicxml", "9")], "16")).toBe("older");
    expect(pdfToConvert(pdf, [pdf, sheet("0217 Nous.musicxml", null)], "16")).toBe("older");
    expect(pdfToConvert(pdf, [pdf, sheet("0217 Nous.musicxml", "16")], "16")).toBeNull();
    expect(pdfToConvert(pdf, [pdf, sheet("0217 Nous.musicxml", "9", { checked: true })], "16")).toBeNull();
    expect(pdfToConvert(pdf, [pdf, sheet("0217 Nous.musicxml", "9", { corrected: true })], "16")).toBeNull();
  });
});

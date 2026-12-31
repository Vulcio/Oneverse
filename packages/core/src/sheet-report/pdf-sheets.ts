/** A song's file, as far as telling which sheets were made from which PDF goes. */
export interface SheetFile {
  type: string;
  filename: string;
  sheetReport?: { converterVersion: string | null; corrected?: boolean; checked?: boolean } | null;
}

const stemOf = (filename: string, extension: RegExp) => filename.replace(extension, "").toLowerCase();
/** "0217 Nous.musicxml" goes with "0217 Nous.pdf", and so does "0217 Nous (16).musicxml", put beside a sheet someone checked. */
function goesWith(pdf: SheetFile, sheet: SheetFile): boolean {
  const base = stemOf(pdf.filename, /\.pdf$/i);
  const name = stemOf(sheet.filename, /\.(musicxml|mxl|xml)$/i);
  return name === base || name.startsWith(`${base} (`);
}

/** The version of the converter that made the newest sheet of this PDF: they go by its name. Null: it has none. */
export function pdfSheetVersion(pdf: SheetFile, files: readonly SheetFile[]): number | null {
  const versions = files.filter((file) => file.sheetReport && goesWith(pdf, file)).map((file) => Number(file.sheetReport!.converterVersion) || 0);
  return versions.length ? Math.max(...versions) : null;
}

/**
 * What converting a whole songbook would do with this PDF (issue #1086):
 * "missing" makes its first sheet, "older" makes it again with a newer
 * converter. Null leaves it: its sheet is up to date, someone corrected or
 * checked it, or the song has a MusicXML that isn't from one of its PDFs.
 */
export function pdfToConvert(pdf: SheetFile, files: readonly SheetFile[], converterVersion: string): "missing" | "older" | null {
  const pdfs = files.filter((file) => file.type === "PDF");
  const sheets = files.filter((file) => file.type === "MUSICXML");
  const mine = sheets.filter((sheet) => goesWith(pdf, sheet));
  if (!mine.length) return sheets.every((sheet) => pdfs.some((each) => goesWith(each, sheet))) ? "missing" : null;
  if (mine.some((sheet) => !sheet.sheetReport || sheet.sheetReport.corrected || sheet.sheetReport.checked)) return null;
  return Number(converterVersion) > pdfSheetVersion(pdf, mine)! ? "older" : null;
}

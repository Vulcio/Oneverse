import { z } from "zod";

/**
 * The report a PDF to MusicXML converter writes beside each sheet it makes
 * (issue #1057; its format is in issue #1054): `<name>.review.json`, with
 * where each bar is on the PDF's pages and the places a person should look
 * at. "Nothing flagged" doesn't say the sheet is right.
 */

export const SHEET_REPORT_SUFFIX = ".review.json";
/** The largest report read, in bytes: a song's is some 10 KB. */
export const SHEET_REPORT_MAX_BYTES = 2 * 1024 * 1024;

const fraction = z.number().min(0).max(1);
const box = z.tuple([fraction, fraction, fraction, fraction]);
const count = z.number().int().min(0).max(100_000);
const words = (max: number) => z.string().max(max);

const PlaceSchema = z.object({
  /** What kind of doubt it is ("bar-length", "syllables"…): an open list, the converter's. */
  kind: words(60),
  /** Someone should look at it; false: for information only. */
  check: z.boolean(),
  /** In words, as the converter says it (English). */
  message: words(2000),
  values: z.record(words(60), z.union([z.string(), z.number(), z.boolean()])).optional(),
  verse: count.optional(),
  part: words(60).optional(),
  staff: count.optional(),
  /** The bar's place in the part, from 0; `bars`, the first and last of a whole line. */
  bar: count.optional(),
  bars: z.tuple([count, count]).optional(),
  /** The PDF's page, from 1, and where on it: left, top, width and height, as fractions of the page. */
  page: count.optional(),
  box: box.optional(),
});

const SheetReportSchema = z.object({
  version: z.literal(1),
  source: z.enum(["digital", "picture"]).optional(),
  /** What made the sheet, and which version of it: left out by the first ones. */
  converter: z.object({ name: words(100), version: z.union([words(40), z.number()]).transform(String) }).optional(),
  /** Someone corrected the sheet, or checked it, before it came in. */
  corrected: z.boolean().optional(),
  checked: z.boolean().optional(),
  bars: z.array(z.object({ bar: count, page: count.optional(), box: box.optional() })).max(5000).default([]),
  places: z.array(PlaceSchema).max(2000).default([]),
});
export type SheetReport = z.output<typeof SheetReportSchema>;
export type SheetReportPlace = SheetReport["places"][number];

/** A report as it came (parsed JSON), or null when it isn't one this can read. */
export function readSheetReport(value: unknown): SheetReport | null {
  const read = SheetReportSchema.safeParse(value);
  return read.success ? read.data : null;
}

/** A report file's text, or null when it can't be read. */
export function parseSheetReport(text: string): SheetReport | null {
  try {
    return readSheetReport(JSON.parse(text.replace(/^\uFEFF/, "")));
  } catch {
    return null;
  }
}

/** How many of its places someone should look at. */
export const placesToCheck = (report: SheetReport): number => report.places.filter((place) => place.check).length;

export const isSheetReport = (filename: string): boolean => filename.toLowerCase().endsWith(SHEET_REPORT_SUFFIX);

/** What a sheet and its report share: "0217-Nous sommes" for both "0217-Nous sommes.musicxml" and "0217-Nous sommes.review.json". */
export function sheetStem(filename: string): string {
  const name = (filename.split(/[\\/]/).pop() ?? filename).toLowerCase();
  return isSheetReport(name) ? name.slice(0, -SHEET_REPORT_SUFFIX.length) : name.replace(/\.[^.]+$/, "");
}

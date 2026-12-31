import { z } from "zod";
import type { BarsMoved } from "../sheet-music/edit.js";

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

/** What someone made of a place to check: right as it is, left as it is, or put right (issue #1054). */
export const PLACE_MARKS = ["right", "ignored", "corrected"] as const;
export type PlaceMark = (typeof PLACE_MARKS)[number];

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
  /** Left out: nobody has looked at it yet. */
  mark: z.enum(PLACE_MARKS).optional(),
});

const SheetReportSchema = z.object({
  version: z.literal(1),
  source: z.enum(["digital", "picture"]).optional(),
  /** What made the sheet, and which version of it: left out by the first ones. */
  converter: z.object({ name: words(100), version: z.union([words(40), z.number()]).transform(String) }).optional(),
  /** Someone corrected the sheet, or checked it, before it came in. */
  corrected: z.boolean().optional(),
  checked: z.boolean().optional(),
  /** How many times the sheet was corrected in Songverse: a correction says which it was made on. */
  revision: count.optional(),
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

/** How many of its places someone should still look at. */
export const placesToCheck = (report: SheetReport): number => report.places.filter((place) => place.check && !place.mark).length;

/** The report with some of its places marked (or, with null, to check again), by their place in it. */
export function markPlaces(report: SheetReport, marks: readonly { place: number; mark: PlaceMark | null }[]): SheetReport {
  const given = new Map(marks.map(({ place, mark }) => [place, mark]));
  return {
    ...report,
    places: report.places.map((place, index) => {
      const { mark: before, ...rest } = place;
      const mark = given.has(index) ? given.get(index) : before;
      return mark ? { ...rest, mark } : rest;
    }),
  };
}

const samePlace = ({ kind, message, bar, bars, verse, page }: SheetReportPlace) => JSON.stringify([kind, message, bar, bars, verse, page]);

/** A newer report of the same song, with what someone had marked in the one before: where it says the same thing of the same place. */
export function keepMarks(before: SheetReport, report: SheetReport): SheetReport {
  const marks = new Map(before.places.flatMap((place) => (place.mark ? [[samePlace(place), place.mark] as const] : [])));
  return markPlaces(report, report.places.flatMap((place, index) => (!place.mark && marks.has(samePlace(place)) ? [{ place: index, mark: marks.get(samePlace(place))! }] : [])));
}

type Box = NonNullable<SheetReportPlace["box"]>;
/** A box around both. */
const around = (a: Box, b: Box): Box => {
  const [left, top] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  return [left, top, Math.max(a[0] + a[2], b[0] + b[2]) - left, Math.max(a[1] + a[3], b[1] + b[3]) - top];
};
/** On the same line of the page. */
const sameLine = (a: Box, b: Box) => a[1] < b[1] + b[3] / 2 && b[1] < a[1] + a[3] / 2;

/** The report after a bar line, or a bar, was put in or taken out: the bars after it are one further on, or back. */
export function moveBars(report: SheetReport, { bar, at, gone: removed }: BarsMoved): SheetReport {
  if (removed) {
    // What was said of the bar taken out is shown at the one before it.
    const back = (one: number) => (one >= bar ? Math.max(0, one - 1) : one);
    return {
      ...report,
      bars: report.bars.filter((one) => one.bar !== bar).map((one) => ({ ...one, bar: back(one.bar) })),
      places: report.places.map((place) => ({ ...place, ...(place.bar !== undefined && { bar: back(place.bar) }), ...(place.bars && { bars: [back(place.bars[0]), back(place.bars[1])] as [number, number] }) })),
    };
  }
  const first = (one: number) => (one > bar ? one + (at === null ? -1 : 1) : one);
  const last = (one: number) => (at === null ? first(one) : one >= bar ? one + 1 : one);
  const bars = report.bars.flatMap((one): SheetReport["bars"] => {
    if (one.bar !== bar || at === null) return at === null && one.bar === bar + 1 ? [] : [{ ...one, bar: first(one.bar) }];
    if (!one.box || at === 1) return [one, { ...one, bar: bar + 1 }];
    const [left, top, width, height] = one.box;
    return [{ ...one, box: [left, top, width * at, height] }, { ...one, bar: bar + 1, box: [left + width * at, top, width * (1 - at), height] }];
  });
  const [kept, gone] = [bar, bar + 1].map((which) => report.bars.find((one) => one.bar === which));
  return {
    ...report,
    bars: at === null && kept?.box && gone?.box && kept.page === gone.page && sameLine(kept.box, gone.box) ? bars.map((one) => (one.bar === bar ? { ...one, box: around(kept.box!, gone.box!) } : one)) : bars,
    places: report.places.map((place) => ({ ...place, ...(place.bar !== undefined && { bar: first(place.bar) }), ...(place.bars && { bars: [first(place.bars[0]), last(place.bars[1])] as [number, number] }) })),
  };
}

/** How many saved corrections of a sheet are kept to be taken back, the latest. */
export const SHEET_VERSIONS_KEPT = 10;

/** The report as it was before a correction taken back, with what was marked right or ignored since. */
export function undoneReport(before: SheetReport, now: SheetReport): SheetReport {
  return { ...before, revision: (now.revision ?? 0) + 1, places: before.places.map((place, index) => { const mark = now.places[index]?.mark; return mark === "corrected" ? place : { ...place, mark }; }) };
}

export const isSheetReport = (filename: string): boolean => filename.toLowerCase().endsWith(SHEET_REPORT_SUFFIX);

/** What a sheet and its report share: "0217-Nous sommes" for both "0217-Nous sommes.musicxml" and "0217-Nous sommes.review.json". */
export function sheetStem(filename: string): string {
  const name = (filename.split(/[\\/]/).pop() ?? filename).toLowerCase();
  return isSheetReport(name) ? name.slice(0, -SHEET_REPORT_SUFFIX.length) : name.replace(/\.[^.]+$/, "");
}

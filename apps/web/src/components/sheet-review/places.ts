import type { SheetReport, SheetReportPlace } from "@oneverse/core";
import type { TFunction } from "i18next";
import { groupText, type TextKey } from "@oneverse/ui/lib/texts";

/** What the converter flags, by kind, with the values its text here needs: said in the reader's language. Any other is said as the converter does. */
const SAID: Record<string, string[]> = {
  "bar-length": ["beats", "expected"],
  "bar-gap": [],
  "small-notes": [],
  "key-change": [],
  syllables: ["near"],
  "no-words": [],
  "few-words": ["sung", "notes"],
  "words-missing": ["near", "text"],
  "words-differ": ["text"],
  "words-unknown": ["text"],
  "words-from-chordpro": ["text"],
  "text-left-out": ["text"],
  "text-under-music": [],
  "chord-unread": ["text"],
  "chord-unknown": ["text"],
  "staves-differ": ["text"],
  "symbol-unknown": ["text"],
  "no-stem": [],
  "no-chordpro": [],
};

/** The flagged ones it says in words alone, without values. */
const WORDED: [RegExp, TextKey][] = [
  [/does not add up to/, "sheetReview.kinds.bar-uneven"],
  [/^bar \d+: the sheet itself has/, "sheetReview.kinds.bar-as-printed"],
  [/no notes read, left empty/, "sheetReview.kinds.bar-empty"],
  [/syllable\(s\) without a note/, "sheetReview.kinds.syllables-over"],
];

export function placeText(t: TFunction, { kind, values = {}, message }: SheetReportPlace): string {
  const needed = Object.hasOwn(SAID, kind) ? SAID[kind]! : null;
  if (!needed?.every((value) => value in values)) {
    const worded = WORDED.find(([said]) => said.test(message));
    return worded ? t(worded[1]) : message;
  }
  return groupText(t, "sheetReview.kinds", kind, Object.fromEntries(needed.map((value) => [value, String(values[value])])));
}

/** Where it is: "Bar 12", "Bars 5 to 8 · verse 2". */
export function placeWhere(t: TFunction, place: SheetReportPlace): string {
  const bars = barsOf(place);
  const where = !bars ? t("sheetReview.wholeSong") : barsText(t, bars);
  return place.verse ? `${where} · ${t("sheetReview.verse", { verse: place.verse })}` : where;
}

export const barsText = (t: TFunction, [first, last]: [number, number]) => (first === last ? t("sheetReview.bar", { bar: first + 1 }) : t("sheetReview.bars", { first: first + 1, last: last + 1 }));

export const barsOf = ({ bar, bars }: SheetReportPlace): [number, number] | null => bars ?? (bar === undefined ? null : [bar, bar]);

/** The report's places by their place in the song, as indexes in it: what's about the whole song last. */
export function inSongOrder(report: SheetReport): number[] {
  const start = (index: number) => barsOf(report.places[index]!)?.[0] ?? Infinity;
  return report.places.map((_, index) => index).sort((a, b) => (start(a) === start(b) ? a - b : start(a) - start(b)));
}

/** The next place to look at after this one, coming round to the first; null when none is left. */
export function nextPlace(report: SheetReport, after: number | null): number | null {
  const order = inSongOrder(report);
  const from = after === null ? 0 : order.indexOf(after) + 1;
  return [...order.slice(from), ...order.slice(0, from)].find((index) => report.places[index]!.check && !report.places[index]!.mark) ?? null;
}

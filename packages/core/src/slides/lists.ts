import type { DeckNumbering, DeckParagraph } from "./index.js";

/** A number as letters, as PowerPoint goes on past z: a…z, aa, bb. */
const letters = (number: number) => String.fromCharCode(97 + ((number - 1) % 26)).repeat(Math.floor((number - 1) / 26) + 1);

const ROMAN: [number, string][] = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
function roman(number: number): string {
  let left = number;
  return ROMAN.map(([value, sign]) => {
    const times = Math.floor(left / value);
    left -= times * value;
    return sign.repeat(times);
  }).join("");
}

/** A list's number as its numbering writes it: "3.", "(c)", "III)". */
export function deckNumber(number: number, numbering: DeckNumbering = "1."): string {
  const kind = /[1aAiI]/.exec(numbering)![0];
  const written = kind === "1" ? String(number) : kind.toLowerCase() === "a" ? letters(number) : roman(number);
  return numbering.replace(kind, kind === "A" || kind === "I" ? written.toUpperCase() : written);
}

/** The items of the list the paragraph at `index` is in, at its level (deeper and empty ones between them left out); none when it's in no list. */
export function deckListItems(paragraphs: DeckParagraph[], index: number): number[] {
  const own = paragraphs[index];
  if (!own?.list) return [];
  const level = (paragraph: DeckParagraph) => paragraph.level ?? 0;
  const same = (paragraph: DeckParagraph) => paragraph.list === own.list && level(paragraph) === level(own);
  const goesOn = (paragraph: DeckParagraph | undefined) => !!paragraph && (same(paragraph) || (!!paragraph.list && level(paragraph) > level(own)) || !paragraph.runs.some((run) => run.text.trim()));
  let from = index;
  let to = index;
  while (goesOn(paragraphs[from - 1])) from--;
  while (goesOn(paragraphs[to + 1])) to++;
  return paragraphs.flatMap((paragraph, at) => (at >= from && at <= to && same(paragraph) ? [at] : []));
}

/** Where a tab at `x` (canvas units from the box's left) goes to: the next stop the paragraph says, its words' own start, then every `tabEvery`. */
export function deckTabStop(paragraph: Pick<DeckParagraph, "tabs" | "tabEvery" | "indent" | "firstLine">, x: number): { at: number; align?: "center" | "right" } {
  // A stop reached to within half a unit is passed.
  const from = x + 0.5;
  const stops = [...(paragraph.tabs ?? []), ...((paragraph.firstLine ?? 0) < 0 && paragraph.indent ? [{ at: paragraph.indent }] : [])];
  const own = stops.filter((stop) => stop.at > from).sort((a, b) => a.at - b.at)[0];
  const every = paragraph.tabEvery ?? 144;
  return own ?? { at: (Math.floor(from / every) + 1) * every };
}

/**
 * What a list shows before each paragraph (issue #845): its bullet or its
 * number, null for none. Numbers run on through a list's deeper items and its
 * empty ones (which show none, as in PowerPoint), and start again after
 * anything else, or where the numbering or the number it starts at changes.
 */
export function deckListMarkers(paragraphs: DeckParagraph[]): (string | null)[] {
  // The list being numbered at each level.
  const running: { key: string; number: number }[] = [];
  return paragraphs.map((paragraph) => {
    const empty = !paragraph.runs.some((run) => run.text.trim());
    if (empty) return null;
    const level = paragraph.level ?? 0;
    running.length = Math.min(running.length, level + 1);
    if (paragraph.list !== "number") {
      delete running[level];
      return paragraph.list === "bullet" ? (paragraph.marker?.char ?? "•") : null;
    }
    const start = paragraph.start ?? 1;
    const key = `${paragraph.numbering ?? "1."} ${start}`;
    const before = running[level];
    const number = before?.key === key ? before.number + 1 : start;
    running[level] = { key, number };
    return deckNumber(number, paragraph.numbering);
  });
}

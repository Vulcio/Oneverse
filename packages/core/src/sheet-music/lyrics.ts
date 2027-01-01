import { repeatCall, sectionHeading } from "../chordpro/section-labels.js";
import { isChordLine } from "../chords-over-lyrics/parser.js";
import { named } from "./chart.js";
import { lettersOf } from "./letters.js";

/** A chart with the song's own words, and what the two don't share. */
export interface ChartWithLyrics {
  /** The lyrics as written, with the sheet's chords and bar lines. */
  chart: string;
  /** How many of the lyrics' lines are on the sheet. */
  onSheet: number;
  /** Lines of the lyrics the sheet doesn't have: left without chords. */
  notOnSheet: string[];
  /** Lines of the sheet the lyrics don't have: left out, with their chords. */
  notInLyrics: string[];
}

/** The letters of a line that may differ: a misread syllable, another spelling. Fewer in a short line, which would be found anywhere. */
const mostWrong = (letters: number) => Math.floor(letters * (letters < 15 ? 0.2 : 0.34));
/** Another letter costs more than a letter too many or too few: a word left out isn't the next one misspelt. */
const OTHER_LETTER = 1.5;
/** What it costs to sing a line elsewhere than right after the one before, in wrong letters: further on, or back. */
const FURTHER_ON = 3;
const BACK = 6;
/** A letter more for each of these skipped, up to three: the nearest of several places. */
const SKIPPED = 100;
/** Letters between two lines that are still the same place: a syllable misread. */
const CLOSE = 8;
/** The ways of placing the lines so far that are kept. */
const MOST_WAYS = 200;

const MARK = /\[[^\]]*\]/g;
const BAR_MARK = "[|]";
/** A line sung twice, which the letters must not include. */
const TIMES = /\((?:bis|ter|[x×]\s*\d+|\d+\s*[x×])\)|(?:\s|^)(?:bis|[x×]\s*\d+|\d+\s*[x×])\s*$/gi;

/** The sheet's chart as one run of letters, with each chord and bar line before the letter it's sung on. */
interface SheetLetters {
  letters: string;
  /** Marks before a letter, in order; before a word's first letter or not. */
  marks: { at: number; text: string; word: boolean }[];
  /** What follows a line's last letter: its last chords, its bars of rest. */
  ends: { at: number; text: string }[];
  /** Lines of chords alone: after the letters before them, or (first in their section) before those after. */
  alone: { at: number; text: string; opens: boolean }[];
  lines: { from: number; to: number; text: string }[];
  blocks: { name: string; from: number; to: number }[];
}

function readChart(chart: string): SheetLetters {
  const sheet: SheetLetters = { letters: "", marks: [], ends: [], alone: [], lines: [], blocks: [] };
  for (const block of chart.split("\n\n")) {
    const [name = "", ...lines] = block.split("\n");
    const start = sheet.letters.length;
    for (const line of lines) {
      const from = sheet.letters.length;
      let pending = "";
      let cursor = 0;
      let inWord = false;
      const take = (text: string) => {
        for (const character of text) {
          const letters = lettersOf(character);
          if (letters && pending) {
            sheet.marks.push({ at: sheet.letters.length, text: pending, word: !inWord });
            pending = "";
          }
          sheet.letters += letters;
          inWord = !/\s/.test(character);
        }
      };
      for (const mark of line.matchAll(MARK)) {
        take(line.slice(cursor, mark.index));
        // Bars of rest keep their spaces.
        pending += (pending && /\s$/.test(line.slice(cursor, mark.index)) ? " " : "") + mark[0];
        cursor = mark.index + mark[0].length;
      }
      take(line.slice(cursor));
      const to = sheet.letters.length;
      if (to === from) {
        if (pending) sheet.alone.push({ at: to, text: line.trim(), opens: from === start });
        continue;
      }
      if (pending) sheet.ends.push({ at: to, text: pending });
      sheet.lines.push({ from, to, text: line.replace(MARK, "").replace(/\s+/g, " ").trim() });
    }
    sheet.blocks.push({ name, from: start, to: sheet.letters.length });
  }
  return sheet;
}

/** A line of the lyrics: words, with their letters and the character each is in; or what's kept as it is (a heading, a note, nothing). */
interface LyricLine {
  text: string;
  letters: string;
  characters: number[];
}

const isHeading = (line: string) => /^\s*\{/.test(line) || !!sectionHeading(line) || !!repeatCall(line);

function lyricLine(text: string): LyricLine {
  const line: LyricLine = { text, letters: "", characters: [] };
  const silent = [...text.matchAll(TIMES)].map((times) => [times.index, times.index + times[0].length] as const);
  let index = 0;
  for (const character of text) {
    if (!silent.some(([from, to]) => index >= from && index < to))
      for (const letter of lettersOf(character)) {
        line.letters += letter;
        line.characters.push(index);
      }
    index += character.length;
  }
  return line;
}

/** The lyrics' lines, without the chords they may have. */
function readLyrics(lyrics: string): LyricLine[] {
  return lyrics
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((line): LyricLine[] => {
      if (!line.trim() || isHeading(line)) return [{ text: line.trim(), letters: "", characters: [] }];
      if (isChordLine(line.trim())) return [];
      const words = line.replace(MARK, "").trimEnd();
      return words.trim() ? [lyricLine(words)] : [];
    });
}

/** Whether a text has words sung, not only chords, section names and notes. */
export const hasLyrics = (text: string) => readLyrics(text).some(({ letters }) => letters);

interface Place {
  from: number;
  to: number;
  wrong: number;
}

/** Everywhere a line's letters are on the sheet, a few of them wrong (Sellers). */
function placesOf(line: string, letters: string): Place[] {
  const most = mostWrong(line.length);
  let wrong = Array.from({ length: line.length + 1 }, (_, index) => index);
  let from = wrong.map(() => 0);
  const places: Place[] = [];
  for (let at = 0; at < letters.length; at++) {
    const nextWrong = [0];
    const nextFrom = [at + 1];
    for (let index = 1; index <= line.length; index++) {
      let best = wrong[index - 1]! + (line[index - 1] === letters[at] ? 0 : OTHER_LETTER);
      let start = index === 1 ? at : from[index - 1]!;
      if (wrong[index]! + 1 < best) [best, start] = [wrong[index]! + 1, from[index]!];
      if (nextWrong[index - 1]! + 1 < best) [best, start] = [nextWrong[index - 1]! + 1, nextFrom[index - 1]!];
      nextWrong.push(best);
      nextFrom.push(start);
    }
    [wrong, from] = [nextWrong, nextFrom];
    const place = { from: from[line.length]!, to: at + 1, wrong: wrong[line.length]! };
    if (place.wrong > most || place.to <= place.from) continue;
    // Ends beside one another are one place, unless the same is sung over and over ("oh oh oh").
    const last = places.at(-1);
    if (last && place.from < (last.from + last.to) / 2 && !(place.wrong === 0 && last.wrong === 0)) {
      if (place.wrong < last.wrong) places[places.length - 1] = place;
    } else places.push(place);
  }
  return places;
}

/** Where each line is sung on the sheet, each after the one before when it can be; null for one that isn't there. */
function placeLines(lines: LyricLine[], letters: string): (Place | null)[] {
  interface Way {
    cost: number;
    end: number;
    place: Place | null;
    before: Way | null;
  }
  const found = new Map<string, Place[]>();
  let ways: Way[] = [{ cost: 0, end: 0, place: null, before: null }];
  for (const line of lines) {
    const places = found.get(line.letters) ?? found.set(line.letters, line.letters ? placesOf(line.letters, letters) : []).get(line.letters)!;
    const next: Way[] = ways.map((way) => ({ cost: way.cost + line.letters.length, end: way.end, place: null, before: way }));
    for (const place of places) {
      let best: Way | null = null;
      for (const way of ways) {
        const gap = place.from - way.end;
        const cost = way.cost + place.wrong + (Math.abs(gap) <= 2 ? Math.abs(gap) / SKIPPED : gap > 0 ? FURTHER_ON * Math.min(1, gap / CLOSE) + Math.min(3, gap / SKIPPED) : BACK);
        if (!best || cost < best.cost) best = { cost, end: place.to, place, before: way };
      }
      next.push(best!);
    }
    ways = next.sort((a, b) => a.cost - b.cost).slice(0, MOST_WAYS);
  }
  const placed: (Place | null)[] = [];
  for (let way: Way | null = ways[0]!; way?.before; way = way.before) placed.unshift(way.place);
  return placed;
}

/** For each of some letters of the sheet, the line's letter sung there, or the next one when it has none. */
function aligned(line: string, sheet: string): { letter: number; none: boolean }[] {
  const rows = [Array.from({ length: line.length + 1 }, (_, index) => index)];
  for (let at = 1; at <= sheet.length; at++) {
    const [before, row] = [rows[at - 1]!, [at]];
    for (let index = 1; index <= line.length; index++) row.push(Math.min(before[index - 1]! + (line[index - 1] === sheet[at - 1] ? 0 : OTHER_LETTER), before[index]! + 1, row[index - 1]! + 1));
    rows.push(row);
  }
  const to: { letter: number; none: boolean }[] = [];
  let index = line.length;
  for (let at = sheet.length; at > 0; ) {
    const here = rows[at]![index]!;
    if (index > 0 && here === rows[at - 1]![index - 1]! + (line[index - 1] === sheet[at - 1] ? 0 : OTHER_LETTER)) to[--at] = { letter: --index, none: false };
    else if (here === rows[at - 1]![index]! + 1) to[--at] = { letter: index, none: true };
    else index--;
  }
  return to;
}

/** What the sheet has over a line's place on it, by the character of the line it stands before, from `from`: after the line before's when they're close. */
function marksOver(line: LyricLine, place: Place, from: number, sheet: SheetLetters): [character: number, marks: string][] {
  const to = aligned(line.letters, sheet.letters.slice(place.from, place.to));
  const inside = [
    // A line of the sheet ending inside this one, or bars without words: before the next word, and what it's sung on.
    ...[...sheet.ends, ...sheet.alone].filter(({ at }) => at > from && at < place.to).map(({ at, text }) => ({ at, text, word: true })),
    ...sheet.marks.filter(({ at }) => at >= from && at < place.to),
  ].sort((a, b) => a.at - b.at);
  const marks = new Map<number, string>();
  for (const { at, text, word } of inside) {
    const { letter, none } = at < place.from ? { letter: 0, none: false } : to[at - place.from]!;
    let character = letter < line.letters.length ? line.characters[letter]! : line.text.length;
    // A word the line doesn't have: before the next one, not inside it.
    if (word && none) while (character < line.text.length && /\S/.test(line.text[character - 1] ?? " ")) character++;
    // Before what opens its word: a quotation mark, a bracket.
    const opening = /(?:^|\s)((?:[“«"(¿¡‘']\s?)+)$/.exec(line.text.slice(0, character));
    if (opening) character -= opening[1]!.length;
    const had = marks.get(character) ?? "";
    // The bar line that closes a rest is the next word's.
    marks.set(character, had.endsWith(BAR_MARK) && text.startsWith(BAR_MARK) ? had + text.slice(BAR_MARK.length) : had + text);
  }
  return [...marks].sort((a, b) => a[0] - b[0]);
}

/** The line with the marks of its place on the sheet. */
function marked(line: LyricLine, place: Place, from: number, sheet: SheetLetters): string {
  let text = "";
  let cursor = 0;
  for (const [character, mark] of marksOver(line, place, from, sheet)) {
    text += line.text.slice(cursor, character) + mark;
    cursor = character;
  }
  text += line.text.slice(cursor);
  const end = sheet.ends.find(({ at }) => at === place.to);
  return end ? `${text} ${end.text}` : text;
}

/** Where a line's place starts: what's left of the line before's, when it's close, is this one's. */
const startOf = (place: Place, end: number) => (place.from > end && place.from - end <= CLOSE ? end : place.from);

/** A line of a song's words on a sheet's chart: what the sheet has over it, by the character it's on, and around it. */
export interface LineOnSheet {
  /** Lines of chords without words before it, when they open its section. */
  before: string[];
  over: [character: number, marks: string][];
  /** After its last word, its bars of rest and those without words that follow it. */
  after: string;
}

/** Where each of a song's lines is on a sheet's chart (see chartWithLyrics); null for one that isn't there. */
export function linesOnSheet(chart: string, texts: string[]): (LineOnSheet | null)[] {
  const sheet = readChart(chart);
  const lines = texts.map(lyricLine);
  let end = 0;
  return placeLines(lines, sheet.letters).map((place, index) => {
    if (!place || !lines[index]!.letters) return null;
    const from = startOf(place, end);
    end = place.to;
    const before = sheet.alone.filter(({ at, opens }) => opens && at >= from && at <= place.from).map(({ text }) => text);
    const after = [...sheet.ends, ...sheet.alone.filter(({ opens }) => !opens)].filter(({ at }) => at === place.to).map(({ text }) => text);
    return { before, over: marksOver(lines[index]!, place, from, sheet), after: after.join(" ") };
  });
}

/** The names of blocks that have none, as the sheet has them; the chorus again where the sheet sings it and the lyrics don't say so. */
function withNames(blocks: { lines: string[]; words: string; places: Place[] }[], sheet: SheetLetters): string {
  const about = blocks.map(({ places, words }, index) => {
    const sung = sheet.blocks.map((block) => places.reduce((sum, { from, to }) => sum + Math.max(0, Math.min(to, block.to) - Math.max(from, block.from)), 0));
    // Where it starts, more than by a word or two: a chorus sung another way goes on as something else on the sheet.
    const total = sung.reduce((sum, count) => sum + count, 0);
    const starts = sung.findIndex((count) => count > 0 && count >= total / 4);
    const again = words !== "" && blocks.some((other, at) => at !== index && other.words === words);
    const name = again ? "Chorus" : starts >= 0 ? sheet.blocks[starts]!.name.replace(/ \d+$/, "") : null;
    return { name, sung, ends: sung.reduce((last, count, at) => (count > 0 ? at : last), -1) };
  });
  let verse = 0;
  const out: string[] = [];
  about.forEach(({ name, ends }, index) => {
    const heading = name === "Verse" ? `Verse ${++verse}` : name;
    out.push([...(heading ? [heading] : []), ...blocks[index]!.lines].join("\n"));
    const sungNext = ends >= 0 && name !== "Chorus" && sheet.blocks[ends + 1]?.name === "Chorus" && !about[index + 1]?.sung[ends + 1];
    if (sungNext && about[index + 1]?.name !== "Chorus" && about.slice(0, index).some((one) => one.name === "Chorus")) out.push("Chorus");
  });
  return named(out.join("\n\n"));
}

/**
 * A chart made from sheet music (see sheetMusicChart), with the song's own
 * lyrics (issue #750): their lines, spelling and order are kept as they are,
 * and each chord and bar line is put on the letter it's on in the sheet. A
 * line is looked for by its letters, a few of which may differ, after the
 * line before it first. Lyrics without any section name take the sheet's:
 * its verses, its chorus, and the chorus again where it's sung again.
 */
export function chartWithLyrics(chart: string, lyrics: string): ChartWithLyrics {
  const sheet = readChart(chart);
  const lines = readLyrics(lyrics.trim());
  const places = placeLines(lines, sheet.letters);
  const sung = new Uint8Array(sheet.letters.length);
  let end = 0;
  const written = lines.map((line, index): string[] => {
    const place = places[index];
    if (!place) return [line.text];
    const from = startOf(place, end);
    sung.fill(1, from, place.to);
    end = place.to;
    const before = sheet.alone.filter(({ at, opens }) => opens && at >= from && at <= place.from);
    const after = sheet.alone.filter(({ at, opens }) => at === place.to && (!opens || at === sheet.letters.length));
    return [...before.map(({ text }) => text), marked(line, place, from, sheet), ...after.map(({ text }) => text)];
  });
  const onSheet = places.filter(Boolean).length;
  const notOnSheet = lines.filter((line, index) => line.letters && !places[index]).map(({ text }) => text.trim());
  // (Words the lyrics have once and the sheet several times aren't missing from them.)
  const inLyrics = lines.map(({ letters }) => letters).join("");
  const left = sheet.lines.filter(({ from, to }) => sung.subarray(from, to).reduce((sum, one) => sum + one, 0) < (to - from) / 2 && !placesOf(sheet.letters.slice(from, to), inLyrics).length);
  const notInLyrics = [...new Set(left.map(({ text }) => text))];

  const text = (parts: string[][]) => parts.flat().join("\n");
  if (lines.some(({ text, letters }) => text && !letters && isHeading(text))) return { chart: text(written), onSheet, notOnSheet, notInLyrics };
  const blocks: { lines: string[]; words: string; places: Place[] }[] = [];
  lines.forEach((line, index) => {
    if (!line.text) return;
    if (!index || !lines[index - 1]!.text) blocks.push({ lines: [], words: "", places: [] });
    const block = blocks.at(-1)!;
    block.lines.push(...written[index]!);
    block.words += line.letters;
    if (places[index]) block.places.push(places[index]);
  });
  return { chart: withNames(blocks, sheet), onSheet, notOnSheet, notInLyrics };
}

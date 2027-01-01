import { generateId, ID_PREFIXES } from "../ids/index.js";
import { detectImportFormat } from "../import-detection/detect-format.js";
import type { LineV2, SectionV2, SongDefaultsV2, SongDocumentV2 } from "../schemas/song-document-v2.js";
import { importedBars, importedRhythm } from "../schemas/parsed-song.js";
import type { BarLine } from "../song-document/bar-lines.js";
import { songDocumentFromSections, songDocumentFromText } from "../song-document/text.js";
import { sheetMusicChart } from "./chart.js";
import { linesOnSheet } from "./lyrics.js";
import type { SheetMusic } from "./read.js";

/** A song's sections with the bars its sheet music has, and how many of its lines were found there. */
export interface SongWithBars {
  sections: SectionV2[];
  /** Its sung lines, and those of them on the sheet. */
  lines: number;
  onSheet: number;
}

const BAR_MARK = /\[\|\]/g;
const barsIn = (marks: string) => marks.match(BAR_MARK)?.length ?? 0;
/** How far before or after a bar line its chord may be written, in letters: a syllable. */
const NEAR = 5;
const isSung = (line: LineV2) => line.kind !== "note" && /\p{L}/u.test(line.text);
const chordsAlone = (line: LineV2 | undefined) => !!line && line.kind !== "note" && !isSung(line) && line.chords.length > 0;
const rootOf = (chord: string) => /^\(?([A-G][#b]?)/.exec(chord)?.[1] ?? null;

/** A line's bar lines from what the sheet has over it. Its own chords stay where they are: a bar line goes to the one it starts with, a syllable away. */
function barLinesOf(line: LineV2, over: [number, string][], after: string): BarLine[] {
  const marks: BarLine[] = [];
  const add = (at: number, bars = 1) => marks.push({ at, chordsBefore: line.chords.filter((chord) => chord.at < at).length, bars });
  for (const [character, text] of over) {
    const count = barsIn(text);
    if (!count) continue;
    // The bars before the last are without words: they start where the words before end.
    const before = line.text.slice(0, character).trimEnd().length;
    for (let rest = 1; rest < count; rest++) add(before);
    const first = rootOf(/.*\[\|\]\s*\[([^\]|]+)\]/.exec(text)?.[1] ?? "");
    const near = line.chords.some((chord) => chord.at === character) || !first ? undefined : line.chords.filter((chord) => rootOf(chord.raw) === first && Math.abs(chord.at - character) <= NEAR).sort((a, b) => Math.abs(a.at - character) - Math.abs(b.at - character))[0];
    add(near && near.at > (marks.at(-1)?.at ?? -1) ? near.at : character);
  }
  const rest = barsIn(after);
  if (rest) add(line.text.length, rest);
  return marks;
}

/** The sheet's chords over a line without any, and its bar lines among them. */
function chordsAndBars(line: LineV2, over: [number, string][]): { line: LineV2; marks: BarLine[] } {
  const chords: LineV2["chords"] = [];
  const marks: BarLine[] = [];
  for (const [at, text] of over) {
    for (const [mark] of text.matchAll(/\[[^\]]*\]/g)) {
      if (mark === "[|]") marks.push({ at, chordsBefore: chords.length, bars: 1 });
      else chords.push({ id: generateId(ID_PREFIXES.chord), at, raw: mark.slice(1, -1) });
    }
  }
  return { line: { ...line, chords }, marks };
}

/**
 * A song's own chart with the bars of its sheet music (issue #1045): its
 * words, chords, sections and their IDs are kept as they are, and each
 * section whose words are on the sheet, most of them, gets its `rhythm` from
 * it. One that has bars already keeps them. `chords`: for a song with words
 * alone, the sheet's chords over them too.
 */
export function songWithSheetBars(song: Pick<SongDocumentV2, "sections" | "defaults">, music: SheetMusic, { chords = false }: { chords?: boolean } = {}): SongWithBars {
  const { chart } = sheetMusicChart(music, song.defaults.key ?? null);
  const sung = song.sections.flatMap((section) => section.lines.filter(isSung));
  const found = new Map(linesOnSheet(chart, sung.map((line) => line.text)).map((place, index) => [sung[index]!.id, place]));
  const beatsPerBar = song.defaults.timeSignature?.numerator ?? music.score.time.numerator;
  const sections = song.sections.map((section): SectionV2 => {
    const own = section.lines.filter(isSung);
    if (section.rhythm?.bars.length || !own.length || own.filter((line) => found.get(line.id)).length * 2 <= own.length) return section;
    const bars = importedBars();
    const keep = (line: LineV2, marks: BarLine[]) => {
      if (marks.length) bars.marks.set(line.id, marks);
      return line;
    };
    const lines = section.lines.flatMap((line, index): LineV2[] => {
      const place = found.get(line.id);
      if (!place) return [line];
      // Bars without words the chart writes itself, as a line of chords.
      if (!chords) return [keep(line, barLinesOf(line, place.over, chordsAlone(section.lines[index + 1]) ? "" : place.after))];
      const over: [number, string][] = place.after ? [...place.over, [line.text.length, place.after]] : place.over;
      const alone = place.before.map((text) => chordsAndBars({ id: generateId(ID_PREFIXES.line), kind: "lyric", text: "", chords: [] }, [[0, text]])).filter((one) => one.line.chords.length);
      const here = chordsAndBars(line, over);
      return [...alone.map((one) => keep(one.line, one.marks)), keep(here.line, here.marks)];
    });
    const rhythm = importedRhythm({ ...section, lines }, bars, beatsPerBar);
    return { ...section, lines, ...(rhythm && { rhythm }) };
  });
  return { sections, lines: sung.length, onSheet: sung.filter((line) => found.get(line.id)).length };
}

/** What a song took from its sheet music: its whole chart, the chords (and bars) over its own words, or the bars alone. */
export type FromSheet = "chart" | "chords" | "bars";

/** What a song would take from a sheet, by what it has; null when it has its bars already. */
export const takesFromSheet = (has: { words: boolean; chords: boolean; bars: boolean }): FromSheet | null => (has.bars ? null : has.chords ? "bars" : has.words ? "chords" : "chart");

/**
 * A song with what it lacks from its sheet music, without anyone to choose
 * (a whole songbook's, issue #1045): without a chart, the sheet's; with
 * words alone, the sheet's chords and bars over them; with its chords too,
 * only the bars. Its key, tempo and time signature are the sheet's where it
 * says none. "different" when half of its lines or more aren't on the
 * sheet, "empty" when the sheet has nothing to take; null when the song has
 * its bars already.
 */
export function songFromSheet(song: SongDocumentV2, music: SheetMusic): { took: FromSheet; document: SongDocumentV2 } | "different" | "empty" | null {
  const lines = song.sections.flatMap((section) => section.lines);
  const took = takesFromSheet({ words: lines.some(isSung), chords: lines.some((line) => line.chords.length > 0), bars: song.sections.some((section) => (section.rhythm?.bars.length ?? 0) > 0) });
  if (!took) return null;
  const { chart, details } = sheetMusicChart(music, song.defaults.key ?? null);
  if (!chart) return "empty";
  const { numerator, denominator } = music.score.time;
  const defaults: SongDefaultsV2 = {
    ...(!song.defaults.key && took !== "bars" && details.key && { key: details.key }),
    ...(!song.defaults.tempo && details.tempo && { tempo: details.tempo }),
    ...(!song.defaults.timeSignature && { timeSignature: { numerator, denominator } }),
  };
  if (took === "chart") return { took, document: songDocumentFromText(song, { content: chart, format: detectImportFormat(chart), mergeRepeats: true, defaults }) };
  const { sections, lines: sung, onSheet } = songWithSheetBars({ ...song, defaults: { ...song.defaults, ...defaults } }, music, { chords: took === "chords" });
  if (onSheet * 2 <= sung || !sections.some((section) => section.rhythm?.bars.length)) return "different";
  // A hymn's sheet may have no chords: its bars are all there is to take.
  const withChords = sections.some((section) => section.lines.some((line) => line.chords.length));
  return { took: withChords ? took : "bars", document: songDocumentFromSections(song, { sections, flow: song.flow, defaults }) };
}

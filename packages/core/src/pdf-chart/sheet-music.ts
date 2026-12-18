import { parseChord } from "../chords/chord.js";
import { emptyDetails, type SongFileDetails } from "../import-detection/song-details.js";
import type { PdfTextItem } from "./index.js";
import type { PdfChart } from "./read.js";
import type { PdfRule } from "./unseen.js";
import { findStaff, staffMarks, type Staff, type StaffMarks } from "./sheet-staves.js";
import { playBars, type FormBar } from "./sheet-form.js";

/**
 * Sheet music read from a PDF's text (issue #743): a melody on staves with
 * its chord names above and its words under the notes, cut into syllables
 * ("Cou - ron - né"), the verses stacked under one another - what notation
 * software (Finale, MuseScore, Sibelius) prints and songbooks publish. The
 * notes themselves are left out: what's read is the words, joined back
 * into whole words and lines, each verse on its own, the chords each on
 * the syllable sung when it starts, and what every verse sings the same as
 * the chorus.
 *
 * The page's text only: the notes are drawn in a music font whose symbols
 * have no letters (private characters), which is how they're told apart.
 */

interface Word {
  page: number;
  text: string;
  x0: number;
  x1: number;
  y: number;
}

interface Syllable {
  text: string;
  x0: number;
  x1: number;
  /** A hyphen after it: the word goes on with the next syllable. */
  joined: boolean;
  /** Where its held note's line (an extender, "___") ends, when it has one. */
  heldTo?: number;
  /** The number a verse is given where it starts ("2."). */
  verse?: number;
  /** The chords sung from it, and the bar lines before it ("|"), in the order they come. */
  chords: ChordMark[];
}

interface Row {
  page: number;
  y: number;
  syllables: Syllable[];
  /** It starts with the end of a word cut at the end of the line before ("-nace"). */
  continues: boolean;
  /** Where the line of a note held from the staff before ends, when the row starts with one. */
  heldFrom?: number;
}

interface ChordMark {
  chord: string;
  x: number;
}

interface System {
  page: number;
  y: number;
  chords: ChordMark[];
  /** Where its staff's bar lines are, when the page draws them; a bar starts where the staff does too (`startBar`). */
  bars: number[];
  startBar: boolean;
  /** Its staff's bar lines, repeats, endings and jumps, where the page draws them. */
  marks?: StaffMarks;
  /** Where its chords' line is. */
  chordsY: number;
  /** Its rows of words, by verse: rows[0] the first stacked under the staff. */
  rows: (Row | undefined)[];
}

const isPrivate = (text: string) => /^[\uE000-\uF8FF\s]+$/.test(text) && text.trim() !== "";
/** Music symbols: private characters, or a font as big as a staff (Finale's fonts map theirs to letters). */
const isMusic = (item: PdfTextItem, lyricSize: number) => isPrivate(item.text) || item.height >= lyricSize * 2.5;
/** How many symbols some pieces of music are. */
const symbols = (items: PdfTextItem[]) => items.reduce((count, item) => count + item.text.replace(/\s/g, "").length, 0);
const hasLetters = (text: string) => /\p{L}/u.test(text) && !/[\uE000-\uF8FF]/.test(text);

/** The most common of some sizes, to a tenth of a point. */
function commonSize(sizes: number[]): number | null {
  const counts = new Map<number, number>();
  for (const size of sizes) counts.set(Math.round(size * 10) / 10, (counts.get(Math.round(size * 10) / 10) ?? 0) + 1);
  let best: number | null = null;
  for (const [size, count] of counts) if (best === null || count > counts.get(best)!) best = size;
  return best;
}

const near = (size: number, target: number) => Math.abs(size - target) <= target * 0.12;

/** A piece of text cut at its spaces, each word with where it is (its width shared out by letters). */
function wordsOf(item: PdfTextItem): Word[] {
  const chars = [...item.text];
  const step = item.width / Math.max(1, chars.length);
  const words: Word[] = [];
  let start = -1;
  for (let i = 0; i <= chars.length; i++) {
    if (i < chars.length && chars[i]!.trim() !== "") {
      if (start < 0) start = i;
    } else if (start >= 0) {
      words.push({ page: item.page, text: chars.slice(start, i).join(""), x0: item.x + start * step, x1: item.x + i * step, y: item.y });
      start = -1;
    }
  }
  return words;
}

/** Pieces on one line: close enough in height on the same page, in order down the page. */
function rowsOf<T extends { page: number; y: number }>(items: T[], tolerance: number): T[][] {
  const sorted = [...items].sort((a, b) => a.page - b.page || a.y - b.y);
  const rows: T[][] = [];
  for (const item of sorted) {
    const last = rows[rows.length - 1];
    if (last && last[0]!.page === item.page && item.y - last[0]!.y <= tolerance) last.push(item);
    else rows.push([item]);
  }
  return rows;
}

const SOLFEGE: [RegExp, string][] = [
  [/^Do/, "C"],
  [/^R[ée]/, "D"],
  [/^Mi/, "E"],
  [/^Fa/, "F"],
  [/^Sol/, "G"],
  [/^La/, "A"],
  [/^Si/, "B"],
];

/** A note's name in English: "Sol" → "G", "Si♭" → "Bb"; the rest as it is. */
function englishNote(text: string): string {
  for (const [pattern, letter] of SOLFEGE) if (pattern.test(text)) return letter + text.replace(pattern, "");
  return text;
}

/**
 * A chord as the page writes it, in English: "Lam" → "Am", "Fa♯m7" →
 * "F#m7", "Mi♭/Sol" → "Eb/G", "Sol7M" → "Gmaj7", "Sol sus4" → "Gsus4".
 * Null when it isn't a chord ("1.", "D.S.", "Fin").
 */
export function sheetChord(written: string): string | null {
  const text = written.replace(/\s+/g, "").replace(/♯/g, "#").replace(/♭/g, "b");
  const [root, bass] = text.split("/");
  if (!root) return null;
  let chord = englishNote(root).replace(/^([A-G][#b]?)(.*)$/, (_, note: string, rest: string) => note + rest.replace(/^(m?)7M/, "$1maj7").replace(/^M7/, "maj7"));
  if (bass !== undefined) chord += `/${englishNote(bass)}`;
  if (!/^[A-G]/.test(chord)) return null;
  const parsed = parseChord(chord);
  return parsed?.kind === "chord" ? chord : null;
}

/**
 * The chords printed above a staff: the pieces of one line of chord names
 * (a raised "7" or "4", the ♯ or ♭ drawn in the music font between a note
 * and an "m") put together while they make one chord.
 */
function chordMarks(row: PdfTextItem[], accidentals: { x0: number; x1: number }[], size: number): ChordMark[] {
  // Each accidental a sharp for now: `flatsIfSo` tells, from all the chords, whether they were flats.
  const pieces = [...row.flatMap(wordsOf), ...accidentals.map((accidental) => ({ page: row[0]!.page, text: "#", x0: accidental.x0, x1: accidental.x1, y: row[0]!.y }))].sort((a, b) => a.x0 - b.x0);
  const marks: ChordMark[] = [];
  let current: { text: string; x: number; x1: number } | null = null;
  const flush = () => {
    const chord = current && sheetChord(current.text);
    if (chord && current) marks.push({ chord, x: current.x });
    current = null;
  };
  for (const piece of pieces) {
    const joinedText: string | null = current ? (current as { text: string }).text + piece.text : null;
    if (current && piece.x0 - current.x1 < size * 0.8 && joinedText !== null && sheetChord(joinedText) !== null) {
      current = { text: joinedText, x: current.x, x1: piece.x1 };
      continue;
    }
    // A volta's number or a "D.S." beside a chord isn't part of it.
    flush();
    current = { text: piece.text, x: piece.x0, x1: piece.x1 };
    if (sheetChord(piece.text) === null && !/^(Do|R[ée]|Mi|Fa|Sol|La|Si|[A-G])/.test(piece.text)) current = null;
  }
  flush();
  return marks;
}

/** A row of words cut into syllables: "Cou - ron - né," → Cou- ron- né, ; extenders and verse numbers noted. */
function syllablesOf(row: PdfTextItem[], extenders: Word[]): Row {
  const words = row.flatMap(wordsOf).sort((a, b) => a.x0 - b.x0);
  const syllables: Syllable[] = [];
  let continues = false;
  let heldFrom: number | undefined;
  let verse: number | undefined;
  for (const word of words) {
    let text = word.text;
    const number = /^(\d{1,2})[.)]$/.exec(text);
    if (number) {
      verse = Number(number[1]);
      continue;
    }
    if (/^[-–]+$/.test(text)) {
      const last = syllables[syllables.length - 1];
      if (last) last.joined = true;
      else continues = true;
      continue;
    }
    let x0 = word.x0;
    if (/^[-–]/.test(text)) {
      const last = syllables[syllables.length - 1];
      if (last) last.joined = true;
      else continues = true;
      x0 += (word.x1 - word.x0) / text.length;
      text = text.replace(/^[-–]+/, "");
    }
    const joined = /[-–]$/.test(text) && !/^[-–]+$/.test(text);
    text = text.replace(/[-–]+$/, "");
    if (!text) continue;
    syllables.push({ text, x0, x1: word.x1, joined, chords: [], ...(verse !== undefined ? { verse } : {}) });
    verse = undefined;
  }
  // A held note's line goes with the syllable just before it.
  for (const line of extenders) {
    const before = syllables.filter((syllable) => syllable.x1 <= line.x0 + 2).pop();
    if (before) before.heldTo = Math.max(before.heldTo ?? 0, line.x1);
    else heldFrom = Math.max(heldFrom ?? 0, line.x1);
  }
  return { page: row[0]!.page, y: row[0]!.y, syllables, continues, ...(heldFrom !== undefined ? { heldFrom } : {}) };
}

/**
 * Each chord on the syllable sung when it starts: the one printed under
 * it; over a held note's line, the syllable held (`back` when it was sung
 * on the staff before); over a rest, the next one. Past the row's last
 * syllable, after it.
 */
function placeChords(row: Row, chords: ChordMark[], size: number): { trailing: ChordMark[]; back: ChordMark[] } {
  const trailing: ChordMark[] = [];
  const back: ChordMark[] = [];
  for (const mark of chords) {
    const { x } = mark;
    // A chord name starts where its note does; the syllable is centred under the note.
    const at = x + size * 0.3;
    const under = row.syllables.filter((syllable) => syllable.x0 - size * 0.3 <= at && at <= syllable.x1 + size * 0.2);
    const held = row.syllables.filter((syllable) => syllable.x1 <= at && (syllable.heldTo ?? -Infinity) >= x - 1).pop();
    const next = row.syllables.find((syllable) => syllable.x0 > at);
    const target = under.sort((a, b) => Math.abs((a.x0 + a.x1) / 2 - at) - Math.abs((b.x0 + b.x1) / 2 - at))[0] ?? held;
    if (target) target.chords.push(mark);
    else if (!held && (row.heldFrom ?? -Infinity) >= x - 1 && (!next || next.x0 > at)) back.push(mark);
    else if (next) next.chords.push(mark);
    else trailing.push(mark);
  }
  return { trailing, back };
}

const BAR = "|";

/**
 * The bar lines drawn across a row's staff, among its syllables and
 * chords: before the first syllable sung after one - or, when a chord
 * placed on a syllable before it comes after it (a held note's), before
 * that chord. Past the row's last syllable, after it.
 */
function placeBars(row: Row, bars: number[], trailing: ChordMark[]): void {
  for (const x of bars) {
    const bar = { chord: BAR, x };
    const next = row.syllables.findIndex((syllable) => syllable.x0 >= x - 1);
    const end = next < 0 ? row.syllables.length : next;
    const held = row.syllables.slice(0, end).find((syllable) => syllable.chords.some((mark) => mark.chord !== BAR && mark.x > x));
    const target = held ?? row.syllables[next];
    if (!target) {
      trailing.push(bar);
      trailing.sort((a, b) => a.x - b.x);
      continue;
    }
    target.chords.push(bar);
    target.chords.sort((a, b) => a.x - b.x);
  }
}

/**
 * The song's lines from its syllables. The staves' ends are where the page
 * ran out, not where the words do: a line ends at a comma or a full stop
 * once it's long enough, or at a staff's end (where no word was cut) once
 * it's long.
 */
function linesFrom(parts: Part[]): string[] {
  const lines: string[] = [];
  let line = "";
  const length = () => line.replace(/\[[^\]]*\]/g, "").trim().length;
  const push = () => {
    const text = line.trim();
    if (text) lines.push(text.replace(/^(\[[^\]]*\])*\p{Ll}/u, (start) => start.slice(0, -1) + start.slice(-1).toUpperCase()));
    line = "";
  };
  let chordsOnly = false;
  for (const part of parts) {
    // Bars of chords alone among the words go on a line of their own.
    if (part.instrumental) {
      if (!chordsOnly) push();
      chordsOnly = true;
      line = `${line} ${part.trailing.map((chord) => `[${chord}]`).join(" ")}`.trim().replaceAll(`[${BAR}] [`, `[${BAR}][`);
      continue;
    }
    if (chordsOnly && (part.syllables.length || part.alone)) {
      push();
      chordsOnly = false;
    }
    if (part.alone) {
      push();
      line = part.trailing
        .map((chord) => `[${chord}]`)
        .join(" ")
        .replaceAll(`[${BAR}] [`, `[${BAR}][`);
      push();
      continue;
    }
    // Chords held in the middle of a word sung over bars: in it.
    if (!part.syllables.length && part.continues && part.trailing.length) {
      line += part.trailing.map((chord) => `[${chord}]`).join("");
      continue;
    }
    if (!part.continues && line && !/\s$/.test(line)) line += " ";
    for (const syllable of part.syllables) {
      line += syllable.chords.map((mark) => `[${mark.chord}]`).join("") + syllable.text;
      if (syllable.joined) continue;
      if (/[.,;:!?»"]$/.test(syllable.text) && length() >= 16) push();
      else line += " ";
    }
    const last = part.syllables[part.syllables.length - 1];
    const barsOnly = part.trailing.length > 0 && part.trailing.every((chord) => chord === BAR);
    // In a word cut at the staff's end, they stay in it.
    if (part.trailing.length && last?.joined) line += part.trailing.map((chord) => `[${chord}]`).join("");
    else if (barsOnly) {
      // Bars after the last words (rests) end the line, one more bar line closing them: the next bar starts with the next line's.
      const bars = ` ${part.trailing.map(() => `[${BAR}]`).join(" ")} [${BAR}]`;
      if (!line.trim() && lines.length) lines[lines.length - 1] += bars;
      else {
        line = line.trimEnd() + bars;
        push();
      }
    } else if (part.trailing.length) {
      const chords = part.trailing.map((chord) => `[${chord}]`).join("");
      // Chords held after a line's last word end that line.
      if (!line.trim() && lines.length) lines[lines.length - 1] += ` ${chords}`;
      else line = `${line.trimEnd()} ${chords} `;
    }
    if (!last?.joined && length() >= 45) push();
  }
  push();
  return lines;
}

/** Whether a PDF's text is sheet music: chord names well above staves, words under them cut into syllables. */
export function isSheetMusic(items: PdfTextItem[]): boolean {
  const lyricSize = commonSize(items.filter((item) => hasLetters(item.text) && /\p{Ll}/u.test(item.text)).map((item) => item.height));
  if (!lyricSize) return false;
  if (symbols(items.filter((item) => isMusic(item, lyricSize))) < 20) return false;
  const rows = rowsOf(
    items.filter((item) => near(item.height, lyricSize) && item.text.trim() !== "" && !/^[_\s]+$/.test(item.text)),
    lyricSize * 0.4,
  );
  const cut = rows.filter((row) => row.some((item) => /(^|\s)[-–](\s|$)|\S[-–]$|^[-–]\S/.test(item.text.trim()) || item.text.trim() === "-")).length;
  return rows.length >= 3 && cut >= rows.length * 0.25;
}

/** The song in sheet music: its details from the page's top and foot, and its words and chords. */
export function readSheetMusic(items: PdfTextItem[], rules: PdfRule[] = []): PdfChart {
  const lyricSize = commonSize(items.filter((item) => hasLetters(item.text) && /\p{Ll}/u.test(item.text) && !/^[_\s]+$/.test(item.text)).map((item) => item.height)) ?? 12;
  const music = items.filter((item) => isMusic(item, lyricSize));
  const text = items.filter((item) => item.text.trim() !== "" && !isMusic(item, lyricSize));
  const chordLike = text.filter((item) => item.height < lyricSize * 0.95 && wordsOf(item).some((word) => sheetChord(word.text) !== null));
  const chordSize = commonSize(chordLike.map((item) => item.height)) ?? lyricSize * 0.8;

  // The words: rows of the words' size, held notes' lines apart.
  const lyricItems = text.filter((item) => near(item.height, lyricSize));
  const extenders = lyricItems.filter((item) => /^[_\s]+$/.test(item.text)).flatMap(wordsOf);
  const lyricRows = rowsOf(
    lyricItems.filter((item) => !/^[_\s]+$/.test(item.text)),
    lyricSize * 0.4,
  ).map((row) => {
    const y = Math.min(...row.map((item) => item.y));
    const own = extenders.filter((line) => line.page === row[0]!.page && line.y > y - lyricSize * 0.6 && line.y < y + lyricSize * 0.2);
    return syllablesOf(row, own);
  });

  // Systems: rows stacked under one staff, a staff (music symbols) above them.
  const systems: System[] = [];
  const spacings: number[] = [];
  for (const row of lyricRows) {
    const last = systems[systems.length - 1];
    const lastRow = last?.rows.filter(Boolean).pop();
    if (last && lastRow && lastRow.page === row.page && row.y - lastRow.y <= lyricSize * 2.2) {
      spacings.push(row.y - lastRow.y);
      last.rows.push(row);
      continue;
    }
    systems.push({ page: row.page, y: row.y, chords: [], bars: [], startBar: false, chordsY: row.y, rows: [row] });
  }
  const spacing = commonSize(spacings) ?? lyricSize * 1.2;
  for (const system of systems) {
    const rows = system.rows.filter((row): row is Row => row !== undefined);
    system.rows = [];
    for (const row of rows) system.rows[Math.max(0, Math.round((row.y - system.y) / spacing))] = row;
  }
  // Its staff: music symbols right above it, below the words before it.
  const staffed = systems.filter((system) => {
    const above = lyricRows.filter((row) => row.page === system.page && row.y < system.y - 1).pop();
    const from = Math.max(system.y - lyricSize * 7, above?.y ?? -Infinity);
    return symbols(music.filter((item) => item.page === system.page && item.y < system.y - lyricSize * 0.3 && item.y > from)) >= 3;
  });

  // Chords: rows of the chord names' size over a system.
  const chordItems = text.filter((item) => near(item.height, chordSize));
  const chordRows = rowsOf(chordItems, chordSize * 0.7);
  const instrumental: System[] = [];
  for (const row of chordRows) {
    const top = Math.min(...row.map((item) => item.y)) - chordSize * 1.5;
    const bottom = Math.max(...row.map((item) => item.y)) + 1;
    const accidentals = music
      .filter((item) => item.page === row[0]!.page && item.y >= top && item.y <= bottom && row.some((piece) => Math.abs(item.x - (piece.x + piece.width)) < chordSize * 0.5))
      .map((item) => ({ x0: item.x, x1: item.x + Math.max(item.width, chordSize * 0.3) }));
    const marks = chordMarks(row, accidentals, chordSize);
    if (!marks.length) continue;
    const y = Math.max(...row.map((item) => item.y));
    const system = staffed.find((candidate) => candidate.page === row[0]!.page && candidate.y > y && candidate.y - y < lyricSize * 8);
    if (system) {
      if (!system.chords.length) {
        system.chords = marks;
        system.chordsY = Math.min(...row.map((item) => item.y));
      }
    } else if (music.some((item) => item.page === row[0]!.page && item.y > y && item.y < y + lyricSize * 5)) {
      instrumental.push({ page: row[0]!.page, y, chords: marks, bars: [], startBar: false, chordsY: y, rows: [] });
    }
  }
  flatsIfSo([...staffed, ...instrumental]);

  // Bar lines, where the page draws its staves (not in a scan, nor in text alone).
  if (rules.length) {
    for (const system of staffed) {
      const rows = system.rows.filter((row): row is Row => row !== undefined);
      const above = lyricRows.filter((row) => row.page === system.page && row.y < system.y - 1).pop();
      const firstPlayed = Math.min(...rows.flatMap((row) => row.syllables.slice(0, 1).map((syllable) => syllable.x0)), ...system.chords.map((mark) => mark.x)) - 2;
      const staff = findStaff(rules, system.page, Math.max(system.y - lyricSize * 9, above?.y ?? -Infinity), system.y - lyricSize * 0.7);
      if (staff) {
        const marks = staffMarks(staff, rules, music, text, firstPlayed, chordSize);
        Object.assign(system, { bars: marks.bars.map((bar) => bar.x), startBar: true, marks });
      }
    }
    // A song that starts before its first bar, with no chord yet, starts with a pickup: not a bar of its own.
    const first = [...staffed].sort((a, b) => a.page - b.page || a.y - b.y)[0];
    const firstBar = first?.bars[0];
    if (first && firstBar !== undefined && !first.chords.some((mark) => mark.x < firstBar) && first.rows.some((row) => row && (row.syllables[0]?.x0 ?? Infinity) < firstBar)) first.startBar = false;
    for (const system of instrumental) {
      const staff = findStaff(rules, system.page, system.y, system.y + lyricSize * 6);
      if (staff) {
        const marks = staffMarks(staff, rules, music, text, Math.min(...system.chords.map((mark) => mark.x)) - 2, chordSize);
        Object.assign(system, { bars: marks.bars.map((bar) => bar.x), startBar: true, marks });
      }
    }
  }

  // The staves in order down the pages.
  const ordered = [...staffed, ...instrumental].sort((a, b) => a.page - b.page || a.y - b.y);
  // Where the page draws its staves, in the order it's played; else as it's written.
  const blocks = rules.length > 0 && ordered.length > 0 && ordered.every((system) => system.marks) ? blocksAsPlayed(ordered, lyricSize) : blocksAsWritten(ordered, chordSize, lyricSize);
  const chorusSeen = () => blocks.some((block) => block.kind === "chorus");
  for (const block of blocks) block.lines = linesFrom(block.parts);
  if (!chorusSeen()) findChorus(blocks);
  let verse = 0;
  const label = { chorus: "Chorus", bridge: "Bridge" } as const;
  const chart = blocks
    .filter((block) => block.lines.length)
    .map((block) => [block.kind === "verse" ? `Verse ${++verse}` : label[block.kind], ...block.lines].join("\n"))
    .join("\n\n");
  const { details, dropped } = sheetDetails(text, staffed, lyricSize);
  const time = ordered[0]?.marks ? timeSignature(ordered[0].marks.staff, music) : null;
  if (time) details.timeSignature ??= time;
  return { chart, details, dropped };
}

/**
 * The time signature at the start of the first staff (issue #747): its two
 * numbers stacked after the clef and key, drawn in the music font ("4" over
 * "4"; "12" over "8").
 */
function timeSignature(staff: Staff, music: PdfTextItem[]): string | null {
  const height = staff.bottom - staff.top;
  const digits = music
    .filter((item) => item.page === staff.page && item.x < staff.left + 90 && item.y > staff.top - height && item.y < staff.bottom + height * 2)
    .sort((a, b) => a.x - b.x)
    .map((item) => item.text.replace(/[^0-9]/g, ""))
    .join("");
  const time = /^(\d)(\d)$/.exec(digits) ?? /^(1[2-6]|[2-9])(2|4|8|16)$/.exec(digits);
  return time && [2, 4, 8, 16].includes(Number(time[2])) && Number(time[1]) > 0 ? `${time[1]}/${time[2]}` : null;
}

/** A bar's words and chords on one row: its syllables (each with the chords sung from it), the chords held from the staff before, and those after its words. */
interface BarContent {
  lead: ChordMark[];
  syllables: Syllable[];
  trailing: ChordMark[];
}

/** A staff's row cut into its bars, at the bar lines placed among its syllables and chords (`placeBars`); a staff of chords alone, by where they are. */
function barsOfRow(system: System, row: Row | undefined, lyricSize: number): BarContent[] {
  const bars: BarContent[] = Array.from({ length: system.bars.length + 1 }, () => ({ lead: [], syllables: [], trailing: [] }));
  if (!row) {
    for (const mark of system.chords) bars[system.bars.filter((x) => x <= mark.x).length]!.trailing.push(mark);
    return bars;
  }
  const copy: Row = { ...row, syllables: row.syllables.map((syllable) => ({ ...syllable, chords: [] })) };
  const { trailing, back } = placeChords(copy, system.chords, lyricSize);
  placeBars(copy, system.bars, trailing);
  bars[0]!.lead.push(...back);
  let at = 0;
  const next = () => (at = Math.min(at + 1, bars.length - 1));
  for (const syllable of copy.syllables) {
    let pending: ChordMark[] = [];
    for (const mark of syllable.chords) {
      if (mark.chord !== BAR) {
        pending.push(mark);
        continue;
      }
      bars[at]!.trailing.push(...pending);
      pending = [];
      next();
    }
    bars[at]!.syllables.push({ ...syllable, chords: pending });
  }
  for (const mark of trailing) {
    if (mark.chord === BAR) next();
    else bars[at]!.trailing.push(mark);
  }
  return bars;
}

/** The bar a staff's bar line `x` (or its start, 0) begins: the one starting at the boundary nearest it. */
const nearestBoundary = (boundaries: number[], x: number) => boundaries.reduce((best, boundary, i) => (Math.abs(boundary - x) < Math.abs(boundaries[best]! - x) ? i : best), 0);

/**
 * The song's blocks in the order it's played (issue #747): its staves cut
 * into bars at their bar lines, played through their repeats, endings and
 * D.S. (`playBars`), each pass of verses stacked under a staff sung with its
 * own row. Then what each bar is: a verse where stacked verses differ or a
 * verse's number starts one; the chorus where the same words come back with
 * something else between (not a repeat played straight again); after a
 * chorus, the rest is a bridge.
 */
function blocksAsPlayed(ordered: System[], lyricSize: number): Block[] {
  const contents = new Map<System, BarContent[][]>();
  const form: FormBar[] = [];
  const where: { system: System; bar: number }[] = [];
  let ending: { id: number; passes: number[] } | null = null;
  let endings = 0;
  for (const system of ordered) {
    const marks = system.marks!;
    const rows = system.rows;
    contents.set(system, rows.length ? rows.map((row) => barsOfRow(system, row, lyricSize)) : [barsOfRow(system, undefined, lyricSize)]);
    const starts = [marks.staff.left, ...marks.bars.map((bar) => bar.x)];
    const ends = [...marks.bars.map((bar) => bar.x), marks.staff.right];
    const segno = marks.segno === null ? -1 : nearestBoundary(starts, marks.segno);
    const fines = new Set(marks.fines.map((x) => nearestBoundary(ends, x)));
    for (let k = 0; k < starts.length; k++) {
      const [a, b] = [starts[k]!, ends[k]!];
      const left = k === 0 ? null : marks.bars[k - 1]!.kind;
      const right = k === starts.length - 1 ? marks.closes : marks.bars[k]!.kind;
      // An ending over most of the bar, or starting with it (a short bracket, left open).
      const over = marks.endings.find((one) => Math.min(b, one.x1) - Math.max(a, one.x0) > (b - a) * 0.5 || (one.passes && one.x0 > a - 3 && one.x0 < a + (b - a) * 0.3 && one.x1 < b));
      if (!over) ending = null;
      else if (over.passes || !ending) ending = { id: ++endings, passes: over.passes ?? [] };
      const jump = marks.jumps.find((one) => one.x >= a - 2 && one.x < b);
      form.push({
        startRepeat: k === 0 ? marks.opens : left === "start" || left === "endStart",
        endRepeat: right === "end" || right === "endStart",
        ending: ending?.id ?? null,
        passes: ending?.passes ?? [],
        segno: k === segno,
        jump: jump ? { to: jump.to, toFine: jump.toFine } : null,
        fine: fines.has(k),
        verses: rows.filter(Boolean).length,
      });
      where.push({ system, bar: k });
    }
  }

  // Each bar as it's played: its words and chords, what it is.
  interface Played {
    system: System;
    bar: number;
    content: BarContent;
    /** Its words, to tell when they come back. */
    key: string | null;
    /** A verse's own words (stacked verses that differ), or its number starting it. */
    verse: number | null;
    numbered: boolean;
    inEnding: boolean;
    first: boolean;
  }
  const played: Played[] = [];
  playBars(form).forEach(({ bar, pass }) => {
    const { system, bar: k } = where[bar]!;
    const depth = system.rows.length;
    const r = depth > 1 ? Math.min(pass, depth - 1) : 0;
    const source = contents.get(system)![r]?.[k] ?? { lead: [], syllables: [], trailing: [] };
    // Nothing in this verse's bar where another verse has words: its first words were sung before (in an ending), as a pickup.
    const empty = !source.syllables.length && !source.lead.length && !source.trailing.length;
    if (empty && depth > 1 && contents.get(system)!.some((bars) => bars[k]?.syllables.length)) return;
    const stacked = depth > 1 && new Set(system.rows.map((row) => (row ? wordsKey(row) : ""))).size > 1;
    const content: BarContent = { lead: [...source.lead], syllables: source.syllables.map((syllable) => ({ ...syllable, chords: [...syllable.chords] })), trailing: [...source.trailing] };
    // A verse's number in the bar starts that verse there.
    const split = content.syllables.findIndex((syllable) => syllable.verse !== undefined);
    const item = (part: BarContent, numbered: number | null, first: boolean): Played => {
      const words = part.syllables.map((syllable) => syllable.text + (syllable.joined ? "" : " ")).join("");
      const key = words.toLowerCase().replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim() || null;
      return { system, bar: k, content: part, key, verse: numbered ?? (stacked && part.syllables.length ? r + 1 : null), numbered: numbered !== null, inEnding: form[bar]!.ending !== null, first };
    };
    if (split > 0) {
      played.push(item({ lead: content.lead, syllables: content.syllables.slice(0, split), trailing: [] }, null, true));
      played.push(item({ lead: [], syllables: content.syllables.slice(split), trailing: content.trailing }, content.syllables[split]!.verse!, false));
    } else played.push(item(content, split === 0 ? content.syllables[0]!.verse! : null, true));
  });

  // The chorus: words that come back with a verse, or something sung once, between.
  const count = new Map<string, number>();
  for (const one of played) if (one.key) count.set(one.key, (count.get(one.key) ?? 0) + 1);
  const evidence = (one: Played) => one.verse !== null || (one.key !== null && count.get(one.key) === 1 && !one.inEnding);
  const chorus = new Set<string>();
  const seen = new Map<string, number>();
  // (Only in a song with verses: numbered, or stacked under a staff.)
  const verses = played.some((one) => one.verse !== null);
  played.forEach((one, i) => {
    if (!verses || !one.key || one.verse !== null) return;
    const before = seen.get(one.key);
    if (before !== undefined && played.slice(before + 1, i).some(evidence)) chorus.add(one.key);
    seen.set(one.key, i);
  });

  // Words that come back once alone (a word or two, as a verse's last) aren't a chorus: two bars of it at least.
  const inChorus = played.map((one) => one.verse === null && one.key !== null && chorus.has(one.key));
  for (let i = 0; i < played.length; ) {
    if (!inChorus[i]) {
      i++;
      continue;
    }
    let end = i;
    let words = 0;
    for (; end < played.length && (inChorus[end] || !played[end]!.key); end++) if (inChorus[end]) words++;
    if (words < 2) for (let j = i; j < end; j++) inChorus[j] = false;
    i = end;
  }

  const blocks: Block[] = [];
  let kind: Block["kind"] | null = null;
  let chorusSeen = false;
  // A verse's number goes on over the words after it until the chorus comes; on its own staff, over words that come back too, until verses stacked under a staff were sung.
  let numbered: System | null = null;
  let stackedSeen = false;
  // The stacked verse being sung (-1: the next one sung, after a verse's number).
  let row: number | null = null;
  let joined = false;
  let pickup = true;
  for (const [i, one] of played.entries()) {
    let next: Block["kind"];
    let fresh = false;
    // (A verse's number right after another's, nothing stacked sung between: one verse, as a staff sung on each pass numbers its first.)
    if (one.numbered) {
      [next, fresh, numbered, stackedSeen, row] = ["verse", !(kind === "verse" && numbered && !stackedSeen), one.system, false, -1];
    } else if (one.verse !== null) {
      next = "verse";
      fresh = kind !== "verse" || (row !== null && row !== -1 && row !== one.verse);
      [row, stackedSeen] = [one.verse, true];
    } else if (!one.key) next = kind ?? "verse";
    else if (inChorus[i] && !(numbered === one.system && !stackedSeen)) next = "chorus";
    else if (kind === "verse" && numbered) next = "verse";
    else next = chorusSeen ? "bridge" : "verse";
    if (next !== "verse") [row, numbered] = [null, null];
    if (next === "chorus") chorusSeen = true;
    if (next !== kind || fresh) blocks.push({ kind: next, parts: [], lines: [], ...(one.numbered ? { numbered: true } : {}) });
    kind = next;

    // Its bar line first (not before a song's pickup), the chords held into it, its words and chords.
    const { content } = one;
    const chords = content.syllables.some((syllable) => syllable.chords.length) || content.lead.length > 0 || content.trailing.length > 0;
    const bar = one.first && !(pickup && !chords && content.syllables.length > 0 && one.bar === 0 && one.system.bars.length > 0);
    pickup = false;
    const lead = [...(bar ? [{ chord: BAR, x: -Infinity }] : []), ...content.lead];
    const syllables = content.syllables;
    if (syllables.length) syllables[0]!.chords.unshift(...lead);
    const trailing = (syllables.length ? content.trailing : [...lead, ...content.trailing]).map((mark) => mark.chord);
    const instrumental = !syllables.length && !joined && trailing.some((chord) => chord !== BAR);
    blocks[blocks.length - 1]!.parts.push({ syllables, trailing, continues: joined, ...(instrumental ? { instrumental: true } : {}) });
    if (syllables.length) joined = syllables[syllables.length - 1]!.joined;
  }
  return blocks;
}

/**
 * The song's blocks as its staves are written, one after another: rows
 * stacked the same way make one stretch, sung once per row; what every row
 * sings the same is the chorus.
 */
function blocksAsWritten(ordered: System[], chordSize: number, lyricSize: number): Block[] {
  const reprises = verseReprises(ordered, chordSize, lyricSize);
  const blocks: Block[] = [];
  const current = () => blocks[blocks.length - 1];
  const chorusSeen = () => blocks.some((block) => block.kind === "chorus");
  let afterStacked = false;
  let previousDepth = 0;
  for (let i = 0; i < ordered.length; ) {
    const first = ordered[i]!;
    if (!first.rows.length) {
      // Chords alone (an intro, a turnaround): a line of their own where they are.
      const marks = [...first.chords, ...first.bars.map((x) => ({ chord: BAR, x }))].sort((a, b) => a.x - b.x);
      const part: Part = { syllables: [], trailing: [...(first.startBar ? [BAR] : []), ...marks.map((mark) => mark.chord)], continues: false, alone: true };
      if (current()) current()!.parts.push(part);
      else blocks.push({ kind: "verse", parts: [part], lines: [] });
      i++;
      continue;
    }
    const depth = first.rows.length;
    let end = i + 1;
    while (end < ordered.length && ordered[end]!.rows.length === depth) end++;
    const stretch = ordered.slice(i, end);
    i = end;
    // What every row sings the same is the chorus.
    const same = stretch.map((system) => depth > 1 && system.rows.every((row) => row && wordsKey(row) === wordsKey(system.rows[0]!)));
    // A stretch sung once after verses stacked together is their chorus; after a chorus, a bridge.
    const single: Block["kind"] = depth > 1 ? "verse" : chorusSeen() ? "bridge" : afterStacked ? "chorus" : "verse";
    // Words a verse number moves to its own row ("2. Si mes larmes" printed after verse 1's end).
    const moved = new Map<number, Syllable[]>(reprises.get(stretch[0]!) ?? []);
    for (let pass = 0; pass < depth; pass++) {
      let kind: Block["kind"] | null = null;
      let parts: Part[] = moved.has(pass) ? [{ syllables: moved.get(pass)!, trailing: [], continues: false }] : [];
      // A new verse for each row stacked; a stretch sung once starts anew after stacked verses.
      let fresh = pass > 0 || (depth === 1 && previousDepth > 1);
      let numberedStart = false;
      const flush = () => {
        if (!parts.length || !kind) return;
        const taken = parts;
        parts = [];
        // The first verse goes on until something else starts.
        const last = current();
        if (last?.kind === kind && !fresh && (kind !== "verse" || !chorusSeen() || depth === 1)) last.parts.push(...taken);
        else blocks.push({ kind, parts: taken, lines: [], ...(numberedStart ? { numbered: true } : {}) });
        fresh = false;
        numberedStart = false;
      };
      stretch.forEach((system, index) => {
        const source = system.rows[pass];
        if (!source) return;
        const row: Row = { ...source, syllables: source.syllables.map((syllable) => ({ ...syllable, chords: [] })) };
        const split = row.syllables.findIndex((syllable, at) => at > 0 && syllable.verse !== undefined && syllable.verse - 1 > pass && syllable.verse - 1 < depth);
        let chords = system.chords;
        let bars = system.bars;
        if (split > 0) {
          const target = row.syllables[split]!.verse! - 1;
          const taken = row.syllables.splice(split);
          moved.set(target, taken);
          const from = taken[0]!.x0 - lyricSize * 0.3;
          placeChords({ ...row, syllables: taken }, chords.filter((mark) => mark.x + chordSize * 0.3 >= from), lyricSize);
          placeBars({ ...row, syllables: taken }, bars.filter((x) => x >= from), []);
          chords = chords.filter((mark) => mark.x + chordSize * 0.3 < from);
          bars = bars.filter((x) => x < from);
        }
        const { trailing, back } = placeChords(row, chords, lyricSize);
        placeBars(row, bars, trailing);
        // A bar starts with each staff; a chord over a note held from the staff before goes on the syllable held, its bar line with it.
        // Not for a row that starts after the staff's first bar line (a verse's words after another's pickup).
        const start = system.startBar && (row.syllables[0]?.x0 ?? -Infinity) < (bars[0] ?? Infinity) ? [{ chord: BAR, x: -Infinity }] : [];
        const heldSyllable = parts[parts.length - 1]?.syllables.at(-1);
        if (heldSyllable && back.length) heldSyllable.chords.push(...start, ...back);
        else if (row.syllables[0]) row.syllables[0].chords.unshift(...start, ...back);
        else trailing.unshift(...start, ...back);
        const rowKind: Block["kind"] = same[index] ? "chorus" : single;
        // A verse's number where a row starts begins that verse.
        const numbered = depth === 1 && row.syllables[0]?.verse !== undefined && row.syllables[0].verse > 1;
        if ((kind !== null && kind !== rowKind) || numbered) {
          flush();
          if (numbered) fresh = numberedStart = true;
        }
        kind = rowKind;
        parts.push({ syllables: row.syllables, trailing: trailing.map((mark) => mark.chord), continues: row.continues });
      });
      flush();
    }
    if (depth > 1) afterStacked = true;
    previousDepth = depth;
  }
  return blocks;
}

/** A row's words alone, to tell rows that sing the same. */
const wordsKey = (row: Row) =>
  row.syllables
    .map((syllable) => syllable.text + (syllable.joined ? "" : " "))
    .join("")
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

type Part = {
  syllables: Syllable[];
  trailing: string[];
  continues: boolean;
  /** A line of chords alone. */
  alone?: boolean;
  /** A bar of chords alone, among the words' (an interlude): on a line of its own. */
  instrumental?: boolean;
};

/**
 * A verse's start printed again further on, alone, for a repeat ("3. Si la
 * peur m'en-va-" before a D.S., the rest of verse 3 stacked under verses 1
 * and 2): taken out of where it's printed, with its chords, to start that
 * verse. By the first staff of the verses it goes with, and the verse.
 */
function verseReprises(ordered: System[], chordSize: number, lyricSize: number): Map<System, Map<number, Syllable[]>> {
  const reprises = new Map<System, Map<number, Syllable[]>>();
  ordered.forEach((system, k) => {
    const row = system.rows.length === 1 ? system.rows[0] : undefined;
    const verse = row?.syllables[0]?.verse;
    if (!row || !verse || verse < 2) return;
    let start = -1;
    for (let j = k - 1; j >= 0 && start < 0; j--) {
      if (ordered[j]!.rows.length < verse) continue;
      start = j;
      while (start > 0 && ordered[start - 1]!.rows.length === ordered[j]!.rows.length) start--;
    }
    if (start < 0) return;
    // Up to the word cut at its end, which the verse goes on with.
    const lastCut = row.syllables.map((syllable) => syllable.joined).lastIndexOf(true);
    const end = lastCut >= 0 && lastCut < row.syllables.length - 1 ? lastCut + 1 : row.syllables.length;
    const taken = row.syllables.slice(0, end).map((syllable) => ({ ...syllable, chords: [] as ChordMark[] }));
    const limit = taken[taken.length - 1]!.x1 + lyricSize * 0.2;
    const ownChord = (mark: ChordMark) => mark.x + chordSize * 0.3 <= limit;
    placeChords({ ...row, syllables: taken }, system.chords.filter(ownChord), lyricSize);
    // Sung as a pickup, from where it's printed.
    placeBars({ ...row, syllables: taken }, system.bars.filter((x) => x > taken[0]!.x0 && x <= limit), []);
    system.rows[0] = { ...row, syllables: row.syllables.slice(end), continues: false };
    system.chords = system.chords.filter((mark) => !ownChord(mark));
    system.bars = system.bars.filter((x) => x > limit);
    system.startBar = false;
    const first = ordered[start]!;
    (reprises.get(first) ?? reprises.set(first, new Map()).get(first)!).set(verse - 1, taken);
  });
  return reprises;
}
interface Block {
  kind: "verse" | "chorus" | "bridge";
  /** What's sung in it, put into lines once it's whole (a word cut at a staff's end may end in the next block). */
  parts: Part[];
  lines: string[];
  /** It starts with its verse's number. */
  numbered?: boolean;
}

/** A line's words alone. */
const lineKey = (line: string) =>
  line
    .replace(/\[[^\]]*\]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A chorus in a song whose verses aren't stacked: lines sung again
 * further on (two at least, the same words) are taken out of the verses
 * around them as a chorus, each time they're sung.
 */
function findChorus(blocks: Block[]): void {
  const keys = blocks.flatMap((block, b) => block.lines.map((line, l) => ({ b, l, key: lineKey(line) })));
  const repeated = new Set<string>();
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 2; j < keys.length; j++) {
      // From where the two start being the same (not inside a longer repeat).
      if (i > 0 && keys[i - 1]!.key === keys[j - 1]!.key) continue;
      let n = 0;
      while (j + n < keys.length && i + n < j && keys[i + n]!.key === keys[j + n]!.key && keys[i + n]!.key !== "") n++;
      // Lines sung twice in a row are that part repeated, not a chorus.
      if (n < 2 || j - (i + n) < 2) continue;
      for (let k = 0; k < n; k++) repeated.add(`${keys[i + k]!.b}:${keys[i + k]!.l}`).add(`${keys[j + k]!.b}:${keys[j + k]!.l}`);
    }
  }
  if (!repeated.size) return;
  const out: Block[] = [];
  blocks.forEach((block, b) => {
    block.lines.forEach((line, l) => {
      const last = out[out.length - 1];
      // Chords alone go on with what's before them.
      if (last && lineKey(line) === "") {
        last.lines.push(line);
        return;
      }
      // After a chorus, what isn't a new verse is a bridge.
      const kind = repeated.has(`${b}:${l}`) ? "chorus" : block.kind === "verse" && (last?.kind === "chorus" || last?.kind === "bridge") && !(l === 0 && block.numbered) ? "bridge" : block.kind;
      if (last && last.kind === kind && (l > 0 || kind !== "verse")) last.lines.push(line);
      else out.push({ kind, parts: [], lines: [line] });
    });
  });
  blocks.splice(0, blocks.length, ...out);
}

/**
 * The ♯s and ♭s drawn in the music font, read as sharps, made flats when
 * that's what they are: a song has no E♯ or B♯ (they'd be E♭, B♭), and no
 * F♭ or C♭ to say otherwise. A flat and a sharp are different symbols, but
 * which number each has depends on the font, so the chords tell.
 */
function flatsIfSo(systems: System[]): void {
  const sharpened = systems.flatMap((system) => system.chords.flatMap((mark) => [...mark.chord.matchAll(/(?:^|\/)([A-G])#/g)].map((match) => match[1]!)));
  if (!sharpened.some((letter) => letter === "E" || letter === "B") || sharpened.some((letter) => letter === "F" || letter === "C")) return;
  for (const system of systems) for (const mark of system.chords) mark.chord = mark.chord.replace(/(^|\/)([A-G])#/g, "$1$2b");
}

/**
 * The title, the writers and the copyright: the biggest words at the top
 * of the first page, the line of names under it, and what's printed under
 * the last staff of a page with a year.
 */
function sheetDetails(text: PdfTextItem[], systems: System[], lyricSize: number): { details: SongFileDetails; dropped: string[] } {
  const details = emptyDetails();
  const dropped: string[] = [];
  const firstPage = Math.min(...text.map((item) => item.page));
  const firstSystem = systems.filter((system) => system.page === firstPage).sort((a, b) => a.y - b.y)[0];
  // Above the first staff's chords, or its staff.
  const headerEnd = firstSystem?.chords.length ? firstSystem.chordsY - 1 : (firstSystem?.y ?? Infinity) - lyricSize * 7;
  const header = text.filter((item) => item.page === firstPage && item.y < headerEnd);
  const title = header.filter((item) => /\p{Ll}/u.test(item.text) && item.height > lyricSize * 1.2).sort((a, b) => b.height - a.height || b.text.length - a.text.length)[0];
  if (title) details.title = title.text.trim();
  // The writers' names in full (initials are printed too, on the other side).
  const names = header
    .filter((item) => item !== title && item.height < lyricSize * 1.2 && /\p{Ll}{2}/u.test(item.text))
    .sort((a, b) => b.text.replace(/[^\p{L}]/gu, "").length - a.text.replace(/[^\p{L}]/gu, "").length)[0];
  if (names) {
    details.writers.push(
      ...names.text
        .split(/\s*(?:,|;|&|\bet\b|\band\b|\bund\b|\by\b)\s*/)
        .map((name) => name.trim())
        .filter(Boolean),
    );
  }
  for (const item of header) dropped.push(item.text.trim());
  // Under each page's last staff: the copyright.
  for (const page of new Set(text.map((item) => item.page))) {
    const last = systems.filter((system) => system.page === page).sort((a, b) => b.y - a.y)[0];
    if (!last) continue;
    const bottom = Math.max(...last.rows.filter((row): row is Row => row !== undefined).map((row) => row.y));
    for (const item of text.filter((piece) => piece.page === page && piece.y > bottom + lyricSize && !near(piece.height, lyricSize))) {
      const line = item.text.trim();
      if (/^(?:©\s*)?(?:19|20)\d{2}\b/.test(line) && !details.copyright) details.copyright = line.startsWith("©") ? line : `© ${line}`;
      dropped.push(line);
    }
  }
  return { details, dropped };
}

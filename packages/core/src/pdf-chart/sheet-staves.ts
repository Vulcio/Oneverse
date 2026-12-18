import type { PdfTextItem } from "./index.js";
import type { PdfRule } from "./unseen.js";

/**
 * What a sheet music page draws on and around a staff (issues #745, #747):
 * its five lines, its bar lines - plain, double, a repeat's start or end, the
 * song's end - the brackets of its endings ("1.", "2.,3."), a segno, and the
 * "D.S.", "D.C." and "Fin" written over it. From the lines the page draws
 * (`drawnLines`) and its text, never from a music font's symbols, whose
 * codes differ from one PDF to the next - only where one is matters.
 */

export interface Staff {
  page: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** A bar line: plain, two thin lines, a repeat's start (thick, thin, dots) or end (dots, thin, thick), both, or the song's end (thin, thick). */
export type BarKind = "bar" | "double" | "start" | "end" | "endStart" | "final";

export interface StaffBar {
  x: number;
  kind: BarKind;
}

/** An ending's bracket over some bars: the passes it's played on ("2.,3." → [2, 3]), null when it goes on from the staff before. */
export interface Ending {
  x0: number;
  x1: number;
  passes: number[] | null;
}

export interface StaffMarks {
  staff: Staff;
  /** Its bar lines between its start and its end, in order. */
  bars: StaffBar[];
  /** A repeat starting with it, after its clef. */
  opens: boolean;
  /** The bar line it ends with. */
  closes: BarKind;
  endings: Ending[];
  /** Where a segno is printed over it. */
  segno: number | null;
  /** "D.S." (to the segno) or "D.C." (to the start), where it's written, and whether it says to stop at "Fin". */
  jumps: { x: number; to: "segno" | "start"; toFine: boolean }[];
  /** Where "Fin" or "Fine" is written. */
  fines: number[];
}

/** The lowest staff between two heights: five lines across one under another, evenly spaced. */
export function findStaff(rules: PdfRule[], page: number, from: number, to: number): Staff | null {
  const across = rules.filter((rule) => rule.page === page && rule.x1 - rule.x0 > 40 && rule.y1 - rule.y0 < 1.5 && rule.y0 > from && rule.y0 < to).sort((a, b) => a.y0 - b.y0);
  let staff: PdfRule[] | null = null;
  for (let i = 0; i < across.length; i++) {
    const lines = [across[i]!];
    for (let j = i + 1; j < across.length && lines.length < 5; j++) {
      const gap = across[j]!.y0 - lines[lines.length - 1]!.y0;
      if (gap < 0.5) continue;
      const first = lines.length > 1 ? lines[1]!.y0 - lines[0]!.y0 : gap;
      if (gap > 12 || Math.abs(gap - first) > first * 0.15 || Math.abs(across[j]!.x0 - lines[0]!.x0) > 2) break;
      lines.push(across[j]!);
    }
    if (lines.length === 5) staff = lines;
  }
  if (!staff) return null;
  return { page, top: staff[0]!.y0, bottom: staff[4]!.y0, left: Math.max(...staff.map((line) => line.x0)), right: Math.min(...staff.map((line) => line.x1)) };
}

const ENDING = /^(\d)\s*\.(?:\s*[,-]?\s*(\d)\s*\.?)?(?:\s*[,-]?\s*(\d)\s*\.?)?(?=\s|$|\p{L})/u;

/**
 * A staff's marks. `firstPlayed` is where its first note's words or chord
 * are: a bar line before it is the clef's side (a repeat's start, or
 * nothing). `music` is the music font's symbols, `text` the rest.
 */
export function staffMarks(staff: Staff, rules: PdfRule[], music: PdfTextItem[], text: PdfTextItem[], firstPlayed: number, chordSize: number): StaffMarks {
  const height = staff.bottom - staff.top;
  // Lines down the staff from its top to its bottom (a note's stem stops short or goes past), thin or thick (a filled box, a little shorter).
  const down = rules
    .filter((rule) => rule.page === staff.page && rule.x1 - rule.x0 < 4.5 && rule.y0 <= staff.top + (rule.x1 - rule.x0 >= 1.5 ? 1 : 0.3) && rule.y1 >= staff.bottom - (rule.x1 - rule.x0 >= 1.5 ? 1 : 0.3) && rule.y0 > staff.top - height * 3)
    .map((rule) => ({ x: (rule.x0 + rule.x1) / 2, thick: rule.x1 - rule.x0 >= 1.5 }))
    .sort((a, b) => a.x - b.x);
  const groups: { x: number; lines: { x: number; thick: boolean }[] }[] = [];
  for (const line of down) {
    const last = groups[groups.length - 1];
    if (last && line.x - last.lines[last.lines.length - 1]!.x < 6) {
      if (Math.abs(line.x - last.lines[last.lines.length - 1]!.x) > 0.3 || line.thick !== last.lines[last.lines.length - 1]!.thick) last.lines.push(line);
    } else groups.push({ x: line.x, lines: [line] });
  }
  // Dots just before a thin line: a repeat's end, not the song's.
  const dotsBefore = (x: number) => music.some((item) => item.page === staff.page && item.x >= x - 9 && item.x < x - 0.3 && item.y > staff.top - 2 && item.y < staff.bottom + 25);
  const kindOf = (lines: { x: number; thick: boolean }[]): BarKind => {
    const thick = lines.map((line) => line.thick);
    if (!thick.includes(true)) return lines.length > 1 ? "double" : "bar";
    const first = thick.indexOf(true);
    const last = thick.lastIndexOf(true);
    const thinBefore = first > 0;
    const thinAfter = last < thick.length - 1;
    if (thinBefore && thinAfter) return "endStart";
    if (thinAfter) return "start";
    if (thinBefore) return dotsBefore(lines[0]!.x) ? "end" : "final";
    return "final";
  };
  const bars: StaffBar[] = [];
  let opens = false;
  let closes: BarKind = "bar";
  for (const group of groups) {
    const kind = kindOf(group.lines);
    const x = (group.lines[0]!.x + group.lines[group.lines.length - 1]!.x) / 2;
    if (group.lines[group.lines.length - 1]!.x > staff.right - 3) closes = kind;
    else if (x < firstPlayed) opens ||= kind === "start" || kind === "endStart";
    else if (x > staff.left + 3) bars.push({ x, kind });
  }

  // Over it: endings' brackets and continued lines, their numbers; a segno, D.S., D.C., Fin.
  const over = (y: number) => y < staff.top - 2 && y > staff.top - 45;
  const words = text.filter((item) => item.page === staff.page && over(item.y));
  const endings: Ending[] = rules
    .filter((rule) => rule.page === staff.page && rule.x1 - rule.x0 > 15 && rule.y1 - rule.y0 < 9 && over(rule.y1) && rule.y0 > staff.top - 45)
    .sort((a, b) => a.x0 - b.x0)
    .filter((rule, i, all) => i === 0 || rule.x0 - all[i - 1]!.x0 > 3)
    .map((rule) => {
      const number = words.find((item) => item.x >= rule.x0 - 4 && item.x <= rule.x0 + 20 && item.y >= rule.y0 - 2 && item.y <= rule.y1 + 18 && ENDING.test(item.text.trim()));
      const match = number && ENDING.exec(number.text.trim());
      return { x0: rule.x0, x1: rule.x1, passes: match ? match.slice(1).filter(Boolean).map(Number) : null };
    });
  const chords = words.filter((item) => item.height < chordSize * 1.3);
  // A segno: a symbol over the staff on its own, not a ♯ or ♭ beside a chord's name, nor a note high above the staff.
  const segno =
    music.find(
      (item) => item.page === staff.page && item.y < staff.top - height * 0.45 && over(item.y) && !chords.some((chord) => Math.abs(item.x - (chord.x + chord.width)) < chordSize * 0.8 || Math.abs(item.x - chord.x) < chordSize * 0.5),
    )?.x ?? null;
  const jumps = words.flatMap((item) => {
    const written = item.text.trim();
    const to = /^D\.\s*S\.?/i.test(written) ? "segno" : /^D\.\s*C\.?/i.test(written) ? "start" : null;
    if (!to) return [];
    const toFine = /al\s+Fine?\b/i.test(written) || words.some((other) => other !== item && Math.abs(other.y - item.y) < 3 && other.x > item.x && other.x - (item.x + item.width) < chordSize * 2 && /^al\s+Fine?\b/i.test(other.text.trim()));
    return [{ x: item.x, to: to as "segno" | "start", toFine }];
  });
  const fines = words.filter((item) => /^Fine?\.?$/i.test(item.text.trim())).map((item) => item.x);
  return { staff, bars, opens, closes, endings, segno, jumps, fines };
}

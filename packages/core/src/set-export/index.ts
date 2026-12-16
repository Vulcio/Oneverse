import type { RenderedChart, RenderedLine, RenderedPass } from "../song-document/render.js";
import type { ChordProDetails } from "../song-document/text.js";

/**
 * Exporting a set (issue #34): to a PDF (printed, or sent to people who
 * aren't on Songverse) and to ChordPro files. What every client agrees on
 * lives here: what each item prints from, a line of chords set over its
 * words in a fixed-width font, and a song as ChordPro the way the set plays
 * it. Drawing the pages is the client's.
 */

/** What a set prints from unless an item says otherwise: the songs' charts, their words, or their own files. */
export const SET_EXPORT_CONTENTS = ["chart", "words", "files"] as const;
export type SetExportContent = (typeof SET_EXPORT_CONTENTS)[number];

/**
 * One thing an item can print: its chart (chords over words, in the set's
 * key), its words only, a text's or passage's body, or one of the song's
 * files ("file:<attachment id>", a PDF or a picture).
 */
export type SetExportSource = "chart" | "words" | "text" | "passage" | `file:${string}`;

/** A file of the song that can be printed as it is: a PDF or a picture. */
export function printableFile(file: { type: string; mimeType?: string | null }): boolean {
  if (file.type === "PDF") return true;
  if (file.type !== "IMAGE") return false;
  // pdf-lib draws JPEG and PNG; a picture in another format can't go in.
  return !file.mimeType || /^image\/(png|jpe?g)$/i.test(file.mimeType);
}

/**
 * What an item prints when it isn't changed: a song its chart, its words, or
 * its printable files (its chart when it has none); a text and a passage
 * themselves; anything else (a deck, a quiz, a song asked for) nothing.
 */
export function defaultSetExportSources(
  item: { kind: string; hasSong: boolean; files?: { id: string; type: string; mimeType?: string | null }[] },
  content: SetExportContent,
): SetExportSource[] {
  if (item.kind === "TEXT") return ["text"];
  if (item.kind === "PASSAGE") return ["passage"];
  if (item.kind !== "SONG" || !item.hasSong) return [];
  if (content === "words") return ["words"];
  if (content === "files") {
    const files = (item.files ?? []).filter(printableFile).map((file) => `file:${file.id}` as const);
    return files.length > 0 ? files : ["chart"];
  }
  return ["chart"];
}

/** The attachment ID of a file source; null for any other. */
export function setExportFileId(source: SetExportSource): string | null {
  return source.startsWith("file:") ? source.slice(5) : null;
}

/**
 * A line of a chart as two rows of a fixed-width font: its chords, each
 * above the character it's pinned to, and its words. Where chords close
 * together would touch, the words are spread to make room - with spaces
 * between words, or a dash inside one - so every chord stays over its
 * letter. A line of chords only has empty words.
 */
export function chordRows(line: Pick<RenderedLine, "text"> & { chords: { at: number; label: string }[] }): { chords: string; words: string } {
  const text = line.text;
  const chords = [...line.chords].filter((chord) => chord.label).sort((a, b) => a.at - b.at);
  let words = "";
  let row = "";
  let cursor = 0;
  for (const chord of chords) {
    const at = Math.min(Math.max(chord.at, cursor), text.length);
    words += text.slice(cursor, at);
    cursor = at;
    // One space at least between two chords.
    const need = row.length > 0 ? row.length + 1 : 0;
    if (words.length < need) {
      const midWord = at > 0 && at < text.length && /\S/.test(text[at - 1]!) && /\S/.test(text[at]!);
      words += (midWord ? "-" : " ").repeat(need - words.length);
    }
    row = row.padEnd(words.length) + chord.label;
  }
  words += text.slice(cursor);
  // A line of chords only: nothing under them.
  return { chords: row, words: text.trim() ? words : "" };
}

/**
 * A song as the set plays it, as a ChordPro 6 file: its details as
 * directives, then every pass in the order it's played - in the set's key,
 * the arrangement's way - each as a {start_of_…} environment with its name.
 * A key change is a {key: …} before its pass; notes are comments.
 * `passName` names a pass in the reader's language ("Verse 2", "Refrain").
 */
export function chartToChordPro(chart: RenderedChart, details: ChordProDetails, passName: (pass: RenderedPass) => string | null): string {
  const header: string[] = [];
  const directive = (name: string, value: string | number | null | undefined) => {
    if (value !== null && value !== undefined && String(value).trim()) header.push(`{${name}: ${oneLine(String(value))}}`);
  };
  directive("title", details.title);
  directive("subtitle", details.subtitle);
  for (const artist of details.artists ?? []) directive("artist", artist);
  for (const composer of details.composers ?? []) directive("composer", composer);
  for (const lyricist of details.lyricists ?? []) directive("lyricist", lyricist);
  directive("album", details.album);
  directive("year", details.year);
  directive("copyright", details.copyright);
  directive("ccli", details.ccli);
  directive("key", chart.key);
  directive("tempo", chart.tempo);
  if (chart.timeSignature) directive("time", `${chart.timeSignature.numerator}/${chart.timeSignature.denominator}`);
  directive("capo", chart.capo ?? details.capo);

  const blocks: string[] = [];
  for (const pass of chart.passes) {
    const lines: string[] = [];
    if (pass.keyChange) lines.push(`{key: ${pass.keyChange}}`);
    if (pass.note) lines.push(`{comment: ${oneLine(pass.note)}}`);
    const environment = pass.section.type.replace(/[^a-z0-9]+/gi, "_").toLowerCase() || "verse";
    const name = passName(pass);
    lines.push(name ? `{start_of_${environment}: label="${name.replace(/"/g, "'")}"}` : `{start_of_${environment}}`);
    for (const line of pass.lines) {
      if (line.kind === "note") {
        lines.push(`{comment: ${oneLine(line.text)}}`);
        continue;
      }
      if (line.note) lines.push(`{comment: ${oneLine(line.note)}}`);
      lines.push(inlineChords(line));
    }
    lines.push(`{end_of_${environment}}`);
    blocks.push(lines.join("\n"));
  }
  return [header.join("\n"), ...blocks].filter(Boolean).join("\n\n") + "\n";
}

/** "[G]Amazing grace how [G7]sweet", from a rendered line: its chords as shown. */
function inlineChords(line: Pick<RenderedLine, "text" | "chords">): string {
  let out = "";
  let cursor = 0;
  for (const chord of [...line.chords].sort((a, b) => a.at - b.at)) {
    if (!chord.label) continue;
    const at = Math.min(Math.max(chord.at, cursor), line.text.length);
    out += line.text.slice(cursor, at) + `[${chord.label}]`;
    cursor = at;
  }
  return out + line.text.slice(cursor);
}

/** A directive's value is one line, without the braces that would end it. */
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/[{}]/g, "").trim();
}

/** A file name for an item of the set: "02 Amazing Grace.cho", without characters file systems refuse. */
export function setExportFileName(position: number, title: string, extension: string): string {
  const printable = Array.from(title, (char) => (char.charCodeAt(0) < 32 ? " " : char)).join("");
  const safe = printable.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Song";
  return `${String(position).padStart(2, "0")} ${safe}.${extension}`;
}

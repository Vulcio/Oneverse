/**
 * A song sheet from shir.fr (issue #925), written as their guide asks
 * (http://shir.fr/wiki/Contribuer): ChordPro with a five-line header -
 * title, authors, copyright, "shir.fr" with its date and sources, key -
 * then blocks separated by blank lines, a chorus between {soc} and {eoc},
 * any other block but a verse named by a comment ("{c:Pont}"), and "#"
 * lines at the end for themes and links. Read here into the song's
 * details and a chart our own import reads whole: each block a section of
 * its kind, and a modulation ("{c:Modulation +1 ton}", with the chords
 * after it written higher) a change of key.
 */
import { formatKey, parseKey, sectionHeading, type SectionType } from "@oneverse/core";

export interface ShirSong {
  /** The file's name, which is also its page's title: "Adonaï shamma — Corinne Lafitte". */
  id: string;
  title: string;
  /** Who wrote it, one a name; none when unknown. */
  writers: string[];
  /** "2010 Corinne Lafitte · shir.fr": shir.fr asks that its name stays with its sheets. */
  copyright: string;
  /** Where the song is, in the songbooks' and albums' short names: "JEM785 ASA234". */
  references: string | null;
  key: string | null;
  tempo: number | null;
  /** The chart, as ChordPro with every section said. */
  chart: string;
}

const DIRECTIVE = /^\s*\{\s*([a-z]+)\s*:?\s*(.*?)\s*\}\s*$/i;
const CHORDS = /\[([^\]]*)\]/g;
const REPEATED_CHORDS = /^\s*[x×]\s*(\d{1,2})\s*$/i;

const wordsOf = (line: string) => line.replace(CHORDS, "").trim();
const chordsAlone = (line: string) => line.includes("[") && wordsOf(line) === "";

/** "G°7" is written "Gdim7"; "[C][D][×2]", chords alone, is written out twice, and after words says "(× 2)". */
function readableLine(line: string): string {
  const chords = [...line.matchAll(CHORDS)].map((match) => match[1]!);
  const times = Number(REPEATED_CHORDS.exec(chords.at(-1) ?? "")?.[1] ?? 0);
  if (times > 1 && chordsAlone(line) && (chords.length - 1) * times <= 32) {
    const played = chords.slice(0, -1).filter((chord) => !REPEATED_CHORDS.test(chord));
    line = `[${Array.from({ length: times }, () => played.join("] [")).join("] [")}]`;
  }
  return line
    .replace(CHORDS, (_, chord: string) => {
      const repeated = REPEATED_CHORDS.exec(chord);
      return repeated ? ` (× ${repeated[1]})` : `[${chord.replace("°", "dim")}]`;
    })
    .replace(/^\s+(?=\[)/, "")
    .trimEnd();
}

/** "Modulation +1 ton ½": the semitones it moves; null when it doesn't say, or holds for one part only. */
export function modulationSteps(comment: string): number | null {
  const match = /^modulati(?:o|on)?n\s*([+\-−–])?\s*(?:(\d)\s*tons?\s*(½)?|(½)\s*ton)\s*(?:[–-].*)?$/iu.exec(comment.trim());
  if (!match) return null;
  const steps = Number(match[2] ?? 0) * 2 + (match[3] || match[4] ? 1 : 0);
  return match[1] && match[1] !== "+" ? -steps : steps;
}

/** The section a comment names: "Pont", "Pré-refrain 2", "Refrain alternatif" (kept as its label), "Modulation +2 tons – Final". */
function namedSection(comment: string): { type: SectionType; label: string | null } | null {
  const said = comment.replace(/^modulation.*?[–]\s*/iu, "").trim();
  const heading = sectionHeading(said);
  if (heading) return { type: heading.type, label: heading.number ? said : null };
  const first = /^(\S+)\s+\S/u.exec(said);
  const kind = first ? sectionHeading(first[1]!) : null;
  return kind ? { type: kind.type, label: said } : null;
}

interface Block {
  type: SectionType | null;
  label: string | null;
  lines: string[];
}

function chartOf(body: string[], key: string | null): string {
  const out: string[] = [];
  let block: Block | null = null;
  let inChorus = false;
  let first = true;
  let currentKey = key;
  const write = (type: SectionType, label: string | null, lines: string[]) => {
    const environment = type.replace(/-/g, "_");
    out.push(label ? `{start_of_${environment}: ${label}}` : `{start_of_${environment}}`, ...lines, `{end_of_${environment}}`, "");
  };
  const end = () => {
    const done = block;
    block = null;
    while (done?.lines.at(-1) === "") done.lines.pop();
    if (!done?.lines.length) return;
    // The song's introduction, written over its first words.
    if (first && !done.type) {
      const words = done.lines.findIndex((line) => !chordsAlone(line));
      if (words > 0) write("intro", null, done.lines.splice(0, words));
    }
    // Any block but a verse and a chorus is named: one that isn't is a verse, or chords between two sections.
    write(done.type ?? (done.lines.every(chordsAlone) ? (first ? "intro" : "instrumental") : "verse"), done.label, done.lines);
    first = false;
  };
  for (const line of body) {
    const directive = DIRECTIVE.exec(line);
    const name = directive?.[1]!.toLowerCase();
    if (name === "soc") {
      end();
      inChorus = true;
      block = { type: "chorus", label: null, lines: [] };
    } else if (name === "eoc") {
      end();
      inChorus = false;
    } else if (name === "c") {
      const comment = directive![2]!;
      if (inChorus) {
        // "Si couplet", "Sinon": how the chorus ends depends on what follows.
        block!.lines.push(`{comment: ${comment}}`);
        continue;
      }
      end();
      const steps = modulationSteps(comment);
      const home = parseKey(currentKey ?? "");
      if (steps && home) {
        currentKey = formatKey({ ...home, semitone: (home.semitone + steps + 12) % 12 });
        out.push(`{key: ${currentKey}}`);
      }
      const named = namedSection(comment);
      if (named) block = { ...named, lines: [] };
      else if (!(steps && home)) out.push(`{comment: ${comment}}`);
    } else if (directive || line.startsWith("#")) {
      continue;
    } else if (line.trim() === "") {
      if (inChorus) block!.lines.push("");
      else if (block?.lines.length) end();
    } else {
      block ??= { type: null, label: null, lines: [] };
      block.lines.push(readableLine(line));
    }
  }
  end();
  return `${out.join("\n").trimEnd()}\n`;
}

/** The writers as they're listed, "–" between them; an arranger isn't one, nor "Inconnu". */
const writersOf = (value: string) =>
  value
    .split(/\s+[–—]\s+/)
    .map((name) => name.trim())
    .filter((name) => name && !/^(?:inconnu|arr\.)/i.test(name));

/** "Above All © 1999 X. Trad. © 2003 Y": the rights first, then the song's title in its own language. */
function copyrightOf(value: string | undefined): string {
  const at = value?.indexOf("©") ?? -1;
  const rights = at >= 0 ? value!.slice(at + 1).trim() : "";
  const original = at > 0 ? value!.slice(0, at).trim() : "";
  return [rights + (rights && original ? ` (${original})` : ""), "shir.fr"].filter(Boolean).join(" · ");
}

/** A file of shir.fr's, read; null when it isn't a song sheet (no title or no words). */
export function readShirSong(id: string, text: string): ShirSong | null {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  // The header: the directives before the first line of the song (a {soc} is one of the song's).
  let start = 0;
  const header: { name: string; value: string }[] = [];
  for (; start < lines.length; start++) {
    const directive = DIRECTIVE.exec(lines[start]!);
    if (!directive) {
      if (lines[start]!.trim() === "") continue;
      break;
    }
    const [name, value] = [directive[1]!.toLowerCase(), directive[2]!];
    if (name === "soc" || (name === "c" && !value.includes("©") && !value.startsWith("shir.fr"))) break;
    header.push({ name, value });
  }
  const value = (name: string) => header.find((one) => one.name === name)?.value;
  const title = value("t");
  const body = lines.slice(start);
  if (!title || !body.some((line) => line.trim() && !line.startsWith("#") && !DIRECTIVE.test(line))) return null;
  const comments = header.filter((one) => one.name === "c").map((one) => one.value);
  const sources = comments.find((one) => one.startsWith("shir.fr"));
  const references = sources?.split(/\s[–-]\s/)[1]?.replace(/[≈≠!]\s*/g, "").trim();
  const key = value("key");
  const tempo = Number(value("tempo"));
  const songKey = key && parseKey(key) ? key : null;
  return {
    id,
    title,
    writers: writersOf(value("st") ?? ""),
    copyright: copyrightOf(comments.find((one) => one.includes("©"))),
    references: references || null,
    key: songKey,
    tempo: tempo >= 20 && tempo <= 400 ? tempo : null,
    chart: `${songKey ? `{key: ${songKey}}\n\n` : ""}${chartOf(body, songKey)}`,
  };
}

/**
 * Sheet music's words and chords, bar by bar as they're played, made into a
 * chart: what each bar is (a verse, the chorus, a bridge) and the lines it's
 * sung in. From a PDF's page (issue #743) or a MusicXML file (issue #1045).
 */

export interface Syllable {
  text: string;
  x0: number;
  x1: number;
  /** A hyphen after it: the word goes on with the next syllable. */
  joined: boolean;
  /** Where its held note's line (an extender, "___") ends, when it has one. */
  heldTo?: number;
  /** The number a verse is given where it starts ("2."). */
  verse?: number;
  /** A line starts with it, once the one before is long enough: a hymn's capitals. */
  startsLine?: boolean;
  /** The chords sung from it, and the bar lines before it ("|"), in the order they come. */
  chords: ChordMark[];
}

export interface ChordMark {
  chord: string;
  x: number;
}

export const BAR = "|";

/** A bar's words and chords on one row: its syllables (each with the chords sung from it), the chords held from the staff before, and those after its words. */
export interface BarContent {
  lead: ChordMark[];
  syllables: Syllable[];
  trailing: ChordMark[];
}

export type Part = {
  syllables: Syllable[];
  trailing: string[];
  continues: boolean;
  /** A line of chords alone. */
  alone?: boolean;
  /** A bar of chords alone, among the words' (an interlude): on a line of its own. */
  instrumental?: boolean;
};

export interface Block {
  kind: "verse" | "chorus" | "bridge";
  /** What's sung in it, put into lines once it's whole (a word cut at a staff's end may end in the next block). */
  parts: Part[];
  lines: string[];
  /** It starts with its verse's number. */
  numbered?: boolean;
}

/** A bar as it's played: its words and chords, what it is. */
export interface PlayedBar {
  /** The staff it's printed on, or whatever a verse's number holds for. */
  staff: object;
  content: BarContent;
  /** Its words, to tell when they come back. */
  key: string | null;
  /** A verse's own words (stacked verses that differ), or its number starting it. */
  verse: number | null;
  numbered: boolean;
  inEnding: boolean;
  /** It starts a bar; the rest of one cut by a verse's number doesn't. */
  first: boolean;
  /** A staff's first bar: the song's, with no chord yet, is a pickup. */
  opens: boolean;
}

/** A bar played, in two where a verse's number starts that verse in it. */
export function playedBar(content: BarContent, { verse, ...rest }: Pick<PlayedBar, "staff" | "verse" | "inEnding" | "opens">): PlayedBar[] {
  const item = (part: BarContent, numbered: number | null, first: boolean): PlayedBar => {
    const words = part.syllables.map((syllable) => syllable.text + (syllable.joined ? "" : " ")).join("");
    const key = words.toLowerCase().replace(/[^\p{L}\s]/gu, "").replace(/\s+/g, " ").trim() || null;
    return { ...rest, content: part, key, verse: numbered ?? (part.syllables.length ? verse : null), numbered: numbered !== null, first };
  };
  const split = content.syllables.findIndex((syllable) => syllable.verse !== undefined);
  if (split <= 0) return [item(content, split === 0 ? content.syllables[0]!.verse! : null, true)];
  return [item({ lead: content.lead, syllables: content.syllables.slice(0, split), trailing: [] }, null, true), item({ lead: [], syllables: content.syllables.slice(split), trailing: content.trailing }, content.syllables[split]!.verse!, false)];
}

/** What each bar is: a verse where stacked verses differ or a verse's number starts one; the chorus where the same words come back with something else between; after a chorus, the rest is a bridge. */
export function blocksOf(played: PlayedBar[]): Block[] {
  // The chorus: words that come back with a verse, or something sung once, between.
  const count = new Map<string, number>();
  for (const one of played) if (one.key) count.set(one.key, (count.get(one.key) ?? 0) + 1);
  const evidence = (one: PlayedBar) => one.verse !== null || (one.key !== null && count.get(one.key) === 1 && !one.inEnding);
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
  let numbered: object | null = null;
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
      [next, fresh, numbered, stackedSeen, row] = ["verse", !(kind === "verse" && numbered && !stackedSeen), one.staff, false, -1];
    } else if (one.verse !== null) {
      next = "verse";
      fresh = kind !== "verse" || (row !== null && row !== -1 && row !== one.verse);
      [row, stackedSeen] = [one.verse, true];
    } else if (!one.key) next = kind ?? "verse";
    else if (inChorus[i] && !(numbered === one.staff && !stackedSeen)) next = "chorus";
    else if (kind === "verse" && numbered) next = "verse";
    else next = chorusSeen ? "bridge" : "verse";
    if (next !== "verse") [row, numbered] = [null, null];
    if (next === "chorus") chorusSeen = true;
    if (next !== kind || fresh) blocks.push({ kind: next, parts: [], lines: [], ...(one.numbered ? { numbered: true } : {}) });
    kind = next;

    // Its bar line first (not before a song's pickup), the chords held into it, its words and chords.
    const { content } = one;
    const chords = content.syllables.some((syllable) => syllable.chords.length) || content.lead.length > 0 || content.trailing.length > 0;
    const bar = one.first && !(pickup && !chords && content.syllables.length > 0 && one.opens);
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
      if (syllable.startsLine && length() >= 16) push();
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

/** The blocks as a chart's text, each under its name. */
export function chartOf(blocks: Block[]): string {
  for (const block of blocks) block.lines = linesFrom(block.parts);
  if (!blocks.some((block) => block.kind === "chorus")) findChorus(blocks);
  let verse = 0;
  const label = { chorus: "Chorus", bridge: "Bridge" } as const;
  return blocks
    .filter((block) => block.lines.length)
    .map((block) => [block.kind === "verse" ? `Verse ${++verse}` : label[block.kind], ...block.lines].join("\n"))
    .join("\n\n");
}

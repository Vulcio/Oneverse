import { bestRepeat, repeatPass, type RepeatMatch } from "./repeats.js";
import type { SectionType, SupportedImportFormat } from "../constants/index.js";
import { passChanged, passLines } from "./pass.js";
import { parseSongText } from "../import-detection/detect-format.js";
import { isLrc } from "../import-detection/lrc.js";
import { readSongFile, type SongFileDetails } from "../import-detection/song-details.js";
import { headingWithContent, repeatCall, sectionHeading, type RepeatCall } from "../chordpro/section-labels.js";
import { transposeChord } from "../chords/chord.js";
import { generateId, ID_PREFIXES } from "../ids/index.js";
import { parseKey } from "../music-keys/transpose.js";
import { importedBars, importedRhythm, parsedSectionsToV2, type ImportedBars } from "../schemas/parsed-song.js";
import {
  flowItemId,
  parseSongDocumentV2,
  type SectionInstance,
  type SectionV2,
  type SongDefaultsV2,
  type SongDocumentV2,
} from "../schemas/song-document-v2.js";
import { reconcileFlow, reconcileSections } from "./reconcile.js";
import { chordsOnly, retypeByWords, splitRunTogether, takeRepeatCount } from "./tidy-import.js";
import { withoutPlainLabels } from "./section-names.js";

// A ChordPro comment ("{comment: x2}") is a note line for the band. The import
// parsers have no notes, so each goes through it marked, with its brackets
// hidden so they aren't read as chords, and is turned back afterwards.
const COMMENT_LINE = /^\s*\{\s*(?:comment|c|comment_italic|ci|comment_box|cb)\s*:\s*(.*?)\s*\}\s*$/i;
const NOTE_MARK = "\u2063note\u2063";
const OPEN = "\uE000";
const CLOSE = "\uE001";

// "{chorus}" (or "{chorus: Final chorus}") sings the last chorus again, and
// "{key: A}" after the first changes key from there on. Each goes through the
// parser as a section of its own holding just a marker, and becomes part of
// the flow afterwards.
const REPEAT_CHORUS = /^\s*\{\s*chorus\s*(?::\s*(.*?)\s*)?\}\s*$/i;
const KEY_LINE = /^\s*\{\s*key\s*:\s*(.*?)\s*\}\s*$/i;
const BLOCK_START = /^\s*\{\s*(start_of_\w[\w-]*|so[vcbt])\b/i;
const BLOCK_END = /^\s*\{\s*(end_of_\w[\w-]*|eo[vcbt])\b/i;
const REPEAT_MARK = "\u2063repeat\u2063";
const FIELD = "\u2063";
// The first line of a block of words numbered as a hymn's verse is: "1. Amazing grace".
const NUMBERED_VERSE = /^\d{1,2}[.)]\s+\S/;
const TAB_WIDTH = 8;

/** Tabs as the spaces they stood for (8 columns, as browsers and text editors show them), so chords stay over their words. */
function expandTabs(text: string): string {
  if (!text.includes("\t")) return text;
  return text
    .split("\n")
    .map((line) => {
      let out = "";
      for (const character of line) out += character === "\t" ? " ".repeat(TAB_WIDTH - (out.length % TAB_WIDTH)) : character;
      return out;
    })
    .join("\n");
}

/** The section a repeat calls: the numbered one of its type ("Verse 2"), else the last of its type written. */
function calledSection(sections: SectionV2[], type: SectionType, number: string | null): SectionV2 | null {
  const ofType = sections.filter((section) => section.type === type);
  if (number && /^\d+$/.test(number)) return ofType[Number(number) - 1] ?? ofType.at(-1) ?? null;
  return ofType.at(-1) ?? null;
}
const KEY_MARK = "\u2063key\u2063";

// Comments before the first section that aren't about the music: the
// song's copyright, and its address on the site it came from.
const COPYRIGHT_NOTE = /^(?:©|\(c\)\s|copyright\b)/i;
const ADDRESS_NOTE = /^(?:https?:\/\/|www\.)\S+/i;
// A comment saying the key changes, right after the "{key: A}" that changes it.
const KEY_CHANGE_NOTE = /\b(?:key change|change of key|modulation|changement de (?:tonalit[ée]|ton)|cambio de (?:tonalidad|tono)|mudan[çc]a de tom|tonartwechsel)/iu;

/** A chart: its sections, each once, and the order they're sung in. */
export interface SongChart {
  sections: SectionV2[];
  flow: SectionInstance[];
  /** The key the text starts in ("{key: A}"), if it gives one. */
  key: string | null;
  /** A copyright line before the first section ("{comment: © 2020 …}"), if there is one. */
  copyright: string | null;
  /** The song's details the text gives (its "{title}", "Capo 2" on top, an LRC file's tags; issue #438). */
  details: SongFileDetails;
}

/**
 * The first line's "2. " dropped when it numbers a section headed "Verse 2" (or
 * a verse headed without a number), its chords moved with it.
 */
function withoutVerseNumber(section: SectionV2, number: string | null, bars?: ImportedBars): void {
  const first = section.lines.find((line) => line.kind !== "note");
  const digits = number === null ? (section.type === "verse" ? "\\d+" : null) : number.match(/^\d+/)?.[0];
  if (!first || !digits) return;
  const prefix = new RegExp(`^${digits}[.)]\\s+`).exec(first.text)?.[0];
  if (!prefix) return;
  first.text = first.text.slice(prefix.length);
  first.chords = first.chords.map((chord) => ({ ...chord, at: Math.max(0, chord.at - prefix.length) }));
  const marks = bars?.marks.get(first.id);
  if (marks) bars!.marks.set(first.id, marks.map((mark) => ({ ...mark, at: Math.max(0, mark.at - prefix.length) })));
}

/** Semitones from one key to another, the shorter way (-5 to +6); null if either can't be read. */
function keySteps(from: string, to: string): number | null {
  const [a, b] = [parseKey(from), parseKey(to)];
  if (!a || !b) return null;
  const up = (((b.semitone - a.semitone) % 12) + 12) % 12;
  return up > 6 ? up - 12 : up;
}

const sameContent = (a: SectionV2, b: SectionV2) =>
  a.type === b.type &&
  JSON.stringify(a.lines.map((line) => [line.kind, line.text, line.chords.map((c) => [c.at, c.raw])])) ===
    JSON.stringify(b.lines.map((line) => [line.kind, line.text, line.chords.map((c) => [c.at, c.raw])]));

/**
 * Pasted or typed text (ChordPro, chords over lyrics, plain lyrics) as v2
 * sections with fresh IDs, and the order they're sung in: as written, plus
 * a pass for each ChordPro "{chorus}". Comments standing between sections
 * ("{comment: Softer}") become the note of the pass that follows, and a
 * "{key: A}" after the first a key change on it - with the sections written
 * after it (in the new key, as ChordPro does) stored back in the song's key,
 * and one that then matches an earlier section sung as that section again.
 * A comment that only names a section ("{comment: Verse 2}", "Refrain",
 * "Pont") sets the type and label of the section after it, and a "2. "
 * numbering its first line is dropped. Comments before the first section
 * give the song's copyright ("© …") or are its address on a site, left out;
 * one saying the key changes, right after a "{key}", is left out too.
 * `mergeRepeats` (importing a file): a section written out again is sung
 * as that section again rather than kept twice - as it was, moved up or
 * down, with a few chords of its own, or only its end (issue #231, see
 * matchRepeat). Bar lines written among the chords (issue #460) give a
 * section its rhythm, in bars of `beatsPerBar` beats (the song's time
 * signature's top number) unless the text gives a time signature.
 */
export function songFromText(text: string, format: SupportedImportFormat, options: { mergeRepeats?: boolean; beatsPerBar?: number } = {}): SongChart {
  const file = readSongFile(text);
  const details = file.details;
  if (!file.body.trim()) return { sections: [], flow: [], key: details.key ?? null, copyright: details.copyright ?? null, details };
  // An LRC file is its words.
  if (file.body !== text && isLrc(text)) format = "RAW_TEXT";
  // Bar lines written among the chords (issue #460): made each section's rhythm once it's tidied.
  const bars = importedBars();
  const reader = new ChartReader(bars, !!options.mergeRepeats);
  reader.readAll(parsedSectionsToV2(parseSongText(markText(file.body, format === "CHORDPRO"), format), bars));
  return reader.finish(details, options.beatsPerBar);
}

const unmark = (value: string) => value.replaceAll(OPEN, "[").replaceAll(CLOSE, "]");

/**
 * The text with what the parsers can't read marked for songFromText: a
 * repeat ("Repeat chorus", "{chorus}"), a "{key}" and a comment, each a
 * section of its own holding a marker (or a note line, for a comment
 * within a section), brackets hidden; a comment naming a section its
 * heading; "Verse 1: Amazing grace…" a heading, then its words.
 */
function markText(text: string, chordPro: boolean): string {
  const hide = (value: string) => value.replaceAll("[", OPEN).replaceAll("]", CLOSE);
  let inBlock = false;
  // A marker is a section of its own: in ChordPro an environment (blank lines don't end one), elsewhere a block between blank lines.
  const marker = (mark: string, value: string) => (inBlock ? "" : chordPro ? `{start_of_other}\n${mark}${hide(value)}\n{end_of_other}` : `\n${mark}${hide(value)}\n`);
  const repeatMarker = (call: RepeatCall, label: string, written: string) => marker(REPEAT_MARK, [call.type, call.number ?? "", call.times, label, written].join(FIELD));
  const lines = expandTabs(text).split(/\r\n|\r|\n/);
  const nextLine = (from: number) => lines.slice(from + 1).find((line) => line.trim() !== "")?.trim() ?? "";
  const chordProLine = (line: string, index: number): string | null => {
    if (BLOCK_START.test(line)) inBlock = true;
    else if (BLOCK_END.test(line)) inBlock = false;
    const comment = COMMENT_LINE.exec(line);
    if (comment) {
      const said = comment[1]!;
      const call = inBlock ? null : repeatCall(said);
      if (call) return repeatMarker(call, "", said);
      // A comment that only names a section starts it, unless an environment follows to say so.
      if (!inBlock && sectionHeading(said) && !BLOCK_START.test(nextLine(index))) return `\n${said}`;
      return NOTE_MARK + hide(said);
    }
    const repeat = REPEAT_CHORUS.exec(line);
    if (repeat) return repeatMarker({ type: "chorus", number: null, times: 1 }, repeat[1] ?? "", "");
    const key = KEY_LINE.exec(line);
    if (key) return marker(KEY_MARK, key[1]!);
    return null;
  };
  return lines
    .map((line, index) => {
      const read = chordPro ? chordProLine(line, index) : null;
      if (read !== null) return read;
      if (inBlock) return line;
      // "Repeat chorus", "Chorus x2", "Refrain (bis)": the section sung again.
      const call = repeatCall(line);
      if (call) return repeatMarker(call, "", line.trim());
      // "Verse 1: Amazing grace…", "[Intro] G D Em C": the heading, then what follows it.
      const split = headingWithContent(line);
      if (split) return `${split.heading}\n${split.rest}`;
      return line;
    })
    .join("\n");
}

/**
 * Reads the parsed sections of a marked text (see markText) into a chart,
 * one at a time, in order: the sections kept, the flow, and what's carried
 * to the next pass - a cue (comments standing between sections) and a key
 * change.
 */
class ChartReader {
  readonly sections: SectionV2[] = [];
  readonly flow: SectionInstance[] = [];
  // Comments standing between sections: a cue for the pass that follows.
  private cue: SectionV2 | null = null;
  private songKey: string | null = null;
  private currentKey: string | null = null;
  // Semitones the text has moved from the song's key: what's written after a key change is stored back in the song's key.
  private shift = 0;
  private keyChange: SectionInstance["keyChange"] = null;
  private copyright: string | null = null;
  // Just after a "{key}" line: a comment saying so is left out.
  private afterKey = false;

  constructor(
    private readonly bars: ImportedBars,
    /** A file read in (issue #438): tidied, and a section written out again sung as that section again. */
    private readonly mergeRepeats: boolean,
  ) {}

  readAll(queue: SectionV2[]) {
    for (let index = 0; index < queue.length; index++) {
      const parts = this.read(queue[index]!);
      if (parts) {
        // Sections run together: read as their parts (a cue and key change stay with the first).
        queue.splice(index, 1, ...parts);
        index--;
      }
    }
  }

  /** One parsed section; the sections it's made of instead, when it's several run together. */
  private read(section: SectionV2): SectionV2[] | null {
    const only = section.lines.length === 1 ? section.lines[0]!.text : "";
    if (only.startsWith(KEY_MARK)) return this.readKey(unmark(only.slice(KEY_MARK.length)).trim());
    if (only.startsWith(REPEAT_MARK)) return this.readRepeat(unmark(only.slice(REPEAT_MARK.length)));
    if (this.readHeadingAlone(section)) return null;
    section.lines = section.lines.map((line) => (line.text.startsWith(NOTE_MARK) ? { ...line, kind: "note", text: unmark(line.text.slice(NOTE_MARK.length)), chords: [] } : line));
    if (section.type === "other" && !section.label && section.lines.length > 0 && section.lines.every((line) => line.kind === "note")) return this.readCue(section);
    this.afterKey = false;
    this.name(section);
    // A file read in, tidied (issue #438): "(x2)", sections run together, a wrong heading, chords alone.
    let times = 1;
    if (this.mergeRepeats) {
      times = takeRepeatCount(section);
      const parts = splitRunTogether(section, this.sections);
      if (parts) return parts;
      retypeByWords(section, this.sections);
      if (section.type === "other" && !section.label && chordsOnly(section)) section.type = this.sections.length === 0 ? "intro" : "instrumental";
    }
    // Last: parts split off above are read again, and must be moved once.
    this.inSongKey(section);
    this.place(section, times);
    return null;
  }

  /** "{key: A}": the song's key the first time, a key change on the next pass after. */
  private readKey(key: string): null {
    this.afterKey = this.currentKey !== null;
    if (this.currentKey === null) {
      this.songKey = this.currentKey = key;
      return null;
    }
    const steps = keySteps(this.currentKey, key);
    if (steps) {
      this.keyChange = { steps, key };
      this.shift += steps;
      this.currentKey = key;
    }
    return null;
  }

  /** "Repeat chorus", "{chorus}": that section sung again, as many times; nothing of that kind sung yet, kept as the note it was. */
  private readRepeat(fields: string): null {
    const [type, number, times, written, said] = fields.split(FIELD);
    const label = written?.trim() || this.takeHeading()?.label;
    const target = calledSection(this.sections, type as SectionType, number || null);
    if (target) {
      for (let time = 0; time < Number(times); time++) this.flow.push(this.pass({ id: generateId(ID_PREFIXES.flowItem), sectionId: target.id, ...(label && { label }) }));
    } else if (said?.trim()) {
      const note: SectionV2 = { id: generateId(ID_PREFIXES.section), type: "other", label: null, showLabel: true, lines: [{ id: generateId(ID_PREFIXES.line), kind: "note", text: said.trim(), chords: [] }] };
      if (this.cue) this.cue.lines.push(...note.lines);
      else this.cue = note;
    }
    return null;
  }

  /** A heading with nothing under it ("[Chorus]" alone): that section sung again, when there is one. */
  private readHeadingAlone(section: SectionV2): boolean {
    if (section.lines.length > 0 || !section.label) return false;
    const heading = sectionHeading(section.label);
    const target = heading ? calledSection(this.sections, heading.type, heading.number) : null;
    if (!target) return false;
    this.flow.push(this.pass({ id: generateId(ID_PREFIXES.flowItem), sectionId: target.id }));
    return true;
  }

  /**
   * Notes alone, standing between sections: the cue of the pass that
   * follows. Before the first section, a copyright is the song's and its
   * address on a site is left out; a note that the key changes, after a
   * "{key}", too.
   */
  private readCue(section: SectionV2): null {
    section.lines = section.lines.filter((line) => {
      const text = line.text.trim();
      if (!text || (this.afterKey && KEY_CHANGE_NOTE.test(line.text))) return false;
      if (this.sections.length > 0) return true;
      if (COPYRIGHT_NOTE.test(text)) {
        this.copyright ??= text;
        return false;
      }
      return !ADDRESS_NOTE.test(text);
    });
    if (section.lines.length === 0) return null;
    // Two cues in a row: the first was a section of notes after all.
    if (this.cue) this.addSection(this.cue);
    this.cue = section;
    return null;
  }

  /** Its type and label from a cue naming it, or its own heading; a verse's "2. " numbering dropped (a hymn's verses numbered with no headings are verses). */
  private name(section: SectionV2) {
    const heading = this.takeHeading();
    if (heading) {
      section.type = heading.type;
      section.label ??= heading.label;
    }
    const named = heading ?? (section.label ? sectionHeading(section.label) : null);
    if (named) withoutVerseNumber(section, named.number, this.bars);
    else if (section.type === "other" && !section.label && NUMBERED_VERSE.test(section.lines.find((line) => line.kind !== "note")?.text ?? "")) {
      section.type = "verse";
      withoutVerseNumber(section, null, this.bars);
    }
  }

  /** Written in the key it's sung in (after a key change): stored in the song's key. */
  private inSongKey(section: SectionV2) {
    if (this.shift % 12 === 0) return;
    for (const line of section.lines) {
      line.chords = line.chords.map((chord) => ({ ...chord, raw: transposeChord(chord.raw, -this.shift, this.songKey) }));
    }
  }

  /**
   * A section in the flow, `times` over: kept, or (issue #231) a pass of an
   * earlier one it sings again - as written, moved up or down, with a few
   * chords of its own, or the end of it; after a key change, only as written.
   */
  private place(section: SectionV2, times: number) {
    const earlier = this.mergeRepeats ? bestRepeat(this.sections, section, this.songKey, { loose: true }) : this.shift % 12 !== 0 ? this.sameAsEarlier(section) : null;
    if (earlier) {
      this.flow.push(
        this.pass({
          id: generateId(ID_PREFIXES.flowItem),
          sectionId: earlier.of.id,
          ...(section.label && section.label !== earlier.of.label && { label: section.label }),
          ...repeatPass(earlier.match),
        }),
      );
    } else {
      this.sections.push(section);
      this.flow.push(this.pass({ id: flowItemId(section.id), sectionId: section.id }));
    }
    this.again(times - 1);
  }

  private sameAsEarlier(section: SectionV2): { of: SectionV2; match: RepeatMatch } | null {
    const same = this.sections.find((other) => sameContent(other, section));
    return same ? { of: same, match: { kind: "same" } as RepeatMatch } : null;
  }

  /** A comment naming the section that follows ("{comment: Verse 2}") is its heading, not part of its note. */
  private takeHeading() {
    const cue = this.cue;
    const found = cue ? sectionHeading(cue.lines[0]!.text) : null;
    if (!cue || !found) return null;
    const text = cue.lines[0]!.text.trim().replace(/^\[\s*|\s*:?\s*\]?$/g, "");
    cue.lines = cue.lines.slice(1);
    if (cue.lines.length === 0) this.cue = null;
    // A plain name ("Chorus", "Refrain") is shown in the reader's language; a numbered one as written.
    return { ...found, label: found.number ? text : null };
  }

  /** A pass, with the cue and key change carried to it. */
  private pass(item: SectionInstance): SectionInstance {
    const note = this.cue ? this.cue.lines.map((line) => line.text).join(" / ").slice(0, 500) : null;
    const change = this.keyChange;
    this.cue = null;
    this.keyChange = null;
    return { ...item, ...(note && { note }), ...(change && { keyChange: change }) };
  }

  /** The pass just added, sung again as many more times. */
  private again(more: number) {
    const before = this.flow.at(-1);
    for (let time = 0; before && time < more; time++) this.flow.push({ ...before, id: generateId(ID_PREFIXES.flowItem) });
  }

  private addSection(section: SectionV2) {
    this.sections.push(section);
    this.flow.push({ id: flowItemId(section.id), sectionId: section.id });
  }

  /** The chart: an imported song's chords alone at the very end its outro, notes at the end a section, each section's rhythm from its bar lines. */
  finish(details: SongFileDetails, songBeatsPerBar: number | undefined): SongChart {
    const { sections, flow } = this;
    const last = sections.at(-1);
    if (this.mergeRepeats && last && last.type === "instrumental" && !last.label && chordsOnly(last) && flow.at(-1)?.sectionId === last.id && sections.length > 1) last.type = "outro";
    // Notes at the very end: nothing follows, so they stay a section.
    if (this.cue) this.addSection(this.cue);
    // A bar's beats: the text's time signature, else the song's, else 4.
    const beatsPerBar = Number(/^(\d{1,2})\//.exec(details.timeSignature ?? "")?.[1] ?? songBeatsPerBar ?? 4) || 4;
    for (const section of sections) section.rhythm ??= importedRhythm(section, this.bars, beatsPerBar);
    // Imported (issue #344): a "Verse 2" that only says what the name would is left out, so it's named by the rule, in the reader's language.
    const found = { key: this.songKey ?? details.key ?? null, copyright: this.copyright ?? details.copyright ?? null, details };
    if (this.mergeRepeats) return { ...withoutPlainLabels({ sections, flow }), ...found };
    return { sections, flow, ...found };
  }
}

/** Pasted or typed text as v2 sections, with fresh IDs (see songFromText). */
export function sectionsFromText(text: string, format: SupportedImportFormat): SectionV2[] {
  return songFromText(text, format).sections;
}

/**
 * The song after its content was edited as text: the text parsed, IDs
 * kept from `previous` wherever the content is still there, and the
 * revision moved on. `content` undefined keeps the previous sections. The
 * flow follows the text when it repeats a section ("{chorus}"); otherwise
 * the previous flow keeps its shape (see reconcileFlow).
 */
export function songDocumentFromText(
  previous: SongDocumentV2 | null,
  change: { content?: string; format: SupportedImportFormat; defaults?: SongDefaultsV2; mergeRepeats?: boolean },
): SongDocumentV2 {
  const beatsPerBar = change.defaults?.timeSignature?.numerator ?? previous?.defaults.timeSignature?.numerator;
  const parsed = change.content === undefined ? null : songFromText(change.content, change.format, { mergeRepeats: change.mergeRepeats, ...(beatsPerBar && { beatsPerBar }) });
  const sections = parsed ? reconcileSections(previous?.sections ?? [], parsed.sections) : (previous?.sections ?? []);
  let flow: SectionInstance[];
  if (parsed && parsed.flow.length > parsed.sections.length) {
    // The reconciled sections line up with the parsed ones.
    const ids = new Map(parsed.sections.map((section, i) => [section.id, sections[i]!.id]));
    // A section's passes keep their IDs, in order (notes and arrangements point at them, issue #256).
    const before = new Map<string, string[]>();
    for (const item of previous?.flow ?? []) before.set(item.sectionId, [...(before.get(item.sectionId) ?? []), item.id]);
    const seen = new Map<string, number>();
    flow = parsed.flow.map((item) => {
      const sectionId = ids.get(item.sectionId)!;
      const n = seen.get(sectionId) ?? 0;
      seen.set(sectionId, n + 1);
      return { ...item, id: n === 0 ? flowItemId(sectionId) : (before.get(sectionId)?.[n] ?? item.id), sectionId };
    });
  } else {
    flow = reconcileFlow(previous, sections);
    // The text's key changes: its chords were read back into the song's key, so without them they'd sound in the wrong one.
    const lineUp = flow.length === parsed?.flow.length && flow.every((item, i) => item.sectionId === sections[i]?.id);
    if (lineUp) flow = flow.map((item, i) => ({ ...item, ...(parsed!.flow[i]!.keyChange && { keyChange: parsed!.flow[i]!.keyChange }) }));
  }
  return parseSongDocumentV2({
    $schema: "song-document/v2",
    revision: (previous?.revision ?? 0) + 1,
    defaults: { ...(previous?.defaults ?? {}), ...(change.defaults ?? {}) },
    sections,
    flow,
  });
}

/**
 * The song after its sections (and/or its flow) were edited in the
 * structured editor, which keeps IDs itself: taken as they are - the flow
 * following the sections when it isn't given - and the revision moved on.
 */
export function songDocumentFromSections(
  previous: SongDocumentV2 | null,
  change: { sections?: SectionV2[]; flow?: SectionInstance[]; defaults?: SongDefaultsV2 },
): SongDocumentV2 {
  const sections = change.sections ?? previous?.sections ?? [];
  return parseSongDocumentV2({
    $schema: "song-document/v2",
    revision: (previous?.revision ?? 0) + 1,
    defaults: { ...(previous?.defaults ?? {}), ...(change.defaults ?? {}) },
    sections,
    flow: change.flow ?? reconcileFlow(previous, sections),
  });
}

/**
 * A stored song document, checked. Anything but SongDocument v2 throws,
 * naming the format it found.
 */
export function readSongDocument(json: unknown): SongDocumentV2 {
  const schema = (json as { $schema?: unknown } | null)?.$schema;
  if (schema !== "song-document/v2") throw new Error(`Not a SongDocument v2 (its $schema is ${JSON.stringify(schema ?? null)})`);
  return parseSongDocumentV2(json);
}


/** A line with its chords inline: "[G]Amazing grace how [G7]sweet". */
export function lineToInlineText(line: SectionV2["lines"][number]): string {
  if (line.kind === "note") return `{comment: ${line.text}}`;
  let text = "";
  let cursor = 0;
  for (const chord of line.chords) {
    text += line.text.slice(cursor, chord.at) + `[${chord.raw}]`;
    cursor = chord.at;
  }
  return text + line.text.slice(cursor);
}

/**
 * The chart as ChordPro, without the song's details: what the song editor
 * shows as text, and the body of a ChordPro export. Each section once, in
 * stored order. sectionsFromText() reads it back to the same sections
 * (with new IDs).
 */
export function sectionsToChordPro(sections: SectionV2[]): string {
  const lines: string[] = [];
  for (const section of sections) {
    // Every section as a {start_of_x} environment (ChordPro 6 allows any name), so its type and label read back.
    const environment = section.type.replace(/-/g, "_");
    lines.push(section.label ? `{start_of_${environment}: ${section.label}}` : `{start_of_${environment}}`);
    for (const line of section.lines) lines.push(lineToInlineText(line));
    lines.push(`{end_of_${environment}}`, "");
  }
  const text = lines.join("\n").trimEnd();
  return text ? text + "\n" : "";
}

/** The song's details a ChordPro export carries (they live in SongVersion columns, not the document). */
export interface ChordProDetails {
  title: string;
  subtitle?: string | null;
  artists?: string[];
  composers?: string[];
  lyricists?: string[];
  album?: string | null;
  year?: number | null;
  copyright?: string | null;
  ccli?: string | null;
  capo?: number | null;
}

/**
 * The chart in the order it's sung, as ChordPro: each section in full the
 * first time; a chorus sung again as "{chorus}", any other section written
 * out again. A key change is a "{key: A}" before its pass, and from there on
 * sections are written out in full in the new key (as other ChordPro apps
 * expect); a pass's note is a comment before it.
 */
export function flowToChordPro(doc: Pick<SongDocumentV2, "sections" | "flow">): string {
  if (doc.flow.length === 0) return sectionsToChordPro(doc.sections);
  const byId = new Map(doc.sections.map((section) => [section.id, section]));
  const seen = new Set<string>();
  const blocks: string[] = [];
  let shift = 0;
  let key: string | null = null;
  for (const item of doc.flow) {
    const section = byId.get(item.sectionId);
    if (!section) continue;
    const before: string[] = [];
    if (item.keyChange) {
      shift += item.keyChange.steps;
      key = item.keyChange.key;
      before.push(`{key: ${item.keyChange.key}}`);
    }
    if (item.note) before.push(`{comment: ${item.note}}`);
    const label = item.label ?? section.label ?? null;
    let body: string;
    // A pass with changes of its own (issue #205) is written out in full: ChordPro can't say "this chorus, but".
    const own = passChanged(item);
    if (!own && seen.has(section.id) && section.type === "chorus" && shift % 12 === 0) {
      body = label ? `{chorus: ${label}}` : "{chorus}";
    } else {
      const steps = shift + (item.transpose ?? 0);
      const lines = passLines(section, item).lines.map(({ replaced: _replaced, lyricChanged: _changed, ...line }) => ({
        ...line,
        chords: line.chords.map((chord) => ({ ...chord, raw: steps % 12 === 0 ? chord.raw : transposeChord(chord.raw, steps, key) })),
      }));
      body = sectionsToChordPro([{ ...section, label, lines }]).trimEnd();
    }
    seen.add(section.id);
    blocks.push([...before, body].join("\n"));
  }
  return blocks.join("\n\n") + "\n";
}

/** A ChordPro file for the song: its details as directives, then the chart in the order it's sung. */
export function songToChordPro(doc: SongDocumentV2, details: ChordProDetails): string {
  const header: string[] = [];
  const directive = (name: string, value: string | number | null | undefined) => {
    if (value !== null && value !== undefined && String(value).trim()) header.push(`{${name}: ${String(value).trim()}}`);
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
  directive("key", doc.defaults.key);
  directive("tempo", doc.defaults.tempo);
  if (doc.defaults.timeSignature) directive("time", `${doc.defaults.timeSignature.numerator}/${doc.defaults.timeSignature.denominator}`);
  if (details.capo) directive("capo", details.capo);
  const body = doc.sections.length > 0 ? flowToChordPro(doc) : "";
  return [header.join("\n"), body].filter(Boolean).join("\n\n").trimEnd() + "\n";
}

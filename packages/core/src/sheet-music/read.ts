import { decodeSongFile } from "../import-detection/decode.js";
import { unzipSync } from "fflate";
import { parseKey } from "../music-keys/transpose.js";
import { playedOrder, type BarSigns } from "./order.js";
import { childOf, childrenOf, numberOf, parseXml, textOf, within, type XmlElement } from "./xml.js";

/** A line of the sheet someone may follow on its own: the tenor, a second voice, the piano. */
export interface SheetVoice {
  /** The same each time the file is read: its part, and its voice there when the part has several. */
  id: string;
  /** Its part's name, when it says more than "Voice". */
  name: string | null;
  /** The part it's in, by place, and its voice there; null for the whole part (a piano's two staves). */
  part: number;
  voice: string | null;
  /** Its lowest and highest notes, as they sound (MIDI note numbers). */
  low: number;
  high: number;
}

export interface SheetBar {
  /** As printed; a bar is known by its place, never by this (a pickup may be "0" or "X17"). */
  number: string;
  /** How long it lasts, in quarter notes. */
  beats: number;
  /** Shorter than its time signature on purpose: the notes before the first full bar, or a bar split by a repeat. */
  pickup: boolean;
  /** Its key signature as it sounds: sharps, or flats below 0. */
  fifths: number;
  /** The verses written under it. */
  verses: string[];
}

export interface PlayedSheetBar {
  bar: number;
  /** The time through its repeat: a hymn's verse. */
  pass: number;
  /** Where it starts, in quarter notes from the start of what's played. */
  start: number;
}

/** What a MusicXML file holds, for a page to show and follow. */
export interface SheetScore {
  /** The time signature it starts in. */
  time: { numerator: number; denominator: number };
  /** Its first tempo, in quarter notes a minute; null when the file says none. */
  tempo: number | null;
  voices: SheetVoice[];
  bars: SheetBar[];
  order: PlayedSheetBar[];
  verses: string[];
}

export interface SheetMusic {
  score: SheetScore;
  /** The file itself, for writeSheetMusic(). */
  root: XmlElement;
}

/** A score is a few hundred kilobytes of text; what unpacks to more than this isn't one. */
const MOST_BYTES = 40 * 1024 * 1024;

/** The MusicXML text in a file: .musicxml and .xml as they are, .mxl unpacked. Null when there's none. */
export function sheetMusicText(bytes: Uint8Array): string | null {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return decodeSongFile(bytes);
  try {
    const scores = (name: string) => !name.startsWith("META-INF/") && /\.(musicxml|xml)$/i.test(name);
    let left = MOST_BYTES;
    // The size a file says it unpacks to is the room it's given: one that lies fails.
    const files = unzipSync(bytes, { filter: (file) => (file.name === "META-INF/container.xml" || scores(file.name)) && (left -= file.originalSize) >= 0 });
    const container = files["META-INF/container.xml"];
    const root = container ? parseXml(decodeSongFile(container) ?? "") : null;
    const named = root ? within(root, "rootfile")[0]?.attributes["full-path"] : undefined;
    const score = (named !== undefined ? files[named] : undefined) ?? Object.entries(files).find(([name]) => scores(name))?.[1];
    return score ? decodeSongFile(score) : null;
  } catch {
    return null;
  }
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A written note's MIDI number, or null for a rest or a drum. */
export function writtenMidi(note: XmlElement): number | null {
  const pitch = childOf(note, "pitch");
  const step = STEPS[textOf(pitch, "step") ?? ""];
  const octave = numberOf(pitch, "octave");
  return step === undefined || octave === null ? null : 12 * (octave + 1) + step + Math.round(numberOf(pitch, "alter") ?? 0);
}

/** How far a part's notes sound from where they're written (a clarinet's: -2). */
export function soundsFrom(part: XmlElement): number {
  const transpose = within(part, "transpose")[0];
  return Math.round(numberOf(transpose, "chromatic") ?? 0) + 12 * Math.round(numberOf(transpose, "octave-change") ?? 0);
}

export interface PlacedElement {
  element: XmlElement;
  /** Where it is in its bar, in the part's divisions. */
  at: number;
  /** How long it takes: a note's, 0 for the rest. */
  length: number;
}

/** A bar's elements where they are in time: moving back and forward is worked out, and left out. */
export function placed(measure: XmlElement): { elements: PlacedElement[]; length: number } {
  const elements: PlacedElement[] = [];
  let at = 0;
  let before = 0;
  let length = 0;
  for (const element of measure.children) {
    const duration = Math.max(0, numberOf(element, "duration") ?? 0);
    if (element.name === "backup") at = Math.max(0, at - duration);
    else if (element.name === "forward") at += duration;
    else if (element.name !== "note" || childOf(element, "grace")) elements.push({ element, at, length: 0 });
    else if (childOf(element, "chord")) elements.push({ element, at: before, length: duration });
    else {
      elements.push({ element, at, length: duration });
      before = at;
      at += duration;
    }
    length = Math.max(length, at);
  }
  return { elements, length };
}

export const voiceOf = (note: XmlElement) => textOf(note, "voice") || "1";
export const verseOf = (lyric: XmlElement) => lyric.attributes.number || "1";

/** Names that say nothing: every part's, or a program's own. */
const PLAIN_NAME = /^(voice|voices|voix|vocals?|chant|part|partie|staff|portée|musicxml part|instrument|melody|mélodie)?\s*\d*$/i;

function voicesOf(root: XmlElement, parts: XmlElement[]): SheetVoice[] {
  const list = childrenOf(childOf(root, "part-list"), "score-part");
  const names = parts.map((part) => textOf(list.find((one) => one.attributes.id === part.attributes.id), "part-name")?.replace(/\s+/g, " ") ?? "");
  return parts.flatMap((part, index) => {
    const from = soundsFrom(part);
    const ranges = new Map<string, { low: number; high: number }>();
    const whole = within(part, "staves").some((staves) => Number(staves.text) > 1);
    for (const measure of childrenOf(part, "measure"))
      for (const note of childrenOf(measure, "note")) {
        const midi = writtenMidi(note);
        if (midi === null) continue;
        const key = whole ? "" : voiceOf(note);
        const range = ranges.get(key) ?? { low: Infinity, high: -Infinity };
        ranges.set(key, { low: Math.min(range.low, midi + from), high: Math.max(range.high, midi + from) });
      }
    const own = ranges.size === 1 && !PLAIN_NAME.test(names[index]!) && names.filter((name) => name === names[index]).length === 1;
    return [...ranges].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([voice, range]) => ({
      id: ranges.size === 1 ? `${index + 1}` : `${index + 1}.${voice}`,
      name: own ? names[index]! : null,
      part: index,
      voice: ranges.size === 1 ? null : voice,
      ...range,
    }));
  });
}

/** An ending's numbers: "1", "1, 2", "1-3". */
function endingNumbers(text: string | undefined): number[] {
  const numbers = (text ?? "").split(/[,.\s]+/).flatMap((one) => {
    const [first, last] = one.split("-").map(Number);
    if (!first) return [];
    return Array.from({ length: Math.min(20, Math.max(1, (last || first) - first + 1)) }, (_, index) => first + index);
  });
  return numbers.length ? numbers : [1];
}

/** What the bar's signs say, in any of the parts: some programs write them in the first only. */
function signsOf(measures: XmlElement[], endingBefore: BarSigns["ending"]): { signs: BarSigns; ending: BarSigns["ending"] } {
  const signs: BarSigns = {};
  let ending = endingBefore ? { ...endingBefore, starts: false } : undefined;
  let after = ending;
  for (const barline of measures.flatMap((measure) => childrenOf(measure, "barline"))) {
    const repeat = childOf(barline, "repeat")?.attributes;
    if (repeat?.direction === "forward") signs.repeatStart = true;
    if (repeat?.direction === "backward") signs.repeatEnd = { times: Number(repeat.times) || signs.repeatEnd?.times || null };
    const bracket = childOf(barline, "ending")?.attributes;
    if (bracket?.type === "start") ending = after = { numbers: endingNumbers(bracket.number), starts: true };
    else if (bracket) after = undefined;
  }
  // A bar that starts and ends its bracket still has it.
  if (ending) signs.ending = ending;
  for (const { attributes: sound } of measures.flatMap((measure) => within(measure, "sound"))) {
    if (sound.segno !== undefined) signs.segno = sound.segno;
    if (sound.coda !== undefined) signs.coda = sound.coda;
    if (sound.tocoda !== undefined) signs.toCoda = sound.tocoda;
    if (sound.dalsegno !== undefined) signs.dalSegno = sound.dalsegno;
    if (sound.dacapo === "yes") signs.daCapo = true;
    if (sound.fine !== undefined && sound.fine !== "no") signs.fine = true;
  }
  return { signs, ending: after };
}

const inOrder = (verses: Iterable<string>) => [...new Set(verses)].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

/** Reads a MusicXML score, or null when the text isn't one: a file by part ("partwise"), as every program writes it. */
export function readSheetMusic(text: string): SheetMusic | null {
  const root = parseXml(text);
  if (root?.name !== "score-partwise") return null;
  const parts = childrenOf(root, "part");
  const measures = parts.map((part) => childrenOf(part, "measure"));
  const count = Math.max(0, ...measures.map((part) => part.length));
  if (count === 0) return null;

  const divisions = parts.map(() => 1);
  const from = parts.map(soundsFrom);
  let fifths = 0;
  let full = 4;
  let time: SheetScore["time"] | null = null;
  let ending: BarSigns["ending"];
  const signs: BarSigns[] = [];
  const bars = Array.from({ length: count }, (_, index): SheetBar => {
    const here = measures.flatMap((part) => part[index] ?? []);
    let beats = 0;
    measures.forEach((part, place) => {
      const measure = part[index];
      if (!measure) return;
      for (const attributes of childrenOf(measure, "attributes")) {
        divisions[place] = numberOf(attributes, "divisions") || divisions[place]!;
        const signature = childOf(attributes, "time");
        const [numerator, denominator] = [numberOf(signature, "beats"), numberOf(signature, "beat-type")];
        if (numerator && denominator) {
          full = (numerator * 4) / denominator;
          time ??= { numerator, denominator };
        }
        const key = numberOf(childOf(attributes, "key"), "fifths");
        if (key !== null && place === 0) fifths = from[0] ? nearestKey(key + 7 * from[0]) : key;
      }
      beats = Math.max(beats, placed(measure).length / divisions[place]!);
    });
    const read = signsOf(here, ending);
    ending = read.ending;
    signs.push(read.signs);
    return {
      number: here[0]?.attributes.number ?? String(index + 1),
      beats: beats || full,
      pickup: here.some((measure) => measure.attributes.implicit === "yes") || (index === 0 && beats > 0 && beats < full),
      fifths,
      verses: inOrder(here.flatMap((measure) => childrenOf(measure, "note").flatMap((note) => childrenOf(note, "lyric").map(verseOf)))),
    };
  });
  let start = 0;
  const order = playedOrder(signs, (first, last) => inOrder(bars.slice(first, last + 1).flatMap((bar) => bar.verses)).length).map(({ bar, pass }) => {
    const here = { bar, pass, start };
    start += bars[bar]!.beats;
    return here;
  });
  const tempo = measures.flatMap((part) => part.flatMap((measure) => within(measure, "sound"))).map(({ attributes }) => Number(attributes.tempo)).find((one) => one > 0) ?? null;
  return { root, score: { time: time ?? { numerator: 4, denominator: 4 }, tempo, voices: voicesOf(root, parts), bars, order, verses: inOrder(bars.flatMap((bar) => bar.verses)) } };
}

/** Semitones from the key a sheet starts in to the song's, the short way round; null without one. By key signature: a sheet rarely says if it's minor. */
export function stepsToKey({ bars }: SheetMusic["score"], songKey: string | null): number | null {
  const key = songKey ? parseKey(songKey) : null;
  if (!key) return null;
  const major = key.semitone + (key.minor ? 3 : 0);
  return nearestKey(major - 7 * bars[0]!.fifths);
}

/** The key signature with the fewest sharps or flats, of those that sound the same: 7 flats are 5 sharps. */
export function nearestKey(fifths: number): number {
  const within12 = ((fifths % 12) + 12) % 12;
  return within12 > 6 ? within12 - 12 : within12;
}

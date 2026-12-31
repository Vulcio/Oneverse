import { z } from "zod";
import { parseChord, type NoteName, type ParsedChord } from "../chords/chord.js";
import { placed, verseOf, voiceOf, writtenMidi, type PlacedElement } from "./read.js";
import { childOf, childrenOf, make, numberOf, textOf, within, type XmlElement } from "./xml.js";

/**
 * The small corrections someone makes to a converted sheet beside its PDF
 * (issue #1054): words, chords, a note's length or pitch, a bar line. Not an
 * editor: what a converter most often gets wrong, and nothing of the layout.
 * The page shows them with the same code the server makes them with.
 */

const place = z.number().int().min(0).max(10_000);
/** A note by where it is in the file: its part, its bar, and its place among the bar's notes. */
const note = { part: place, bar: place, note: place };

/** Note lengths, by MusicXML's names, in quarter notes. */
export const NOTE_LENGTHS = { whole: 4, half: 2, quarter: 1, eighth: 0.5, "16th": 0.25, "32nd": 0.125 } as const;
export type NoteLength = keyof typeof NOTE_LENGTHS;

export const SheetEditSchema = z.discriminatedUnion("do", [
  /** A verse's syllable under a note; a "-" at its end: the word goes on. Empty: none. */
  z.strictObject({ do: z.literal("words"), ...note, verse: z.string().min(1).max(10), text: z.string().max(100) }),
  /** The verse's syllables from this note on, one note later or earlier, up to the first note without any. */
  z.strictObject({ do: z.literal("moveWords"), ...note, verse: z.string().min(1).max(10), by: z.union([z.literal(1), z.literal(-1)]) }),
  /** The chord over a note, as musicians write it ("F#m7/C#"); empty: none. */
  z.strictObject({ do: z.literal("chord"), ...note, text: z.string().max(30) }),
  z.strictObject({ do: z.literal("length"), ...note, length: z.enum(Object.keys(NOTE_LENGTHS) as [NoteLength, ...NoteLength[]]), dots: z.number().int().min(0).max(2) }),
  /** Up or down some steps of the staff, in the key; a rest becomes a note. */
  z.strictObject({ do: z.literal("move"), ...note, by: z.number().int().min(-14).max(14) }),
  /** Flat (-1), natural (0) or sharp (1). */
  z.strictObject({ do: z.literal("alter"), ...note, alter: z.union([z.literal(-1), z.literal(0), z.literal(1)]) }),
  z.strictObject({ do: z.literal("rest"), ...note }),
  /** Another note like this one, after it. */
  z.strictObject({ do: z.literal("add"), ...note }),
  z.strictObject({ do: z.literal("remove"), ...note }),
  /** A bar line before this note, in every part. */
  z.strictObject({ do: z.literal("split"), ...note }),
  /** This bar and the next made one. */
  z.strictObject({ do: z.literal("join"), bar: place }),
  /** A bar taken out of every part. */
  z.strictObject({ do: z.literal("removeBar"), bar: place }),
  /** Another bar like this one after it, without its words: for one the converter missed. */
  z.strictObject({ do: z.literal("copyBar"), bar: place }),
  /** The key signature from this bar to the next one written: sharps, or flats (-1 to -7). The notes stay where they are on the staff. */
  z.strictObject({ do: z.literal("key"), bar: place, fifths: z.number().int().min(-7).max(7) }),
]);
export type SheetEdit = z.infer<typeof SheetEditSchema>;

/** Why a correction can't be made: nothing there (the file changed), a chord nobody can read, a note held over the new bar line, or a repeat between the two bars. */
export type SheetEditProblem = "missing" | "chord" | "held" | "repeat";
export class SheetEditError extends Error {
  constructor(readonly problem: SheetEditProblem) {
    super(`This correction can't be made: ${problem}`);
  }
}

/** What a bar line put in or taken out moves: for a report's places. */
export interface BarsMoved {
  bar: number;
  /** Put in after this much of the bar, 0 to 1 (1: a bar added after it); null: taken out, the bar and the next made one. */
  at: number | null;
  /** The whole bar taken out. */
  gone?: true;
}

const isRest = (element: XmlElement) => !!childOf(element, "rest");
/** Part of the note before it: another note of its chord. */
const isWith = (element: XmlElement) => !!childOf(element, "chord");
const isGrace = (element: XmlElement) => !!childOf(element, "grace");
const isHeld = (element: XmlElement) => childrenOf(element, "tie").some((tie) => tie.attributes.type === "stop");
const lyricOf = (element: XmlElement, verse: string) => childrenOf(element, "lyric").find((lyric) => verseOf(lyric) === verse);
const goesOn = (lyric: XmlElement | undefined) => ["begin", "middle"].includes(textOf(lyric, "syllabic") ?? "");
const without = (element: XmlElement, ...names: string[]) => {
  element.children = element.children.filter((child) => !names.includes(child.name));
};

/** MusicXML wants a note's elements in this order. */
const ORDER = ["grace", "chord", "pitch", "unpitched", "rest", "duration", "tie", "voice", "type", "dot", "accidental", "time-modification", "stem", "notehead", "notehead-text", "staff", "beam", "notations", "lyric", "play"];
function put(element: XmlElement, child: XmlElement) {
  const after = element.children.findIndex((one) => ORDER.indexOf(one.name) > ORDER.indexOf(child.name));
  element.children.splice(after < 0 ? element.children.length : after, 0, child);
}

const measuresOf = (root: XmlElement) => childrenOf(root, "part").map((part) => childrenOf(part, "measure"));

function find(root: XmlElement, at: { part: number; bar: number; note: number }) {
  const part = childrenOf(root, "part")[at.part];
  const measure = childrenOf(part, "measure")[at.bar];
  const element = childrenOf(measure, "note")[at.note];
  if (!part || !measure || !element) throw new SheetEditError("missing");
  return { part, measure, element };
}

/** What's in force where a bar starts, in a part: how many divisions a quarter has, its key signature, its time signature in quarters. */
function inForce(measures: readonly XmlElement[], bar: number) {
  let divisions = 1;
  let fifths = 0;
  let full = 4;
  for (const attributes of measures.slice(0, bar + 1).flatMap((measure) => childrenOf(measure, "attributes"))) {
    divisions = numberOf(attributes, "divisions") || divisions;
    fifths = numberOf(childOf(attributes, "key"), "fifths") ?? fifths;
    const time = childOf(attributes, "time");
    const [beats, type] = [numberOf(time, "beats"), numberOf(time, "beat-type")];
    if (beats && type) full = (beats * 4) / type;
  }
  return { divisions, fifths, full };
}

/** The notes of the same voice, in the order they're sung, that a syllable can be under: not one held from before, unless it has words. */
function sungWith(part: XmlElement, element: XmlElement, verse: string) {
  return childrenOf(part, "measure").flatMap((measure) => childrenOf(measure, "note").filter((one) => voiceOf(one) === voiceOf(element) && !isRest(one) && !isWith(one) && !isGrace(one) && (one === element || !isHeld(one) || lyricOf(one, verse))));
}

/** A syllable's place in its word, from the one before it and its own "-". */
function rejoin(notes: XmlElement[], verse: string, index: number) {
  const lyric = notes[index] && lyricOf(notes[index], verse);
  if (!lyric) return;
  const before = notes.slice(0, index).filter((one) => lyricOf(one, verse)).at(-1);
  const inWord = !!before && goesOn(lyricOf(before, verse));
  const syllabic = goesOn(lyric) ? (inWord ? "middle" : "begin") : inWord ? "end" : "single";
  without(lyric, "syllabic");
  lyric.children.unshift(make("syllabic", syllabic));
}

function setWords(root: XmlElement, { verse, text: typed, ...at }: Extract<SheetEdit, { do: "words" }>) {
  const { part, element } = find(root, at);
  const notes = sungWith(part, element, verse);
  const index = notes.indexOf(element);
  const had = lyricOf(element, verse);
  const continues = /[-‐‑–]\s*$/.test(typed.trim());
  const text = typed.trim().replace(/\s*[-‐‑–]+$/, "").trim();
  if (!text) element.children = element.children.filter((child) => child !== had);
  else {
    const lyric = had ?? make("lyric", [], { number: verse });
    // Several syllables on a note were joined by <elision>: now one text.
    without(lyric, "syllabic", "text", "elision", "extend");
    lyric.children.unshift(make("syllabic", continues ? "begin" : "single"), make("text", text));
    if (!had) put(element, lyric);
    rejoin(notes, verse, index);
  }
  rejoin(notes, verse, notes.findIndex((one, place) => place > index && lyricOf(one, verse)));
}

function moveWords(root: XmlElement, { verse, by, ...at }: Extract<SheetEdit, { do: "moveWords" }>) {
  const { part, element } = find(root, at);
  const notes = sungWith(part, element, verse);
  const first = notes.indexOf(element);
  let end = first;
  while (notes[end] && lyricOf(notes[end]!, verse)) end++;
  // Later: a note without words after them; earlier: the one before is free.
  if (end === first || (by === 1 ? !notes[end] : !notes[first - 1] || lyricOf(notes[first - 1]!, verse))) throw new SheetEditError("missing");
  const lyrics = notes.slice(first, end).map((one) => lyricOf(one, verse)!);
  notes.slice(first, end).forEach((one, index) => {
    one.children = one.children.filter((child) => child !== lyrics[index]);
  });
  lyrics.forEach((lyric, index) => put(notes[first + index + by]!, lyric));
}

const KINDS: [test: (chord: ParsedChord) => boolean, kind: string][] = [
  [({ quality }) => quality === "half-diminished", "half-diminished"],
  [({ quality, seventh }) => quality === "diminished" && !!seventh, "diminished-seventh"],
  [({ quality }) => quality === "diminished", "diminished"],
  [({ quality, seventh }) => quality === "augmented" && !!seventh, "augmented-seventh"],
  [({ quality }) => quality === "augmented", "augmented"],
  [({ quality }) => quality === "sus2", "suspended-second"],
  [({ quality }) => quality === "sus4", "suspended-fourth"],
  [({ quality }) => quality === "power", "power"],
  [({ quality, seventh }) => quality === "minor" && seventh === "major", "major-minor"],
  ...(["13", "11", "9"] as const).flatMap((degree): [(chord: ParsedChord) => boolean, string][] => {
    const name = { "13": "13th", "11": "11th", "9": "ninth" }[degree];
    const has = (chord: ParsedChord) => !!chord.seventh && chord.extensions.includes(degree);
    return [
      [(chord) => has(chord) && chord.quality === "minor", `minor-${name}`],
      [(chord) => has(chord) && chord.seventh === "major", `major-${name}`],
      [has, `dominant-${name}`],
    ];
  }),
  [({ quality, seventh }) => quality === "minor" && !!seventh, "minor-seventh"],
  [({ seventh }) => seventh === "major", "major-seventh"],
  [({ seventh }) => seventh === "minor", "dominant"],
  [({ quality, extensions }) => quality === "minor" && extensions.includes("6"), "minor-sixth"],
  [({ extensions }) => extensions.includes("6"), "major-sixth"],
  [({ quality }) => quality === "minor", "minor"],
];

const noteElements = (kind: "root" | "bass", { letter, accidental }: NoteName) => make(kind, [make(`${kind}-step`, letter), ...(accidental ? [make(`${kind}-alter`, accidental === "sharp" ? 1 : -1)] : [])]);

/** A chord symbol as MusicXML writes it; its own spelling is kept beside its kind. */
function harmonyOf(text: string): XmlElement {
  const chord = parseChord(text);
  if (!chord) throw new SheetEditError("chord");
  if (chord.kind === "no-chord") return make("harmony", [make("root", [make("root-step", "C", { text: "" })]), make("kind", "none", { text: "N.C." })]);
  const suffix = text.trim().replace(/^\(?[A-G][#♯b♭]?/, "").replace(/\/[A-G][#♯b♭]?\)?$/, "").replace(/^([^(]*)\)$/, "$1");
  return make("harmony", [noteElements("root", chord.root), make("kind", KINDS.find(([test]) => test(chord))?.[1] ?? "major", { text: suffix }), ...(chord.bass ? [noteElements("bass", chord.bass)] : [])]);
}

const KIND_TEXT: Record<string, string> = {
  major: "", minor: "m", augmented: "aug", diminished: "dim", dominant: "7", "major-seventh": "maj7", "minor-seventh": "m7", "diminished-seventh": "dim7", "augmented-seventh": "aug7", "half-diminished": "m7b5", "major-minor": "m(maj7)",
  "major-sixth": "6", "minor-sixth": "m6", "dominant-ninth": "9", "major-ninth": "maj9", "minor-ninth": "m9", "dominant-11th": "11", "major-11th": "maj11", "minor-11th": "m11", "dominant-13th": "13", "major-13th": "maj13", "minor-13th": "m13", "suspended-second": "sus2", "suspended-fourth": "sus4", power: "5",
};

/** A chord symbol as musicians write it. */
export function harmonyText(harmony: XmlElement): string {
  const kind = childOf(harmony, "kind");
  if (kind?.text.trim() === "none") return "N.C.";
  const named = (one: "root" | "bass") => {
    const element = childOf(harmony, one);
    const alter = numberOf(element, `${one}-alter`) ?? 0;
    return element ? `${textOf(element, `${one}-step`) ?? ""}${alter > 0 ? "#" : alter < 0 ? "b" : ""}` : "";
  };
  const bass = named("bass");
  return `${named("root")}${kind?.attributes.text ?? KIND_TEXT[kind?.text.trim() ?? ""] ?? ""}${bass ? `/${bass}` : ""}`;
}

/** The chord symbols written just before a note. */
function chordsBefore(measure: XmlElement, element: XmlElement): XmlElement[] {
  const found: XmlElement[] = [];
  for (let index = measure.children.indexOf(element) - 1; index >= 0; index--) {
    const before = measure.children[index]!;
    if (before.name === "harmony") found.unshift(before);
    else if (["note", "backup", "forward"].includes(before.name)) break;
  }
  return found;
}

function setChord(root: XmlElement, { text, ...at }: Extract<SheetEdit, { do: "chord" }>) {
  const { measure, element } = find(root, at);
  if (isWith(element)) throw new SheetEditError("missing");
  const harmony = text.trim() ? harmonyOf(text) : null;
  const had = chordsBefore(measure, element);
  measure.children = measure.children.filter((child) => !had.includes(child));
  if (harmony) measure.children.splice(measure.children.indexOf(element), 0, harmony);
}

/** The note and the others of its chord. */
function together(measure: XmlElement, element: XmlElement): XmlElement[] {
  const notes = childrenOf(measure, "note");
  let first = notes.indexOf(element);
  while (first > 0 && isWith(notes[first]!)) first--;
  let end = first + 1;
  while (notes[end] && isWith(notes[end]!)) end++;
  return notes.slice(first, end);
}

/** A voice's bar takes longer or shorter: what goes back to the bar's start for the next voice goes back from there. */
function lengthen(measure: XmlElement, after: XmlElement, by: number) {
  const back = measure.children.slice(measure.children.indexOf(after)).find((child) => child.name === "backup");
  const duration = childOf(back, "duration");
  if (duration) duration.text = String(Math.max(0, Number(duration.text) + by));
}

/** How the eighth notes are joined no longer holds once one of them changes. */
const unbeam = (measure: XmlElement, voice: string) => {
  for (const one of childrenOf(measure, "note")) if (voiceOf(one) === voice) without(one, "beam");
};

/** A note no longer held into the next, or from the one before: its neighbour isn't either. */
function untie(part: XmlElement, element: XmlElement) {
  const notes = childrenOf(part, "measure").flatMap((measure) => childrenOf(measure, "note").filter((one) => voiceOf(one) === voiceOf(element)));
  const index = notes.indexOf(element);
  const drop = (one: XmlElement | undefined, type: "start" | "stop") => {
    if (!one) return;
    one.children = one.children.filter((child) => child.name !== "tie" || child.attributes.type !== type);
    for (const notations of childrenOf(one, "notations")) notations.children = notations.children.filter((child) => child.name !== "tied" || child.attributes.type !== type);
  };
  const same = (one: XmlElement) => writtenMidi(one) === writtenMidi(element);
  for (const { attributes } of childrenOf(element, "tie")) {
    if (attributes.type === "start") drop(notes.slice(index + 1).find(same), "stop");
    else drop(notes.slice(0, index).filter(same).at(-1), "start");
  }
  drop(element, "start");
  drop(element, "stop");
}

/** Every length of a part written with more divisions, for a note too short for the ones it has. */
function divide(part: XmlElement, by: number) {
  for (const name of ["divisions", "duration", "offset"]) for (const one of within(part, name)) one.text = String(Number(one.text) * by);
}

function setLength(root: XmlElement, { length, dots, ...at }: Extract<SheetEdit, { do: "length" }>) {
  const { part, measure, element } = find(root, at);
  if (isGrace(element)) throw new SheetEditError("missing");
  const triplet = childOf(element, "time-modification");
  const [actual, normal] = [numberOf(triplet, "actual-notes") || 1, numberOf(triplet, "normal-notes") || 1];
  const quarters = (NOTE_LENGTHS[length] * (2 - 0.5 ** dots) * normal) / actual;
  const divisions = () => inForce(childrenOf(part, "measure"), at.bar).divisions;
  // At most a 32nd with two dots, in a triplet: a few times over is always enough.
  for (const factor of [2, 3, 2, 2, 2, 2, 5, 7]) {
    if (Number.isInteger(Math.round(quarters * divisions() * 1e6) / 1e6)) break;
    divide(part, factor);
  }
  const duration = Math.round(quarters * divisions());
  const notes = together(measure, element);
  const before = numberOf(notes[0]!, "duration") ?? 0;
  for (const one of notes) {
    without(one, "duration", "type", "dot");
    put(one, make("duration", duration));
    put(one, make("type", length));
    for (let dot = 0; dot < dots; dot++) put(one, make("dot"));
    // No longer "the whole bar".
    const rest = childOf(one, "rest");
    if (rest) delete rest.attributes.measure;
  }
  lengthen(measure, element, duration - before);
  unbeam(measure, voiceOf(element));
}

const STEPS = ["C", "D", "E", "F", "G", "A", "B"];
const SHARPS = ["F", "C", "G", "D", "A", "E", "B"];
/** What the key signature does to a letter. */
const keyAlter = (step: string, fifths: number) => (fifths > 0 && SHARPS.indexOf(step) < fifths ? 1 : fifths < 0 && 6 - SHARPS.indexOf(step) < -fifths ? -1 : 0);

function setPitch(element: XmlElement, step: string, alter: number, octave: number) {
  without(element, "pitch", "rest", "accidental");
  put(element, make("pitch", [make("step", step), ...(alter ? [make("alter", alter)] : []), make("octave", octave)]));
}

function movePitch(root: XmlElement, { by, ...at }: Extract<SheetEdit, { do: "move" }>) {
  const { part, element } = find(root, at);
  const measures = childrenOf(part, "measure");
  const { fifths } = inForce(measures, at.bar);
  let pitch = childOf(element, "pitch");
  if (!pitch) {
    // A rest: a note where the last one before it was, or the first after it.
    const notes = measures.slice(Math.max(0, at.bar - 4), at.bar + 5).flatMap((one) => childrenOf(one, "note"));
    const index = notes.indexOf(element);
    const near = (one: XmlElement) => voiceOf(one) === voiceOf(element) && !!childOf(one, "pitch");
    pitch = childOf(notes.slice(0, index).filter(near).at(-1) ?? notes.slice(index).find(near), "pitch") ?? make("pitch", [make("step", "B"), make("octave", 4)]);
    if (childOf(element, "type") === undefined) setLengthLike(measures, at.bar, element);
    if (by === 0) return setPitch(element, textOf(pitch, "step") ?? "B", numberOf(pitch, "alter") ?? 0, numberOf(pitch, "octave") ?? 4);
  }
  untie(part, element);
  const steps = STEPS.indexOf(textOf(pitch, "step") ?? "C") + 7 * (numberOf(pitch, "octave") ?? 4) + by;
  const step = STEPS[((steps % 7) + 7) % 7]!;
  setPitch(element, step, keyAlter(step, fifths), Math.min(9, Math.max(0, Math.floor(steps / 7))));
}

/** A rest without a written length (a bar's) gets the one it lasts. */
function setLengthLike(measures: XmlElement[], bar: number, element: XmlElement) {
  const quarters = (numberOf(element, "duration") ?? 0) / inForce(measures, bar).divisions;
  for (const [name, length] of Object.entries(NOTE_LENGTHS))
    for (const dots of [0, 1, 2]) {
      if (length * (2 - 0.5 ** dots) !== quarters) continue;
      put(element, make("type", name));
      for (let dot = 0; dot < dots; dot++) put(element, make("dot"));
      return;
    }
}

function setAlter(root: XmlElement, { alter, ...at }: Extract<SheetEdit, { do: "alter" }>) {
  const { part, element } = find(root, at);
  const pitch = childOf(element, "pitch");
  if (!pitch) throw new SheetEditError("missing");
  untie(part, element);
  setPitch(element, textOf(pitch, "step") ?? "C", alter, numberOf(pitch, "octave") ?? 4);
}

/** A rest as long as the note was, its words gone. */
function makeRest(root: XmlElement, at: Extract<SheetEdit, { do: "rest" }>) {
  const { part, measure, element } = find(root, at);
  const [first, ...others] = together(measure, element);
  for (const one of [first!, ...others]) untie(part, one);
  measure.children = measure.children.filter((child) => !others.includes(child));
  without(first!, "pitch", "unpitched", "rest", "accidental", "stem", "notehead", "notehead-text", "notations", "lyric");
  put(first!, make("rest"));
  unbeam(measure, voiceOf(first!));
}

function addNote(root: XmlElement, at: Extract<SheetEdit, { do: "add" }>) {
  const { measure, element } = find(root, at);
  const [first, ...others] = together(measure, element);
  const added: XmlElement = { ...first!, attributes: {}, children: structuredClone(first!.children) };
  without(added, "tie", "notations", "lyric", "beam", "grace", "accidental");
  const last = others.at(-1) ?? first!;
  measure.children.splice(measure.children.indexOf(last) + 1, 0, added);
  lengthen(measure, added, numberOf(added, "duration") ?? 0);
  unbeam(measure, voiceOf(added));
}

function removeNote(root: XmlElement, at: Extract<SheetEdit, { do: "remove" }>) {
  const { part, measure, element } = find(root, at);
  // One note of a chord: the others stay. The first of them carries what's written with the chord.
  const notes = together(measure, element);
  if (isWith(element)) {
    untie(part, element);
    measure.children = measure.children.filter((child) => child !== element);
    return;
  }
  const voice = voiceOf(element);
  const alone = childrenOf(measure, "note").every((one) => voiceOf(one) !== voice || notes.includes(one));
  // A voice keeps something in each bar.
  if (alone) return makeRest(root, { ...at, do: "rest" });
  for (const one of notes) untie(part, one);
  lengthen(measure, notes.at(-1)!, -(numberOf(element, "duration") ?? 0));
  measure.children = measure.children.filter((child) => !notes.includes(child));
  unbeam(measure, voice);
}

/** A bar's elements written one after the other again, going back and forward in time where they need it. */
function writePlaced(elements: readonly PlacedElement[], length: number): XmlElement[] {
  const out: XmlElement[] = [];
  let at = 0;
  const goTo = (to: number) => {
    if (to !== at) out.push(make(to < at ? "backup" : "forward", [make("duration", Math.abs(to - at))]));
    at = to;
  };
  const last = elements.filter(({ element }) => element.name === "barline" && element.attributes.location !== "left");
  for (const one of elements) {
    if (last.includes(one)) continue;
    if (one.element.name !== "note" || !isWith(one.element)) goTo(one.at);
    out.push(one.element);
    if (one.element.name === "note" && !isWith(one.element)) at = one.at + one.length;
  }
  goTo(length);
  return [...out, ...last.map(({ element }) => element)];
}

/** Two bars' elements, each voice's of the first followed by its own of the second. */
function byVoice(...bars: PlacedElement[][]): PlacedElement[] {
  const voices = new Map<string, PlacedElement[]>();
  for (const elements of bars) {
    // What isn't a note goes with the one it's written before, or else the last.
    let voice = elements.filter(({ element }) => element.name === "note").map(({ element }) => voiceOf(element)).at(-1) ?? "1";
    const named = [...elements].reverse().map((one) => ({ one, voice: (voice = one.element.name === "note" ? voiceOf(one.element) : voice) })).reverse();
    for (const { one, voice: its } of named) voices.set(its, [...(voices.get(its) ?? []), one]);
  }
  return [...voices.values()].flat();
}

/** Bars after a bar line put in or taken out are numbered on; one numbered otherwise ("X1") keeps its own. */
function renumber(measures: readonly XmlElement[], from: number, by: number) {
  for (const { attributes } of measures.slice(from)) if (/^\d+$/.test(attributes.number ?? "")) attributes.number = String(Number(attributes.number) + by);
}

function split(root: XmlElement, at: Extract<SheetEdit, { do: "split" }>): BarsMoved {
  const parts = childrenOf(root, "part");
  const all = measuresOf(root);
  const { measure, element } = find(root, at);
  const [first] = together(measure, element);
  const quarters = (placed(measure).elements.find((one) => one.element === first)?.at ?? 0) / inForce(all[at.part]!, at.bar).divisions;
  if (quarters === 0) throw new SheetEditError("missing");
  let longest = 0;
  const halves = parts.map((_, index) => {
    const source = all[index]![at.bar];
    if (!source) return null;
    const { divisions } = inForce(all[index]!, at.bar);
    const { elements, length } = placed(source);
    const line = quarters * divisions;
    longest = Math.max(longest, length / divisions);
    if (elements.some((one) => one.at < line && one.at + one.length > line)) throw new SheetEditError("held");
    const isLeft = ({ element: { name, attributes } }: PlacedElement) => name === "barline" && attributes.location === "left";
    const isRight = ({ element: { name, attributes } }: PlacedElement) => name === "barline" && attributes.location !== "left";
    const before = elements.filter((one) => isLeft(one) || (!isRight(one) && one.at < line));
    const after = elements.filter((one) => isRight(one) || (!isLeft(one) && one.at >= line)).map((one) => ({ ...one, at: isRight(one) ? Math.max(0, length - line) : one.at - line }));
    return { source, before: writePlaced(before, Math.min(line, length)), after: writePlaced(after, Math.max(0, length - line)) };
  });
  halves.forEach((half, index) => {
    if (!half) return;
    renumber(all[index]!, at.bar + 1, 1);
    const { source } = half;
    source.children = half.before;
    delete source.attributes.width;
    const number = /^\d+$/.test(source.attributes.number ?? "") ? String(Number(source.attributes.number) + 1) : `${source.attributes.number ?? at.bar + 1}b`;
    const children = parts[index]!.children;
    children.splice(children.indexOf(source) + 1, 0, make("measure", half.after, { number }));
  });
  return { bar: at.bar, at: longest ? quarters / longest : 0.5 };
}

function join(root: XmlElement, { bar }: Extract<SheetEdit, { do: "join" }>): BarsMoved {
  const parts = childrenOf(root, "part");
  const all = measuresOf(root);
  if (!all.some((measures) => measures[bar + 1])) throw new SheetEditError("missing");
  // Where the first ends, for every part: one that's short of it waits.
  const line = Math.max(...all.map((measures) => (measures[bar] ? placed(measures[bar]!).length / inForce(measures, bar).divisions : 0)));
  const joined = parts.map((_, index) => {
    const [first, second] = [all[index]![bar], all[index]![bar + 1]];
    if (!first || !second) return null;
    const between = [...childrenOf(first, "barline").filter((one) => one.attributes.location !== "left"), ...childrenOf(second, "barline").filter((one) => one.attributes.location === "left")];
    if (between.some((one) => childOf(one, "repeat") || childOf(one, "ending"))) throw new SheetEditError("repeat");
    const from = inForce(all[index]!, bar).divisions;
    const to = inForce(all[index]!, bar + 1).divisions;
    // Written with other divisions from there on: too rare to be worth doing.
    if (from !== to) throw new SheetEditError("held");
    const [before, after] = [placed(first), placed(second)];
    const at = Math.round(line * from);
    const elements = byVoice(before.elements, after.elements.map((one) => ({ ...one, at: one.at + at }))).filter(({ element }) => !between.includes(element) && element.name !== "print");
    const print = childOf(first, "print");
    return { first, second, children: [...(print ? [print] : []), ...writePlaced(elements, at + after.length)] };
  });
  joined.forEach((one, index) => {
    if (!one) return;
    one.first.children = one.children;
    delete one.first.attributes.width;
    // Shorter than its time signature on purpose: no longer.
    delete one.first.attributes.implicit;
    parts[index]!.children = parts[index]!.children.filter((child) => child !== one.second);
    renumber(all[index]!, bar + 2, -1);
  });
  return { bar, at: null };
}

/** What's written for the bars before `bar` and goes on into it no longer does: ties, slurs. */
function cut(measures: readonly XmlElement[], bar: number) {
  const [before, after] = [measures.slice(0, bar), measures.slice(bar)].map((some) => some.flatMap((measure) => childrenOf(measure, "note")));
  const ties = (one: XmlElement, type: string) => childrenOf(one, "tie").some((tie) => tie.attributes.type === type);
  const same = (one: XmlElement) => (other: XmlElement) => voiceOf(one) === voiceOf(other) && writtenMidi(one) === writtenMidi(other);
  const drop = (one: XmlElement, type: string) => {
    one.children = one.children.filter((child) => child.name !== "tie" || child.attributes.type !== type);
    for (const notations of childrenOf(one, "notations")) notations.children = notations.children.filter((child) => child.name !== "tied" || child.attributes.type !== type);
  };
  for (const one of measures[bar - 1] ? childrenOf(measures[bar - 1]!, "note") : []) if (ties(one, "start") && !before!.slice(before!.indexOf(one) + 1).some(same(one))) drop(one, "start");
  for (const one of measures[bar] ? childrenOf(measures[bar]!, "note") : []) if (ties(one, "stop") && !after!.slice(0, after!.indexOf(one)).some(same(one))) drop(one, "stop");
  // A slur open at the bar line: neither end of it.
  const open = new Map<string, [notations: XmlElement, slur: XmlElement]>();
  const slurs = (notes: XmlElement[]) => notes.flatMap((one) => childrenOf(one, "notations").flatMap((notations) => childrenOf(notations, "slur").map((slur) => [notations, slur] as [XmlElement, XmlElement])));
  const number = (slur: XmlElement) => slur.attributes.number ?? "1";
  const remove = ([notations, slur]: [XmlElement, XmlElement]) => (notations.children = notations.children.filter((child) => child !== slur));
  for (const one of slurs(before!)) {
    if (one[1].attributes.type === "start") open.set(number(one[1]), one);
    else if (one[1].attributes.type === "stop") open.delete(number(one[1]));
  }
  for (const one of slurs(after!)) {
    const start = open.get(number(one[1]));
    if (!start) continue;
    open.delete(number(one[1]));
    if (one[1].attributes.type !== "stop") continue;
    remove(start);
    remove(one);
  }
}

const isEnd = ({ name, attributes }: XmlElement) => name === "barline" && attributes.location !== "left";
const isRepeat = (barline: XmlElement) => !!childOf(barline, "repeat") || !!childOf(barline, "ending");

function removeBar(root: XmlElement, { bar }: Extract<SheetEdit, { do: "removeBar" }>): BarsMoved {
  const parts = childrenOf(root, "part");
  const all = measuresOf(root);
  if (!all.some((measures) => measures[bar]) || all.every((measures) => measures.length < 2)) throw new SheetEditError("missing");
  if (all.some((measures) => measures[bar] && childrenOf(measures[bar]!, "barline").some(isRepeat))) throw new SheetEditError("repeat");
  parts.forEach((part, index) => {
    const measures = all[index]!;
    const measure = measures[bar];
    if (!measure || measures.length < 2) return;
    cut(measures, bar);
    cut(measures, bar + 1);
    const next = measures[bar + 1];
    if (next) {
      // What it sets holds for the bars after it: its key, its time, how lengths are counted.
      const set = new Map(childrenOf(measure, "attributes").flatMap((attributes) => attributes.children).map((child) => [`${child.name}.${child.attributes.number ?? ""}`, child]));
      if (set.size) {
        const own = childOf(next, "attributes") ?? make("attributes", []);
        if (!next.children.includes(own)) next.children.splice(childOf(next, "print") ? 1 : 0, 0, own);
        for (const [name, child] of set) if (!own.children.some((one) => `${one.name}.${one.attributes.number ?? ""}` === name)) putAttribute(own, child);
      }
      const print = childOf(measure, "print");
      if (print && !childOf(next, "print")) next.children.unshift(print);
    } else {
      // The end of the song is still its end.
      const before = measures[bar - 1]!;
      const ends = measure.children.filter(isEnd);
      if (ends.length && !before.children.some(isEnd)) before.children.push(...ends);
    }
    part.children = part.children.filter((child) => child !== measure);
    renumber(measures, bar + 1, -1);
    // A word it cut in two.
    const notes = childrenOf(part, "measure").flatMap((one) => childrenOf(one, "note"));
    const first = next && childrenOf(next, "note")[0];
    for (const verse of new Set(notes.flatMap((one) => childrenOf(one, "lyric").map(verseOf)))) {
      const sung = first ? sungWith(part, first, verse) : [];
      rejoin(sung, verse, sung.findIndex((one) => notes.indexOf(one) >= notes.indexOf(first!) && lyricOf(one, verse)));
    }
  });
  return { bar, at: null, gone: true };
}

function copyBar(root: XmlElement, { bar }: Extract<SheetEdit, { do: "copyBar" }>): BarsMoved {
  const all = measuresOf(root);
  if (!all.some((measures) => measures[bar])) throw new SheetEditError("missing");
  childrenOf(root, "part").forEach((part, index) => {
    const measures = all[index]!;
    const measure = measures[bar];
    if (!measure) return;
    cut(measures, bar + 1);
    const copy = structuredClone(measure);
    // What's said once stays with the first; what ends a passage goes with the last.
    copy.children = copy.children.filter((child) => !["attributes", "print", "direction"].includes(child.name) && (child.name !== "barline" || isEnd(child)));
    measure.children = measure.children.filter((child) => !isEnd(child));
    for (const one of childrenOf(copy, "note")) without(one, "lyric");
    delete copy.attributes.width;
    delete copy.attributes.implicit;
    copy.attributes.number = /^\d+$/.test(measure.attributes.number ?? "") ? String(Number(measure.attributes.number) + 1) : `${measure.attributes.number ?? bar + 1}b`;
    part.children.splice(part.children.indexOf(measure) + 1, 0, copy);
    renumber(measures, bar + 1, 1);
    // Held from the bar before the first, not from the first.
    cut([measure, copy], 1);
  });
  return { bar, at: 1 };
}

/** MusicXML wants a bar's attributes in this order. */
const ATTRIBUTES = ["divisions", "key", "time", "staves", "part-symbol", "instruments", "clef", "staff-details", "transpose"];
function putAttribute(attributes: XmlElement, child: XmlElement) {
  const after = attributes.children.findIndex((one) => ATTRIBUTES.indexOf(one.name) > ATTRIBUTES.indexOf(child.name));
  attributes.children.splice(after < 0 ? attributes.children.length : after, 0, child);
}

function setKey(root: XmlElement, { bar, fifths }: Extract<SheetEdit, { do: "key" }>) {
  const all = measuresOf(root);
  if (!all.some((measures) => measures[bar])) throw new SheetEditError("missing");
  const by = fifths - sheetKey(root, bar);
  if (by === 0) return;
  for (const measures of all) {
    const measure = measures[bar];
    if (!measure) continue;
    const was = inForce(measures, bar).fifths;
    // A part written for another instrument has its own key: as far from it as before.
    const now = Math.max(-7, Math.min(7, was + by));
    for (const attributes of childrenOf(measure, "attributes")) without(attributes, "key");
    if (bar === 0 || inForce(measures, bar - 1).fifths !== now) {
      const attributes = childOf(measure, "attributes") ?? make("attributes", []);
      if (!measure.children.includes(attributes)) measure.children.splice(childOf(measure, "print") ? 1 : 0, 0, attributes);
      putAttribute(attributes, make("key", [make("fifths", now)]));
    }
    const next = measures.findIndex((one, index) => index > bar && childrenOf(one, "attributes").some((attributes) => childOf(attributes, "key")));
    for (const one of measures.slice(bar, next < 0 ? undefined : next).flatMap((some) => childrenOf(some, "note"))) {
      const pitch = childOf(one, "pitch");
      const step = textOf(pitch, "step");
      if (!pitch || !step || childOf(one, "accidental") || (numberOf(pitch, "alter") ?? 0) !== keyAlter(step, was)) continue;
      const alter = keyAlter(step, now);
      without(pitch, "alter");
      if (alter) pitch.children.splice(1, 0, make("alter", alter));
    }
  }
}

/** The key signature where a bar starts: how many sharps, or flats (below 0). */
export const sheetKey = (root: XmlElement, bar: number): number => inForce(measuresOf(root)[0] ?? [], bar).fifths;

/** Makes one correction, in the score given (its own copy). Says which bars moved, when a bar line did. Throws a SheetEditError when it can't. */
function correct(root: XmlElement, edit: SheetEdit): BarsMoved | null {
  switch (edit.do) {
    case "words": setWords(root, edit); return null;
    case "moveWords": moveWords(root, edit); return null;
    case "chord": setChord(root, edit); return null;
    case "length": setLength(root, edit); return null;
    case "move": movePitch(root, edit); return null;
    case "alter": setAlter(root, edit); return null;
    case "rest": makeRest(root, edit); return null;
    case "add": addNote(root, edit); return null;
    case "remove": removeNote(root, edit); return null;
    case "split": return split(root, edit);
    case "join": return join(root, edit);
    case "removeBar": return removeBar(root, edit);
    case "copyBar": return copyBar(root, edit);
    case "key": setKey(root, edit); return null;
  }
}

/** The score with these corrections made, one after the other: a new one, the one given stays as it is. */
export function correctSheet(root: XmlElement, edits: readonly SheetEdit[]): { root: XmlElement; moved: BarsMoved[] } {
  const corrected = structuredClone(root);
  return { root: corrected, moved: edits.flatMap((edit) => correct(corrected, edit) ?? []) };
}

/** A note as the corrections show it. */
export interface EditableNote {
  /** Its place among its bar's notes. */
  note: number;
  rest: boolean;
  /** Its name ("F#4"), and the others' of its chord. */
  names: string[];
  alter: number;
  length: NoteLength | null;
  dots: number;
  triplet: boolean;
  /** Where it starts and how long it lasts, in quarter notes. */
  at: number;
  beats: number;
  /** Held from the note before. */
  held: boolean;
  /** Its syllable in each verse, with a "-" when its word goes on. */
  words: Record<string, string>;
  chord: string;
}

export interface EditableVoice {
  part: number;
  voice: string;
  /** How long its notes and rests are together, and how long its time signature says. */
  beats: number;
  full: number;
  notes: EditableNote[];
}

/** One bar's notes, a line for each voice. */
export function sheetBar(root: XmlElement, bar: number): EditableVoice[] {
  return childrenOf(root, "part").flatMap((part, index) => {
    const measures = childrenOf(part, "measure");
    const measure = measures[bar];
    if (!measure) return [];
    const { divisions, full } = inForce(measures, bar);
    const all = childrenOf(measure, "note");
    const voices = new Map<string, EditableVoice>();
    for (const { element, at, length } of placed(measure).elements) {
      if (element.name !== "note" || isGrace(element)) continue;
      const voice = voices.get(voiceOf(element)) ?? { part: index, voice: voiceOf(element), beats: 0, full, notes: [] };
      voices.set(voice.voice, voice);
      const pitch = childOf(element, "pitch");
      const alter = numberOf(pitch, "alter") ?? 0;
      const name = pitch ? `${textOf(pitch, "step")}${alter > 0 ? "#".repeat(alter) : "b".repeat(-alter)}${textOf(pitch, "octave")}` : "";
      if (isWith(element)) {
        if (name) voice.notes.at(-1)?.names.push(name);
        continue;
      }
      const type = textOf(element, "type");
      voice.notes.push({
        note: all.indexOf(element),
        rest: isRest(element),
        names: name ? [name] : [],
        alter,
        length: type && type in NOTE_LENGTHS ? (type as NoteLength) : null,
        dots: childrenOf(element, "dot").length,
        triplet: !!childOf(element, "time-modification"),
        at: at / divisions,
        beats: length / divisions,
        held: isHeld(element),
        words: Object.fromEntries(childrenOf(element, "lyric").map((lyric) => [verseOf(lyric), `${childrenOf(lyric, "text").map((one) => one.text).join(" ")}${goesOn(lyric) ? "-" : ""}`])),
        chord: chordsBefore(measure, element).map(harmonyText).join(" "),
      });
      voice.beats += length / divisions;
    }
    return [...voices.values()];
  });
}

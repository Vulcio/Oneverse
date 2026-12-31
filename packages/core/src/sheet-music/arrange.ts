import { INSTRUMENTS } from "../constants/index.js";
import { nearestKey, placed, soundsFrom, verseOf, voiceOf, writtenMidi, type PlacedElement, type SheetMusic, type SheetVoice } from "./read.js";
import { childOf, childrenOf, make, numberOf, textOf, within, writeXml, type XmlElement } from "./xml.js";

/** An instrument a voice can be written for. */
interface SheetInstrument {
  /** Semitones it's written above how it sounds. */
  above: number;
  /** The notes it plays comfortably, as they sound (MIDI). */
  low: number;
  high: number;
  clef: [sign: string, line: number];
}

/** The instruments that read a line of a hymn, with the notes an amateur is at ease with. */
export const SHEET_INSTRUMENTS = {
  FLUTE: { above: 0, low: 60, high: 91, clef: ["G", 2] },
  OBOE: { above: 0, low: 58, high: 86, clef: ["G", 2] },
  VIOLIN: { above: 0, low: 55, high: 88, clef: ["G", 2] },
  CLARINET: { above: 2, low: 50, high: 82, clef: ["G", 2] },
  TRUMPET: { above: 2, low: 54, high: 79, clef: ["G", 2] },
  FRENCH_HORN: { above: 7, low: 41, high: 72, clef: ["G", 2] },
  ALTO_SAXOPHONE: { above: 9, low: 49, high: 77, clef: ["G", 2] },
  TENOR_SAXOPHONE: { above: 14, low: 44, high: 72, clef: ["G", 2] },
  VIOLA: { above: 0, low: 48, high: 76, clef: ["C", 3] },
  CELLO: { above: 0, low: 36, high: 67, clef: ["F", 4] },
  TROMBONE: { above: 0, low: 40, high: 67, clef: ["F", 4] },
} as const satisfies Record<string, SheetInstrument>;
export type SheetInstrumentKey = keyof typeof SHEET_INSTRUMENTS;

const isSheetInstrument = (key: string): key is SheetInstrumentKey => key in SHEET_INSTRUMENTS;

/**
 * The instrument someone's sheet is written for until they choose: what
 * they're down for on the set's date, else what they play. Null, as written,
 * as soon as one of those isn't among these instruments: a pianist who also
 * plays the flute has both staves. A saxophone that doesn't say which is an alto.
 */
export function sheetInstrumentOf({ places, instruments }: { places?: readonly string[] | null; instruments?: readonly string[] | null }): SheetInstrumentKey | null {
  // A place that isn't an instrument (a team's own position) says nothing.
  const played = (places ?? []).filter((place) => (INSTRUMENTS as readonly string[]).includes(place));
  const keys = (played.length ? played : (instruments ?? [])).map((key) => (key === "SAXOPHONE" ? "ALTO_SAXOPHONE" : key));
  return keys.every(isSheetInstrument) ? (keys[0] ?? null) : null;
}

export interface SheetChoice {
  /** The voices shown, by id; null: all of them. */
  voices?: string[] | null;
  /** Four voices on two staves as in a hymnal, and the rest as in the file; or a staff for each voice. */
  staves?: "together" | "apart";
  /** Semitones up (or down) from the key it's in. */
  steps?: number;
  /** Written for an instrument: in its key and clef, in the octave it can play. */
  instrument?: SheetInstrumentKey | null;
  /** Only this verse's words, where there are several. */
  verse?: string | null;
}

/** Where a voice went for its instrument: up or down some octaves, or out of its reach in any (null). */
export interface VoiceFit {
  voice: string;
  octaves: number | null;
}

/** The voices shown, in the file's order: all of them when what was chosen isn't in this file. */
export function shownVoices(voices: readonly SheetVoice[], chosen: readonly string[] | null | undefined): SheetVoice[] {
  const some = chosen ? voices.filter((voice) => chosen.includes(voice.id)) : [];
  return some.length ? some : [...voices];
}

/** The octave each voice shown moves by to fit the instrument: the smallest move that takes all of it. */
export function fitVoices(voices: readonly SheetVoice[], { steps = 0, instrument }: Pick<SheetChoice, "steps" | "instrument">): VoiceFit[] {
  const range = instrument ? SHEET_INSTRUMENTS[instrument] : null;
  return voices.map((voice) => ({
    voice: voice.id,
    octaves: range ? ([0, 1, -1, 2, -2].find((octave) => voice.low + steps + 12 * octave >= range.low && voice.high + steps + 12 * octave <= range.high) ?? null) : 0,
  }));
}

/**
 * The staves, from the voices shown. Two staves for four voices each in a part
 * of its own; else as in the file, a part's voices sharing its staff.
 */
function staves(all: readonly SheetVoice[], shown: readonly SheetVoice[], apart: boolean): SheetVoice[][] {
  if (apart) return shown.map((voice) => [voice]);
  const hymn = all.length === 4 && new Set(all.map((voice) => voice.part)).size === 4;
  const place = (voice: SheetVoice) => (hymn ? Math.floor(voice.part / 2) : voice.part);
  return [...new Set(shown.map(place))].map((staff) => shown.filter((voice) => place(voice) === staff));
}

const LETTERS = ["F", "C", "G", "D", "A", "E", "B"];
const SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** A note's letter moved along the fifths (F C G D A E B, then the same with sharps), so it's spelled as its new key spells it. */
function moveLetter(step: string, alter: number, by: number): { step: string; alter: number } {
  let place = LETTERS.indexOf(step) + 7 * alter + by;
  // Never three sharps: the same note by another name.
  while (place > 20) place -= 12;
  while (place < -14) place += 12;
  return { step: LETTERS[((place % 7) + 7) % 7]!, alter: Math.floor(place / 7) };
}

const setChild = (element: XmlElement, name: string, value: string | number | null, after?: string) => {
  const at = element.children.findIndex((child) => child.name === name);
  if (at >= 0) element.children.splice(at, 1);
  if (value === null) return;
  element.children.splice(at >= 0 ? at : after ? element.children.findIndex((child) => child.name === after) + 1 : element.children.length, 0, make(name, value));
};

/** Moves everything written in a bar by some semitones: notes, chord symbols and key signatures. Returns how far along the fifths it moved, for the next bar. */
function transpose(measure: XmlElement, semitones: number, before: number): number {
  let fifths = before;
  for (const element of measure.children) {
    if (element.name === "attributes")
      for (const key of childrenOf(element, "key")) {
        const from = numberOf(key, "fifths");
        if (from === null) continue;
        const to = semitones % 12 === 0 ? from : nearestKey(from + 7 * semitones);
        setChild(key, "fifths", to);
        fifths = to - from;
      }
    else if (element.name === "harmony")
      for (const kind of ["root", "bass"])
        for (const one of childrenOf(element, kind)) {
          const step = textOf(one, `${kind}-step`) ?? "";
          if (!LETTERS.includes(step)) continue;
          const moved = moveLetter(step, Math.round(numberOf(one, `${kind}-alter`) ?? 0), fifths);
          setChild(one, `${kind}-step`, moved.step);
          setChild(one, `${kind}-alter`, moved.alter || null, `${kind}-step`);
        }
    else if (element.name === "note") {
      const midi = writtenMidi(element);
      const pitch = childOf(element, "pitch");
      if (midi === null || !pitch) continue;
      const moved = moveLetter(textOf(pitch, "step")!, Math.round(numberOf(pitch, "alter") ?? 0), fifths);
      setChild(pitch, "step", moved.step);
      setChild(pitch, "alter", moved.alter || null, "step");
      setChild(pitch, "octave", (midi + semitones - moved.alter - SEMITONES[moved.step]!) / 12 - 1);
      // Worked out again in the new key by what draws it.
      if (fifths !== 0) setChild(element, "accidental", null);
    }
  }
  return fifths;
}

const isRest = (note: XmlElement) => !!childOf(note, "rest");
const lyricsOf = (elements: readonly PlacedElement[]) => elements.flatMap(({ element, at }) => childrenOf(element, "lyric").map((lyric) => ({ lyric, at })));

/** Words onto notes they weren't written under: each syllable on the note sounding there, joined to the one already on it. */
function moveWords(words: { lyric: XmlElement; at: number }[], notes: PlacedElement[]) {
  const sung = notes.filter(({ element }) => !isRest(element) && !childOf(element, "chord") && !childOf(element, "grace"));
  if (!sung.length) return;
  for (const { lyric, at } of words) {
    const { element } = sung.filter((note) => note.at <= at).at(-1) ?? sung[0]!;
    const had = childrenOf(element, "lyric").find((one) => verseOf(one) === verseOf(lyric));
    if (!had) {
      element.children.push(copyOf(lyric));
      continue;
    }
    const [first, last] = [textOf(had, "syllabic") ?? "single", textOf(lyric, "syllabic") ?? "single"];
    const starts = first === "single" || first === "begin";
    const ends = last === "single" || last === "end";
    setChild(had, "text", `${textOf(had, "text") ?? ""}${first === "begin" || first === "middle" ? "-" : " "}${textOf(lyric, "text") ?? ""}`);
    setChild(had, "syllabic", starts ? (ends ? "single" : "begin") : ends ? "end" : "middle");
  }
}

const copyOf = (element: XmlElement): XmlElement => ({ ...element, attributes: { ...element.attributes }, children: element.children.map(copyOf) });

const greatestDivisor = (a: number, b: number): number => (b ? greatestDivisor(b, a % b) : a);

/** A staff's bar, written out again from the voices on it: what isn't a note comes from the first one's part. */
function writeBar(source: XmlElement, voices: { notes: PlacedElement[]; length: number }[], others: PlacedElement[]): XmlElement {
  const out: XmlElement[] = [];
  const attributes = others.filter(({ element, at }) => element.name === "attributes" && at === 0);
  const barlines = others.filter(({ element }) => element.name === "barline");
  const left = barlines.filter(({ element }) => element.attributes.location === "left");
  const between = others.filter((one) => !attributes.includes(one) && !barlines.includes(one));
  out.push(...left.map(({ element }) => element), ...attributes.map(({ element }) => element));
  const move = (by: number) => by && out.push(make(by < 0 ? "backup" : "forward", [make("duration", Math.abs(by))]));
  let at = 0;
  const goTo = (to: number) => {
    move(to - at);
    at = to;
  };
  voices.forEach(({ notes }, index) => {
    const waiting = index === 0 ? [...between] : [];
    for (const { element, at: start, length } of notes) {
      const chord = !!childOf(element, "chord");
      // Between two notes of the bar, or in the middle of one held.
      while (!chord && waiting.length && waiting[0]!.at <= start) {
        goTo(waiting[0]!.at);
        out.push(waiting.shift()!.element);
      }
      if (!chord) goTo(start);
      setChild(element, "voice", index + 1);
      element.children = element.children.filter((child) => child.name !== "staff" && child.name !== "stem");
      if (voices.length > 1 && !isRest(element)) {
        const before = element.children.findIndex((child) => ["notehead", "notehead-text", "beam", "notations", "lyric", "play"].includes(child.name));
        element.children.splice(before < 0 ? element.children.length : before, 0, make("stem", index ? "down" : "up"));
      }
      if (index > 0) {
        // Said once for the staff.
        if (isRest(element)) element.attributes["print-object"] = "no";
        for (const notations of childrenOf(element, "notations")) notations.children = notations.children.filter((child) => child.name !== "fermata");
      }
      out.push(element);
      if (!chord) at = start + length;
    }
    for (const one of waiting) {
      goTo(one.at);
      out.push(one.element);
    }
    if (index < voices.length - 1) goTo(0);
  });
  goTo(Math.max(at, ...voices.map((voice) => voice.length)));
  out.push(...barlines.filter((one) => !left.includes(one)).map(({ element }) => element));
  return { ...source, attributes: { ...source.attributes }, children: out };
}

/**
 * The score as someone reads it, as a MusicXML file for what draws it: the
 * voices they chose, on the staves they chose, in the key it's played in or
 * their instrument's.
 *
 * - When none of the voices shown has the words of a bar, they go to the first one.
 * - A second voice shown without the first sings with it where it has no notes of its own.
 * - Notes keep the spelling of their new key (a D# up a semitone is an E, not a D##).
 */
export function writeSheetMusic({ root, score }: SheetMusic, choice: SheetChoice = {}): string {
  const { steps = 0, instrument, verse } = choice;
  const parts = childrenOf(root, "part").map((part) => childrenOf(part, "measure"));
  const sounds = childrenOf(root, "part").map(soundsFrom);
  const shown = shownVoices(score.voices, choice.voices);
  const groups = staves(score.voices, shown, choice.staves === "apart" || !!instrument);
  const fits = new Map(fitVoices(shown, choice).map((fit) => [fit.voice, fit.octaves ?? 0]));
  const written = instrument ? SHEET_INSTRUMENTS[instrument] : null;

  // One count of divisions for every part, so voices from several can share a staff.
  const counts = parts.map((part) => part.flatMap((measure) => childrenOf(measure, "attributes").flatMap((attributes) => numberOf(attributes, "divisions") || [])));
  const divisions = counts.flat().reduce((all, one) => (all * one) / greatestDivisor(all, one), 1);
  const current = parts.map(() => 1);
  const fifths = groups.map(() => 0);
  // Chord symbols, directions and repeats are often in the first part only: the top staff takes them when its own part has none.
  const top = groups[0]?.[0]?.part ?? 0;
  const lent = ["harmony", "direction", "barline"].filter((name) => top !== 0 && !parts[top]?.some((measure) => childOf(measure, name)));

  const bars = score.bars.map((bar, index) => {
    // This bar in every part, its lengths in the shared divisions, a copy to write in.
    const here = parts.map((part, place) => {
      const measure = copyOf(part[index] ?? make("measure"));
      for (const attributes of childrenOf(measure, "attributes")) {
        current[place] = numberOf(attributes, "divisions") || current[place]!;
        if (childOf(attributes, "divisions")) setChild(attributes, "divisions", divisions);
        if (written) attributes.children = attributes.children.filter((child) => child.name !== "transpose" && child.name !== "clef");
      }
      const scale = divisions / current[place]!;
      for (const name of ["duration", "offset"]) for (const one of within(measure, name)) one.text = String(Number(one.text) * scale);
      return { measure, ...placed(measure) };
    });
    const notesOf = (voice: SheetVoice, alone: boolean) => {
      const notes = here[voice.part]!.elements.filter(({ element }) => element.name === "note");
      const own = voice.voice === null ? notes : notes.filter(({ element }) => voiceOf(element) === voice.voice);
      if (!alone || own.some(({ element }) => !isRest(element))) return own;
      const first = score.voices.find((one) => one.part === voice.part && notes.some(({ element }) => voiceOf(element) === one.voice && !isRest(element)));
      return first ? notes.filter(({ element }) => voiceOf(element) === first.voice) : own;
    };
    const taken = groups.map((group) => group.map((voice) => ({ voice, notes: notesOf(voice, group.length === 1) })));

    const words = taken.flat().flatMap(({ notes }) => lyricsOf(notes));
    if (!words.length && bar.verses.length) {
      const hidden = score.voices.map((voice) => lyricsOf(notesOf(voice, false))).find((one) => one.length);
      const first = taken.flat().find(({ notes }) => notes.some(({ element }) => !isRest(element)));
      if (hidden && first) moveWords(hidden, first.notes);
    }

    return groups.map((group, staff) => {
      const { measure, elements, length } = here[group[0]!.part]!;
      const own = taken[staff]!;
      const whole = group.length === score.voices.filter((voice) => voice.part === group[0]!.part).length && group.every((voice) => voice.part === group[0]!.part);
      // The same words under two voices of a staff are written once.
      if (!whole)
        own.slice(1).forEach(({ notes }) => {
          const above = lyricsOf(own[0]!.notes);
          for (const { element, at } of notes) element.children = element.children.filter((child) => child.name !== "lyric" || !above.some((one) => one.at === at && verseOf(one.lyric) === verseOf(child) && textOf(one.lyric, "text") === textOf(child, "text")));
        });
      for (const { notes } of own)
        for (const { element } of notes)
          if (verse && bar.verses.length > 1) {
            const kept = bar.verses.includes(verse) ? verse : bar.verses[0];
            element.children = element.children.filter((child) => child.name !== "lyric" || verseOf(child) === kept);
          }
      const extra = staff === 0 ? here[0]!.elements.filter(({ element }) => lent.includes(element.name)) : [];
      // A part on several staves has its chord symbols and directions over the first.
      const said = groups.slice(0, staff).some((above) => above[0]!.part === group[0]!.part);
      const others = [...elements.filter(({ element }) => element.name !== "note" && !(said && (element.name === "harmony" || element.name === "direction"))), ...extra].sort((a, b) => a.at - b.at);
      const out = whole && !extra.length ? measure : writeBar(measure, own.map(({ notes }) => ({ notes, length })), others);
      if (index === 0) {
        let attributes = childOf(out, "attributes");
        if (!attributes) out.children.unshift((attributes = make("attributes", [])));
        if (!childOf(attributes, "divisions")) attributes.children.unshift(make("divisions", divisions));
        if (written) attributes.children.push(make("clef", [make("sign", written.clef[0]), make("line", written.clef[1])]));
        else if (group.length > 1 && !whole) {
          // Two voices on a staff: the lower one's clef (a tenor alone may be in the treble clef, an octave down).
          const clef = childOf(childOf(parts[group.at(-1)!.part]?.[0], "attributes"), "clef");
          attributes.children = attributes.children.filter((child) => child.name !== "clef");
          if (clef) attributes.children.push(copyOf(clef));
        }
      }
      const base = written ? sounds[group[0]!.part]! + written.above : 0;
      const semitones = steps + base + 12 * (fits.get(group[0]!.id) ?? 0);
      if (semitones !== 0) fifths[staff] = transpose(out, semitones, fifths[staff]!);
      return out;
    });
  });

  return writeXml({
    name: "score-partwise",
    attributes: { version: "4.0" },
    text: "",
    children: [
      make("part-list", [
        // Several staves read together: a bracket, and bar lines through them.
        ...(groups.length > 1 ? [make("part-group", [make("group-symbol", "bracket"), make("group-barline", "yes")], { type: "start", number: "1" })] : []),
        ...groups.map((_, staff) => make("score-part", [make("part-name", "")], { id: `P${staff + 1}` })),
        ...(groups.length > 1 ? [make("part-group", "", { type: "stop", number: "1" })] : []),
      ]),
      ...groups.map((_, staff) => make("part", bars.map((bar) => bar[staff]!), { id: `P${staff + 1}` })),
    ],
  });
}

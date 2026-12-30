import { placed, soundsFrom, voiceOf, writtenMidi, type SheetMusic, type SheetScore } from "./read.js";
import { childOf, childrenOf, numberOf } from "./xml.js";

/** A note as it sounds, once for each time it's played. */
export interface SheetNote {
  /** The voices that sing it: two in unison, or a second voice where only the first one is written. */
  voices: string[];
  /** MIDI note number, in the file's own key. */
  midi: number;
  /** In quarter notes from the start of what's played. */
  start: number;
  length: number;
}

/**
 * The notes in the order played (`score.order`), repeats written out.
 *
 * - Tied notes are one, across a bar line and into an ending too.
 * - Voices on the same note share it, as long as the longest.
 * - A part's second voice sings with the first in the bars where it has no
 *   notes of its own, as writeSheetMusic() shows it.
 * - Grace notes and cues aren't played; a fermata isn't held.
 */
export function sheetNotes({ root, score }: SheetMusic): SheetNote[] {
  const written: { voices: string[]; midi: number; at: number; length: number; tied: boolean; holds: boolean; part: number }[][] = score.bars.map(() => []);
  childrenOf(root, "part").forEach((part, place) => {
    const from = soundsFrom(part);
    const voices = score.voices.filter((voice) => voice.part === place);
    let divisions = 1;
    childrenOf(part, "measure").forEach((measure, bar) => {
      for (const attributes of childrenOf(measure, "attributes")) divisions = numberOf(attributes, "divisions") || divisions;
      const notes = placed(measure).elements.flatMap(({ element, at, length }) => {
        const midi = element.name === "note" && length > 0 && !childOf(element, "cue") ? writtenMidi(element) : null;
        return midi === null ? [] : [{ element, at, length, midi: midi + from }];
      });
      const singing = new Set(notes.map(({ element }) => voiceOf(element)));
      const first = voices.find((voice) => voice.voice === null || singing.has(voice.voice));
      for (const { element, at, length, midi } of notes) {
        const ties = childrenOf(element, "tie").map((tie) => tie.attributes.type);
        const own = voices.find((voice) => voice.voice === null || voice.voice === voiceOf(element));
        if (!own) continue;
        const along = own === first ? voices.filter((voice) => voice.voice !== null && !singing.has(voice.voice)) : [];
        written[bar]!.push({ voices: [own, ...along].map((voice) => voice.id), midi, at: at / divisions, length: length / divisions, tied: ties.includes("stop"), holds: ties.includes("start"), part: place });
      }
    });
  });

  const notes: SheetNote[] = [];
  /** The notes a tie still holds, by part and pitch. */
  const held = new Map<string, SheetNote>();
  for (const { bar, start } of score.order)
    for (const { voices, midi, at, length, tied, holds, part } of [...written[bar]!].sort((a, b) => a.at - b.at)) {
      const key = `${part}:${midi}`;
      const before = held.get(key);
      const joins = tied && before && Math.abs(before.start + before.length - start - at) < 1e-3;
      const note = joins ? before : { voices, midi, start: start + at, length: 0 };
      note.length = start + at + length - note.start;
      if (!joins) notes.push(note);
      if (holds) held.set(key, note);
      else held.delete(key);
    }

  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  return notes.reduce<SheetNote[]>((all, note) => {
    const same = all.at(-1);
    if (same && same.midi === note.midi && note.start - same.start < 1e-3) all[all.length - 1] = { ...same, voices: [...new Set([...same.voices, ...note.voices])], length: Math.max(same.length, note.length) };
    else all.push(note);
    return all;
  }, []);
}

/** How a sheet goes with a metronome's beats. */
export interface SheetClock {
  /** The quarter note of the sheet the metronome's first beat after its count-in falls on. */
  zero: number;
  /** The bars the click counts, in its beats from there: a bar split in two by a repeat is one. */
  bars: { start: number; beats: number }[];
  /** The metronome's beats in a quarter note. */
  perQuarter: number;
}

/**
 * The metronome's first beat is the sheet's first full bar: the notes before
 * it fall in the count-in or, `withPickup`, in a bar of their own when there's
 * no count-in to put them in.
 */
export function sheetClock(score: SheetScore, { denominator, withPickup = false }: { denominator: number; withPickup?: boolean }): SheetClock {
  const perQuarter = denominator / 4;
  const full = (score.time.numerator * 4) / score.time.denominator;
  const first = Math.max(0, score.order.findIndex(({ bar }) => !score.bars[bar]!.pickup));
  const before = score.order[first]?.start ?? 0;
  const zero = before - (withPickup ? Math.ceil(before / full - 1e-9) * full : 0);
  const bars: SheetClock["bars"] = [];
  for (let at = zero; at < before - 1e-9; at += full) bars.push({ start: (at - zero) * perQuarter, beats: full * perQuarter });
  score.order.slice(first).forEach(({ bar, start }, index) => {
    const { beats, pickup } = score.bars[bar]!;
    const last = bars.at(-1);
    if (pickup && index > 0 && last && last.beats + beats * perQuarter <= full * perQuarter + 1e-9) last.beats += beats * perQuarter;
    else bars.push({ start: (start - zero) * perQuarter, beats: beats * perQuarter });
  });
  return { zero, bars, perQuarter };
}

/** Some bars played again and again, in a sheetClock()'s beats: `times`, or until told to go on. */
export interface SheetLoop {
  start: number;
  end: number;
  times?: number;
}

/**
 * The loop from one bar to another, by their places in the order played: whole
 * bars of the click, so its beats go on evenly from the end to the start.
 */
export function sheetLoop(score: SheetScore, { zero, bars, perQuarter }: SheetClock, first: number, last: number): SheetLoop {
  const beat = (place: number) => (score.order[place]!.start - zero) * perQuarter + 1e-6;
  const holding = (at: number) => bars.filter((bar) => bar.start <= at).at(-1) ?? bars[0]!;
  const end = holding(beat(last));
  const { start } = holding(beat(first));
  return { start, end: start + Math.ceil(end.start + end.beats - start - 1e-6) };
}

/** How many times the loop has been round at a beat. */
export function loopPass(loop: SheetLoop | null | undefined, beat: number): number {
  return loop ? Math.max(0, Math.min((loop.times ?? Infinity) - 1, Math.floor((beat - loop.start) / (loop.end - loop.start) + 1e-9))) : 0;
}

/** The sheet's beats played from one beat to another: each time round, with how far on it is heard, and where the loop cuts it (Infinity when it goes on). */
export function loopStretches(loop: SheetLoop | null | undefined, from: number, to: number): { pass: number; from: number; to: number; later: number; cut: number }[] {
  if (!loop) return [{ pass: 0, from, to, later: 0, cut: Infinity }];
  const length = loop.end - loop.start;
  const stretches = [];
  for (let at = from; at < to - 1e-9; ) {
    const pass = loopPass(loop, at);
    const later = pass * length;
    const cut = pass + 1 < (loop.times ?? Infinity) ? loop.end : Infinity;
    const until = Math.min(to, cut + later);
    stretches.push({ pass, from: at - later, to: until - later, later, cut });
    at = until;
  }
  return stretches;
}

import { parseChord, semitoneOf } from "../chords/chord.js";
import { chordTones } from "../chords/shapes.js";
import type { GrooveBar } from "../grooves/index.js";
import type { ChartBar } from "../song-document/bars.js";

/**
 * The backing band (issue #738, tracker #741): a pad and a bass that play a
 * song's chords with the metronome, for practising. Worked out here, from
 * the song's bars and the drum groove each bar plays, so every device (and
 * Pulse, headless) plays the same notes; each app gives them a sound.
 *
 * - The pad holds each chord, voiced close around middle C and moved to the
 *   nearest notes from one chord to the next, as a keyboard player would.
 *   It sounds again where a section starts.
 * - The bass plays the chord's bass note (the root, or the note after the
 *   slash) where the chord changes, and with the kick where the bar has a
 *   groove (a ballad's held, a Light section's only on the changes); without
 *   a groove, on 1 and the middle of the bar.
 */

export const BACKING_PARTS = ["pad", "bass"] as const;
export type BackingPart = (typeof BACKING_PARTS)[number];

export interface BackingNote {
  part: BackingPart;
  /** In beats from the song's start (as a bar's `start`). */
  start: number;
  /** In beats. */
  length: number;
  /** MIDI note number. */
  midi: number;
  /** MIDI velocity, 1-127. */
  velocity: number;
  /** The bar it starts in (its index). */
  bar: number;
}

/** What the band reads of a bar. */
export type BackingBar = Pick<ChartBar, "index" | "passIndex" | "start" | "beats"> & {
  chords: readonly Pick<ChartBar["chords"][number], "beat" | "sounding">[];
};

/** The bass's lowest note, E1 (a four-string bass's open E): every bass note is within the octave above it. */
export const BACKING_BASS_LOWEST = 28;
/** The pad's notes stay within these, G3 to D5. */
export const BACKING_PAD_RANGE = [55, 74] as const;

/** How the bass plays with a groove's style: with the kick, or holding each chord (a ballad, a waltz). */
const HELD_BASS = new Set(["ballad", "ballad-6-8", "waltz"]);

const PAD_VELOCITY = { light: 56, simple: 68, full: 80, halfTime: 68 } as const;
const PLAIN_PAD_VELOCITY = 68;
const CHANGE_VELOCITY = 100;
const BASS_VELOCITY = 88;
/** A bass note stops a little before the next one, so each is heard. */
const BASS_GAP = 0.1;
const EPSILON = 1e-9;
/** How long (beats) a chord that comes before the beat (a push) is held before the bass plays again. */
const PUSH_HOLD = 1;

interface Change {
  position: number;
  sounding: string;
  bar: number;
  passIndex: number;
}

/** The chord changes through the song, in order, each where it starts (a chord carried into a new section starts again there). */
function changesOf(bars: readonly BackingBar[]): Change[] {
  const changes: Change[] = [];
  let sounding: string | null = null;
  let pass = -1;
  for (const bar of bars) {
    if (bar.passIndex !== pass) {
      pass = bar.passIndex;
      if (sounding && !bar.chords.some((chord) => chord.beat <= 1 + EPSILON)) changes.push({ position: bar.start, sounding, bar: bar.index, passIndex: bar.passIndex });
    }
    for (const chord of bar.chords) {
      changes.push({ position: bar.start + Math.max(0, chord.beat - 1), sounding: chord.sounding, bar: bar.index, passIndex: bar.passIndex });
      sounding = chord.sounding;
    }
  }
  return changes;
}

/** The pad's notes for a chord: its tones, four at most (the ones a player may leave out, such as the 5th, go first), the bass note after a slash left to the bass. */
function padPitchClasses(sounding: string): number[] | null {
  const tones = chordTones(sounding);
  if (!tones) return null;
  let kept = tones.filter((tone) => tone.role !== "bass");
  if (kept.length > 4) kept = kept.filter((tone) => tone.needed);
  return kept.slice(0, 4).map((tone) => tone.pitchClass);
}

/** Each pitch class at the octave nearest the last chord's middle (middle C's D to start), within the pad's range. */
function voice(pitchClasses: number[], previous: number[] | null): number[] {
  const [low, high] = BACKING_PAD_RANGE;
  const centre = previous && previous.length > 0 ? previous.reduce((sum, note) => sum + note, 0) / previous.length : 62;
  const notes = pitchClasses.map((pitchClass) => {
    let best = low;
    for (let note = low; note <= high; note++) {
      if (note % 12 !== pitchClass) continue;
      if (best % 12 !== pitchClass || Math.abs(note - centre) < Math.abs(best - centre)) best = note;
    }
    return best;
  });
  return [...new Set(notes)].sort((a, b) => a - b);
}

/** The bass note of a chord: the note after the slash, else the root, within the octave above E1. */
export function backingBassNote(sounding: string): number | null {
  const parsed = parseChord(sounding);
  if (!parsed || parsed.kind !== "chord") return null;
  const pitchClass = semitoneOf(parsed.bass ?? parsed.root);
  return BACKING_BASS_LOWEST + ((pitchClass - (BACKING_BASS_LOWEST % 12) + 12) % 12);
}

/** Where the bass plays in a bar besides the chord changes (beats from its start, with a velocity). */
function bassHits(bar: BackingBar, groove: GrooveBar | null | undefined): { at: number; velocity: number }[] {
  if (!groove) {
    const middle = bar.beats % 2 === 0 && bar.beats >= 4 ? [bar.beats / 2] : [];
    return [0, ...middle].map((at) => ({ at, velocity: BASS_VELOCITY }));
  }
  if (groove.variant === "light" || HELD_BASS.has(groove.style.id)) return [{ at: 0, velocity: BASS_VELOCITY }];
  const step = bar.beats / groove.style.steps;
  return groove.hits.filter((hit) => hit.drum === "kick").map((hit) => ({ at: hit.step * step, velocity: Math.min(127, hit.velocity) }));
}

/**
 * The band's notes for a song: its bars (`chartBars`) and each bar's groove,
 * by index (`songGrooves`; null where none plays). Notes come in order of
 * where they start, pad before bass; a bar before the first chord, or on
 * N.C., is silent.
 */
export function arrangeBacking(bars: readonly BackingBar[], grooves: readonly (GrooveBar | null | undefined)[] = []): BackingNote[] {
  const notes: BackingNote[] = [];
  if (bars.length === 0) return notes;
  const end = bars.at(-1)!.start + bars.at(-1)!.beats;
  const passEnds = new Map<number, number>();
  for (const bar of bars) passEnds.set(bar.passIndex, bar.start + bar.beats);
  const changes = changesOf(bars);

  // The pad: each chord held to the next change, or the end of its section.
  let previous: number[] | null = null;
  changes.forEach((change, at) => {
    const next = changes[at + 1];
    const until = Math.min(next ? next.position : end, passEnds.get(change.passIndex) ?? end);
    const pitchClasses = padPitchClasses(change.sounding);
    if (!pitchClasses || until - change.position <= EPSILON) return;
    const voiced = voice(pitchClasses, previous);
    previous = voiced;
    const variant = grooves[change.bar]?.variant;
    const velocity = variant ? PAD_VELOCITY[variant] : PLAIN_PAD_VELOCITY;
    for (const midi of voiced) notes.push({ part: "pad", start: change.position, length: until - change.position, midi, velocity, bar: change.bar });
  });

  // The bass: every change, and the bar's own hits under the chord sounding then.
  const hits: { position: number; velocity: number; bar: number; change: boolean }[] = [];
  for (const change of changes) hits.push({ position: change.position, velocity: CHANGE_VELOCITY, bar: change.bar, change: true });
  bars.forEach((bar) => {
    for (const hit of bassHits(bar, grooves[bar.index])) hits.push({ position: bar.start + hit.at, velocity: hit.velocity, bar: bar.index, change: false });
  });
  hits.sort((a, b) => a.position - b.position || Number(b.change) - Number(a.change));
  const placed: typeof hits = [];
  let lastChange = -Infinity;
  for (const hit of hits) {
    // Two hits on the same spot are one: the chord change's.
    if (placed.length > 0 && Math.abs(placed.at(-1)!.position - hit.position) < EPSILON) continue;
    // A chord that comes before the beat (a push) is held through the beat it anticipates.
    const pushed = Math.abs(lastChange - Math.round(lastChange)) > EPSILON;
    if (!hit.change && pushed && hit.position - lastChange < PUSH_HOLD - EPSILON) continue;
    if (hit.change) lastChange = hit.position;
    placed.push(hit);
  }
  let change = -1;
  placed.forEach((hit, at) => {
    while (change + 1 < changes.length && changes[change + 1]!.position <= hit.position + EPSILON) change++;
    const sounding = change >= 0 ? changes[change]!.sounding : null;
    const midi = sounding ? backingBassNote(sounding) : null;
    if (midi === null) return;
    const next = placed[at + 1]?.position ?? end;
    const length = Math.max(BASS_GAP, next - hit.position - BASS_GAP);
    notes.push({ part: "bass", start: hit.position, length, midi, velocity: hit.velocity, bar: hit.bar });
  });

  return notes.sort((a, b) => a.start - b.start || (a.part === b.part ? a.midi - b.midi : a.part === "pad" ? -1 : 1));
}

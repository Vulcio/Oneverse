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
 * - The keys (a piano, issue #739) play the chord above middle C, moved to
 *   the nearest notes as the pad's are, and its bass note under it where the
 *   chord changes: once a bar in a Light or Half-time section, on 1 and the
 *   middle of the bar in a Simple one (or without a groove), on every beat
 *   in a Full one.
 * A chord that comes before the beat (a push) is held through that beat.
 */

export const BACKING_PARTS = ["pad", "keys", "bass"] as const;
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
/** The keys' chord stays within these, C4 to G5; the bass note under it within G2 to F#3. */
export const BACKING_KEYS_RANGE = [60, 79] as const;
const KEYS_LOW = 43;

/** How the bass plays with a groove's style: with the kick, or holding each chord (a ballad, a waltz). */
const HELD_BASS = new Set(["ballad", "ballad-6-8", "waltz"]);

const PAD_VELOCITY = { light: 56, simple: 68, full: 80, halfTime: 68 } as const;
const PLAIN_PAD_VELOCITY = 68;
const CHANGE_VELOCITY = 100;
const BASS_VELOCITY = 88;
/** A bass note stops a little before the next one, so each is heard. */
const BASS_GAP = 0.1;
const EPSILON = 1e-9;
const KEYS_VELOCITY = 70;
/** A keys chord lifts a little before the next. */
const KEYS_GAP = 0.05;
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

/** Each pitch class at the octave nearest the last chord's middle (the range's middle to start), within the range. */
function voice(pitchClasses: number[], previous: number[] | null, [low, high]: readonly [number, number] = BACKING_PAD_RANGE): number[] {
  const centre = previous && previous.length > 0 ? previous.reduce((sum, note) => sum + note, 0) / previous.length : Math.round((low + high) / 2);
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

/** The bass note of a chord: the note after the slash, else the root, within the octave above E1 (or above `lowest`). */
export function backingBassNote(sounding: string, lowest = BACKING_BASS_LOWEST): number | null {
  const parsed = parseChord(sounding);
  if (!parsed || parsed.kind !== "chord") return null;
  const pitchClass = semitoneOf(parsed.bass ?? parsed.root);
  return lowest + ((pitchClass - (lowest % 12) + 12) % 12);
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

/** Where the keys play in a bar besides the chord changes. */
function keysHits(bar: BackingBar, groove: GrooveBar | null | undefined): { at: number; velocity: number }[] {
  const variant = groove?.variant ?? "simple";
  const boost = variant === "full" ? 8 : variant === "light" ? -8 : 0;
  let beats: number[];
  if (variant === "light" || variant === "halfTime") beats = [0];
  else if (variant === "full") beats = Array.from({ length: bar.beats }, (_, beat) => beat);
  else if (bar.beats === 3) beats = [0, 1, 2];
  else beats = bar.beats % 2 === 0 ? [0, bar.beats / 2] : [0];
  return beats.map((at) => ({ at, velocity: (at === 0 ? KEYS_VELOCITY + 12 : KEYS_VELOCITY) + boost }));
}

interface PlacedHit {
  position: number;
  velocity: number;
  bar: number;
  change: boolean;
  /** The chord sounding then; null before the first. */
  sounding: string | null;
}

/** A part's hits through the song: every chord change, and each bar's own under the chord sounding then - one on a spot, a pushed chord held through the beat it anticipates. */
function placeHits(bars: readonly BackingBar[], changes: readonly Change[], barHits: (bar: BackingBar) => { at: number; velocity: number }[], changeVelocity: number): PlacedHit[] {
  const hits: Omit<PlacedHit, "sounding">[] = [];
  for (const change of changes) hits.push({ position: change.position, velocity: changeVelocity, bar: change.bar, change: true });
  for (const bar of bars) for (const hit of barHits(bar)) hits.push({ position: bar.start + hit.at, velocity: hit.velocity, bar: bar.index, change: false });
  hits.sort((a, b) => a.position - b.position || Number(b.change) - Number(a.change));
  const placed: PlacedHit[] = [];
  let lastChange = -Infinity;
  let change = -1;
  for (const hit of hits) {
    // Two hits on the same spot are one: the chord change's.
    if (placed.length > 0 && Math.abs(placed.at(-1)!.position - hit.position) < EPSILON) continue;
    const pushed = Math.abs(lastChange - Math.round(lastChange)) > EPSILON;
    if (!hit.change && pushed && hit.position - lastChange < PUSH_HOLD - EPSILON) continue;
    if (hit.change) lastChange = hit.position;
    while (change + 1 < changes.length && changes[change + 1]!.position <= hit.position + EPSILON) change++;
    placed.push({ ...hit, sounding: change >= 0 ? changes[change]!.sounding : null });
  }
  return placed;
}

/**
 * The band's notes for a song: its bars (`chartBars`) and each bar's groove,
 * by index (`songGrooves`; null where none plays). Notes come in order of
 * where they start, pad, keys, then bass; a bar before the first chord, or on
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

  // The keys: the chord on its hits, legato to the next; its bass note under it where the chord changes, held to the next change.
  const keys = placeHits(bars, changes, (bar) => keysHits(bar, grooves[bar.index]), KEYS_VELOCITY + 16);
  let keysPrevious: number[] | null = null;
  keys.forEach((hit, at) => {
    const pitchClasses = hit.sounding ? padPitchClasses(hit.sounding) : null;
    if (!pitchClasses || !hit.sounding) return;
    const voiced = voice(pitchClasses, keysPrevious, BACKING_KEYS_RANGE);
    keysPrevious = voiced;
    const length = Math.max(KEYS_GAP, (keys[at + 1]?.position ?? end) - hit.position - KEYS_GAP);
    for (const midi of voiced) notes.push({ part: "keys", start: hit.position, length, midi, velocity: hit.velocity, bar: hit.bar });
    if (!hit.change) return;
    const nextChange = keys.slice(at + 1).find((one) => one.change)?.position ?? end;
    const low = backingBassNote(hit.sounding, KEYS_LOW);
    if (low !== null) notes.push({ part: "keys", start: hit.position, length: Math.max(KEYS_GAP, nextChange - hit.position - KEYS_GAP), midi: low, velocity: hit.velocity - 10, bar: hit.bar });
  });

  // The bass: every change, and the bar's own hits under the chord sounding then.
  const placed = placeHits(bars, changes, (bar) => bassHits(bar, grooves[bar.index]), CHANGE_VELOCITY);
  placed.forEach((hit, at) => {
    const midi = hit.sounding ? backingBassNote(hit.sounding) : null;
    if (midi === null) return;
    const next = placed[at + 1]?.position ?? end;
    const length = Math.max(BASS_GAP, next - hit.position - BASS_GAP);
    notes.push({ part: "bass", start: hit.position, length, midi, velocity: hit.velocity, bar: hit.bar });
  });

  return notes.sort((a, b) => a.start - b.start || BACKING_PARTS.indexOf(a.part) - BACKING_PARTS.indexOf(b.part) || a.midi - b.midi);
}

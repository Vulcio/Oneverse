/**
 * How loud each voice of a sheet plays (issue #1044). The metronome engine
 * places its notes and the band's piano plays them, each through its voice's
 * own volume here, so a change is heard in the note sounding.
 */

/** As loud as the piano is beside the click with every voice at full. */
const FULL = 0.8;

let volumes: Record<string, number> = {};
let made: { context: AudioContext; gains: Map<string, GainNode> } | null = null;

/** Two voices in unison are as loud as the louder one: a voice made silent leaves the other's note. */
const volumeOf = (voices: readonly string[]) => FULL * Math.max(...voices.map((voice) => volumes[voice] ?? 1));

/** Where a note of these voices plays. */
export function sheetOutput(context: AudioContext, voices: readonly string[]): AudioNode {
  if (made?.context !== context) made = { context, gains: new Map() };
  const key = voices.join();
  let gain = made.gains.get(key);
  if (!gain) {
    gain = context.createGain();
    gain.gain.value = volumeOf(voices);
    gain.connect(context.destination);
    made.gains.set(key, gain);
  }
  return gain;
}

/** The song's own volumes, by voice. */
export function setSheetVolumes(next: Record<string, number>) {
  volumes = next;
  if (made) for (const [key, gain] of made.gains) gain.gain.setTargetAtTime(volumeOf(key.split(",")), made.context.currentTime, 0.015);
}

import type { BackingNote, BackingPart } from "@oneverse/core";
import { useRouteContext } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

/**
 * The backing band's sound (issue #738): the notes come from core's
 * `arrangeBacking`, the metronome engine places them on its clock, and this
 * plays them - a pad made on the device and a sampled bass bundled with the
 * app (kept offline like the rest of it), through one volume of the band's own.
 */

/** This device's choice: whether the band plays in Practice, and how loud. */
export interface BandOptions {
  play: boolean;
  /** 0 to 1. */
  volume: number;
}

const KEY = "songverse.band";
let options: BandOptions = { play: false, volume: 0.7 };
let loaded = false;
const listeners = new Set<() => void>();
const changed = new Set<(options: BandOptions) => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<BandOptions> | null;
    if (stored) options = { play: stored.play === true, volume: typeof stored.volume === "number" ? Math.min(1, Math.max(0, stored.volume)) : options.volume };
  } catch {
    // Kept as it was.
  }
}

export function bandOptions(): BandOptions {
  load();
  return options;
}

export function changeBandOptions(change: Partial<BandOptions>) {
  load();
  options = { ...options, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(options));
  } catch {
    // Private browsing: for this page only.
  }
  for (const listener of listeners) listener();
  for (const listener of changed) listener(options);
}

/** Told when the options change (the engine: a new volume, the band on or off). */
export function onBandOptions(listener: (options: BandOptions) => void): () => void {
  changed.add(listener);
  return () => changed.delete(listener);
}

export function useBandOptions(): BandOptions {
  load();
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => options,
    () => options,
  );
}

/** The band is open to this player (Admin > Features, `backingBand`): it's offered in Practice. */
export function useBandOpen(): boolean {
  const { session } = useRouteContext({ from: "/_protected" });
  return !!session.features?.includes("backingBand");
}

/** A note playing (or waiting to): `release` lets it go at a time on the audio clock, at once if it hasn't started. */
export interface BandVoice {
  release(at: number): void;
}

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** Lets an envelope go from `at`: what it was then, held, then to nothing. */
function letGo(gain: AudioParam, at: number, fade: number) {
  if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(at);
  else {
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(gain.value, at);
  }
  gain.setTargetAtTime(0, at, fade);
}

/** The pad: two detuned saws and a sine, darkened, swelling in and fading out. */
function pad(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  const level = 0.045 * (note.velocity / 100);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(level, start + Math.min(0.35, (end - start) / 2));
  amp.gain.setValueAtTime(level, end);
  amp.gain.setTargetAtTime(0, end, 0.18);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1300;
  filter.Q.value = 0.4;
  filter.connect(amp).connect(output);
  const oscillators = (
    [
      ["sawtooth", -7, 1],
      ["sawtooth", 7, 1],
      ["sine", 0, 1.6],
    ] as const
  ).map(([type, detune, gain]) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency(note.midi);
    osc.detune.value = detune;
    const mix = ctx.createGain();
    mix.gain.value = gain;
    osc.connect(mix).connect(filter);
    osc.start(start);
    osc.stop(end + 1.2);
    return osc;
  });
  return {
    release(at) {
      if (at <= start) {
        for (const osc of oscillators) osc.stop(start);
        amp.disconnect();
        return;
      }
      letGo(amp.gain, at, 0.06);
      for (const osc of oscillators) osc.stop(Math.min(end + 1.2, at + 0.4));
    },
  };
}

/** The bass samples (FreePats' Finger Bass YR, CC0; `sounds/bass/README.md`): one per note from E1 to D#2 but two noisy ones, bundled with the app so they're kept offline. */
const BASS_FILES = import.meta.glob<string>("../sounds/bass/*.mp3", { eager: true, query: "?url", import: "default" });
const BASS_SAMPLES = Object.entries(BASS_FILES)
  .map(([path, url]) => ({ midi: Number(/finger-(\d+)\.mp3$/.exec(path)?.[1]), url }))
  .filter((sample) => Number.isFinite(sample.midi));

/** The bass samples decoded for an audio context: loaded the first time the band plays there, the synthesized bass meanwhile. */
const bassBuffers = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
const bassLoading = new WeakSet<BaseAudioContext>();

/** Starts decoding the bass samples for this audio context, once. */
export function loadBandSounds(ctx: BaseAudioContext): Promise<void> {
  if (bassLoading.has(ctx) || BASS_SAMPLES.length === 0) return Promise.resolve();
  bassLoading.add(ctx);
  return Promise.all(
    BASS_SAMPLES.map(async (sample) => {
      const response = await fetch(sample.url);
      return [sample.midi, await ctx.decodeAudioData(await response.arrayBuffer())] as const;
    }),
  ).then(
    (decoded) => void bassBuffers.set(ctx, new Map(decoded)),
    // Offline before they were ever kept, say: the synthesized bass plays, and the next start tries again.
    () => void bassLoading.delete(ctx),
  );
}

/** A sampled bass note: the nearest sample, at its pitch, cut short with a quick fade where the note ends. */
function sampledBass(ctx: BaseAudioContext, output: AudioNode, samples: Map<number, AudioBuffer>, note: BackingNote, start: number, end: number): BandVoice {
  let nearest = [...samples.keys()][0]!;
  for (const midi of samples.keys()) if (Math.abs(midi - note.midi) < Math.abs(nearest - note.midi)) nearest = midi;
  const source = ctx.createBufferSource();
  source.buffer = samples.get(nearest)!;
  source.playbackRate.value = 2 ** ((note.midi - nearest) / 12);
  const level = 0.6 * (note.velocity / 100);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(level, start);
  amp.gain.setTargetAtTime(0, end, 0.04);
  source.connect(amp).connect(output);
  source.start(start);
  source.stop(end + 0.3);
  return {
    release(at) {
      if (at <= start) {
        source.stop(start);
        amp.disconnect();
        return;
      }
      letGo(amp.gain, at, 0.03);
      source.stop(Math.min(end + 0.3, at + 0.2));
    },
  };
}

/** The bass: its samples once they're decoded, until then a saw through a low-pass that closes as the note dies, like a plucked string. */
function bass(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  const samples = bassBuffers.get(ctx);
  if (samples) return sampledBass(ctx, output, samples, note, start, end);
  const level = 0.32 * (note.velocity / 100);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(level, start + 0.004);
  amp.gain.setTargetAtTime(level * 0.55, start + 0.01, 0.3);
  amp.gain.setTargetAtTime(0, end, 0.035);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(1600, start);
  filter.frequency.setTargetAtTime(420, start, 0.09);
  filter.connect(amp).connect(output);
  const saw = ctx.createOscillator();
  saw.type = "sawtooth";
  saw.frequency.value = frequency(note.midi);
  // Its fundamental, which a saw alone leaves thin.
  const body = ctx.createOscillator();
  body.type = "sine";
  body.frequency.value = frequency(note.midi);
  const bodyGain = ctx.createGain();
  bodyGain.gain.value = 0.8;
  saw.connect(filter);
  body.connect(bodyGain).connect(filter);
  for (const osc of [saw, body]) {
    osc.start(start);
    osc.stop(end + 0.3);
  }
  return {
    release(at) {
      if (at <= start) {
        saw.stop(start);
        body.stop(start);
        amp.disconnect();
        return;
      }
      letGo(amp.gain, at, 0.03);
      saw.stop(Math.min(end + 0.3, at + 0.2));
      body.stop(Math.min(end + 0.3, at + 0.2));
    },
  };
}

const PARTS: Record<BackingPart, typeof pad> = { pad, bass };

/** Plays a note from `start` to `end` on the audio clock. */
export function playBandNote(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  return PARTS[note.part](ctx, output, note, start, end);
}

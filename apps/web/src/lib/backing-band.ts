import type { BackingNote, BackingPart } from "@oneverse/core";
import { useRouteContext } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";

/**
 * The backing band's sound (issue #738): the notes come from core's
 * `arrangeBacking`, the metronome engine places them on its clock, and this
 * plays them - a pad made on the device, a recorded bass and piano bundled
 * with the app (kept offline like the rest of it) - through one volume of the
 * band's own, each part on or off on this device.
 */

/** This device's choice: whether the band plays in Practice, and how loud. */
export interface BandOptions {
  play: boolean;
  /** 0 to 1. */
  volume: number;
  /** The parts that play (issue #739). */
  parts: Record<BackingPart, boolean>;
}

const KEY = "songverse.band";
let options: BandOptions = { play: false, volume: 0.7, parts: { pad: true, keys: true, bass: true } };
let loaded = false;
const listeners = new Set<() => void>();
const changed = new Set<(options: BandOptions) => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<BandOptions> | null;
    if (stored)
      options = {
        play: stored.play === true,
        volume: typeof stored.volume === "number" ? Math.min(1, Math.max(0, stored.volume)) : options.volume,
        parts: { pad: stored.parts?.pad !== false, keys: stored.parts?.keys !== false, bass: stored.parts?.bass !== false },
      };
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

/**
 * The recorded instruments, bundled with the app so they're kept offline:
 * the bass (FreePats' Finger Bass YR, CC0; `sounds/bass/README.md`), a note
 * per semitone from E1 to D#2 but two noisy ones, and the piano
 * (Accurate-Salamander, CC BY 3.0; `sounds/piano/README.md`), every third
 * note from A2 to C6 at three loudness levels. Each is decoded for an audio
 * context the first time the band plays there; the synthesized sound plays
 * meanwhile.
 */
const SAMPLE_FILES: Record<"bass" | "keys", Record<string, string>> = {
  bass: import.meta.glob<string>("../sounds/bass/*.mp3", { eager: true, query: "?url", import: "default" }),
  keys: import.meta.glob<string>("../sounds/piano/*.mp3", { eager: true, query: "?url", import: "default" }),
};
type Instrument = keyof typeof SAMPLE_FILES;

/** Each file's note and level (0 soft, 1 a hit, 2 an accent; the bass has one). */
const SAMPLES = Object.fromEntries(
  (Object.entries(SAMPLE_FILES) as [Instrument, Record<string, string>][]).map(([instrument, files]) => [
    instrument,
    Object.entries(files).flatMap(([path, url]) => {
      const match = /-(\d+)(?:-(\d))?\.mp3$/.exec(path);
      return match ? [{ midi: Number(match[1]), level: Number(match[2] ?? 0), url }] : [];
    }),
  ]),
) as Record<Instrument, { midi: number; level: number; url: string }[]>;

/** An instrument's decoded samples: by note, each level's. */
type Decoded = Map<number, AudioBuffer[]>;
const decoded = new WeakMap<BaseAudioContext, Partial<Record<Instrument, Decoded>>>();
const loading = new WeakSet<BaseAudioContext>();

/** Starts decoding the band's samples for this audio context, once (again after a failure: offline before they were ever kept). */
export function loadBandSounds(ctx: BaseAudioContext): Promise<void> {
  if (loading.has(ctx)) return Promise.resolve();
  loading.add(ctx);
  return Promise.all(
    (Object.keys(SAMPLES) as Instrument[]).map(async (instrument) => {
      const notes: Decoded = new Map();
      await Promise.all(
        SAMPLES[instrument].map(async (sample) => {
          const response = await fetch(sample.url);
          const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
          const levels = notes.get(sample.midi) ?? [];
          levels[sample.level] = buffer;
          notes.set(sample.midi, levels);
        }),
      );
      decoded.set(ctx, { ...decoded.get(ctx), [instrument]: notes });
    }),
  ).then(
    () => undefined,
    () => void loading.delete(ctx),
  );
}

/** A sampled note: the nearest sample, at its pitch and at the level for its velocity, cut short with a fade where it ends (`fade`, s). */
function sampled(ctx: BaseAudioContext, output: AudioNode, samples: Decoded, note: BackingNote, start: number, end: number, level: number, fade: number): BandVoice {
  let nearest = [...samples.keys()][0]!;
  for (const midi of samples.keys()) if (Math.abs(midi - note.midi) < Math.abs(nearest - note.midi)) nearest = midi;
  const levels = samples.get(nearest)!;
  const source = ctx.createBufferSource();
  source.buffer = levels[Math.min(levels.length - 1, note.velocity < 70 ? 0 : note.velocity < 90 ? 1 : 2)] ?? levels.find(Boolean)!;
  source.playbackRate.value = 2 ** ((note.midi - nearest) / 12);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(level, start);
  amp.gain.setTargetAtTime(0, end, fade);
  source.connect(amp).connect(output);
  source.start(start);
  source.stop(end + fade * 8);
  return {
    release(at) {
      if (at <= start) {
        source.stop(start);
        amp.disconnect();
        return;
      }
      letGo(amp.gain, at, 0.03);
      source.stop(Math.min(end + fade * 8, at + 0.2));
    },
  };
}

/** The keys: the piano once it's decoded (its damper falling where the note ends), until then a soft sine and triangle that die away. */
function keys(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  const level = 0.42 * (note.velocity / 100) ** 1.5;
  const samples = decoded.get(ctx)?.keys;
  if (samples?.size) return sampled(ctx, output, samples, note, start, end, level, 0.1);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(level * 0.5, start + 0.005);
  amp.gain.setTargetAtTime(0, start + 0.005, 0.6);
  amp.gain.setTargetAtTime(0, end, 0.08);
  amp.connect(output);
  const oscillators = (["sine", "triangle"] as const).map((type) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = frequency(note.midi);
    osc.connect(amp);
    osc.start(start);
    osc.stop(end + 0.6);
    return osc;
  });
  return {
    release(at) {
      if (at <= start) {
        for (const osc of oscillators) osc.stop(start);
        amp.disconnect();
        return;
      }
      letGo(amp.gain, at, 0.03);
      for (const osc of oscillators) osc.stop(Math.min(end + 0.6, at + 0.2));
    },
  };
}

/** The bass: its samples once they're decoded, until then a saw through a low-pass that closes as the note dies, like a plucked string. */
function bass(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  const samples = decoded.get(ctx)?.bass;
  if (samples?.size) return sampled(ctx, output, samples, note, start, end, 0.6 * (note.velocity / 100), 0.04);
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

const PARTS: Record<BackingPart, typeof pad> = { pad, keys, bass };

/** Plays a note from `start` to `end` on the audio clock. */
export function playBandNote(ctx: BaseAudioContext, output: AudioNode, note: BackingNote, start: number, end: number): BandVoice {
  return PARTS[note.part](ctx, output, note, start, end);
}

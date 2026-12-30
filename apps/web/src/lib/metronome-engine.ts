import { beatAt, changeMetronome, clicksBetween, loopPass, loopStretches, type SheetLoop, type ClickBars, normalizeMetronome, patternFor, secondsPerBeat, type ChartBar, type GrooveBar, type GrooveDrum, type MetronomeClick, type MetronomeSettings, type MetronomeSound, type BackingNote, type BackingPart } from "@oneverse/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { drumBuffer, drumGain, loadDrumSamples, makeDrumBuffers } from "#/lib/drum-kit";
import { bandOptions, loadBandSounds, onBandOptions, playBandNote, type BandVoice } from "#/lib/backing-band";
import { deviceNow, OutputClock } from "#/lib/output-clock";
import { sheetOutput } from "#/lib/sheet-sound";
import { refusedWhileRecording } from "#/lib/recording-lock";

/**
 * The metronome's sound (issue #2), kept outside any page like the stem
 * player, so it keeps time while the user moves around the app: one per
 * tab. It plays the timeline `@oneverse/core` gives (clicksBetween), which a
 * MIDI renderer (#98) or Sync play (#13) read the same way.
 *
 * Clicks are scheduled a little ahead on the audio clock, never fired by
 * timers, which drift and stall when the page is busy: a timer only tops up
 * what's scheduled. Where the beat is comes from the same clock, so what's
 * shown is what's heard (less the device's output delay).
 */

const STORAGE_KEY = "songverse.metronome";
/**
 * How far ahead clicks are scheduled (s): longer than the page is ever busy,
 * with room for a slow machine (issue #836), or beats are lost; as far as a
 * loop's passes are (LOOP_AHEAD in stem-engine.ts), and longer than a hidden
 * tab's timers wait (a second). Nothing is heard later for it: a change
 * silences what's scheduled from the next beat on, a stop all of it.
 */
const LOOKAHEAD = 1.5;
const TICK_MS = 25;
/** Time to start after a press, so the first click isn't late; longer when leading Sync play, for the others to hear it too (issue #13). */
let startDelay = 0.08;

export interface MetronomeState {
  settings: MetronomeSettings;
  playing: boolean;
  /** Its settings came from this song (a Live, Practice or song page button), else null. */
  songId: string | null;
  /** Following Sync play's leader (issue #13): their name; they set it, this device only its sound and volume. */
  following: string | null;
  /** Following, but the browser hasn't let it make a sound yet: a press will (unlockMetronomeAudio). */
  audioBlocked: boolean;
  /** The sheet music it plays the notes of (issue #1044): it was started from its page, or null. */
  sheet: MetronomeSheet | null;
  /**
   * Where the timeline is anchored, a new object at each change: beat
   * `position` at `time` on the audio clock, heard at `epoch` on the
   * device's clock (ms). The device's clock is what Sync play shares.
   */
  anchor: { time: number; position: number; epoch: number } | null;
}

let state: MetronomeState = { settings: normalizeMetronome(null), playing: false, songId: null, following: null, audioBlocked: false, sheet: null, anchor: null };
let loaded = false;
const listeners = new Set<() => void>();

function emit(next: Partial<MetronomeState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** The player's settings, from the last time (in the browser only: the server can't know them). */
function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) state = { ...state, settings: normalizeMetronome(JSON.parse(stored) as Partial<MetronomeSettings>) };
  } catch {
    // Storage blocked or unreadable: the defaults.
  }
}

/**
 * This device's own settings, as kept: not those of a timeline it plays
 * (a leader's, or the recording's beat with its count-in, issue #178).
 */
export function ownMetronomeSettings(): MetronomeSettings {
  load();
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return normalizeMetronome(JSON.parse(stored) as Partial<MetronomeSettings>);
  } catch {
    // Storage blocked or unreadable.
  }
  return state.settings;
}

/** Kept as the player's own: the pattern theirs for the time signature, not a song version's (issue #384). */
function save(settings: MetronomeSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...settings, beats: patternFor(settings, settings) }));
  } catch {
    // Storage blocked: they last for this page.
  }
}

// --- audio

let context: AudioContext | null = null;
let clock: OutputClock | null = null;
let output: GainNode | null = null;
let buffers: Map<string, AudioBuffer> | null = null;
let drums: Map<GrooveDrum, AudioBuffer> | null = null;
/** Where the timeline was anchored: position `anchorPosition` (beats) at `anchorTime` on the audio clock. */
let anchorTime = 0;
/** When beat `anchorPosition` is heard on the device's clock (ms): what the audio clock is kept against. */
let anchorEpoch = 0;
let anchorPosition = 0;
/** Scheduled up to here, in beats. */
let scheduledUntil = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let scheduled: { source: AudioBufferSourceNode; time: number }[] = [];

/** The clicks' sounds, made here rather than downloaded: a sound per level, for each kind (medium between accent and normal, issue #384). */
function makeBuffers(ctx: AudioContext): Map<string, AudioBuffer> {
  const made = new Map<string, AudioBuffer>();
  const rate = ctx.sampleRate;
  const shapes: Record<MetronomeSound, { partials: [number, number][]; length: number; decay: number; square?: boolean }> = {
    // A short, bright tick.
    click: { partials: [[1, 1]], length: 0.03, decay: 0.006 },
    // Two inharmonic partials, dying fast: a wood block.
    wood: { partials: [[1, 1], [1.58, 0.5]], length: 0.05, decay: 0.012 },
    beep: { partials: [[1, 1]], length: 0.07, decay: 0.05, square: true },
  };
  const pitch: Record<MetronomeSound, Record<MetronomeClick["level"], number>> = {
    click: { accent: 2000, medium: 1700, normal: 1400, sub: 1100 },
    wood: { accent: 1250, medium: 1060, normal: 900, sub: 760 },
    beep: { accent: 1320, medium: 1100, normal: 880, sub: 660 },
  };
  const loudness: Record<MetronomeClick["level"], number> = { accent: 1, medium: 0.85, normal: 0.7, sub: 0.4 };
  for (const [sound, shape] of Object.entries(shapes) as [MetronomeSound, (typeof shapes)[MetronomeSound]][]) {
    for (const level of ["accent", "medium", "normal", "sub"] as const) {
      const buffer = ctx.createBuffer(1, Math.ceil(shape.length * rate), rate);
      const data = buffer.getChannelData(0);
      const frequency = pitch[sound][level];
      for (let i = 0; i < data.length; i++) {
        const t = i / rate;
        let value = 0;
        for (const [ratio, gain] of shape.partials) {
          const wave = Math.sin(2 * Math.PI * frequency * ratio * t);
          value += gain * (shape.square ? Math.sign(wave) * 0.35 : wave);
        }
        // A millisecond's attack, no click at the start; then the decay, to nothing at the end.
        const envelope = Math.min(1, t / 0.001) * Math.exp(-t / shape.decay) * (1 - i / data.length);
        data[i] = value * envelope * loudness[level] * 0.6;
      }
      made.set(`${sound}:${level}`, buffer);
    }
  }
  return made;
}

/** The metronome's own audio: its context, clock, output and sounds. */
let own: { context: AudioContext; clock: OutputClock; output: GainNode; buffers: Map<string, AudioBuffer>; drums: Map<GrooveDrum, AudioBuffer> } | null = null;

/**
 * Playing with the recording (issue #448): the stems' own audio context and
 * mix, so each click is placed on the same clock as the stems, sample for
 * sample, and heard the same way (on an iPhone their <audio> element, whose
 * delay can't be known). `passes` says where the recording's 0:00 is on that
 * clock from `from` to `to` (two passes across a loop's end); `secondsAt` and
 * `beatAt` where the metronome's positions fall in the recording (its beat
 * map, see clickGrid in core).
 */
export interface MetronomeHost {
  context: AudioContext;
  output: AudioNode;
  /** The stems' pairing of that clock with the device's, so both say the same of when a sound is heard. */
  clock: OutputClock;
  speed: number;
  /** Changes when the stems start again somewhere, or on another grid: while it's the same, the clicks placed are still right. */
  placed: string;
  passes(from: number, to: number): { from: number; to: number; zero: number }[];
  secondsAt(position: number): number;
  positionAt(seconds: number): number;
}
let host: MetronomeHost | null = null;
/** The host's own output and sounds, made once per audio context. */
const hosted = new WeakMap<AudioContext, { clock: OutputClock; output: GainNode; buffers: Map<string, AudioBuffer> }>();
/** With a host: scheduled up to here on its clock (s). */
let hostScheduledUntil = 0;

function audio(): AudioContext {
  if (host) return host.context;
  if (!own) {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    own = { context: ctx, clock: new OutputClock(ctx), output: gain, buffers: makeBuffers(ctx), drums: makeDrumBuffers(ctx) };
  }
  context = own.context;
  clock = own.clock;
  output = own.output;
  buffers = own.buffers;
  drums = own.drums;
  return context;
}

/** Plays through the stems' audio from now on (or, with null, its own again), what was scheduled silenced. */
function useHost(next: MetronomeHost | null) {
  if (next === host || (next && host?.context === next.context)) {
    host = next;
    return;
  }
  cancelFrom(0);
  host = next;
  if (!next) {
    audio();
    return;
  }
  let made = hosted.get(next.context);
  if (!made) {
    const gain = next.context.createGain();
    gain.connect(next.output);
    made = { clock: next.clock, output: gain, buffers: makeBuffers(next.context) };
    hosted.set(next.context, made);
  }
  context = next.context;
  clock = next.clock;
  output = made.output;
  buffers = made.buffers;
}

/** The pass of the recording playing at `time` on the host's clock. */
function hostZero(time: number): number | null {
  return host?.passes(time, time + 1e-4)[0]?.zero ?? null;
}

/** Where the beat is on the audio clock, in beats from the start. */
function positionAt(time: number): number {
  const zero = hostZero(time);
  if (host && zero !== null) return host.positionAt((time - zero) * host.speed);
  return anchorPosition + (time - anchorTime) / secondsPerBeat(state.settings);
}
function timeOf(position: number): number {
  const zero = host ? hostZero(context?.currentTime ?? 0) : null;
  if (host && zero !== null) return zero + host.secondsAt(position) / host.speed;
  return anchorTime + (position - anchorPosition) * secondsPerBeat(state.settings);
}

/** For the end-to-end suites, which can't hear it: the last clicks scheduled, on the audio clock. */
interface MetronomeProbe {
  /**
   * `heardAt`: when it's meant to be heard, on the device's clock (ms since
   * the epoch), from the timeline's anchor there; `outputAt`: when the
   * audio output said it would be, as it was scheduled; `clockAt`: when
   * the audio clock itself plays it (its time against the device's, with
   * no output timestamp - what a wrong one can't hide, issue #102);
   * `recording`: played with the recording (issue #448), where in it (s).
   */
  clicks: (Pick<MetronomeClick, "position" | "bar" | "beat" | "sub" | "level"> & { time: number; heardAt: number; outputAt: number; clockAt: number; recording?: number })[];
  /** The groove's hits (issue #105): which drum, where in the metronome's beats, in which bar of the song. */
  drums: { time: number; position: number; drum: GrooveDrum; velocity: number; bar: number }[];
  /** The backing band's notes (issue #738): which part, where in the metronome's beats, for how long. */
  band: { time: number; position: number; length: number; part: BackingPart; midi: number; bar: number; voices?: string[] }[];
  now: () => number;
  /** When a time on the audio clock is heard, in ms since the epoch on this device's clock. */
  epoch: (time: number) => number;
}
function probe(): MetronomeProbe | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { songverseMetronome?: MetronomeProbe };
  w.songverseMetronome ??= {
    clicks: [],
    drums: [],
    band: [],
    now: () => context?.currentTime ?? 0,
    epoch: epochFromAudioTime,
  };
  return w.songverseMetronome;
}

// --- the audio clock against the device's own (Sync play, issue #13): see output-clock.ts

export { deviceNow };

/** When a time on the audio clock is heard, on the device's clock. */
export function epochFromAudioTime(time: number): number {
  return clock ? clock.epochOf(time) : Number.NaN;
}

/** The audio clock's time to schedule a sound at, for it to be heard at `epoch` (device clock, ms). */
export function audioTimeFromEpoch(epoch: number): number {
  audio();
  return clock!.timeOf(epoch);
}

function schedule() {
  const ctx = context;
  if (!ctx || !output || !buffers || !state.playing) return;
  // The sheet's last note played: the end, the click with it.
  if (state.sheet && !host && positionAt(ctx.currentTime) > countInBeats() + sheetEnd(state.sheet) + 1) return halt();
  const horizon = ctx.currentTime + LOOKAHEAD;
  if (host) return scheduleHosted(ctx, horizon);
  const until = positionAt(horizon);
  const log = probe();
  const playing = grooveHere();
  if (playing) scheduleGroove(ctx, playing, scheduledUntil, until);
  const backing = bandHere();
  if (backing) scheduleBand(ctx, backing, scheduledUntil, until);
  for (const click of clicksHere(scheduledUntil, until)) {
    // A bar with a groove: the drums keep time, the click only if asked (issue #105).
    if (playing && !grooveOptions.click && playing.bars[barIndexAt(playing, click.position - countInBeats())]) continue;
    const time = timeOf(click.position);
    if (time < ctx.currentTime) continue;
    const source = ctx.createBufferSource();
    source.buffer = buffers.get(`${state.settings.sound}:${click.level}`)!;
    source.connect(output);
    source.start(time);
    scheduled.push({ source, time });
    log?.clicks.push({ time, heardAt: anchorEpoch + (time - anchorTime) * 1000, outputAt: epochFromAudioTime(time), clockAt: deviceNow() + (time - ctx.currentTime) * 1000, position: click.position, bar: click.bar, beat: click.beat, sub: click.sub, level: click.level });
  }
  if (log && log.clicks.length > 200) log.clicks.splice(0, log.clicks.length - 200);
  scheduledUntil = Math.max(scheduledUntil, until);
  scheduled = scheduled.filter((entry) => entry.time > ctx.currentTime - 1);
}

/** With the recording: each pass of it on the stems' clock, its clicks where its beats are. */
function scheduleHosted(ctx: AudioContext, horizon: number) {
  const from = Math.max(hostScheduledUntil, ctx.currentTime);
  if (horizon <= from || !host) return;
  const log = probe();
  for (const pass of host.passes(from, horizon)) {
    const start = host.positionAt((pass.from - pass.zero) * host.speed);
    const end = host.positionAt((pass.to - pass.zero) * host.speed);
    for (const click of clicksBetween(state.settings, Math.max(0, start - 1e-6), end + 1e-6, barsHere())) {
      const time = pass.zero + host.secondsAt(click.position) / host.speed;
      // Each stretch of the clock once: from where the last left off, up to where this one ends.
      if (!(time >= pass.from - 1e-7 && time < pass.to - 1e-7) || time < ctx.currentTime) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffers!.get(`${state.settings.sound}:${click.level}`)!;
      source.connect(output!);
      source.start(time);
      scheduled.push({ source, time });
      log?.clicks.push({ time, heardAt: epochFromAudioTime(time), outputAt: epochFromAudioTime(time), clockAt: deviceNow() + (time - ctx.currentTime) * 1000, position: click.position, bar: click.bar, beat: click.beat, sub: click.sub, level: click.level, recording: (time - pass.zero) * host.speed });
    }
    // As far as the recording's passes are known: past that (a loop's next one), once they are.
    hostScheduledUntil = pass.to;
  }
  if (log && log.clicks.length > 200) log.clicks.splice(0, log.clicks.length - 200);
  scheduled = scheduled.filter((entry) => entry.time > ctx.currentTime - 1);
}

/** Silences what's scheduled from `time` on. */
function cancelFrom(time: number) {
  scheduled = scheduled.filter((entry) => {
    if (entry.time < time - 0.001) return true;
    try {
      entry.source.stop();
    } catch {
      // Not started, or over.
    }
    entry.source.disconnect();
    return false;
  });
  const log = probe();
  if (log) {
    log.clicks = log.clicks.filter((click) => click.time < time - 0.001);
    log.drums = log.drums.filter((hit) => hit.time < time - 0.001);
    log.band = log.band.filter((note) => note.time < time - 0.001);
  }
  releaseBand(time);
  hostScheduledUntil = Math.min(hostScheduledUntil, time);
}

// --- the song's bars (issue #736)

/** A song's bars, for the click to count: its page's, while it's open. */
export interface MetronomeBars {
  songId: string;
  bars: ClickBars;
}

let songBars: MetronomeBars | null = null;

/** The click counts a song's bars (a bar of its own length kept in step) while the metronome plays for it, with its stems, or follows the leader. */
export function setMetronomeBars(next: MetronomeBars | null) {
  const before = barsHere();
  songBars = next;
  // Clicks scheduled ahead counted the bars it had: from the next beat, these.
  if (state.playing && barsHere() !== before) rescheduleFromNow();
}

export function releaseMetronomeBars(mine: MetronomeBars | null) {
  if (songBars === mine) setMetronomeBars(null);
}

/** The bars the click counts now: the song's, when it plays for that song (or its stems, or the leader's); else plain bars. */
function barsHere(): ClickBars | undefined {
  if (state.sheet && !host) return state.sheet.bars;
  if (!songBars) return undefined;
  return host || state.following || state.songId === songBars.songId ? songBars.bars : undefined;
}

// --- drum grooves (issue #105)

/** A song's grooves, bar by bar: what its page gives while it's open. */
export interface MetronomeGroove {
  songId: string;
  bars: readonly ChartBar[];
  /** Each bar's groove (by index), null for a bar without one. */
  played: readonly (GrooveBar | null)[];
}

let groove: MetronomeGroove | null = null;

/** Whether grooves play, and the click with them: this device's choice. */
export interface GrooveOptions {
  /** The drums play where a song's sections have a groove. */
  play: boolean;
  /** The click too, in those bars. */
  click: boolean;
  /** How the Drums view shows it: every drum's row, or kick, snare and hi-hat on one line. */
  look: "grid" | "line";
}
const GROOVE_KEY = "songverse.grooves";
let grooveOptions: GrooveOptions = { play: true, click: false, look: "grid" };
let grooveOptionsLoaded = false;
const grooveListeners = new Set<() => void>();

function loadGrooveOptions() {
  if (grooveOptionsLoaded || typeof window === "undefined") return;
  grooveOptionsLoaded = true;
  try {
    const stored = JSON.parse(localStorage.getItem(GROOVE_KEY) ?? "null") as Partial<GrooveOptions> | null;
    if (stored) grooveOptions = { play: stored.play !== false, click: stored.click === true, look: stored.look === "line" ? "line" : "grid" };
  } catch {
    // Storage blocked: the defaults.
  }
}

/** Plays (or stops playing) a song's grooves with the metronome started for it; from the next beat on. */
export function setMetronomeGroove(next: MetronomeGroove | null) {
  groove = next;
  // Its recorded kit decoded before the first hit, where the metronome's audio is already there.
  if (next && own) loadDrumSamples(own.context);
  if (state.playing) rescheduleFromNow();
}

/** Stops playing this groove, unless another page's has taken its place. */
export function releaseMetronomeGroove(mine: MetronomeGroove | null) {
  if (mine && groove === mine) setMetronomeGroove(null);
}

export function changeGrooveOptions(change: Partial<GrooveOptions>) {
  loadGrooveOptions();
  grooveOptions = { ...grooveOptions, ...change };
  try {
    localStorage.setItem(GROOVE_KEY, JSON.stringify(grooveOptions));
  } catch {
    // Storage blocked: for this page only.
  }
  for (const listener of grooveListeners) listener();
  if (state.playing) rescheduleFromNow();
}

export function useGrooveOptions(): GrooveOptions {
  loadGrooveOptions();
  return useSyncExternalStore(
    (listener) => {
      grooveListeners.add(listener);
      return () => grooveListeners.delete(listener);
    },
    () => grooveOptions,
    () => grooveOptions,
  );
}

/** The groove playing now: the song's the metronome plays (or the leader's song, followed), when grooves play. */
function grooveHere(): MetronomeGroove | null {
  loadGrooveOptions();
  if (!groove || !grooveOptions.play || host || state.sheet) return null;
  if (state.songId !== groove.songId && !state.following) return null;
  return groove.played.some(Boolean) ? groove : null;
}

const countInBeats = () => state.settings.countIn * state.settings.numerator;

/** The bar at a position in the song (beats), or -1 outside it. */
function barIndexAt(playing: MetronomeGroove, position: number): number {
  if (position < 0) return -1;
  for (const bar of playing.bars) if (position >= bar.start - 1e-9 && position < bar.start + bar.beats - 1e-9) return bar.index;
  return -1;
}

/** The groove's hits from one position of the metronome's (included) to another (not), on the audio clock. */
function scheduleGroove(ctx: AudioContext, playing: MetronomeGroove, from: number, to: number) {
  if (!drums || !output) return;
  const shift = countInBeats();
  const log = probe();
  for (const bar of playing.bars) {
    const played = playing.played[bar.index];
    if (!played || bar.start - shift >= to || bar.start + bar.beats - shift <= from) continue;
    const step = bar.beats / played.style.steps;
    for (const hit of played.hits) {
      const position = bar.start + hit.step * step + shift;
      if (position < from - 1e-9 || position >= to - 1e-9) continue;
      const time = timeOf(position);
      if (time < ctx.currentTime) continue;
      const source = ctx.createBufferSource();
      source.buffer = drumBuffer(ctx, drums, hit.drum, hit.velocity);
      const gain = ctx.createGain();
      gain.gain.value = drumGain(hit.velocity);
      source.connect(gain).connect(output);
      source.start(time);
      scheduled.push({ source, time });
      log?.drums.push({ time, position, drum: hit.drum, velocity: hit.velocity, bar: bar.index });
    }
  }
  if (log && log.drums.length > 400) log.drums.splice(0, log.drums.length - 400);
}

/** What's scheduled from the next beat on, again: the song's bars, a groove or its options changed. */
function rescheduleFromNow() {
  const ctx = context;
  if (!ctx) return;
  const next = Math.ceil(positionAt(ctx.currentTime + 0.05));
  cancelFrom(timeOf(next));
  scheduledUntil = Math.min(scheduledUntil, next);
  schedule();
}

// --- the backing band (issue #738)

/** A song's band: the notes core's arranger gives for its bars, while its page is open in Practice. */
export interface MetronomeBand {
  songId: string;
  notes: readonly BackingNote[];
}

let band: MetronomeBand | null = null;
/** The notes sounding or waiting to, by their place in the band's notes, until they end. */
let bandVoices: { index: number; voice: BandVoice; end: number }[] = [];
/** The band's own volume, beside the click's: on the metronome's own audio only (never with the recording). */
let bandOutput: { context: AudioContext; gain: GainNode } | null = null;

/** Plays (or stops playing) a song's band with the metronome started for it; from the next beat on. */
export function setMetronomeBand(next: MetronomeBand | null) {
  if (next === band) return;
  band = next;
  // Its samples decoded before the first note, where the metronome's audio is already there.
  if (next && own) void loadBandSounds(own.context);
  releaseBand(0);
  if (state.playing) rescheduleFromNow();
}

/** Stops playing this band, unless another page's has taken its place. */
export function releaseMetronomeBand(mine: MetronomeBand | null) {
  if (mine && band === mine) setMetronomeBand(null);
}

onBandOptions((options) => {
  if (bandOutput) bandOutput.gain.gain.value = options.volume;
  releaseBand(0);
  if (state.playing) rescheduleFromNow();
});

/** The band playing now: the song's the metronome plays (or the leader's, followed), when this device plays it. */
function bandHere(): MetronomeBand | null {
  if (state.sheet && !host) return state.sheet;
  if (!band || host || !bandOptions().play || band.notes.length === 0) return null;
  if (state.songId !== band.songId && !state.following) return null;
  return band;
}

function bandGain(ctx: AudioContext): GainNode {
  if (bandOutput?.context !== ctx) {
    const gain = ctx.createGain();
    gain.gain.value = bandOptions().volume;
    gain.connect(ctx.destination);
    bandOutput = { context: ctx, gain };
  }
  void loadBandSounds(ctx);
  return bandOutput.gain;
}

/** The band's notes sounding from one position (included) to another (not): a note already under way when the band starts (mid-song, after a change) from there. */
function scheduleBand(ctx: AudioContext, playing: MetronomeBand, from: number, to: number) {
  const shift = countInBeats();
  const log = probe();
  const { sheet } = state;
  const output = sheet ? null : bandGain(ctx);
  if (sheet) void loadBandSounds(ctx);
  bandVoices = bandVoices.filter((one) => one.end > ctx.currentTime - 0.1);
  const sounding = new Set(bandVoices.map((one) => one.index));
  const { parts } = bandOptions();
  for (const stretch of loopStretches(sheet?.loop, from - shift, to - shift))
    for (let place = 0; place < playing.notes.length; place++) {
      const note = playing.notes[place]!;
      if (note.start >= stretch.to - 1e-9) break;
      // The same note the next time round is another one.
      const index = place + stretch.pass * playing.notes.length;
      const stop = Math.min(note.start + note.length, stretch.cut);
      if (stop <= stretch.from + 1e-9 || sounding.has(index) || !(sheet || parts[note.part])) continue;
      const begin = Math.max(note.start, stretch.from) + stretch.later + shift;
      const last = stop + stretch.later + shift;
      const end = timeOf(last);
      if (end <= ctx.currentTime) continue;
      const time = Math.max(timeOf(begin), ctx.currentTime);
      bandVoices.push({ index, voice: playBandNote(ctx, output ?? sheetOutput(ctx, sheet!.notes[place]!.voices), note, time, end), end });
      log?.band.push({ time, position: begin, length: last - begin, part: note.part, midi: note.midi, bar: note.bar, ...(sheet && { voices: sheet.notes[place]!.voices }) });
    }
  if (log && log.band.length > 400) log.band.splice(0, log.band.length - 400);
}

/** Lets go of the band's notes sounding from `time` on (now at the earliest); what's to come is scheduled again. */
function releaseBand(time: number) {
  const now = own?.context.currentTime ?? 0;
  bandVoices = bandVoices.filter((one) => {
    if (one.end <= Math.max(time, now)) return true;
    one.voice.release(Math.max(time, now));
    return false;
  });
}

// --- sheet music (issue #1044)

/**
 * A song's sheet music, played by the band's piano in place of the band and
 * the drums, whose bars are the chart's: its notes and its own bars, in the
 * metronome's beats.
 */
export interface MetronomeSheet extends MetronomeBand {
  notes: readonly (BackingNote & { voices: string[] })[];
  bars: ClickBars;
  /** The quarter note of the sheet that beat 0 falls on. */
  zero: number;
  /** Where it ends, in beats. */
  end: number;
  /** The bars it goes over again and again. */
  loop?: SheetLoop | null;
}

/** Where the sheet ends as it's played, its loop's times round included; never while it loops. */
function sheetEnd({ end, loop }: MetronomeSheet): number {
  return loop ? end + ((loop.times ?? Infinity) - 1) * (loop.end - loop.start) : end;
}

/** The sheet's beat at one of the metronome's after its count-in: the same one each time round a loop. */
export function sheetBeat(sheet: MetronomeSheet | null, beat: number): number {
  const loop = sheet?.loop;
  return loop ? beat - loopPass(loop, beat) * (loop.end - loop.start) : beat;
}

/** The clicks from one position to another, a sheet's loop counting its bars again each time round. */
function clicksHere(from: number, to: number): MetronomeClick[] {
  const loop = host ? null : state.sheet?.loop;
  const shift = countInBeats();
  return loopStretches(loop, from - shift, to - shift).flatMap(({ from: start, to: end, later }) => clicksBetween(state.settings, start + shift, end + shift, barsHere()).map((click) => (later ? { ...click, position: click.position + later } : click)));
}

/** Goes on past the sheet's loop, from where it is. */
export function endSheetLoop(songId: string) {
  const { sheet } = state;
  if (!sheet?.loop || sheet.songId !== songId || !context) return;
  changeMetronomeSheet({ ...sheet, loop: { ...sheet.loop, times: loopPass(sheet.loop, positionAt(context.currentTime) - countInBeats()) + 1 } });
}

/** Other notes for the sheet it's playing (another key, an instrument's octave), from the next beat on. */
export function changeMetronomeSheet(next: MetronomeSheet) {
  if (!state.sheet || state.sheet.songId !== next.songId) return;
  emit({ sheet: next });
  releaseBand(0);
  if (state.playing) rescheduleFromNow();
}

// --- what pages call

/**
 * Starts from the top (count-in first), with these settings if given; from a
 * song's button, `songId` says which. `from` starts that many beats into the
 * timeline instead (the chord grid's bars, issue #238): a bar's start in the
 * song, so the count-in's beats are the ones before it. With `sheet`, the
 * notes of its sheet music are played too, until it's stopped or started again.
 */
export function startMetronome(settings?: MetronomeSettings, songId: string | null = null, from = 0, sheet: MetronomeSheet | null = null) {
  // Nothing over a take being recorded (issue #501).
  if (refusedWhileRecording()) return;
  load();
  // Following Sync play's leader: theirs to start.
  if (state.following) return unlockMetronomeAudio();
  adopted = null;
  placing = null;
  useHost(null);
  const ctx = audio();
  // Within the press: browsers only let sound start from one.
  void ctx.resume();
  if (state.playing) cancelFrom(0);
  const next = settings ? normalizeMetronome(settings) : state.settings;
  if (settings) save(next);
  output!.gain.value = next.volume;
  anchorTime = ctx.currentTime + startDelay;
  anchorEpoch = epochFromAudioTime(anchorTime);
  anchorPosition = Math.max(0, from);
  scheduledUntil = anchorPosition;
  emit({ settings: next, playing: true, songId, sheet, anchor: { time: anchorTime, position: anchorPosition, epoch: anchorEpoch } });
  timer ??= setInterval(schedule, TICK_MS);
  schedule();
}

export function stopMetronome() {
  if (state.following) return;
  halt();
}

function halt() {
  adopted = null;
  placing = null;
  if (timer) clearInterval(timer);
  timer = null;
  cancelFrom(0);
  useHost(null);
  if (state.playing) emit({ playing: false, anchor: null, sheet: null });
}

/** New settings, kept; while it plays, from the next beat (or, for a new bar length, a new bar there). `songId`: the song it was started for, when they're that song's; else it's no song's any more. */
export function updateMetronome(change: Partial<MetronomeSettings>, songId: string | null = null) {
  load();
  const previous = state.settings;
  // Playing a timeline it was given (the recording's beat, a leader's it took over): only the change is this device's own.
  const given = adopted !== null;
  // The leader's own change: what was picked up from the session is theirs now.
  if (!state.following) adopted = placing = null;
  // Following Sync play's leader: only this device's sound and volume are its own.
  if (state.following) change = { ...(change.sound !== undefined && { sound: change.sound }), ...(change.volume !== undefined && { volume: change.volume }) };
  // A new pattern is kept for its time signature; a new time signature brings the player's pattern for it (issue #384).
  const next = changeMetronome(previous, change);
  // Kept as this device's own, the leader's or the recording's settings aside.
  if (state.following || given) save(changeMetronome(ownMetronomeSettings(), change));
  else save(next);
  if (!state.playing || !context) return emit({ settings: next, songId: null });
  // Another time signature: the sheet's beats aren't its beats any more.
  if (state.sheet && next.denominator !== previous.denominator) emit({ sheet: null });
  output!.gain.value = next.volume;
  const timing = (["tempo", "tempoUnit", "numerator", "denominator", "beats", "subdivision", "countIn", "countInOnly", "sound"] as const).some(
    (key) => JSON.stringify(previous[key]) !== JSON.stringify(next[key]),
  );
  if (!timing) return emit({ settings: next });
  if (host) {
    // With the recording: its beat stays, the rest (pattern, subdivisions, sound) from the next beat.
    const kept = { ...next, tempo: previous.tempo, tempoUnit: previous.tempoUnit, numerator: previous.numerator, denominator: previous.denominator, countIn: previous.countIn, countInOnly: previous.countInOnly };
    const at = timeOf(Math.floor(positionAt(context.currentTime)) + 1);
    cancelFrom(at);
    emit({ settings: kept });
    return schedule();
  }
  // Changed again before the beat the last change waits for (a slider dragged): still that beat, or it's heard twice (issue #817).
  const waiting = anchorTime > context.currentTime;
  const nextBeat = waiting ? anchorPosition : Math.floor(positionAt(context.currentTime)) + 1;
  const at = waiting ? anchorTime : timeOf(nextBeat);
  cancelFrom(at);
  const oldCount = previous.countIn * previous.numerator;
  const newCount = next.countIn * next.numerator;
  // On the device's clock, from the anchor it had: the relation read then still holds.
  anchorEpoch += (at - anchorTime) * 1000;
  anchorTime = at;
  if (nextBeat < oldCount) {
    // In the count-in: it carries on, or starts again for another one.
    anchorPosition = next.countIn === previous.countIn && next.numerator === previous.numerator ? nextBeat : 0;
  } else if (next.numerator === previous.numerator) {
    anchorPosition = nextBeat - oldCount + newCount;
  } else {
    // Another bar length: a new bar, on the next beat.
    anchorPosition = newCount + (Math.floor((nextBeat - oldCount) / previous.numerator) + 1) * next.numerator;
  }
  scheduledUntil = anchorPosition;
  emit({ settings: next, songId, anchor: { time: anchorTime, position: anchorPosition, epoch: anchorEpoch } });
  schedule();
}

/** A timeline is placed on the audio clock again only when it's drifted further than this from where the device's clock says (s). */
const REPLACE_BEYOND = 0.003;

/**
 * Keeps this device's own metronome (Sync play's leader's, issue #13) where
 * its device-clock anchor says, as the audio and device clocks drift apart:
 * the others follow that anchor, so this device does too.
 */
export function realignMetronome() {
  const ctx = context;
  // With the recording, on its own clock: nothing to drift from.
  if (!ctx || !state.playing || state.following || host) return;
  const placed = audioTimeFromEpoch(anchorEpoch);
  if (Math.abs(placed - anchorTime) < REPLACE_BEYOND) return;
  const now = ctx.currentTime;
  cancelFrom(now);
  noteCorrection(placed - anchorTime);
  anchorTime = placed;
  scheduledUntil = Math.max(0, positionAt(now));
  emit({ anchor: { time: anchorTime, position: anchorPosition, epoch: anchorEpoch } });
  schedule();
}

/** The last re-placings (ms, and when), for Sync details (issue #101). */
const corrections: { ms: number; at: number }[] = [];
function noteCorrection(seconds: number) {
  corrections.push({ ms: Math.round(seconds * 10000) / 10, at: Date.now() });
  if (corrections.length > 10) corrections.shift();
}

/** What the metronome's clock knows of itself, for Sync details (issue #101). */
export function metronomeClockReport() {
  return { clock: clock?.report() ?? null, corrections: [...corrections], anchor: state.anchor, playing: state.playing, following: state.following };
}

/** How long a start waits: longer while leading Sync play, so the followers hear the first beat too. */
export function setMetronomeStartDelay(seconds: number) {
  startDelay = seconds;
}

/** The leader's timeline (issue #13): the settings they share, and beat `anchorPosition` heard at `anchorEpoch` on this device's clock. */
export interface FollowedTimeline {
  settings: Omit<MetronomeSettings, "sound" | "volume">;
  playing: boolean;
  anchorEpoch: number;
  anchorPosition: number;
}

let followed: { timeline: FollowedTimeline | null; leader: string } | null = null;
/** The session's timeline a new leader picked up, to place again once the browser lets it make sound. */
let adopted: FollowedTimeline | null = null;

/**
 * Plays the leader's timeline from where it is now (clicks already due are
 * dropped, what's ahead rescheduled), with this device's own sound and
 * volume; called again whenever it or the clocks' offset changes. Null: the
 * leader's metronome is stopped.
 */
export function followMetronome(timeline: FollowedTimeline | null, leader: string, attempt = 0) {
  load();
  followed = { timeline, leader };
  const own = state.settings;
  const settings = timeline ? normalizeMetronome({ ...timeline.settings, sound: own.sound, volume: own.volume }) : own;
  if (!timeline?.playing) {
    halt();
    return emit({ settings, following: leader, songId: null });
  }
  useHost(null);
  const ctx = audio();
  output!.gain.value = settings.volume;
  const placed = audioTimeFromEpoch(timeline.anchorEpoch);
  // The same timeline, already placed within a few milliseconds: left as it is (the output's timestamp wavers a little).
  if (
    state.playing &&
    state.following === leader &&
    anchorEpoch === timeline.anchorEpoch &&
    anchorPosition === timeline.anchorPosition &&
    JSON.stringify(state.settings) === JSON.stringify(settings) &&
    Math.abs(placed - anchorTime) < REPLACE_BEYOND
  ) {
    return;
  }
  const now = ctx.currentTime;
  cancelFrom(now);
  // The same timeline placed again: how far it had drifted.
  if (state.playing && anchorEpoch === timeline.anchorEpoch && anchorPosition === timeline.anchorPosition) noteCorrection(placed - anchorTime);
  state = { ...state, settings };
  anchorTime = placed;
  anchorEpoch = timeline.anchorEpoch;
  anchorPosition = timeline.anchorPosition;
  scheduledUntil = Math.max(0, positionAt(now));
  emit({ playing: true, following: leader, songId: null, sheet: null, audioBlocked: ctx.state !== "running", anchor: { time: anchorTime, position: anchorPosition, epoch: anchorEpoch } });
  timer ??= setInterval(schedule, TICK_MS);
  schedule();
  // Just started (a new audio clock only runs a moment later), it doesn't say yet when its output is heard: placed again once it does.
  placing = timeline;
  if (!clock!.known && attempt < 40) {
    setTimeout(() => {
      // Still this timeline (followed, or picked up as this device's own), and still playing it.
      if (placing !== timeline || !state.playing) return;
      const own = !state.following;
      followMetronome(timeline, own ? "" : state.following!, attempt + 1);
      if (own) emit({ following: null });
    }, 250);
  }
}

/** The timeline last placed from the device's clock, until the clock can say when its output is heard. */
let placing: FollowedTimeline | null = null;

/** Stops following: the metronome stops, and is this device's own again. */
export function unfollowMetronome() {
  if (!state.following) return;
  followed = null;
  halt();
  let own = state.settings;
  try {
    own = normalizeMetronome(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as Partial<MetronomeSettings>);
  } catch {
    // Storage blocked: as it was.
  }
  emit({ following: null, audioBlocked: false, settings: own });
}

/** The metronome as it is now, outside React. */
export function getMetronomeState(): MetronomeState {
  load();
  return state;
}

/**
 * Taking over Sync play's lead (issue #13): what was followed carries on
 * as this device's own, without a gap; or, stopped here, the session's
 * timeline is picked up where it is.
 */
export function takeOverMetronome(timeline: FollowedTimeline | null) {
  adopted = null;
  if (!state.following && !state.playing && timeline?.playing) {
    followMetronome(timeline, "");
    adopted = timeline;
  }
  followed = null;
  if (state.following !== null) emit({ following: null });
}

/**
 * This device's own metronome with the recording (issue #448): `timeline`
 * as a leader's (its settings, and the first beat's position), its
 * clicks placed on the stems' clock where the recording's beats are. The
 * anchor kept for Sync play is bar 1's, on the device's clock.
 */
export function playMetronomeWithRecording(timeline: FollowedTimeline, through: MetronomeHost) {
  load();
  if (state.following) return;
  const settings = normalizeMetronome({ ...timeline.settings, sound: state.settings.sound, volume: state.settings.volume });
  // The same clicks in the same places (a loop gone round): left as they are, or the one sounding is cut (issue #817).
  const kept = state.playing && host?.context === through.context && host.placed === through.placed && JSON.stringify(settings) === JSON.stringify(state.settings);
  useHost(through);
  if (!kept) cancelFrom(0);
  const ctx = through.context;
  state = { ...state, settings };
  output!.gain.value = settings.volume;
  anchorPosition = timeline.anchorPosition;
  anchorTime = timeOf(anchorPosition);
  anchorEpoch = epochFromAudioTime(anchorTime);
  scheduledUntil = Math.max(0, positionAt(ctx.currentTime));
  if (!kept) hostScheduledUntil = ctx.currentTime;
  adopted = timeline;
  placing = null;
  followed = null;
  emit({ playing: true, following: null, songId: null, sheet: null, audioBlocked: false, anchor: { time: anchorTime, position: anchorPosition, epoch: anchorEpoch } });
  timer ??= setInterval(schedule, TICK_MS);
  schedule();
}

/** From a press: lets the browser make sound, then catches up with the leader. */
export function unlockMetronomeAudio() {
  const ctx = audio();
  void ctx.resume().then(() => {
    if (followed) followMetronome(followed.timeline, followed.leader);
    else if (adopted && state.playing) {
      // Placed while the audio clock was stopped: again, now it runs.
      followMetronome(adopted, "");
      emit({ following: null });
    }
    if (state.audioBlocked) emit({ audioBlocked: false });
  });
}

/** The latest settings and whether it plays. */
export function useMetronome(): MetronomeState {
  return useSyncExternalStore(
    (listener) => {
      load();
      listeners.add(listener);
      // Loaded after the first render: show the stored settings.
      listener();
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

export interface MetronomeBeat {
  /** Negative during the count-in. */
  bar: number;
  beat: number;
  /** Counts beats, to restart a flash on each. */
  count: number;
  countIn: boolean;
}

/** Where the beat is now, as heard (the output's delay allowed for), updated on each beat; null when it's stopped. */
export function useMetronomeBeat(): MetronomeBeat | null {
  const { playing, settings } = useMetronome();
  const [current, setCurrent] = useState<MetronomeBeat | null>(null);
  useEffect(() => {
    if (!playing || !context) {
      setCurrent(null);
      return;
    }
    const ctx = context;
    let last = -1;
    let frame = requestAnimationFrame(function step() {
      const heard = ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
      const position = positionAt(heard);
      if (position >= 0) {
        const whole = Math.floor(position);
        if (whole !== last) {
          last = whole;
          const { bar, beat } = beatAt(settings, countInBeats() + sheetBeat(host ? null : state.sheet, whole - countInBeats()), barsHere());
          setCurrent({ bar, beat, count: whole, countIn: bar < 0 });
        }
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, settings]);
  return current;
}

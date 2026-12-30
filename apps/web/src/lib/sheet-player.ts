import { fitVoices, metronomeForSong, sheetClock, sheetLoop, sheetNotes, type BeatLevel, type SheetInstrumentKey, type SheetMusic, type SheetVoice, type TempoUnit } from "@oneverse/core";
import { useEffect, useMemo } from "react";
import { changeMetronomeSheet, endSheetLoop, getMetronomeState, startMetronome, stopMetronome, useMetronome, type MetronomeSheet } from "#/lib/metronome-engine";
import { setSheetVolumes } from "#/lib/sheet-sound";
import { pauseStems, useStems } from "#/lib/stem-engine";

/** How the song is played here: what the metronome is started with. */
export interface SheetTempo {
  tempo?: number | null;
  tempoUnit?: TempoUnit | null;
  timeSignature?: { numerator: number; denominator: number } | null;
  metronomeBeats?: BeatLevel[] | null;
}

/** Bars from one to another, by their places in the order played. */
export interface SheetRange {
  first: number;
  last: number;
}

const ALL_FULL: Record<string, number> = {};
const VELOCITY = 80;

/**
 * Playing a sheet's notes (issue #1044): the metronome engine keeps their
 * time, at the song's tempo here, else the file's, in the file's time
 * signature. They sound in the key the song is played in, a voice moved by an
 * octave for an instrument in that octave. Every voice plays, shown or not:
 * their volumes say which are heard.
 */
export function useSheetPlayer({ songId, music, tempo, steps, instrument, shown, volumes = ALL_FULL }: { songId: string; music: SheetMusic; tempo: SheetTempo; steps: number; instrument?: SheetInstrumentKey | null; shown: SheetVoice[]; volumes?: Record<string, number> }) {
  const metronome = useMetronome();
  const stems = useStems();
  const { score } = music;
  const written = useMemo(() => sheetNotes(music), [music]);
  const octaves = JSON.stringify(Object.fromEntries(fitVoices(shown, { steps, instrument }).map((fit) => [fit.voice, fit.octaves ?? 0])));

  /** The notes in the metronome's beats, beat 0 on the sheet's quarter note `zero`. */
  const notesFrom = (zero: number, perQuarter: number): MetronomeSheet["notes"] => {
    const moved = JSON.parse(octaves) as Record<string, number>;
    let bar = 0;
    return written.flatMap(({ voices, midi, start, length }) => {
      while (score.order[bar + 1] && score.order[bar + 1]!.start <= start + 1e-6) bar++;
      const at = { part: "keys" as const, start: (start - zero) * perQuarter, length: length * perQuarter, velocity: VELOCITY, bar: score.order[bar]!.bar };
      // Two voices on a note part when only one is moved.
      return [...new Set(voices.map((voice) => moved[voice] ?? 0))].map((octave) => ({ ...at, midi: midi + steps + 12 * octave, voices: voices.filter((voice) => (moved[voice] ?? 0) === octave) }));
    });
  };

  const sheet = metronome.playing && metronome.songId === songId ? metronome.sheet : null;
  const playing = !!sheet;

  const playFrom = (place: number | null, loop: SheetRange | null = null) => {
    if (metronome.following) return;
    if (stems.playing) pauseStems();
    const { numerator, denominator } = score.time;
    const same = tempo.timeSignature?.numerator === numerator && tempo.timeSignature.denominator === denominator;
    const own = tempo.tempo ?? null;
    const settings = metronomeForSong(metronome.settings, { tempo: own ?? score.tempo, tempoUnit: own ? tempo.tempoUnit : score.tempo ? "1/4" : null, timeSignature: score.time, beats: same ? tempo.metronomeBeats : null });
    const clock = sheetClock(score, { denominator, withPickup: settings.countIn === 0 });
    const { zero, bars, perQuarter } = clock;
    const last = score.order.at(-1)!;
    const end = (last.start + score.bars[last.bar]!.beats - zero) * perQuarter;
    const from = place === null ? 0 : settings.countIn * numerator + (score.order[place]!.start - zero) * perQuarter;
    startMetronome(settings, songId, from, { songId, zero, bars, end, notes: notesFrom(zero, perQuarter), loop: loop && sheetLoop(score, clock, loop.first, loop.last) });
  };

  // Another key or instrument while it plays.
  useEffect(() => {
    if (sheet) changeMetronomeSheet({ ...sheet, notes: notesFrom(sheet.zero, metronome.settings.denominator / 4) });
  }, [written, steps, octaves]);
  useEffect(() => setSheetVolumes(volumes), [volumes]);
  // The page left (another view, another song): its notes with it.
  useEffect(() => () => void (playing && getMetronomeState().sheet?.songId === songId && stopMetronome()), [playing]);

  return {
    playing,
    /** Following Sync play's leader: theirs to start. */
    disabled: !!metronome.following,
    stop: stopMetronome,
    /** From a bar, by its place in the order played, or from the top; over and over these bars, when it's to loop. */
    playFrom,
    /** Goes on past the loop. */
    endLoop: () => endSheetLoop(songId),
  };
}

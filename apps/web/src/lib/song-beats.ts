import { clampTempo, type RenderedChart } from "@oneverse/core";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { useCallback } from "react";

/**
 * The speed and time signature a player gave a song that has no tempo (issue
 * #967): what its metronome, its bars and autoscroll go by here. Kept on the
 * device, by song, until it's saved to the song; a song with a tempo of its
 * own goes by that.
 */
export interface SongBeat {
  tempo: number;
  numerator: number;
  denominator: number;
}

const isBeat = (value: unknown): value is SongBeat => {
  const beat = value as Partial<SongBeat> | null;
  return !!beat && [beat.tempo, beat.numerator, beat.denominator].every((n) => typeof n === "number" && n > 0);
};

const beats = createDeviceStore<Record<string, SongBeat>>("songverse.songBeats", {
  fallback: {},
  parse: (raw) => {
    const kept: unknown = raw ? JSON.parse(raw) : {};
    return Object.fromEntries(Object.entries(kept && typeof kept === "object" ? kept : {}).filter((entry): entry is [string, SongBeat] => isBeat(entry[1])));
  },
  format: (value) => (Object.keys(value).length > 0 ? JSON.stringify(value) : null),
});

/** The beat given to each song here, by its id; the same function until one changes. */
export function useSongBeats(): (songVersionId: string | undefined) => SongBeat | null {
  const all = beats.use();
  return useCallback((songVersionId) => (songVersionId ? (all[songVersionId] ?? null) : null), [all]);
}

/** A song's beat on this device; null forgets it. */
export function setSongBeat(songVersionId: string, beat: SongBeat | null) {
  const next = { ...beats.get() };
  if (beat === null) delete next[songVersionId];
  else next[songVersionId] = { ...beat, tempo: clampTempo(beat.tempo) };
  beats.set(next);
}

/** A chart without a tempo at the beat given here; any other, as it is. */
export function withSongBeat<T extends RenderedChart | null>(chart: T, beat: SongBeat | null): T {
  if (!chart || chart.tempo || !beat) return chart;
  const timeSignature = { numerator: beat.numerator, denominator: beat.denominator };
  return { ...chart, tempo: beat.tempo, timeSignature, passes: chart.passes.map((pass) => ({ ...pass, tempo: pass.tempo ?? beat.tempo, timeSignature })) };
}

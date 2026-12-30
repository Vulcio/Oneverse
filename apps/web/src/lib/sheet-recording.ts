import { sheetFollower, sheetSections, sheetStretches, type Attachment, type RenderedChart, type SheetFollower, type SheetMusic } from "@oneverse/core";
import { useMemo } from "react";
import { deviceNow } from "#/lib/output-clock";
import type { SheetRange } from "#/lib/sheet-player";
import { playLoadedStems, setStemLoop, useStems } from "#/lib/stem-engine";

export type SheetChart = Pick<RenderedChart, "passes">;

/** This song's recording (its stems, or the leader's), as the sheet follows it. */
export interface SheetRecording {
  playing: boolean;
  /** Null when its sections aren't placed, or their words aren't on the sheet. */
  follower: SheetFollower | null;
  /** Where it is on the sheet now, in quarter notes; null when it isn't there. A new one when what it follows changes. */
  positionNow: () => number | null;
  /** Plays from a bar, by its place in the order played; stays where it is when the recording hasn't got it. */
  goTo: (place: number) => void;
  /** Goes over these bars again and again; false when it hasn't got them. */
  loopOver: (range: SheetRange) => boolean;
  /** Goes on past the loop. */
  endLoop: () => void;
  /** It's going over some bars (or a section, from its player). */
  looping: boolean;
}

const nowhere = () => null;

/**
 * A recording followed on the sheet (issue #1046). The chart's sections are
 * found on the sheet by their words, and in the recording by its cue points,
 * so each section starts again on time and a form that isn't the sheet's (an
 * extra chorus, a longer intro) doesn't put the rest off. In between, the
 * recording's own beats count the bars.
 */
export function useSheetRecording({ songId, music, chart, recordings }: { songId: string; music: SheetMusic; chart: SheetChart | null; recordings: Attachment[] }): SheetRecording {
  const { songVersionId, playing, anchor, beat, speed, tracks, loop } = useStems();
  const here = songVersionId === songId;
  const cues = here ? recordings.find((file) => file.cuePoints?.length && tracks.some((track) => track.id === file.id))?.cuePoints : null;
  const sections = useMemo(() => (chart ? sheetSections(music, chart.passes) : {}), [music, chart]);
  const follower = useMemo(() => {
    const stretches = cues && beat ? sheetStretches(music.score, sections, cues) : [];
    return beat && stretches.length ? sheetFollower(music.score, stretches, beat) : null;
  }, [music, sections, cues, here && beat]);
  const positionNow = useMemo(() => (here && playing && anchor && follower ? () => follower.positionAt(anchor.position + ((deviceNow() - anchor.epoch) / 1000) * speed) : nowhere), [here, playing, anchor, follower, speed]);
  return {
    playing: here && playing,
    follower,
    positionNow,
    goTo: (place) => {
      const seconds = follower?.secondsAt(place) ?? null;
      if (seconds !== null) playLoadedStems(songId, seconds);
    },
    loopOver: ({ first, last }) => {
      const span = follower?.spanOf(first, last);
      if (!span) return false;
      setStemLoop(span);
      return playLoadedStems(songId, span.start);
    },
    endLoop: () => setStemLoop(null),
    looping: here && !!loop,
  };
}

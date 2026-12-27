import { barSeconds, chartBars, chartSeconds, type RenderedChart, type SongDocumentV2 } from "@oneverse/core";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { FloatingAutoscroll } from "#/components/autoscroll-control";
import { SongTimeButton } from "#/components/song-time";
import { usePdfPageTurns } from "#/lib/pdf-full-screen";
import { useAutoscroll } from "#/lib/autoscroll";
import { useBarsClock } from "#/lib/bars-clock";
import { dockHeight } from "#/lib/follow-view";
import { useSongTimes } from "#/lib/song-times";

/**
 * Practice's autoscroll (issue #414), on a library song and on a set's: the
 * song's bars in its time - the player's, else its own, else its tempo's - or
 * with the music while it plays. Keyed by the song: another starts still.
 */
export function PracticeAutoscroll({
  songVersionId,
  chart,
  document: song,
  area,
  songTempo,
  metronomeId = songVersionId,
}: {
  songVersionId: string;
  /** As it's played here: its key, tempo and beat. */
  chart: RenderedChart;
  document: SongDocumentV2;
  /** Where the chart, the grid or the words are. */
  area: RefObject<HTMLElement | null>;
  /** The song's own tempo, when it's played at another here: its time goes with it. */
  songTempo?: number | null;
  /** What the metronome is started as, in a set the item. */
  metronomeId?: string;
}) {
  const time = useSongTimes()(songVersionId, song.defaults.durationSeconds);
  const bars = useMemo(() => chartBars(chart, song), [chart, song]);
  const duration = time.seconds && songTempo && chart.tempo ? (time.seconds * songTempo) / chart.tempo : time.seconds;
  const seconds = useMemo(() => barSeconds(chart, bars, duration), [chart, bars, duration]);
  // At the song's own tempo, as its time is.
  const guessed = useMemo(() => chartSeconds(chart, null, song) * (songTempo && chart.tempo ? chart.tempo / songTempo : 1), [chart, song, songTempo]);
  const files = useBarsClock(songVersionId, bars);
  const click = useBarsClock(metronomeId, bars);
  const position = files.position ?? click.position;
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(false), [songVersionId]);
  const pageTurns = usePdfPageTurns();
  useAutoscroll({
    scroller: () => document.scrollingElement as HTMLElement | null,
    songs: () => [{ element: area.current, bars, seconds }],
    playing: playing && !pageTurns,
    music: position ? { song: 0, position } : null,
    // A third of the way down what the header (h-14) and the docked player leave.
    readingLine: () => 56 + (window.innerHeight - 56 - dockHeight()) / 3,
    // Above the docked player and this control (FloatingAutoscroll: 1rem up, h-11), so the last line isn't under it.
    endLine: () => window.innerHeight - dockHeight() - 16 - 44 - 8,
    onEnd: () => setPlaying(false),
  });
  return (
    <FloatingAutoscroll
      playing={playing}
      onToggle={() => setPlaying(!playing)}
      onHide={() => setPlaying(false)}
      disabled={bars.length === 0}
      following={!!position}
      time={(className) => <SongTimeButton songVersionId={songVersionId} time={time} guessed={guessed} className={className} testId="practice-autoscroll-time" />}
    />
  );
}

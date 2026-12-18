import { arrangeBacking, chartBars, grooveBar, type GrooveBar, type RenderedChart, type SongDocumentV2 } from "@oneverse/core";
import { useEffect, useMemo } from "react";
import { useBandOpen, useBandOptions } from "#/lib/backing-band";
import { releaseMetronomeBand, releaseMetronomeBars, releaseMetronomeGroove, setMetronomeBand, setMetronomeBars, setMetronomeGroove, type MetronomeBand, type MetronomeBars, type MetronomeGroove } from "#/lib/metronome-engine";
import { useMode } from "#/lib/mode";

/** Each bar's groove (issue #105): its section's, in its pass's time signature; null where none plays. */
export function songGrooves(chart: RenderedChart, document: Pick<SongDocumentV2, "sections"> | null | undefined, bars = chartBars(chart, document)): (GrooveBar | null)[] {
  const sections = new Map((document?.sections ?? []).map((section) => [section.id, section]));
  return bars.map((bar) => grooveBar(sections.get(bar.sectionId)?.groove, bar, chart.passes[bar.passIndex]?.timeSignature ?? chart.timeSignature));
}

/**
 * A song's grooves, played with the metronome started for it while its page
 * is open (issue #105): the drums keep time where its sections have one. The
 * click counts its bars too (issue #736), a bar of its own length included.
 * In Practice, the backing band plays its chords too (issue #738), when it's
 * open to this player (Admin > Features, `backingBand`) and turned on here.
 */
export function useSongGroove(songId: string, chart: RenderedChart | null | undefined, document: Pick<SongDocumentV2, "sections"> | null | undefined): void {
  const bars = useMemo(() => (chart ? chartBars(chart, document) : null), [chart, document]);
  const played = useMemo(() => (chart && bars ? songGrooves(chart, document, bars) : null), [chart, document, bars]);
  const groove = useMemo<MetronomeGroove | null>(() => (bars && played?.some(Boolean) ? { songId, bars, played } : null), [songId, bars, played]);
  const practising = useMode().mode === "practice";
  const bandOpen = useBandOpen();
  const bandOn = useBandOptions().play && practising && bandOpen;
  const band = useMemo<MetronomeBand | null>(() => (bandOn && bars && played ? { songId, notes: arrangeBacking(bars, played) } : null), [bandOn, songId, bars, played]);
  const counted = useMemo<MetronomeBars | null>(() => (bars?.length ? { songId, bars } : null), [songId, bars]);
  useEffect(() => {
    if (!counted) return;
    setMetronomeBars(counted);
    return () => releaseMetronomeBars(counted);
  }, [counted]);
  useEffect(() => {
    if (!groove) return;
    setMetronomeGroove(groove);
    return () => releaseMetronomeGroove(groove);
  }, [groove]);
  useEffect(() => {
    if (!band) return;
    setMetronomeBand(band);
    return () => releaseMetronomeBand(band);
  }, [band]);
}

/** `useSongGroove` as a part of a page, beside its beat display. */
export function SongGroove({ songId, chart, document }: { songId: string; chart: RenderedChart | null | undefined; document: Pick<SongDocumentV2, "sections"> | null | undefined }): null {
  useSongGroove(songId, chart, document);
  return null;
}

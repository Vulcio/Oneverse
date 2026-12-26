import { Scaled } from "@oneverse/ui/components/scaled";
import { chartBars, chartNotation, renderChart, structureOf, type ChartPreferences, type RenderedChart, type ChordNotationValue, type CapoDisplayModeValue, type SetlistSongView } from "@oneverse/core";
import { EyeOff, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSungLine } from "#/lib/sung-line";
import { useTranslation } from "react-i18next";
import { DisplayPanel } from "#/components/display-panel";
import { changeDisplaySettings, chartDisplayProps, displayModeOf, displaySeed, useDiagramPlayer, stepChartSizes, useDisplaySettings } from "#/lib/display-settings";
import { PinchZoomLabel, usePinchZoom } from "#/lib/pinch-zoom";
import { useSongBeats, withSongBeat } from "#/lib/song-beats";
import { useMode } from "#/lib/mode";
import { ChartWithDiagrams } from "#/components/chord-diagrams";
import { ChordGrid } from "#/components/chord-grid";
import { WordsView } from "#/components/words-view";
import { StructureBar, usePagePass } from "#/components/structure-bar";
import { useBarsClock } from "#/lib/bars-clock";
import { apiClient } from "#/lib/api-client";
import { useChartNotes } from "#/components/notes";
import { useSongNotes } from "#/lib/notes";
import { cn } from "@oneverse/ui/lib/utils";
import { FieldError } from "@oneverse/ui/components/field";
import { DrumsView } from "#/components/drums-view";
import { SongBeatDisplay } from "#/components/metronome-display";
import { SongGroove } from "#/lib/song-groove";

const EMPTY: ChartPreferences = { $schema: "chart-preferences/v1", hiddenChordIds: [], simplifyChords: false, hideBassNotes: false };

/** The chart of a set's song as the set plays it, through this player's view (their saved one by default). */
export function renderPlayerChart(
  view: SetlistSongView,
  preferences: ChartPreferences = view.view.preferences ?? EMPTY,
  notation: ChordNotationValue = view.view.chordNotation,
  capoDisplay: CapoDisplayModeValue = view.view.capoDisplayMode,
  /** The player's own transpose for now, on top of the set's: Live's (issue #68), Practice's (#965). */
  extraSteps = 0,
): RenderedChart {
  const song = view.song!;
  const chart = renderChart(song.document, view.arrangement?.document ?? null, {
    transposeSteps: view.item.transposeSteps + extraSteps,
    preferences,
    notation: chartNotation(notation),
    capoDisplay: capoDisplay === "FINGERED" ? "shapes" : "sounding",
    suggestedCapo: song.suggestedCapo,
  });
  // The set's own tempo (issue #382), on top of the song's or its arrangement's.
  return view.item.tempoOverride ? { ...chart, tempo: view.item.tempoOverride } : chart;
}

/**
 * A song of a set as this player reads it (docs/arrangement-document-v2.md,
 * "Personal chart preferences"): the arrangement the set plays, the set's
 * key on top, and the player's own view - chords they've hidden, simpler
 * chords, no bass notes, capo shapes, solfège. Changes save as they're
 * made, for this player only. `grid`: as its chord grid (issue #238);
 * `words`: its words laid out for singers (issue #416); `drums`: what a
 * drummer needs (issue #107).
 */
export function PlayerChart({ view, extraSteps = 0, openNoteId, grid = false, words = false, drums = false }: { view: SetlistSongView; /** Semitones on top of the set's key, for now (issue #965). */ extraSteps?: number; /** A note's thread to open (a notification's link). */ openNoteId?: string; grid?: boolean; words?: boolean; drums?: boolean }) {
  const { t } = useTranslation();
  const song = view.song!;
  const [preferences, setPreferences] = useState<ChartPreferences>(view.view.preferences ?? EMPTY);
  // How the chart reads in this mode (issue #209), as the Display panel changes it.
  const displayMode = displayModeOf(useMode().mode);
  const display = useDisplaySettings(displayMode, displaySeed(view.view));
  const player = useDiagramPlayer(view.view);
  const notation = display.chordNotation;
  const capoDisplay = display.capoDisplayMode;
  const [hiding, setHiding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Another song of the set reuses this component.
  useEffect(() => {
    setPreferences(view.view.preferences ?? EMPTY);
    setHiding(false);
    setError(null);
  }, [view.item.id, view.item.arrangementId]);

  const beat = useSongBeats()(song.id);
  const chart = useMemo(() => withSongBeat(renderPlayerChart(view, preferences, notation, capoDisplay, extraSteps), beat), [view, preferences, notation, capoDisplay, extraSteps, beat]);

  function savePreferences(next: ChartPreferences) {
    setPreferences(next);
    setError(null);
    // Its own fields only: the view (issue #155) is the view switch's, saved beside them.
    const mine = { hiddenChordIds: next.hiddenChordIds, simplifyChords: next.simplifyChords, hideBassNotes: next.hideBassNotes };
    apiClient.setSetlistChartPreferences(view.set.id, view.item.id, mine).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }

  // Notes seen in this set (issue #256): new ones saved in it by default.
  const notesContext = { songVersionId: song.id, setlistId: view.set.id };
  const notes = useChartNotes({ state: useSongNotes(notesContext), chart, document: song.document, show: display.notes, marks: display.noteMarks, style: display.noteStyle, context: notesContext, openNoteId });

  // The line sung as the music plays (issue #365).
  const chartArea = useRef<HTMLDivElement>(null);
  useSungLine(chartArea, song.id, chart, song.document);
  // Pinch to zoom (issue #508), as on the song's own page and in Live.
  const zoom = usePinchZoom({
    enabled: !drums,
    onStep: (step) => {
      const next = stepChartSizes(display, words, step);
      if (next) changeDisplaySettings(displayMode, next.change);
      return next?.size ?? null;
    },
  });
  const zoomRef = zoom.ref;
  const chartRef = useCallback(
    (element: HTMLDivElement | null) => {
      chartArea.current = element;
      zoomRef(element);
    },
    [zoomRef],
  );
  // The sections bar over the chart, the grid and the words (issue #416).
  const steps = useMemo(() => structureOf(chart), [chart]);
  const [currentPass, pickPass] = usePagePass(chartArea, steps, 56 + 48);
  const bars = useMemo(() => chartBars(chart, song.document), [chart, song.document]);
  const music = useBarsClock(song.id, bars);
  const hiddenCount = preferences.hiddenChordIds.length;
  const capoIsSuggestion = !view.arrangement?.document.defaults.capo && !!song.suggestedCapo;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("player.myView")}>
        <DisplayPanel mode={displayMode} settings={display} player={player} className="mr-1" />
        <span className="mr-1 [&>button]:h-7 [&>button]:text-xs">{notes.button}</span>
        <span className="mr-1 text-xs font-medium text-muted-foreground">{t("player.myView")}</span>
        {grid || words || drums ? null : (
          <Toggle pressed={hiding} onClick={() => setHiding(!hiding)}>
            <EyeOff className="size-3.5" aria-hidden />
            {t("player.hideChords")}
          </Toggle>
        )}
        {words || drums ? null : (
        <>
        <Toggle pressed={preferences.simplifyChords} onClick={() => savePreferences({ ...preferences, simplifyChords: !preferences.simplifyChords })}>
          {t("player.simplify")}
        </Toggle>
        <Toggle pressed={preferences.hideBassNotes} onClick={() => savePreferences({ ...preferences, hideBassNotes: !preferences.hideBassNotes })}>
          {t("player.noBass")}
        </Toggle>
        </>
        )}
        {hiddenCount > 0 ? (
          <button
            type="button"
            className="text-xs text-primary hover:underline"
            onClick={() => savePreferences({ ...preferences, hiddenChordIds: [] })}
          >
            {t("player.showHidden", { count: hiddenCount })}
          </button>
        ) : null}
      </div>
      {chart.capo ? (
        // Hard to miss (issue #219): a red pill with a warning sign; the chords in italics when they're shapes.
        <p className="inline-flex w-fit items-center gap-1 rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-destructive-foreground" data-testid="capo">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          {capoIsSuggestion ? t("player.suggestedCapo", { capo: chart.capo }) : t("player.capo", { capo: chart.capo })}
          {" · "}
          {capoDisplay === "FINGERED" ? t("player.showingShapes") : t("player.showingSounding")}
        </p>
      ) : null}
      {hiding && !grid ? <p className="text-xs text-muted-foreground">{t("player.hideHint")}</p> : null}
      {error ? (
        <FieldError>
          {error}
        </FieldError>
      ) : null}
      {notes.top}
      {!drums && display.structureBar && steps.length > 0 ? <StructureBar steps={steps} chart={chart} current={currentPass} onPick={pickPass} music={{ bars, position: music.position }} className="sticky top-14 z-20 -mx-4 px-4 sm:px-4" /> : null}
      {/* The metronome's beat as the player chose (issue #443). */}
      <SongBeatDisplay songId={song.id} chart={chart} document={song.document} settings={display.metronome} />
      <SongGroove songId={song.id} chart={chart} document={song.document} />
      {drums ? <DrumsView songId={song.id} chart={chart} document={song.document} settings={display} /> : null}
      <Scaled ref={chartRef} by={display.textSize} hidden={drums}>
        {drums ? null : words ? (
          <WordsView songId={song.id} chart={chart} document={song.document} settings={display.words} currentPass={currentPass} emptyText={t("sets.noChart")} />
        ) : grid ? (
          <ChordGrid songId={song.id} chart={chart} document={song.document} chordColors={display.chordColors} barsPerRow={display.gridBarsPerRow} emptyText={t("sets.noChart")} />
        ) : (
          <ChartWithDiagrams
            notes={notes.layer}
            chart={chart}
            {...chartDisplayProps(display)}
            currentPass={currentPass}
            player={player}
            songVersionId={song.id}
            emptyText={t("sets.noChart")}
            onChordClick={hiding ? (id) => savePreferences({ ...preferences, hiddenChordIds: [...new Set([...preferences.hiddenChordIds, id])] }) : undefined}
          />
        )}
      </Scaled>
      {notes.dialogs}
      <PinchZoomLabel label={zoom.label} />
    </div>
  );
}

function Toggle({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
        pressed ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

import { Scaled } from "@oneverse/ui/components/scaled";
import { chartBars, chartSeconds, chartNotation, cueSectionsOf, structureOf, getLanguageDisplayName, metronomeForSong, playsFiles, renderChart, withIntro, type PlaybackSource, type Attachment, type CapoDisplayModeValue, type ChordDiagramsValue, type DiagramPlayer, type ChordNotationValue, type LiveViewValue, type SavedDisplaySettings, type SongVersionDetail } from "@oneverse/core";
import { CapoBadge } from "#/components/capo-badge";
import { Link, useNavigate, useRouteContext, useRouter } from "@tanstack/react-router";
import { PresenceChip } from "#/components/presence";
import { useSongPresence, watchSong } from "#/lib/live-notes";
import { KeyControl, nearestSteps } from "#/components/key-control";
import { TempoControl } from "#/components/tempo-control";
import { TempoText } from "#/components/tempo-fields";
import { ChevronDown, ListPlus, Metronome, Mic, MoreHorizontal, Pencil, RefreshCw, Share } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { startMetronome, stopMetronome, useMetronome } from "#/lib/metronome-engine";
import { setRecordingClick, useRecordingClick } from "#/lib/recording-click";
import { unlockSyncAudio } from "#/lib/sync-client";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { cn } from "@oneverse/ui/lib/utils";
import { BarsRow } from "#/components/bars-row";
import { useGridControls } from "#/lib/grid-controls";
import { DisplayPanel } from "#/components/display-panel";
import { changeDisplaySettings, chartDisplayProps, stepChartSizes, useDiagramPlayer, useDisplaySettings } from "#/lib/display-settings";
import { PinchZoomLabel, usePinchZoom } from "#/lib/pinch-zoom";
import { ChartWithDiagrams } from "#/components/chord-diagrams";
import { ChartOrPdf, songViewStore } from "#/components/chart-or-pdf";
import { ChordGrid } from "#/components/chord-grid";
import { WordsView } from "#/components/words-view";
import { StructureBar, usePagePass } from "#/components/structure-bar";
import { useSheetOnScreen } from "#/lib/sheet-view";
import { useWordsOnScreen } from "#/lib/words-view";
import { useDrumsOnScreen } from "#/lib/song-beat";
import { DrumsView } from "#/components/drums-view";
import { SongBeatDisplay } from "#/components/metronome-display";
import { SongGroove } from "#/lib/song-groove";
import { Button } from "@oneverse/ui/components/button";
import { AddToSetButton, AddToSetPopover } from "#/components/add-to-set";
import { useSongPlayback } from "#/components/song-playback";
import { songPlaybackStore } from "#/lib/playback";
import { apiClient } from "#/lib/api-client";
import { fileLoader } from "#/lib/song-files";
import { songCredit } from "@oneverse/core";
import { shareLink, useCanShareLink } from "@oneverse/ui/lib/share";
import { setMode } from "#/lib/mode";
import { useChartNotes } from "#/components/notes";
import { useSongNotes } from "#/lib/notes";
import { useSungLine } from "#/lib/sung-line";
import { TracksView } from "#/components/tracks-view";
import { useStems } from "#/lib/stem-engine";
import { stemsOf } from "#/lib/stem-files";
import { SongTimeButton } from "#/components/song-time";
import { useSongTimes } from "#/lib/song-times";
import { useBarsOpen } from "#/lib/bars-open";
import { useBarsClock } from "#/lib/bars-clock";
import { IntroPicker } from "#/components/intro-picker";
import { PracticeAutoscroll } from "#/components/practice-autoscroll";
import { SongBeatPopover } from "#/components/song-beat-picker";
import { useSongBeats, withSongBeat, type SongBeat } from "#/lib/song-beats";
import { useRecordingTake } from "#/lib/recording-lock";

/**
 * A library song in Practice (issue #67): its chart, as written and read
 * through the player's chord settings, instead of the editor's tabs - with
 * Edit to go back to editing, and its stems, recording or YouTube video
 * docked at the bottom. A Practice toolbar comes later.
 */
export function PracticeSongPage({
  version,
  attachments,
  references,
  notation,
  capoDisplay,
  liveView,
  diagrams,
  colors,
  player: accountPlayer,
  displaySettings,
  songbookId,
  openNoteId,
}: {
  version: SongVersionDetail;
  attachments: Attachment[];
  references: string[];
  notation: ChordNotationValue;
  capoDisplay: CapoDisplayModeValue;
  /** How the player reads songs unless chosen for this one (issue #155). */
  liveView: LiveViewValue;
  /** Chord diagrams beside the chart (issue #207). */
  diagrams: ChordDiagramsValue;
  /** Chords coloured by family (issue #9). */
  colors: boolean;
  /** Left-handed diagrams and tunings (issue #207). */
  player?: DiagramPlayer;
  /** Each mode's display settings (issue #209). */
  displaySettings?: SavedDisplaySettings | null;
  /** Opened from this songbook: new notes are saved in it by default (issue #256). */
  songbookId?: string;
  /** A note's thread to open (a notification's link). */
  openNoteId?: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  // How Practice reads (issue #209), as the Display panel changes it.
  const display = useDisplaySettings("PRACTICE", { account: { chordNotation: notation, capoDisplayMode: capoDisplay, chordDiagrams: diagrams, chordColors: colors }, saved: displaySettings });
  // A chord grid on screen (issue #408): the bars row stays out of its way.
  const gridOnScreen = !!useGridControls();
  const barsOpen = useBarsOpen();
  // The Words view (issue #416): no bars row over it either, its words are all there is.
  const wordsOnScreen = useWordsOnScreen();
  const drumsOnScreen = useDrumsOnScreen();
  // Nor over the sheet music (issue #1043), which has its own bars.
  const sheetOnScreen = useSheetOnScreen();
  const barsRow = barsOpen && display.bars && !gridOnScreen && !wordsOnScreen && !drumsOnScreen && !sheetOnScreen;
  const player = useDiagramPlayer(accountPlayer);
  // Their own tempo for it, practising (issue #382): kept with their chart preferences, the song's own untouched.
  const [practiceTempo, setPracticeTempo] = useState<number | null>(null);
  // And their own key (issue #965): changed before the kept one arrives, theirs now wins.
  const [practiceSteps, setPracticeSteps] = useState(0);
  const keyTouched = useRef(false);
  useEffect(() => {
    setPracticeTempo(null);
    setPracticeSteps(0);
    keyTouched.current = false;
    let current = true;
    apiClient
      .getChartPreferences(version.id)
      .then((preferences) => {
        if (!current) return;
        setPracticeTempo(preferences.tempo ?? null);
        if (!keyTouched.current) setPracticeSteps(nearestSteps(preferences.transposeSteps ?? 0));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [version.id]);
  const changeTempo = (tempo: number | null) => {
    setPracticeTempo(tempo);
    void apiClient.saveChartPreferences(version.id, null, { tempo }).catch(() => {});
  };
  // Saved a moment after the last tap, or as the song is left.
  const keySave = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null);
  const saveKeyNow = () => {
    if (!keySave.current) return;
    clearTimeout(keySave.current.timer);
    keySave.current.save();
    keySave.current = null;
  };
  useEffect(() => saveKeyNow, [version.id]);
  const changeKey = (steps: number) => {
    keyTouched.current = true;
    setPracticeSteps(steps);
    if (keySave.current) clearTimeout(keySave.current.timer);
    const save = () => void apiClient.saveChartPreferences(version.id, null, { transposeSteps: steps || null }).catch(() => {});
    keySave.current = { save, timer: setTimeout(saveKeyNow, 400) };
  };
  // Without a tempo of its own, the beat they gave it here (issue #967) - or the tempo they once practised it at.
  const ownTempo = version.documentJson.defaults.tempo ?? null;
  const [pickingBeat, setPickingBeat] = useState(false);
  const ownSignature = version.documentJson.defaults.timeSignature ?? null;
  const beatHere = useSongBeats()(version.id);
  const songBeat = useMemo<SongBeat | null>(
    () => (ownTempo ? null : (beatHere ?? (practiceTempo ? { tempo: practiceTempo, numerator: ownSignature?.numerator ?? 4, denominator: ownSignature?.denominator ?? 4 } : null))),
    [ownTempo, ownSignature, beatHere, practiceTempo],
  );
  // Its intro being picked (issue #968): the chart without the one it had.
  const [pickingIntro, setPickingIntro] = useState(false);
  const shownDocument = useMemo(() => (pickingIntro ? { ...version.documentJson, ...withIntro(version.documentJson, null) } : version.documentJson), [version.documentJson, pickingIntro]);
  const written = useMemo(
    () =>
      withSongBeat(renderChart(shownDocument, null, {
        transposeSteps: practiceSteps,
        notation: chartNotation(display.chordNotation),
        capoDisplay: display.capoDisplayMode === "FINGERED" ? "shapes" : "sounding",
        suggestedCapo: version.capo,
      }), songBeat),
    [shownDocument, version.capo, practiceSteps, display.chordNotation, display.capoDisplayMode, songBeat],
  );
  // Played at their tempo: the metronome, the bars and the grid's click.
  const chart = useMemo(() => (practiceTempo && ownTempo ? { ...written, tempo: practiceTempo } : written), [written, practiceTempo, ownTempo]);
  // The sections bar over the chart, the grid and the words (issue #416), under the page's header (h-14) and the bar's own height.
  const steps = useMemo(() => structureOf(chart), [chart]);
  // Where the chart, grid or words are (autoscroll's too, issue #414).
  const reading = useRef<HTMLDivElement>(null);
  const [currentPass, pickPass] = usePagePass(reading, steps, 56 + 48);
  // Notes on the chart (issue #256).
  const notesContext = { songVersionId: version.id, songbookId };
  const notes = useChartNotes({ state: useSongNotes(notesContext), chart, document: version.documentJson, show: display.notes, marks: display.noteMarks, style: display.noteStyle, context: notesContext, openNoteId });
  // Live (issue #27): who's editing it, and a save made meanwhile - loaded on a tap, the chart never moving by itself.
  const { session } = useRouteContext({ from: "/_protected" });
  const editors = useSongPresence(version.id, session.userId);
  const [changed, setChanged] = useState(false);
  const revision = version.documentJson.revision;
  useEffect(() => {
    setChanged(false);
    return watchSong({ songVersionId: version.id }, { onSaved: (saved) => setChanged(saved.revision > revision) });
  }, [version.id, revision]);
  const cueSections = useMemo(() => cueSectionsOf(version.documentJson), [version]);
  const songKey = version.documentJson.defaults.key ?? null;
  const youtubeId = version.identifiers.find((identifier) => identifier.type === "YOUTUBE")?.value ?? null;
  const returnTo = `/library/${version.id}`;
  // What plays with it (issue #366): one control, its choice docked at the bottom.
  const playbackStore = useMemo(() => songPlaybackStore(version.id), [version.id]);
  const playback = useSongPlayback({
    songVersionId: version.id,
    title: version.title,
    artist: songCredit(version),
    imageUrl: version.imageUrl,
    returnTo,
    attachments,
    load: fileLoader(version.id, false),
    youtube: youtubeId ? { id: youtubeId } : null,
    tempo: chart.tempo,
    tempoUnit: chart.tempoUnit,
    metronomeBeats: chart.metronomeBeats,
    timeSignature: chart.timeSignature,
    store: playbackStore,
    // The stems go with the chart's key (issue #965).
    stems: { songKey, extraSteps: practiceSteps, cueSections, record: { attachments, songKey: songKey ?? undefined, playedKey: practiceSteps ? (chart.key ?? undefined) : undefined, onSaved: () => void router.invalidate() } },
    // What plays is picked in the dock, and the metronome is the tempo pill's (issue #390).
    controlInDock: true,
    clickInPage: true,
  });
  const hasTracks = stemsOf(attachments).length > 0;
  // The More menu's Add to set opens its list by the menu.
  const more = useRef<HTMLButtonElement>(null);
  const [addingToSet, setAddingToSet] = useState(false);
  const canShare = useCanShareLink();
  // The line sung as the stems or the click play (issue #365): read along, while recording a part too.
  const chartArea = useRef<HTMLDivElement>(null);
  useSungLine(chartArea, version.id, chart, version.documentJson);
  const bars = useMemo(() => chartBars(chart, version.documentJson), [chart, version.documentJson]);
  const songTime = useSongTimes()(version.id, version.documentJson.defaults.durationSeconds);
  const music = useBarsClock(version.id, bars);
  // Pinch to zoom (issue #508): the chart and the grid by their text size (chords with it), the Words view by its own.
  const zoomStep = (words: boolean) => (step: 1 | -1) => {
    const next = stepChartSizes(display, words, step);
    if (next) changeDisplaySettings("PRACTICE", next.change);
    return next?.size ?? null;
  };
  const chartZoom = usePinchZoom({ enabled: true, onStep: zoomStep(false) });
  const gridZoom = usePinchZoom({ enabled: true, onStep: zoomStep(false) });
  const wordsZoom = usePinchZoom({ enabled: true, onStep: zoomStep(true) });
  const chartZoomRef = chartZoom.ref;
  const chartRef = useCallback(
    (element: HTMLDivElement | null) => {
      chartArea.current = element;
      chartZoomRef(element);
    },
    [chartZoomRef],
  );

  const guessedSeconds = useMemo(() => chartSeconds(written, null, version.documentJson), [written, version.documentJson]);
  const details = references.filter(Boolean);
  const recordingTake = useRecordingTake();

  return (
    <div className="flex flex-col gap-4 sm:gap-6" data-testid="practice-song">
      {/* A calmer header (issue #390): the title and its actions, then the song's key, tempo and version as pills. */}
      <div className="flex flex-col gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          {/* Its album art (issues #146, #152): small, beside the title, as in Edit. */}
          {version.imageUrl ? <img src={`${version.imageUrl}&w=128`} alt="" className="size-11 shrink-0 rounded-md object-cover shadow-sm sm:size-16" data-testid="song-art" /> : null}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h1 className="min-w-0 truncate text-xl font-semibold sm:text-2xl">{version.title}</h1>
            <p className="truncate text-sm text-muted-foreground" data-testid="practice-artists">
              {songCredit(version)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {changed ? (
              <Button variant="outline" onClick={() => void router.invalidate()} data-testid="song-changed">
                <RefreshCw />
                <span className="max-sm:sr-only">
                  {t("presence.songChanged")} · {t("presence.load")}
                </span>
              </Button>
            ) : null}
            <DisplayPanel mode="PRACTICE" settings={display} player={player} tracks={hasTracks} className="h-9 @max-2xl:w-9 @max-2xl:px-0" labelClassName="@max-2xl:hidden" />
            {notes.button}
            {/* Into one of one's sets (issue #330), and Edit: buttons where the page has room, and in the menu, all there is where it hasn't. */}
            <AddToSetButton songVersionId={version.id} songTitle={version.title} className="@max-2xl:hidden" />
            <Button variant="outline" className="@max-2xl:hidden" onClick={() => setMode("edit")}>
              <Pencil />
              {t("practice.edit")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button ref={more} type="button" variant="ghost" size="icon" aria-label={t("practice.more")} data-testid="practice-more" />}>
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setAddingToSet(true)} data-testid="practice-menu-add-to-set">
                  <ListPlus />
                  {t("sets.addToSet.button")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setMode("edit")} data-testid="practice-menu-edit">
                  <Pencil />
                  {t("practice.edit")}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link to="/library/$songVersionId/live" params={{ songVersionId: version.id }} />} onClick={() => setMode("live")} data-testid="practice-menu-live">
                  <Mic />
                  {t("live.start")}
                </DropdownMenuItem>
                {/* The device's share sheet (issue #407): the song's address, for those who can open it. */}
                {canShare ? (
                  <DropdownMenuItem onClick={() => void shareLink({ title: version.title, url: `${window.location.origin}/library/${version.id}` })} data-testid="practice-menu-share">
                    <Share />
                    {t("common.share")}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
            <AddToSetPopover songVersionId={version.id} songTitle={version.title} open={addingToSet} onOpenChange={setAddingToSet} anchor={more} />
          </div>
        </div>
        {/* While a take records on a phone, the chart gets the room (issue #501). */}
        <div className={cn("flex flex-wrap items-center gap-2", recordingTake && "max-sm:hidden")} data-testid="practice-pills">
          {/* Its key, there to be changed (issue #965): first, the one thing here a singer needs most. */}
          <KeyControl songKey={songKey} steps={practiceSteps} onChange={changeKey} hint={t("transpose.practiceHint")} testId="practice-key" />
          {details.length > 0 ? <span className={PILL}>{details.join(" · ")}</span> : null}
          {/* How long it lasts, or "~" the guess autoscroll goes by (issue #414). */}
          <SongTimeButton songVersionId={version.id} time={songTime} guessed={guessedSeconds} className={cn(PILL, "text-muted-foreground tabular-nums hover:text-foreground")} side="bottom" testId="practice-length" />
          {/* The metronome, the tempo and the time signature, one pill: the page's only metronome (issue #390). */}
          <span className={cn(PILL, "gap-0 overflow-hidden p-0")}>
            <PracticeMetronome songId={version.id} chart={chart} source={playback.source} onPick={songBeat || ownTempo ? undefined : () => setPickingBeat(true)} />
            {ownTempo ? (
              <>
                <TempoControl key={version.id} songVersionId={version.id} metronomeId={version.id} tempo={chart.tempo} songTempo={ownTempo} tempoUnit={chart.tempoUnit} timeSignature={chart.timeSignature} metronomeBeats={chart.metronomeBeats} hint={t("tempo.practiceHint")} onChange={changeTempo} testId="practice-tempo" className={cn("h-8 pl-1.5 no-underline", chart.timeSignature ? "pr-1.5" : "pr-3")} />
                {chart.timeSignature ? (
                  <span className="pr-3 text-muted-foreground tabular-nums" data-testid="practice-time-signature">
                    · {chart.timeSignature.numerator}/{chart.timeSignature.denominator}
                  </span>
                ) : null}
              </>
            ) : (
              // No tempo of its own: the speed and time signature picked together, changed the same way.
              <SongBeatPopover songVersionId={version.id} metronomeId={version.id} beat={songBeat} timeSignature={ownSignature} open={pickingBeat} onOpenChange={setPickingBeat} trigger={<button type="button" className="flex h-8 items-center gap-1 pr-2.5 pl-1.5 tabular-nums hover:text-foreground" data-testid="practice-beat" />}>
                {songBeat ? <TempoText>{`${songBeat.tempo} BPM · ${songBeat.numerator}/${songBeat.denominator}`}</TempoText> : t("songBeat.set")}
                {/* Theirs to save, and not yet: it reads as the song's otherwise (issue #978). */}
                {songBeat && version.canEdit ? <span className="text-xs text-amber-700 dark:text-amber-400" data-testid="practice-beat-unsaved">{t("songBeat.unsaved")}</span> : null}
                <ChevronDown className="size-3.5 opacity-60" aria-hidden />
              </SongBeatPopover>
            )}
          </span>
          <RelatedSongsPill songVersionId={version.id} workId={version.workId} versionName={version.versionName} />
          {/* The capo, hard to miss (issue #219). */}
          {chart.capo ? <CapoBadge capo={chart.capo} shapes={chart.capoShapes} /> : null}
          <PresenceChip people={editors} doing="editing" />
        </div>
      </div>

      {/* The bars (issue #238): the chords in bars and beats, with the metronome, kept in view as the page scrolls - under the header (h-14), never behind it. */}
      {/* Not over the chord grid (issue #408): it shows the same bars. */}
      {barsRow && !pickingIntro ? <BarsRow songId={version.id} chart={chart} document={version.documentJson} chordColors={display.chordColors} metronome={false} className={cn("sticky top-14 z-20 -mx-4 rounded-none sm:mx-0 sm:rounded-lg sm:border", recordingTake && "max-sm:hidden")} /> : null}

      {/* The metronome's beat as the player chose (issue #443): beat blocks, the count big, or the background in columns. */}
      <SongBeatDisplay songId={version.id} chart={chart} document={version.documentJson} settings={display.metronome} />
      <SongGroove songId={version.id} chart={chart} document={version.documentJson} />

      {/* The chart, its chord grid (issue #238), its words (issue #416) or its PDF (issue #152). */}
      <div ref={reading}>
      <ChartOrPdf
        songVersionId={version.id}
        attachments={attachments}
        defaultView={liveView}
        store={songViewStore(version.id)}
        // Kept in view, in the bars row's place when it isn't there; the intro being picked takes it.
        structure={display.structureBar && steps.length > 0 && !pickingIntro && !barsRow ? <StructureBar steps={steps} chart={chart} current={currentPass} onPick={pickPass} music={{ bars, position: music.position }} className="sticky top-14 z-20 -mx-4 px-4 sm:px-4" /> : undefined}
        words={
          <div ref={wordsZoom.ref}>
            <WordsView songId={version.id} chart={chart} document={version.documentJson} settings={display.words} currentPass={currentPass} emptyText={t("sets.noChart")} />
          </div>
        }
        drums={<DrumsView songId={version.id} chart={chart} document={version.documentJson} settings={display} />}
        // Autoscroll, over the chart, the grid or the PDF; the tracks have their own playhead. Not over an intro being picked.
        sheet={{ playedKey: chart.key, steps: practiceSteps, songId: version.id, tempo: chart, chart, player, print: { title: version.title, credits: songCredit(version) } }}
        overlay={pickingIntro ? undefined : <PracticeAutoscroll key={version.id} songVersionId={version.id} chart={chart} document={version.documentJson} area={reading} songTempo={written.tempo} />}
        display={{ mode: "PRACTICE", settings: display }}
        // Its parts as lanes, as in a DAW (issue #374), when it has stems.
        tracks={hasTracks ? <TracksView songVersionId={version.id} chart={chart} document={version.documentJson} attachments={attachments} cueSections={cueSections.sections} /> : undefined}
        grid={
          <>
            {/* What the grid keeps in view as it scrolls goes under the page's header (h-14) and over the docked player. */}
            <Scaled ref={gridZoom.ref} by={display.textSize} style={{ ["--grid-sticky-top" as string]: "3.5rem", ["--grid-sticky-bottom" as string]: "var(--stem-dock-height, 0px)" }}>
              <ChordGrid
                songId={version.id}
                chart={chart}
                document={version.documentJson}
                chordColors={display.chordColors}
                barsPerRow={display.gridBarsPerRow}
                emptyText={t("sets.noChart")}
                // Bars placed by whoever can edit the song (issue #238), saved as the editor saves its chart.
                onSave={
                  version.canEdit
                    ? async (sections) => {
                        await apiClient.updateSongVersion(version.id, { sections, revision: version.documentJson.revision });
                        await router.invalidate();
                      }
                    : undefined
                }
              />
            </Scaled>
          </>
        }
      >
        {/* No box around it (the page's beat shows through behind it). */}
        <div className="relative flex scroll-mt-16 flex-col gap-3">
            {notes.top}
            {version.canEdit ? <IntroPicker key={version.id} songVersionId={version.id} document={version.documentJson} chart={chart} area={chartArea} picking={pickingIntro} onPicking={setPickingIntro} onSaved={() => router.invalidate()} /> : null}
            <Scaled ref={chartRef} by={display.textSize} data-testid="practice-chart">
              <ChartWithDiagrams chart={chart} emptyText={t("sets.noChart")} {...chartDisplayProps(display)} {...(pickingIntro ? { hideChords: false } : null)} currentPass={currentPass} player={player} songVersionId={version.id} notes={pickingIntro ? undefined : notes.layer} />
            </Scaled>
        </div>
      </ChartOrPdf>
      </div>

      {notes.dialogs}
      <PinchZoomLabel label={chartZoom.label ?? gridZoom.label ?? wordsZoom.label} />

      {/* What plays with it, docked at the bottom (issues #64, #66, #366). */}
      {playback.dock}
    </div>
  );
}

const PILL = "inline-flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 text-sm font-medium";

/**
 * The song's metronome, in its tempo pill (issue #390): one press, whatever
 * plays. While the stems or the recording play, it's their click; else the
 * song's own metronome, at its tempo, time signature and pattern - which
 * hands over to their click when they start.
 */
function PracticeMetronome({ songId, chart, source, onPick }: { songId: string; chart: Pick<RenderedChartLike, "tempo" | "tempoUnit" | "timeSignature" | "metronomeBeats">; source: PlaybackSource; /** A song without a tempo (issue #967): picks one. */ onPick?: () => void }) {
  const { t } = useTranslation();
  const metronome = useMetronome();
  const click = useRecordingClick();
  const stems = useStems();
  // The stems (or the recording) of this song playing: the click goes with them.
  const withFiles = playsFiles(source) && stems.songVersionId === songId && stems.playing;
  const mine = metronome.playing && metronome.songId === songId;
  useEffect(() => {
    if (withFiles && mine && !metronome.following) {
      stopMetronome();
      setRecordingClick(true);
    }
  }, [withFiles, mine]);
  const on = withFiles ? click : mine;
  const tempo = chart.tempo;
  const press = () => {
    if (withFiles) return setRecordingClick(!click);
    if (metronome.following) return unlockSyncAudio();
    if (mine) return stopMetronome();
    if (tempo) startMetronome(metronomeForSong(metronome.settings, { tempo, tempoUnit: chart.tempoUnit, timeSignature: chart.timeSignature, beats: chart.metronomeBeats }), songId);
    else onPick?.();
  };
  const label = withFiles ? t("stems.clickWith") : on ? t("metronome.songStop") : tempo ? t("metronome.songStart", { tempo }) : t(onPick ? "songBeat.pick" : "metronome.noTempo");
  return (
    <button
      type="button"
      onClick={press}
      disabled={!tempo && !withFiles && !metronome.following && !onPick}
      aria-pressed={on}
      aria-label={label}
      title={label}
      className={cn("flex h-8 w-9 shrink-0 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:opacity-40 [&_svg]:size-4", on && "bg-primary text-primary-foreground hover:text-primary-foreground")}
      data-testid="practice-metronome"
    >
      <Metronome />
    </button>
  );
}

type RenderedChartLike = ReturnType<typeof renderChart>;

/**
 * Which of its related songs this is (issues #390, #557): its language or
 * title detail, and its original, translations and adaptations one can see
 * to switch to; nothing when it has none and no title detail.
 */
function RelatedSongsPill({ songVersionId, workId, versionName }: { songVersionId: string; workId: string; versionName: string | null }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [versions, setVersions] = useState<{ id: string; label: string; option: string }[] | null>(null);
  useEffect(() => {
    let current = true;
    apiClient
      .getWork(workId)
      .then((work) => {
        if (!current) return;
        // Told apart by their title details, else their languages; a translation's own title too.
        const here = work.versions.find((one) => one.id === songVersionId);
        setVersions(
          work.versions.map((one) => {
            const label = one.versionName || getLanguageDisplayName(one.language, i18n.language);
            return { id: one.id, label, option: here && one.title !== here.title ? `${one.title} · ${label}` : label };
          }),
        );
      })
      .catch(() => current && setVersions(null));
    return () => {
      current = false;
    };
  }, [workId, songVersionId, i18n.language]);
  const others = versions && versions.length > 1 ? versions : null;
  if (!others) return versionName ? <span className={PILL} data-testid="practice-version">{versionName}</span> : null;
  return (
    <label className={cn(PILL, "relative pr-2 text-primary")} data-testid="practice-version">
      <span className="truncate">{others.find((one) => one.id === songVersionId)?.label ?? versionName ?? t("practice.version")}</span>
      <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      <select
        className="absolute inset-0 cursor-pointer opacity-0"
        value={songVersionId}
        onChange={(event) => void navigate({ to: "/library/$songVersionId", params: { songVersionId: event.target.value } })}
        aria-label={t("practice.versions")}
        data-testid="practice-version-select"
      >
        {others.map((one) => (
          <option key={one.id} value={one.id}>
            {one.option}
          </option>
        ))}
      </select>
    </label>
  );
}

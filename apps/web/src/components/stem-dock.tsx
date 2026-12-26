import { useRouter } from "@tanstack/react-router";
import { useTracksShown } from "#/lib/tracks-shown";
import { cueAt, cueSpan, nextCueAfter, previousCueStart, semitonesBetween, sortedCues, transposeKey, transposesPart, type CuePoint } from "@oneverse/core";
import { AudioLines, ChevronDown, ChevronUp, Flag, Layers, Mic, Music, Pause, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { StemDockSlot } from "#/components/stem-dock-slot";
import { SpeedControl, speedPercent } from "#/components/speed-control";
import { CueEditor, SectionLane, sectionsGradient, useCueNames } from "#/components/stem-cues";
import { ClickButton, DockPlayhead, DockRecorder, MultitrackPicker, PlayButton, RecordTabs, SectionControls, stemStatus, StemTime, StopButton, ToolToggle, TransposeControl, UpgradeButton } from "#/components/stem-dock-controls";
import { signed, StemMix, Waveform, type StemMixProps } from "#/components/stem-dock-mix";
import { Button } from "@oneverse/ui/components/button";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";
import { setMode } from "#/lib/mode";
import { useMultitrackName } from "#/lib/multitrack-name";
import { barLineNear, useRecordingClick } from "#/lib/recording-click";
import { dockStems, refreshStemsBeat, savedVolumes, setStemsSpeed, setStemsTranspose, pauseStems, prefetchStems, setStemLoop, stopStems, resetStemVolumes, seekStems, undockStems, useStems } from "#/lib/stem-engine";
import { RECORDING_CHOICE, beatOf, isTransposed, isAudible, shownDuration, stemKey, TAKE_ID, tracksOf, volumeGain, type StemSong, type StemState, type StemTrack } from "#/lib/stem-files";
import { chooseMultitrack, chooseStemSpeed, chooseStemTranspose, useChosenSpeed, useChosenTranspose } from "#/lib/stem-choices";
import { cn } from "@oneverse/ui/lib/utils";

const NO_PARTS: Record<string, boolean> = {};
const COMBINED_SLICES = 400;

/** A choice of the dock's kept on the device, as "true" or "false". */
const dockFlag = (key: string) => createDeviceStore<boolean>(key, { fallback: false, parse: (raw) => raw === "true", format: String });
/** The parts combined into one waveform (issue #137). */
const combinedStore = dockFlag("songverse.stems.combined");
/** The mixer (issue #140): a volume per part. */
const mixerStore = dockFlag("songverse.stems.mixer");

/**
 * The parts heard as one waveform (issue #137): at each moment, the
 * loudest of them there - each part as long as it is, against the longest.
 */
export function combinePeaks(tracks: (Pick<StemTrack, "peaks" | "length"> & { volume?: number })[], duration: number): number[] {
  const out = new Array<number>(COMBINED_SLICES).fill(0);
  if (!duration) return out;
  for (const track of tracks) {
    if (!track.peaks?.length || !track.length) continue;
    for (let slice = 0; slice < COMBINED_SLICES; slice++) {
      const at = ((slice + 0.5) / COMBINED_SLICES) * duration;
      if (at >= track.length) break;
      // As loud as the mixer has it (issue #140).
      const value = (track.peaks[Math.floor((at / track.length) * track.peaks.length)] ?? 0) * Math.sqrt(volumeGain(track.volume ?? 1));
      if (value > out[slice]!) out[slice] = value;
    }
  }
  return out;
}

/** Where the dock goes: the bottom of the page's column, kept in view (see AppShell). */
export { StemDockSlot };

// Clear of the screen's rounded corners and the home indicator on a phone.
const EDGES = "pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] md:px-6";

export function useTrackName() {
  const { t } = useTranslation();
  return (track: StemTrack) => track.partName || (track.part ? `${t(`stems.parts.${track.part}`)}${track.number ? ` ${track.number}` : ""}` : t("stems.fullMix"));
}

/** A transposition the player goes to, six semitones either way at most: the same key, an octave over when it's further. */
const withinReach = (steps: number) => (steps > 6 ? steps - 12 : steps < -6 ? steps + 12 : steps);

/**
 * The page's song as the dock plays it: transposed (issue #129) as chosen
 * for the song (in this set), else to the key the page plays it in, with
 * the parts moved when not as their part says (#135), and slower or faster
 * in its key (#139). Practice's own key (#965) moves either.
 */
function useDockSong(page: StemSong) {
  const store = page.choiceKey ?? page.songVersionId;
  const chosenTranspose = useChosenTranspose(store);
  const recordedKey = page.stems[0]?.recordingKey ?? page.songKey ?? null;
  const extraSteps = page.extraSteps ?? 0;
  const defaultSteps = withinReach((recordedKey && page.targetKey ? (semitonesBetween(recordedKey, page.targetKey) ?? 0) : 0) + extraSteps);
  const steps = chosenTranspose ? withinReach(chosenTranspose.steps + extraSteps) : defaultSteps;
  const transposeParts = chosenTranspose?.parts ?? NO_PARTS;
  const speed = useChosenSpeed(store);
  const song: StemSong = { ...page, transpose: steps, transposeParts, speed };
  return { song, store, recordedKey, extraSteps, defaultSteps, steps, transposeParts, speed };
}

/** What the engine has of the dock's song: nothing until it's the one loaded (`active`). */
function dockView(engine: StemState, song: StemSong) {
  const active = engine.key === stemKey(song);
  const tracks = active ? engine.tracks : tracksOf(song.stems);
  return {
    active,
    tracks,
    // A song without stems: its whole recording (issue #66).
    whole: tracks.length === 1 && tracks[0]?.part === null,
    playing: active && engine.playing,
    loading: active && engine.status === "loading",
    position: active ? engine.position : 0,
    duration: active ? engine.duration : 0,
    // What the waveforms are drawn against: while the files download, as long as their stored waveforms say (issue #388).
    drawnDuration: active ? shownDuration(engine) : 0,
    // Following Sync play's leader (issue #100): play, pause and seek are theirs.
    following: active ? engine.following : null,
  };
}

/**
 * The transposition and speed chosen, heard now (following, the leader's
 * are), the label of the key heard, and changing them; a part moved or not
 * when transposing (issue #135), its default (all but the drums and cues)
 * not stored.
 */
function useHeardPitchAndSpeed(dock: ReturnType<typeof useDockSong>, engine: StemState, view: ReturnType<typeof dockView>) {
  const { t } = useTranslation();
  const { store, steps, extraSteps, defaultSteps, transposeParts, recordedKey, speed } = dock;
  const { active, following } = view;
  const partsKey = JSON.stringify(transposeParts);
  useEffect(() => {
    if (active && !following) void setStemsTranspose(steps, transposeParts);
  }, [active, following, steps, partsKey]);
  useEffect(() => {
    if (active && !following) void setStemsSpeed(speed);
  }, [active, following, speed]);
  const heardSteps = following && active ? engine.transpose : steps;
  const heard = following && active ? engine : { transposeParts };
  const transposedKey = recordedKey ? transposeKey(recordedKey, heardSteps) : null;
  const label = heardSteps === 0 ? (recordedKey ?? t("stems.transposeNone")) : transposedKey ? `${transposedKey} (${signed(heardSteps)})` : signed(heardSteps);
  const changeTranspose = (next: number, parts = transposeParts) =>
    chooseStemTranspose(store, next === defaultSteps && Object.keys(parts).length === 0 ? undefined : { steps: withinReach(Math.max(-6, Math.min(6, next)) - extraSteps), parts });
  const toggleTransposed = (track: StemTrack) => {
    const next = { ...transposeParts };
    const on = !isTransposed(heard, track);
    if (on === transposesPart(track.part)) delete next[track.id];
    else next[track.id] = on;
    changeTranspose(steps, next);
  };
  return {
    heardSteps,
    heard,
    label,
    changeTranspose,
    toggleTransposed,
    heardSpeed: following && active ? engine.speed : speed,
    changeSpeed: (next: number) => chooseStemSpeed(store, next),
    // Parts recorded while transposed (issue #135) are moved even at 0: their toggles show then too.
    moving: heardSteps !== 0 || view.tracks.some((track) => track.offset !== 0),
  };
}

/**
 * The recording's sections (issue #110): where each starts, the same on
 * each file of the multitrack - saved, or a draft while they're placed -
 * and moving through them (issue #162): back, on, looping one (whole bars,
 * issue #448), with [ ] L and 0 on a keyboard, not while typing.
 */
function useStemSections(song: StemSong, engine: StemState, view: ReturnType<typeof dockView>) {
  const { position, duration, active, following } = view;
  const sections = song.cueSections?.sections ?? [];
  const saved = useMemo(() => sortedCues(song.stems.find((file) => file.cuePoints?.length)?.cuePoints, sections), [song.stems, sections]);
  const [draft, setDraft] = useState<CuePoint[] | null>(null);
  const cues = draft ?? saved;
  const playingIndex = cues.length ? cueAt(cues, position) : null;
  const playing = playingIndex !== null ? sections.find((section) => section.id === cues[playingIndex]?.sectionId) : undefined;
  const ready = active && engine.status === "ready" && !following;
  const loop = active ? engine.loop : null;
  const sectionAt = (at: number) => cueSpan(cues, at, duration, (seconds) => Math.min(duration, barLineNear(engine.beat, seconds)));
  /** To `at`, the section there looped instead if one is. */
  const goTo = (at: number) => {
    if (loop) setStemLoop(sectionAt(at));
    seekStems(at);
  };
  const nextCue = nextCueAfter(cues, position);
  const previous = () => goTo(previousCueStart(cues, position));
  const next = () => {
    if (nextCue) goTo(nextCue.at);
  };
  const toggleLoop = () => setStemLoop(loop ? null : sectionAt(position));

  const keys = useRef({ previous, next, toggleLoop, ready, hasCues: cues.length > 0 });
  keys.current = { previous, next, toggleLoop, ready, hasCues: cues.length > 0 };
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (event.metaKey || event.ctrlKey || event.altKey || !target || target.closest("input, textarea, select, [contenteditable=true]")) return;
      const { previous, next, toggleLoop, ready, hasCues } = keys.current;
      if (!ready) return;
      if (event.key === "0") stopStems();
      else if (hasCues && event.key === "[") previous();
      else if (hasCues && event.key === "]") next();
      else if (hasCues && (event.key === "l" || event.key === "L")) toggleLoop();
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return { sections, cues, setDraft, playing, ready, loop, nextCue, previous, next, toggleLoop };
}

/**
 * A song's stems, docked at the bottom of its page in Practice (issue #64):
 * one row by default - play, and a round button per part to mute it -
 * expanded, a row per part with its waveform, mute and solo. The audio
 * lives in lib/stem-engine, so it plays on after the page is left.
 */
export function StemDock({ song: page }: { song: StemSong }) {
  const slot = useContext(StemDockSlot);
  const { t } = useTranslation();
  const engine = useStems();
  const dock = useDockSong(page);
  const { song } = dock;
  const nameOf = useTrackName();
  const multitrackName = useMultitrackName();
  const view = dockView(engine, song);
  const { active, tracks, whole, playing, loading, position, duration, drawnDuration, following } = view;
  const key = stemKey(song);
  const [expanded, setExpanded] = useState(false);
  const click = useRecordingClick();
  const pitch = useHeardPitchAndSpeed(dock, engine, view);
  const sections = useStemSections(song, engine, view);
  const cueNames = useCueNames();

  // What the stems were recorded in (#65), when it isn't the song's; they share it.
  const recording = song.stems[0];
  const recorded = [recording?.recordingKey, recording?.recordingTempo ? `${recording.recordingTempo} BPM` : null, recording?.recordingTimeSignature].filter(Boolean).join(" · ");
  // The song's other multitracks (issue #123), and its whole recording (#182), to switch to; not while following the leader's.
  const multitracks = song.multitracks ?? [];
  const offersRecording = !!song.recording && multitracks.length > 0;
  const switchTo = (multitrackId: string | null) => {
    // Chosen with what plays (issue #366): the recording is the master, a multitrack the stems - from where it was.
    if (song.switchSource) {
      if (multitrackId === RECORDING_CHOICE) return song.switchSource("MASTER");
      chooseMultitrack(song.choiceKey ?? song.songVersionId, multitrackId);
      if (song.source === "MASTER") song.switchSource("STEMS");
      return;
    }
    if (playing) pauseStems();
    chooseMultitrack(song.choiceKey ?? song.songVersionId, multitrackId);
  };
  const picker = multitracks.length + (offersRecording ? 1 : 0) > 1 && !following ? <MultitrackPicker song={song} offersRecording={offersRecording} onSwitch={switchTo} /> : null;
  const upgradeButton = song.multitrackId === RECORDING_CHOICE && song.upgrade !== undefined && !following ? <UpgradeButton onClick={() => switchTo(song.upgrade ?? null)} /> : null;
  // What plays, named: the recording's file, or the multitrack.
  const playingIndex = Math.max(0, multitracks.findIndex((multitrack) => multitrack.id === (song.multitrackId ?? null)));
  const playingName =
    song.multitrackId === RECORDING_CHOICE || whole ? (tracks[0]?.filename ?? "") : multitrackName({ id: song.multitrackId ?? null, name: multitracks.find((multitrack) => multitrack.id === (song.multitrackId ?? null))?.name ?? null }, playingIndex);

  const combined = combinedStore.use();
  const mixer = mixerStore.use();
  // Not loaded yet (the person's choice of what plays on its way): as last set here, so the faders don't jump.
  const idsKey = song.stems.map((stem) => stem.id).join();
  const stored = useMemo(() => (active ? null : savedVolumes(song.songVersionId, new Set(song.stems.map((stem) => stem.id)))), [active, song.songVersionId, idsKey]);
  const volumeOf = (track: StemTrack) => (active ? (engine.volumes[track.id] ?? 1) : (stored?.[track.id] ?? 1));
  const mixed = active && Object.keys(engine.volumes).length > 0;
  const heardPeaks = () => combinePeaks(tracks.filter((track) => isAudible(engine, track.id)).map((track) => ({ ...track, volume: volumeOf(track) })), drawnDuration);
  const audibleKey = tracks.map((track) => `${track.id}:${isAudible(engine, track.id)}:${track.peaks ? 1 : 0}:${track.ready ? 1 : 0}:${volumeOf(track)}`).join();
  const combinedPeaks = useMemo(() => (combined ? heardPeaks() : null), [combined, audibleKey, drawnDuration]);
  // Minimised (issue #162): what's heard as one waveform, where there's room.
  const compactPeaks = useMemo(() => (expanded || !drawnDuration ? null : heardPeaks()), [expanded, audibleKey, drawnDuration]);

  // Recording a part (issues #127, #134): in the player, over its own mix, into the multitrack playing -
  // or, for a song with only a whole recording, a new multitrack (the drawer). Not while following the leader.
  const [recordPanel, setRecordPanel] = useState(false);
  // Recording into one of them (issue #142), from its row's actions.
  const [recordInto, setRecordInto] = useState<string | null>(null);
  // The recording whose actions are open (issue #142).
  const [selected, setSelected] = useState<string | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  // Recording in the player (issue #365): on a phone, its tracks or the take; and whether a take is being recorded.
  const [dockTab, setDockTab] = useState<"mix" | "record">("record");
  // The page shows its Tracks view (issue #374): the parts are there.
  const lanesShown = useTracksShown();
  const [recordingNow, setRecordingNow] = useState(false);
  const recordable = !!song.record && !following;
  const openRecordPanel = (into: string | null) => {
    setSelected(null);
    if (into) setRecordInto(into);
    setDockTab("record");
    setRecordPanel(true);
  };
  const closeRecordPanel = () => {
    setRecordPanel(false);
    setRecordingNow(false);
    setRecordInto(null);
    // Made afresh once the recorder's gone (issue #136): loaded again, ready to play and mix.
    setTimeout(() => prefetchStems(song), 0);
  };

  useEffect(() => {
    dockStems(song.songVersionId);
    return () => undockStems(song.songVersionId);
  }, [song.songVersionId]);

  // Downloaded as the page opens in Practice, so Play is usually instant - when the person chose it, or it's one quick file (issue #366).
  const prefetch = song.prefetch !== false;
  useEffect(() => {
    if (prefetch) prefetchStems(song);
    // Once per set of stems (`key`), or once it may (the person's choice known); `song` is a new object on every render.
  }, [key, prefetch]);

  // Its beat changed (moved by hand, issue #448): the stems loaded already play with the new one.
  const beatKey = JSON.stringify(beatOf(song));
  useEffect(() => refreshStemsBeat(song), [beatKey]);

  // Minimised as a page opens (issue #182); minimised, no mixer: the parts' controls are for the expanded player.
  function expand(next: boolean) {
    setExpanded(next);
    if (!next && mixer) mixerStore.set(false);
  }

  // Placed by who can change every file of the multitrack (its other takes too): they share them.
  const canPlaceCues =
    recordable &&
    !whole &&
    sections.sections.length > 0 &&
    (song.record?.attachments ?? []).filter((file) => file.type === "AUDIO" && file.stemPart && (file.multitrackId ?? null) === (song.stems[0]?.multitrackId ?? null)).every((file) => file.canChange);
  const [cueEditor, setCueEditor] = useState(false);
  // Closed: the saved cues again, not the draft.
  const closeCueEditor = () => {
    setCueEditor(false);
    sections.setDraft(null);
  };
  const placingCues = cueEditor && canPlaceCues && active && engine.status === "ready";

  const play = <PlayButton engine={engine} song={song} playing={playing} loading={loading} recordingNow={recordingNow} />;
  const clickButton = following ? null : <ClickButton click={click} beat={active ? engine.beat : null} />;
  const time = <StemTime position={position} duration={duration} section={sections.playing ? cueNames.long(sections.playing) : null} />;
  const stopButton = <StopButton disabled={!sections.ready || (!playing && position === (sections.loop?.start ?? 0))} />;
  const sectionControls = sections.cues.length ? <SectionControls ready={sections.ready} looping={!!sections.loop} hasNext={!!sections.nextCue} onPrevious={sections.previous} onLoop={sections.toggleLoop} onNext={sections.next} /> : null;
  const status = stemStatus(engine, active, loading, dock.speed !== 1, t);
  // The playhead line in the sections' colours (issue #110).
  const sectionsLine = duration ? sectionsGradient(sections.cues, sections.sections, duration, Math.min(1, position / duration)) : null;

  const mixProps: StemMixProps = {
    song,
    tracks,
    engine,
    active,
    whole,
    loading,
    position,
    duration,
    drawnDuration,
    following,
    combined,
    combinedPeaks,
    mixer,
    recordable,
    recorded,
    nameOf,
    volumeOf,
    moving: pitch.moving,
    heard: pitch.heard,
    onToggleTransposed: pitch.toggleTransposed,
    /** One of the viewer's own parts (uploaded or recorded), loaded: record into it, merge it, delete it (someone else's are theirs, or the Audio tab's). */
    actionable: (track) => recordable && !whole && !!track.mine && !!track.canChange && !track.locked && track.id !== TAKE_ID && !track.failed && !recordPanel,
    selected,
    onSelect: setSelected,
    onRecordInto: openRecordPanel,
  };
  const mixContent = <StemMix {...mixProps} />;

  const tools = (
    <div className="flex shrink-0 items-center [&>button]:size-8 [&>span>button]:size-8 sm:[&>button]:size-9 sm:[&>span>button]:size-9" data-testid="stem-tools">
      {/* While a take records on a phone, only the microphone's button: the rest waits. */}
      <span className={cn("contents", recordingNow && "max-md:hidden")}>
        {whole ? null : <ToolToggle on={combined} icon={Layers} label={t("stems.combine")} onClick={() => combinedStore.set(!combined)} testId="stem-combine" />}
        {whole ? null : <ToolToggle on={mixer} icon={SlidersHorizontal} label={t("stems.mixer")} onClick={() => mixerStore.set(!mixer)} testId="stem-mixer" />}
        {canPlaceCues ? (
          <ToolToggle
            on={cueEditor}
            icon={Flag}
            label={t("stems.placeSections")}
            onClick={() => {
              if (!expanded) expand(true);
              if (cueEditor) closeCueEditor();
              else setCueEditor(true);
            }}
            testId="stem-cues"
          />
        ) : null}
      </span>
      {recordable ? (
        <ToolToggle
          on={recordPanel}
          icon={Mic}
          label={t("recorder.recordPart")}
          title={pitch.heardSpeed !== 1 && !recordPanel ? t("stems.recordAtSpeed") : t("recorder.recordPart")}
          // Recorded at the stems' own speed (issue #139): a take sung to them slowed wouldn't fit them at 100%.
          disabled={!recordPanel && pitch.heardSpeed !== 1}
          onClick={() => {
            if (whole) return setRecorderOpen(true);
            if (!expanded) expand(true);
            if (recordPanel) closeRecordPanel();
            else openRecordPanel(null);
          }}
          testId="stem-record"
        />
      ) : null}
      <span className={cn("contents", recordingNow && "max-md:hidden")}>{clickButton}</span>
    </div>
  );

  const expandedView = (
    <div className={cn("mx-auto flex w-full flex-col gap-2 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]", EDGES)}>
      {/* On a phone, play, the time, the tools and minimize on one line (the time giving way); the multitrack and the transposition on the next (issue #140). */}
      {/* While a take records on a phone, the recorder's slim bar is all the dock shows (issue #501): the chart gets the screen. */}
      <div className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] sm:gap-x-3", recordingNow && "max-md:hidden")}>
        <span className="flex items-center gap-1">
          {play}
          {/* The transport (issue #162). */}
          <span className="hidden sm:contents">{stopButton}</span>
        </span>
        {time}
        {/* On a phone's Record tab, the multitrack, transposition and speed are the Mix tab's: the recorder gets the room. */}
        <div className={cn("col-span-4 row-start-2 flex flex-wrap items-center gap-1 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:gap-2", recordPanel && dockTab === "record" && "hidden md:flex")} data-testid="stem-controls">
          {sectionControls}
          {upgradeButton}
          {picker}
          <TransposeControl steps={dock.steps} heardSteps={pitch.heardSteps} label={pitch.label} disabled={!!following} onChange={(next) => pitch.changeTranspose(next)} />
          {/* The leader's while following; not changed while recording (a take sung to slowed stems wouldn't fit them at 100%). */}
          <SpeedControl speed={pitch.heardSpeed} onChange={pitch.changeSpeed} disabled={!!following || recordPanel} />
          {mixer && mixed ? (
            <Button type="button" variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-xs" onClick={resetStemVolumes} data-testid="stem-mixer-reset">
              <RotateCcw />
              {t("stems.resetMix")}
            </Button>
          ) : null}
        </div>
        {tools}
        <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => expand(false)} aria-label={t("stems.minimize")} data-testid="stem-minimize">
          <ChevronDown />
        </Button>
      </div>
      {status}
      {placingCues ? <CueEditor song={song} cues={sections.cues} onChange={sections.setDraft} onClose={closeCueEditor} /> : null}
      {sections.cues.length ? (
        <div className={cn(recordingNow && "max-md:hidden")}>
          <SectionLane
            cues={sections.cues}
            sections={sections.sections}
            duration={duration || Math.max(...sections.cues.map((cue) => cue.at)) + 10}
            position={position}
            onSeek={active && engine.status === "ready" && !following ? seekStems : undefined}
            // Placing them: a handle on each, as in a video editor (issue #110).
            editing={placingCues ? { beat: engine.beat, onMove: (index, at) => sections.setDraft(sections.cues.map((cue, i) => (i === index ? { ...cue, at } : cue))) } : null}
          />
        </div>
      ) : null}
      {recordPanel && recordable && song.record ? (
        // Recording (issue #365) is a part of the player, over its own mix and clock: the take and the tracks side by side on a wide screen, one above the other on a tall one (a tablet upright), two tabs on a phone.
        <div className={cn("flex flex-col gap-2 md:gap-3", !lanesShown && "md:landscape:grid md:landscape:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)] md:landscape:items-start md:landscape:gap-4")} data-testid="stem-record-split" data-lanes={lanesShown ? "" : undefined}>
          <RecordTabs tab={dockTab} count={tracks.length} recordingNow={recordingNow} onTab={setDockTab} />
          {/* The page's Tracks view has the parts, with their mutes and solos (issue #374): on a wider screen, the recorder alone, so it all fits. */}
          <div className={cn("flex min-w-0 flex-col gap-2 md:landscape:col-start-1 md:landscape:row-start-1", dockTab !== "mix" && "hidden md:flex", lanesShown && "md:hidden")}>{mixContent}</div>
          <div className={cn("min-w-0 md:portrait:order-first", !lanesShown && "md:landscape:col-start-2 md:landscape:row-start-1", dockTab !== "record" && "hidden md:block")}>
            <DockRecorder
              song={song}
              record={song.record}
              cueSections={sections.sections}
              inline={{
                into: recordInto,
                // Over the player's mix once it's loaded; before, on a context of its own with the parts downloaded.
                player: active && engine.status === "ready" && engine.complete ? song : null,
                onPhase: (phase) => {
                  setRecordingNow(phase === "recording");
                  // The recorder's own bar is what a phone shows while recording (issue #501).
                  if (phase === "recording") setDockTab("record");
                },
              }}
              onClose={closeRecordPanel}
            />
          </div>
        </div>
      ) : (
        mixContent
      )}
    </div>
  );

  const compactView = (
    <div className={cn("mx-auto flex w-full items-center gap-2 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-2", EDGES)}>
      {play}
      {/* The transport (issue #162), where there's room. */}
      <span className="hidden sm:contents">{stopButton}</span>
      {sectionControls ? <span className="hidden md:contents">{sectionControls}</span> : null}
      {/* What plays, by name (issue #182): no part's controls here - they're the expanded player's. */}
      {/* What plays, chosen here (Practice, issue #390). */}
      {song.sourceControl}
      <span className={cn("flex min-w-0 flex-1 items-center gap-2 px-1.5 py-1 text-sm", compactPeaks && "sm:max-w-56 sm:flex-none", song.sourceControl && "max-sm:justify-end")} data-testid="stem-recording-name">
        {song.sourceControl ? null : whole ? <AudioLines className="size-4 shrink-0 text-muted-foreground" aria-hidden /> : <Layers className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        {/* Beside the choice of what plays, on a phone: the part count alone (issue #390). */}
        <span className={cn("truncate", song.sourceControl && "max-sm:hidden")}>{playingName}</span>
        {whole ? null : (
          <span className="shrink-0 text-xs text-muted-foreground" data-testid="stem-part-count">
            {t("stems.partCount", { count: tracks.length })}
          </span>
        )}
      </span>
      {upgradeButton}
      {/* What's heard, as one waveform (issue #162), where there's room. */}
      {compactPeaks ? (
        <div className="hidden h-8 min-w-24 flex-1 items-center sm:flex" data-testid="stem-compact-waveform">
          <Waveform peaks={compactPeaks} progress={duration ? position / duration : 0} loading={loading ? engine.downloaded : null} span={1} dim={false} onSeek={sections.ready ? (at) => seekStems(at * duration) : undefined} />
        </div>
      ) : null}
      {status ? <span className="hidden sm:block">{status}</span> : duration ? <span className="hidden sm:block">{time}</span> : null}
      {picker ? <span className="hidden sm:block">{picker}</span> : null}
      {pitch.heardSteps !== 0 ? (
        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary" title={t("stems.transposeTitle")} data-testid="stem-transpose-badge">
          {signed(pitch.heardSteps)}
        </span>
      ) : null}
      {pitch.heardSpeed !== 1 ? (
        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary" title={t("stems.speedTitle")} data-testid="stem-speed-badge">
          {speedPercent(pitch.heardSpeed)}
        </span>
      ) : null}
      {song.clickInPage ? null : clickButton}
      <Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => expand(true)} aria-label={t("stems.expand")}>
        <ChevronUp />
      </Button>
    </div>
  );

  const docked = (
    <section
      className="relative border-t bg-background shadow-[0_-4px_12px_-8px_rgb(0_0_0/0.3)]"
      aria-label={t("stems.title")}
      data-testid="stem-player"
      data-state={playing ? "playing" : active ? engine.status : "idle"}
      data-complete={active && engine.complete ? "true" : "false"}
      data-view={expanded ? "expanded" : "compact"}
    >
      {/* How far through, along the top edge; the playhead, in both views. */}
      <DockPlayhead engine={engine} loading={loading} position={position} duration={duration} disabled={!active || engine.status !== "ready" || !!following} sectionsLine={sectionsLine} />
      {expanded ? expandedView : compactView}
    </section>
  );

  return slot ? (
    <>
      {createPortal(docked, slot)}
      {recorderOpen && song.record ? <DockRecorder song={song} record={song.record} cueSections={sections.sections} onClose={() => setRecorderOpen(false)} /> : null}
    </>
  ) : null;
}

/**
 * While stems play and their song's dock isn't on screen - another page,
 * another mode - a small button back to it, and one to pause.
 */
export function StemReturnButton() {
  const { t } = useTranslation();
  const engine = useStems();
  const router = useRouter();
  if (!engine.playing || engine.docked === engine.songVersionId) return null;
  return (
    <div
      className="fixed right-4 bottom-4 z-50 flex items-center gap-1 rounded-full border bg-background p-1 shadow-lg"
      role="region"
      aria-label={t("stems.playingElsewhere")}
      data-testid="stem-return"
    >
      <button
        type="button"
        className="flex min-w-0 items-center gap-2 rounded-full py-1.5 pr-3 pl-2 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        onClick={() => {
          setMode("practice");
          void router.navigate({ href: engine.returnTo });
        }}
        aria-label={t("stems.backToSong", { title: engine.title })}
      >
        <span className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Music className="size-4 animate-pulse" />
        </span>
        <span className="max-w-40 truncate">{engine.title}</span>
      </button>
      {/* Following Sync play's leader: theirs to pause. */}
      {engine.following ? null : (
        <Button type="button" variant="ghost" size="icon" className="rounded-full" onClick={pauseStems} aria-label={t("stems.pause")}>
          <Pause />
        </Button>
      )}
    </div>
  );
}

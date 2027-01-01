import { Scaled } from "@oneverse/ui/components/scaled";
import { lyricSlideLines, lyricSlides, prettyChord, barSeconds, chartBars, chartSeconds, type ControlsPositionValue, type LiveControlValue, degreeChords, transposeChord, transposeKey, structureOf, type DiagramPlayer, type EffectiveDisplaySettings, type RenderedChart, type SetTransitionView, type SongDocumentV2, type SetlistItemText, type SetItemPassage, type SetItemDeck } from "@oneverse/core";
import { TextItemSlides } from "#/components/set-text-item";
import { PassageReading } from "#/components/set-passage-item";
import { DeckItemSlides } from "#/components/set-deck-item";
import { AArrowDown, AArrowUp, ArrowLeft, ChevronDown, ChevronUp, Search, Settings2, ChevronLeft, ChevronRight, Expand, Minus, Plus, Shrink } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type MutableRefObject, type ReactNode, type Ref, type TouchEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LeavePdfFullScreen, PdfPages, ViewSwitch, type ReadingView } from "#/components/chart-or-pdf";
import { CommandSearch, openCommandSearch } from "#/components/command-search";
import { DropdownMenuItem } from "@oneverse/ui/components/dropdown-menu";
import { MetronomeSongButton } from "#/components/metronome";
import { MetronomeButton } from "#/components/metronome-button";
import { BarsRow } from "#/components/bars-row";
import { setPdfFullScreen, usePdfFullScreenWhile, usePdfPageTurns } from "#/lib/pdf-full-screen";
import { useGridControls } from "#/lib/grid-controls";
import { ChordGrid } from "#/components/chord-grid";
import { StructureBar, useCurrentPass } from "#/components/structure-bar";
import { WordsView } from "#/components/words-view";
import { ShowOnScreenLink } from "#/components/show-on-screen";
import { SheetMusicView } from "#/components/sheet-music-view";
import { useSheetOnScreen } from "#/lib/sheet-view";
import { useWordsOnScreen } from "#/lib/words-view";
import { useDrumsOnScreen, usePageBeat } from "#/lib/song-beat";
import { DrumsView } from "#/components/drums-view";
import { PageBeatBackdrop, SongBeatDisplay } from "#/components/metronome-display";
import { SongGroove } from "#/lib/song-groove";
import { ModeSwitch } from "#/components/mode-switch";
import { OfflineBanner } from "#/components/offline-banner";
import { DisplayPanel } from "#/components/display-panel";
import { ContinueOnPulse } from "@oneverse/operator/components/continue-on-pulse";
import { PresentControls } from "@oneverse/operator/components/present-controls";
import { OperatorProvider } from "@oneverse/operator/host";
import { songverseOperatorHost } from "#/lib/operator-host";
import { tempoText } from "#/lib/tempo-unit";
import { TransitionChordsChooser, TransitionSymbol, TransitionVariations, transitionText } from "#/components/set-transition";
import { CapoBadge } from "#/components/capo-badge";
import { ChartWithDiagrams, ChordSteps, type ChordStep } from "#/components/chord-diagrams";
import { useChartNotes } from "#/components/notes";
import { useSongNotes, type NotesContext } from "#/lib/notes";
import { Button } from "@oneverse/ui/components/button";
import { SyncControl } from "#/components/sync-control";
import { useJoinLiveSession, useSync, useSyncLevel } from "#/lib/sync-client";
import { SidebarTrigger } from "@oneverse/ui/components/sidebar";
import { chartDisplayProps, changeDisplaySettings, stepChartSizes, stepTextSize } from "#/lib/display-settings";
import { PinchZoomLabel, usePinchZoom } from "#/lib/pinch-zoom";
import { dialogOpen } from "@oneverse/ui/lib/open-dialog";
import { cn } from "@oneverse/ui/lib/utils";
import { useBarsOpen } from "#/lib/bars-open";
import { useBarsClock } from "#/lib/bars-clock";
import { songLengthText, useAutoscroll } from "#/lib/autoscroll";
import { AutoscrollControl } from "#/components/autoscroll-control";
import { SongTimeButton } from "#/components/song-time";
import { useSongBeats, withSongBeat } from "#/lib/song-beats";
import { useSongTimes } from "#/lib/song-times";
import { passSelector } from "@oneverse/screen/components/song-chart";


/** What the Live view shows: a song of a set, or one pulled up on its own (issue #48). */
export interface LiveSong {
  /** Changes with the song shown, which then starts at its top. */
  id: string;
  title: string;
  /** Its artists, under the title. */
  artist: string | null;
  /** The set it's played in, the header's only text; null for a song on its own. */
  setName: string | null;
  /** The set's ID, for Sync play (issue #13); null for a song on its own. */
  setId: string | null;
  /** The chart, moved `extraSteps` semitones more (the last-minute transpose); null when the player can't read the song. */
  chartFor: (extraSteps: number) => RenderedChart | null;
  /** Semitones from the song's own key before that (the arrangement's and the set's): the key's "+1". */
  keyShift: number;
  durationSeconds: number | null | undefined;
  arrangementName: string | null;
  /** Where it is in the player's songbooks: "JEM 855 · JEM3" (issue #59). */
  references: string[];
  /** The set's note on it ("Softer"), above the chart. */
  setNotes: { label?: string; text: string }[];
  /** Back to wherever a song on its own was pulled up from (a set's song, say), beside the sidebar's button; a set's songs have the sidebar (issue #154). */
  exit?: { label: string; go: () => void };
  /** Its chart or its PDF, as the player reads it (issue #155); null: the chart, no switch. */
  reading?: ReadingView | null;
  /** Played through (issue #153): its chart scrolled to 95% - or, when it fits the screen, moved on from to the next song. */
  onPlayed?: () => void;
  /** Going through a set; both null for a song on its own. */
  previous: (() => void) | null;
  next: (() => void) | null;
  /** "Next: …" or "End of the set"; null for a song on its own. */
  nextLabel: string | null;
  /** What happens after it (issue #199), in a set; null when nothing's said. */
  transition?: SetTransitionView | null;
  /** Left-handed diagrams and tunings (issue #207), and the song whose chosen shapes they use. */
  player?: DiagramPlayer;
  songVersionId?: string;
  /** Who can change the set changes its transition's chords in Live (issue #214); absent for who can't. */
  onTransitionChords?: (degrees: string[]) => void;
  /** Its notes (issue #256): where it's opened from (a set or not), and the song they're pinned in. Absent: none. */
  notes?: { context: NotesContext; document: SongDocumentV2 };
  /** A set's text item (issue #305): its slides, in place of a chart. */
  text?: SetlistItemText | null;
  /** A set's passage item (issue #301): its verses, in place of a chart. */
  passage?: SetItemPassage | null;
  /** A deck of slides (issue #646). */
  deck?: SetItemDeck | null;
}

/** How far down a chart is scrolled for its song to count as played (issue #153). */
const PLAYED_AT = 0.95;

/** Semitones as the smaller move: +1, -2, never +11. */
function shiftOf(steps: number): number {
  const up = ((steps % 12) + 12) % 12;
  return up > 6 ? up - 12 : up;
}

/** Moves a stacked Live (issue #214) from outside: to a song of the stack (Sync play's leader), false when it isn't one. */
export interface LiveControl {
  goTo: (songId: string) => boolean;
}

/**
 * A song full screen, to play from (Live mode, issues #29, #47 and #48): the
 * chart big, as this player reads it, what's next, and autoscroll paced by
 * the tempo. Keeps the screen awake. Keys (and page-turner pedals, which
 * send them): Space starts and pauses autoscroll, the up and down arrows
 * and Page Up/Down scroll, the left and right arrows change song.
 *
 * A song that segues or transitions into the next has it stacked under it
 * (issue #214): `songs` is that run, one page scrolled on into the next,
 * with the transition between them. The song being played follows the
 * scroll (`onCurrent`); Next and Previous move within the stack, and change
 * page only past its ends.
 */
export function LiveView({
  songs,
  startAt,
  onCurrent,
  control,
  display,
}: {
  songs: LiveSong[];
  /** How Live reads (issue #209): the Display panel's settings for Live. */
  display: EffectiveDisplaySettings;
  /** The song of the stack the page opens at (a reload after scrolling on into it); its first when left out. */
  startAt?: string;
  onCurrent?: (songId: string) => void;
  control?: MutableRefObject<LiveControl | null>;
}) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLElement>(null);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const headerRoom = useHeaderRoom(header);
  const sections = useRef<(HTMLElement | null)[]>([]);
  const head = songs[0]!;
  // The song being played, on which page: another page starts at its own start.
  const startOf = (list: LiveSong[]) => Math.max(0, list.findIndex((one) => one.id === startAt));
  const [position, setPosition] = useState(() => ({ head: head.id, index: startOf(songs) }));
  const at = position.head === head.id ? Math.min(position.index, songs.length - 1) : startOf(songs);
  const setIndex = (index: number) => {
    const page = latest.current[0]!.id;
    setPosition((before) => (before.head === page && before.index === index ? before : { head: page, index }));
  };
  const song = songs[at]!;
  const [playing, setPlaying] = useState(false);
  // On the Words view (issue #416), the words' own size: what the A- and A+ buttons change.
  const onWords = !!song.reading?.words && !song.reading?.shown;
  const textSize = onWords ? display.words.size : display.textSize;
  const fullScreen = useFullScreen();
  // A PDF full screen stays on from song to song, until it's left or Live is.
  usePdfFullScreenWhile(true);
  const pageTurns = usePdfPageTurns();
  const barsOpen = useBarsOpen();

  // (Functions new on each render: kept in a ref.)
  const latest = useRef(songs);
  latest.current = songs;
  // The song last reported as the one playing, on which page.
  const shownIndex = useRef({ head: head.id, at: startOf(songs) });

  // The last-minute transpose (issue #68): each song, here, until it's left.
  const [extra, setExtra] = useState<Record<string, number>>({});
  // A song without a tempo goes by the beat given to it here (issue #967).
  const beatOf = useSongBeats();
  const ownCharts = useMemo(() => songs.map((one) => one.chartFor(extra[one.id] ?? 0)), [songs, extra]);
  const charts = useMemo(() => ownCharts.map((one, i) => withSongBeat(one, beatOf(songs[i]!.songVersionId))), [ownCharts, songs, beatOf]);
  const own = ownCharts[at] ?? null;
  const chart = charts[at] ?? null;
  // Where the music is in the song's bars: what Follow the music moves the screens' slides with (issue #238).
  const bars = useMemo(() => (chart ? chartBars(chart, song.notes?.document) : []), [chart, song.notes?.document]);
  const clock = useBarsClock(song.id, bars);
  const music = useMemo(() => (chart && bars.length > 0 ? { bars, position: clock.position } : null), [chart, bars, clock.position]);
  // The time each takes: the player's on this device, else the song's own (issue #963); none, its tempo's.
  const songTimes = useSongTimes();
  const timeOf = (i: number) => songTimes(songs[i]!.songVersionId, songs[i]!.durationSeconds);
  const secondsOf = (i: number) => (charts[i] ? chartSeconds(charts[i]!, timeOf(i).seconds, songs[i]!.notes?.document) : 0);
  const seconds = secondsOf(at);
  const anySeconds = charts.some((_, i) => secondsOf(i) > 0);

  // Words and chords together (issue #508), or the Words view's own size.
  function changeTextSize(step: 1 | -1): number | null {
    const next = stepChartSizes(display, onWords, step);
    if (next) changeDisplaySettings("LIVE", next.change);
    return next?.size ?? null;
  }

  // Another page (the next, a swipe away): from its top, its first song, at its own pace, autoscroll off.
  // The router's scroll restoration puts the last page's position back on the
  // scroller as the page changes, so this runs again once it has.
  // Opened at a song further down the page: its top.
  const start = useRef(startAt);
  start.current = startAt;
  useEffect(() => {
    setPlaying(false);
    setExtra({});
    const startIndex = Math.max(0, latest.current.findIndex((one) => one.id === start.current));
    setIndex(startIndex);
    shownIndex.current = { head: head.id, at: startIndex };
    const toStart = () => {
      const element = scroller.current;
      const section = sections.current[startIndex];
      if (!element) return;
      element.scrollTo({ top: startIndex > 0 && section ? section.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop - 8 : 0 });
    };
    toStart();
    const frame = requestAnimationFrame(toStart);
    return () => cancelAnimationFrame(frame);
  }, [head.id]);

  // The song autoscroll is in, and where the page was as it went into it; the controls floating at the bottom, over the page.
  const autoscrolled = useRef<{ song: number; from: number } | null>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  // The song being played follows the scroll (issue #214): the last whose top has passed the upper third.
  useEffect(() => {
    const element = scroller.current;
    if (!element || songs.length < 2) return;
    let frame = 0;
    autoscrolled.current = null;
    const measure = () => {
      frame = 0;
      const line = element.getBoundingClientRect().top + element.clientHeight / 3;
      let found = 0;
      sections.current.slice(0, songs.length).forEach((section, i) => {
        if (section && section.getBoundingClientRect().top <= line) found = i;
      });
      // Autoscroll is in a short song at the end, whose top doesn't come up to the line: until the page is taken back up.
      const auto = autoscrolled.current;
      if (auto && element.scrollTop < auto.from - 8) autoscrolled.current = null;
      else if (auto) found = Math.max(found, auto.song);
      setIndex(found);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    element.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      element.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [head.id, songs.length]);

  // Scrolled on into the next song: the one before is played, and this one is current.
  const onCurrentRef = useRef(onCurrent);
  onCurrentRef.current = onCurrent;
  useEffect(() => {
    const before = shownIndex.current;
    // Another page: its own start, set as it opened.
    if (before.head !== latest.current[0]!.id || at === before.at) return;
    shownIndex.current = { head: before.head, at };
    for (let i = before.at; i < at; i++) latest.current[i]?.onPlayed?.();
    onCurrentRef.current?.(latest.current[at]!.id);
  }, [at]);

  // Autoscroll (issue #414): each song line by line, in its bars' time, on across the join - or with the music, while it plays.
  const paced = useMemo(
    () =>
      charts.map((one, i) => {
        if (!one) return { bars: [], seconds: [] };
        const bars = chartBars(one, songs[i]!.notes?.document);
        return { bars, seconds: barSeconds(one, bars, timeOf(i).seconds) };
      }),
    [charts, songs, songTimes],
  );
  useAutoscroll({
    scroller: () => scroller.current,
    songs: () => paced.map((one, i) => ({ ...one, element: sections.current[i] ?? null })),
    playing: playing && anySeconds && !pageTurns,
    music: clock.position ? { song: at, position: clock.position } : null,
    readingLine: (element) => element.clientHeight / 3,
    // Its bottom, or above the controls floating there.
    endLine: (element) => (toolbar.current?.getClientRects().length ? toolbar.current.getBoundingClientRect().top - element.getBoundingClientRect().top - 8 : element.clientHeight),
    onSong: (i) => {
      autoscrolled.current = { song: i, from: scroller.current?.scrollTop ?? 0 };
      setIndex(Math.max(at, i));
    },
    onEnd: () => setPlaying(false),
  });

  // Pinch to zoom (issue #508): a step at a time, as A- and A+. A PDF keeps the browser's own.
  const pinch = usePinchZoom({ enabled: !song.reading?.shown, onStep: changeTextSize });
  const pinchRef = pinch.ref;
  const scrollerRef = useCallback(
    (element: HTMLElement | null) => {
      scroller.current = element;
      pinchRef(element);
    },
    [pinchRef],
  );

  // Played through (issue #153): scrolled to 95% of the way down - of the way to its songs' end with autoscroll, which stops there (issue #972) - once it's been seen higher up
  // (the router's scroll restoration can put the last song's position back for a moment).
  // (A new function on each render: kept in a ref, so the count starts again only with another song.)
  const onPlayed = useRef(song.onPlayed);
  onPlayed.current = song.onPlayed;
  const played = useRef(false);
  const scrolling = useRef(playing);
  scrolling.current = playing;
  useEffect(() => {
    played.current = false;
    const element = scroller.current;
    if (!element) return;
    let seenHigher = false;
    const check = () => {
      const distance = scrolling.current ? songDistance(element) : element.scrollHeight - element.clientHeight;
      if (distance <= 8 || played.current) return;
      const through = element.scrollTop / distance;
      if (through < PLAYED_AT) seenHigher = true;
      else if (seenHigher) {
        played.current = true;
        onPlayed.current?.();
      }
    };
    element.addEventListener("scroll", check, { passive: true });
    return () => element.removeEventListener("scroll", check);
  }, [head.id]);

  // A song of the stack, its top brought up smoothly.
  function scrollToSong(i: number) {
    const element = scroller.current;
    const section = sections.current[i];
    if (!element || !section) return;
    autoscrolled.current = null;
    element.scrollTo({ top: section.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop - 8, behavior: "smooth" });
  }
  if (control) control.current = { goTo: (songId) => {
    const i = songs.findIndex((one) => one.id === songId);
    if (i === -1) return false;
    scrollToSong(i);
    return true;
  } };

  // Next: the next song of the stack, or past its end, the next page.
  // A chart that fits the screen has no end to scroll to: played once it's moved on from.
  const leave = song.next;
  const next =
    at < songs.length - 1
      ? () => scrollToSong(at + 1)
      : leave
        ? () => {
            const element = scroller.current;
            if (element && songDistance(element) <= 8 && !played.current) onPlayed.current?.();
            leave();
          }
        : null;
  const previous = at > 0 ? () => scrollToSong(at - 1) : head.previous;
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
      // The search dialog, say, has its own keys.
      if (dialogOpen()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      // A song of the set's being moved by its handle, with the keyboard (issue #199).
      if (target?.closest("[aria-roledescription=sortable]")) return;
      const element = scroller.current;
      const page = (element?.clientHeight ?? 0) * 0.8;
      switch (event.key) {
        case " ":
          // A focused button handles its own Space.
          if (target?.closest("button, a")) return;
          setPlaying((p) => !p);
          break;
        case "ArrowDown":
        case "PageDown":
          element?.scrollBy({ top: page, behavior: "smooth" });
          break;
        case "ArrowUp":
        case "PageUp":
          element?.scrollBy({ top: -page, behavior: "smooth" });
          break;
        case "ArrowRight":
          next?.();
          break;
        case "ArrowLeft":
          previous?.();
          break;
        default:
          return;
      }
      event.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previous, next]);

  // Swiping left or right goes to the next or previous song (issue #67):
  // a quick, mostly sideways move of one finger; scrolling stays vertical.
  const swipe = useRef<{ x: number; y: number; at: number } | null>(null);
  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    swipe.current = event.touches.length === 1 && touch ? { x: touch.clientX, y: touch.clientY, at: Date.now() } : null;
  };
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = swipe.current;
    const touch = event.changedTouches[0];
    swipe.current = null;
    // A page of a PDF full screen was turned with it.
    if (!start || !touch || event.defaultPrevented) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - start.at > 800) return;
    if (dx < 0) next?.();
    else previous?.();
  };

  const inSet = song.nextLabel !== null;
  const pdf = song.reading?.shown ?? null;
  // A chord grid on screen (issue #408): the bars row stays out of its way.
  const gridOnScreen = !!useGridControls();
  // Nor over the Words view (issue #416).
  const wordsOnScreen = useWordsOnScreen();
  // Nor over the Drums view (issue #107), which has its own sections and beat.
  const drumsOnScreen = useDrumsOnScreen();
  const sheetOnScreen = useSheetOnScreen();
  const pageBeat = !!usePageBeat();
  const steps = useMemo(() => (chart ? structureOf(chart) : []), [chart]);
  const columns = display.columns;
  const [current, pickPass] = useCurrentPass(scroller, steps, song.id, columns !== "1", () => sections.current[at] ?? null);

  function goToPass(passId: string) {
    pickPass(passId);
    const element = scroller.current;
    const pass = (sections.current[at] ?? element)?.querySelector(passSelector(passId));
    if (!element || !pass) return;
    element.scrollTo({ top: pass.getBoundingClientRect().top - element.getBoundingClientRect().top + element.scrollTop - 12, behavior: "smooth" });
  }

  // The live session (issue #561): joined by default, and followed down to the section or the line sung, as this device chose.
  useJoinLiveSession(song.setId);
  const sync = useSync();
  const level = useSyncLevel();
  const inSession = !!song.setId && sync.setId === song.setId && sync.status === "on";
  const presented = inSession ? (sync.session?.presenting ?? null) : null;
  const followed = presented && !presented.black && presented.itemId === song.id && chart && (level === "line" || level === "section") ? presented : null;
  const liveSlides = useMemo(() => (chart ? lyricSlides(chart) : []), [chart]);
  const liveSlideLines = useMemo(() => (chart ? lyricSlideLines(chart) : []), [chart]);
  const followedPass = followed ? (liveSlides[followed.slide]?.passId ?? null) : null;
  // The line sung, or (nobody said yet) the slide's lines.
  const followedLines = useMemo(() => {
    if (!followed || level !== "line") return [];
    const lines = liveSlideLines[followed.slide]?.lines ?? [];
    return (followed.line === undefined ? lines : lines.slice(followed.line, followed.line + 1)).map((one) => one.lineId);
  }, [followed?.slide, followed?.line, level, liveSlideLines]);
  const followedKey = followedLines.join(" ");
  // Someone who moves the screens has the chart follow their own slides (PresentControls).
  const movesScreens = sync.leading || sync.canPresent;
  useEffect(() => {
    if (followedPass && !movesScreens) goToPass(followedPass);
  }, [followedPass, movesScreens]);
  // The line sung, marked on the chart (in its pass: a chorus sung twice has its lines twice).
  useEffect(() => {
    const root = sections.current[at] ?? scroller.current;
    if (!root) return;
    for (const marked of root.querySelectorAll("[data-live-line]")) marked.removeAttribute("data-live-line");
    const pass = followedPass ? root.querySelector(passSelector(followedPass)) : null;
    for (const lineId of followedLines) pass?.querySelector(`[data-line-id="${CSS.escape(lineId)}"]`)?.setAttribute("data-live-line", "");
  }, [followedPass, followedKey, at, chart]);

  // Where the controls are, and which show (issue #224); a PDF's page has its own.
  const layout = display.controls;
  const shows = (control: LiveControlValue) => !display.hiddenControls.includes(control);
  const autoscroll = (look: { stacked?: boolean; className?: string }) => (
    <AutoscrollControl
      {...look}
      playing={playing}
      onToggle={() => setPlaying(!playing)}
      disabled={!chart || seconds <= 0}
      following={!!clock.position}
      time={
        chart && song.songVersionId
          ? (className) => <SongTimeButton key={song.id} songVersionId={song.songVersionId!} time={timeOf(at)} guessed={chartSeconds(chart, null, song.notes?.document)} className={className} testId="live-song-time" />
          : undefined
      }
      testId="live-autoscroll"
    />
  );
  const textSizes = (
    <>
      <IconButton label={t("live.smaller")} onClick={() => changeTextSize(-1)} disabled={!!pdf || stepTextSize(textSize, -1) === textSize}>
        <AArrowDown />
      </IconButton>
      <IconButton label={t("live.bigger")} onClick={() => changeTextSize(1)} disabled={!!pdf || stepTextSize(textSize, 1) === textSize}>
        <AArrowUp />
      </IconButton>
    </>
  );

  return (
    <div className="relative isolate flex h-dvh flex-col bg-background text-foreground" data-testid="live-view">
      {/* The beat behind everything (issue #107): the Drums view, or the metronome as the background. */}
      <PageBeatBackdrop />
      {/* Always the same height; the song's own title is at the top of its chart (issue #68). */}
      <header ref={setHeader} className="flex h-14 shrink-0 items-center gap-1 border-b-2 border-b-primary px-2 sm:gap-2 sm:px-4">
        {/* The sidebar (issue #154): beside the song on a wider screen, a sheet on a phone. */}
        <SidebarTrigger className="size-10 text-muted-foreground [&_svg]:size-5" data-testid="live-sidebar" />
        {song.exit ? (
          <IconButton label={song.exit.label} onClick={song.exit.go}>
            <ArrowLeft />
          </IconButton>
        ) : null}
        <p className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground" data-testid="live-set">
          {/* The set's page (issue #939), its name being the way there. */}
          {song.setId ? (
            <Link to="/sets/$setlistId" params={{ setlistId: song.setId }} search={{ overview: true }} className="rounded-sm py-2 underline-offset-4 hover:text-foreground hover:underline">
              {song.setName}
            </Link>
          ) : (
            song.setName
          )}
        </p>
        <OfflineBanner compact />
        {/* Its chart or its PDF (issue #155), when it has one: tabs where there's room, else one button and its menu (#359). */}
        {song.reading ? (
          <ViewSwitch
            reading={song.reading}
            look={headerRoom === "narrow" ? "picker" : headerRoom === "medium" ? "icons" : "tabs"}
            extra={
              headerRoom === "narrow" ? (
                <DropdownMenuItem onClick={openCommandSearch} className="py-2.5 text-base text-muted-foreground [&_svg]:size-4.5">
                  <Search />
                  {t("search.open")}
                </DropdownMenuItem>
              ) : null
            }
          />
        ) : null}
        {/* The song's tempo and time signature, one press (issue #2); the rest on the Metronome page. */}
        {song.setId ? <SyncControl setId={song.setId} itemId={song.id} song={{ songId: song.id, tempo: chart?.tempo, tempoUnit: chart?.tempoUnit, timeSignature: chart?.timeSignature, metronomeBeats: chart?.metronomeBeats }} compact /> : null}
        {!shows("metronome") ? null : chart ? (
          <MetronomeSongButton songId={song.id} songVersionId={song.songVersionId} tempo={own?.tempo} tempoUnit={own?.tempoUnit} timeSignature={own?.timeSignature} metronomeBeats={chart.metronomeBeats} />
        ) : (
          // No chart to say its beat (a PDF, a text): the player's own metronome.
          <MetronomeButton className="size-10 text-muted-foreground [&_svg]:size-5" />
        )}
        {/* On a phone, Search is at the end of the view menu. */}
        <CommandSearch look={headerRoom === "narrow" && song.reading ? "hidden" : "icon"} />
        <DisplayPanel mode="LIVE" settings={display} player={head.player} compact className="size-10 border-0 text-muted-foreground [&_svg]:size-5" />
        {/* With a PDF or sheet music, only its pages stay: Songverse goes too, on a phone as well. */}
        {pdf || song.reading?.sheet ? (
          <IconButton label={t("live.fullScreen")} onClick={() => setPdfFullScreen(true)} testId="pdf-full-screen">
            <Expand />
          </IconButton>
        ) : fullScreen.available ? (
          <span className="hidden sm:contents">
            <IconButton label={t("live.fullScreen")} pressed={fullScreen.active} onClick={fullScreen.toggle}>
              {fullScreen.active ? <Shrink /> : <Expand />}
            </IconButton>
          </span>
        ) : null}
        {/* One button: in Live you rarely switch, and the three-part switch took the room (#359). */}
        <ModeSwitch picker named={headerRoom === "wide"} />
      </header>

      {/* The bars (issue #238): the chords in bars and beats, with the metronome, following the music. */}
      {chart && !pdf && barsOpen && display.bars && !gridOnScreen && !wordsOnScreen && !drumsOnScreen && !sheetOnScreen ? <BarsRow songId={song.id} chart={chart} document={song.notes?.document} chordColors={display.chordColors} /> : null}
      {/* The metronome's beat as the player chose (issue #443). */}
      {chart && !pdf ? <SongBeatDisplay songId={song.id} chart={chart} document={song.notes?.document} settings={display.metronome} /> : null}
      <SongGroove songId={song.id} chart={chart} document={song.notes?.document} />
      {steps.length > 0 && !pdf && !drumsOnScreen && shows("structure") ? <StructureBar steps={steps} chart={chart} current={current} onPick={goToPass} music={{ bars, position: clock.position }} /> : null}

      <PinchZoomLabel label={pinch.label} />
      <LeavePdfFullScreen />
      <main ref={scrollerRef} className="flex-1 overflow-y-auto" data-testid="live-scroll" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        {/* The whole screen's width (issue #177): a long song flows into columns rather than down. */}
        <div className={cn("flex w-full flex-col px-4 pt-6 pb-[40vh] sm:px-8", head.reading?.shown && "max-sm:pt-0")}>
          {songs.map((one, i) => (
            <LiveSongSection
              key={one.id}
              ref={(element) => {
                sections.current[i] = element;
              }}
              song={one}
              chart={charts[i] ?? null}
              durationSeconds={timeOf(i).seconds}
              current={i === at}
              stacked={songs.length > 1}
              followed={i < songs.length - 1}
              display={display}
              currentPass={i === at ? current : null}
              drawFirst={i < at ? "all" : i > at ? "none" : "screen"}
              extraSteps={extra[one.id] ?? 0}
              nextSteps={songs[i + 1] ? (extra[songs[i + 1]!.id] ?? 0) : 0}
              onTranspose={shows("transpose") ? (steps) => setExtra((before) => ({ ...before, [one.id]: steps })) : null}
            />
          ))}
        </div>
      </main>

      {/* Presenting on the set's screens (issue #186), leading its session. */}
      {song.setId ? (
        <OperatorProvider host={songverseOperatorHost(song.setId)}>
          {/* The cloud gone, and the set has a Pulse (issue #247): on to its page. */}
          <ContinueOnPulse className="mx-2 mb-2 shrink-0 sm:mx-4" />
          <PresentControls
            itemId={song.id}
            chart={chart}
            text={song.text ?? null}
            passage={song.passage ?? null}
            deck={song.deck ?? null}
            next={next}
            previous={previous}
            onSlidePass={goToPass}
            music={music}
            manage={sync.canLead ? <ShowOnScreenLink setId={song.setId} /> : null}
          />
        </OperatorProvider>
      ) : null}

      {layout === "footer" ? (
        <footer className={cn("flex shrink-0 items-center gap-1 border-t px-2 py-2 sm:gap-2 sm:px-4", pageBeat ? "bg-card/50 backdrop-blur-sm" : "bg-card")} data-testid="live-controls" data-layout="footer">
          {shows("songs") && inSet ? (
            <IconButton label={t("sets.previousSong")} onClick={() => previous?.()} disabled={!previous}>
              <ChevronLeft />
            </IconButton>
          ) : null}
          {shows("autoscroll") ? autoscroll({}) : null}
          {shows("textSize") ? <div className="hidden items-center gap-1 sm:flex">{textSizes}</div> : null}
          <p className="hidden flex-1 text-center text-xs text-muted-foreground lg:block">{inSet ? t("live.keys") : t("live.keysAlone")}</p>
          {shows("songs") && inSet ? (
            <button
              type="button"
              onClick={() => next?.()}
              disabled={!next}
              className="ml-auto flex h-10 min-w-0 items-center gap-1 rounded-md border px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0"
              data-testid="live-next"
            >
              <span className="truncate">{song.nextLabel}</span>
              <ChevronRight />
            </button>
          ) : null}
        </footer>
      ) : (
        <FloatingControls
          ref={layout === "floating" && display.controlsPosition !== "right" ? toolbar : undefined}
          layout={layout}
          position={layout === "hidden" ? "bottom-center" : display.controlsPosition}
          opacity={layout === "hidden" ? 1 : display.controlsOpacity}
        >
          {shows("songs") && inSet ? (
            <FloatingButton label={t("sets.previousSong")} onClick={() => previous?.()} disabled={!previous}>
              <ChevronLeft />
            </FloatingButton>
          ) : null}
          {shows("autoscroll") ? autoscroll({ stacked: layout !== "hidden" && display.controlsPosition === "right", className: "min-h-12.5 bg-card/90 shadow-lg backdrop-blur" }) : null}
          {shows("textSize") ? (
            <>
              <FloatingButton label={t("live.smaller")} onClick={() => changeTextSize(-1)} disabled={!!pdf || stepTextSize(textSize, -1) === textSize}>
                <AArrowDown />
              </FloatingButton>
              <FloatingButton label={t("live.bigger")} onClick={() => changeTextSize(1)} disabled={!!pdf || stepTextSize(textSize, 1) === textSize}>
                <AArrowUp />
              </FloatingButton>
            </>
          ) : null}
          {shows("songs") && inSet ? (
            <FloatingButton label={song.nextLabel ?? t("sets.nextSong")} onClick={() => next?.()} disabled={!next} testId="live-next">
              <ChevronRight />
            </FloatingButton>
          ) : null}
        </FloatingControls>
      )}
    </div>
  );
}

type DrawFirst = ComponentProps<typeof ChartWithDiagrams>["drawFirst"];

/** A Live song's chart with its notes (issue #256): the song's own above it, the rest where they're pinned, as Live's Display setting shows them. */
function LiveChartWithNotes({ song, notes: source, chart, display, currentPass, drawFirst }: { song: LiveSong; notes: NonNullable<LiveSong["notes"]>; chart: RenderedChart; display: EffectiveDisplaySettings; currentPass: string | null; drawFirst: DrawFirst }) {
  const { t } = useTranslation();
  // Someone else's new notes: held behind a button, unless Live's Display says at once (issue #263).
  const notes = useChartNotes({ state: useSongNotes(source.context, { hold: display.newNotes === "HOLD" }), chart, document: source.document, show: display.notes, marks: display.noteMarks, style: display.noteStyle, context: source.context });
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">{notes.top}</div>
        <div className="relative flex items-center gap-2">
          {notes.button}
          {/* Over the chart, under the Notes button: its coming takes no room, so nothing moves under the reader. */}
          {notes.incoming ? <div className="absolute top-full right-0 z-10 mt-1.5 whitespace-nowrap shadow-sm">{notes.incoming}</div> : null}
        </div>
      </div>
      <ChartWithDiagrams chart={chart} emptyText={t("sets.noChart")} {...chartDisplayProps(display)} currentPass={currentPass} drawFirst={drawFirst} player={song.player} songVersionId={song.songVersionId} notes={notes.layer} />
      {notes.dialogs}
    </>
  );
}

/**
 * One song of a Live page: its title, key and details, notes, then its
 * chart or PDF, and what happens after it. Stacked (issue #214), only the
 * song being played carries the ids its page is checked by.
 */
function LiveSongSection({
  ref,
  song,
  chart,
  durationSeconds,
  current,
  stacked,
  followed,
  display,
  currentPass,
  drawFirst,
  extraSteps,
  nextSteps,
  onTranspose,
}: {
  ref: (element: HTMLElement | null) => void;
  song: LiveSong;
  chart: RenderedChart | null;
  /** How long it takes (issue #963); null: worked out from its tempo. */
  durationSeconds: number | null;
  current: boolean;
  stacked: boolean;
  /** The next song is stacked under it: the transition goes between them. */
  followed: boolean;
  display: EffectiveDisplaySettings;
  /** The pass being read (the structure bar's): the Words view's cue of the next section, the chart's current section (issue #226). */
  currentPass: string | null;
  /** Stacked, a song under the one played is drawn after it, one above it at once (issue #982). */
  drawFirst: DrawFirst;
  extraSteps: number;
  /** The next song's last-minute transpose, when it's stacked under this one. */
  nextSteps: number;
  /** Null: the key shown, without transposing it (issue #224). */
  onTranspose: ((steps: number) => void) | null;
}) {
  const { t } = useTranslation();
  const pdf = song.reading?.shown ?? null;
  const sheet = !!song.reading?.sheet && !!song.songVersionId;
  const transition = useMemo(() => (song.transition ? transposedTransition(song.transition, extraSteps, nextSteps) : null), [song.transition, extraSteps, nextSteps]);
  const details = [
    ...song.references,
    chart?.tempo ? tempoText(chart.tempo, chart.tempoUnit, chart.timeSignature) : null,
    // How long it lasts, or the guess autoscroll goes by (issue #414).
    chart ? songLengthText(chart, durationSeconds, song.notes?.document) : null,
    song.arrangementName,
  ].filter(Boolean);
  const id = (name: string) => (current ? name : undefined);
  return (
    <section ref={ref} className="flex flex-col in-data-pdf-full-screen:data-full-screen-keep:p-4" data-full-screen-keep={pdf || sheet ? undefined : ""} data-testid="live-song" data-item={song.id} data-current={current ? "" : undefined}>
      {/* The text size takes the chart's own sizes (chords, headings, notes) with it. */}
      {/* Sheet music is drawn at its size instead. A PDF isn't scaled: its pages fit the width (on a phone, edge to edge). */}
      <Scaled by={pdf || sheet ? 1 : display.textSize} className="flex flex-col gap-4">
        {/* With a PDF on a phone, the PDF's own title does: the whole screen for its pages. */}
        <div className={cn("flex items-start justify-between gap-4", pdf && "max-sm:hidden")} data-testid={id("live-song-top")}>
          <div className="min-w-0">
            <h1 className={cn("text-2xl leading-tight font-bold sm:text-3xl", stacked && !current && "text-muted-foreground")}>{song.title}</h1>
            {song.artist ? <p className="text-base text-muted-foreground sm:text-lg">{song.artist}</p> : null}
            {/* The capo, hard to miss (issue #219). */}
            {chart?.capo ? <CapoBadge capo={chart.capo} shapes={chart.capoShapes} className="mt-1" /> : null}
            {details.length > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground" data-testid={id("live-details")}>
                {details.join(" · ")}
              </p>
            ) : null}
          </div>
          {chart?.key && !onTranspose ? (
            <span className="shrink-0 rounded-lg border px-3 py-1 text-2xl font-bold sm:text-3xl" data-testid={id("live-key")}>
              {prettyChord(chart.key)}
            </span>
          ) : null}
          {chart?.key && onTranspose ? <KeyButton musicalKey={chart.key} shift={shiftOf(song.keyShift + extraSteps)} extraSteps={extraSteps} onTranspose={onTranspose} testId={id("live-key")} /> : null}
        </div>
        {song.setNotes.length > 0 ? (
          <div className="flex flex-col gap-1 rounded-md border-l-4 border-primary bg-muted px-3 py-2 text-sm">
            {song.setNotes.map((note, i) => (
              <p key={i} className={note.label ? "whitespace-pre-wrap text-muted-foreground" : "whitespace-pre-wrap"}>
                {note.label ? <span className="font-medium">{note.label}: </span> : null}
                {note.text}
              </p>
            ))}
          </div>
        ) : null}
        {pdf && song.reading ? (
          <PdfPages key={pdf.id} source={() => song.reading!.source(pdf)} name={pdf.filename} className="max-sm:-mx-4" />
        ) : sheet ? (
          <SheetMusicView key={song.id} songVersionId={song.songVersionId!} songId={song.id} files={song.reading!.sheets} open={song.reading!.bytes} playedKey={chart?.key ?? null} steps={song.keyShift + extraSteps} size={display.textSize} notation={display.chordNotation} player={song.player} title={song.title} chart={chart} recordings={song.reading!.files} />
        ) : chart && song.reading?.grid ? (
          // Its chords in bars (issue #238), following the music as the bars row does.
          <ChordGrid songId={song.id} chart={chart} document={song.notes?.document} chordColors={display.chordColors} barsPerRow={display.gridBarsPerRow} emptyText={t("sets.noChart")} />
        ) : chart && song.reading?.drums ? (
          // What a drummer needs (issue #107): the sections, the beat and the words, big.
          <DrumsView songId={song.id} chart={chart} document={song.notes?.document} settings={display} live />
        ) : chart && song.reading?.words ? (
          // Its words laid out for singers (issue #416), at their own size.
          <WordsView songId={song.id} chart={chart} document={song.notes?.document} settings={display.words} currentPass={currentPass} live emptyText={t("sets.noChart")} />
        ) : chart && song.notes ? (
          <LiveChartWithNotes song={song} notes={song.notes} chart={chart} display={display} currentPass={currentPass} drawFirst={drawFirst} />
        ) : chart ? (
          <ChartWithDiagrams chart={chart} emptyText={t("sets.noChart")} {...chartDisplayProps(display)} currentPass={currentPass} drawFirst={drawFirst} player={song.player} songVersionId={song.songVersionId} />
        ) : song.text ? (
          <TextItemSlides text={song.text} />
        ) : song.passage ? (
          <PassageReading passage={song.passage} />
        ) : song.deck ? (
          <DeckItemSlides deck={song.deck} />
        ) : (
          <p className="text-muted-foreground">{t("sets.hiddenSong")}</p>
        )}
        {song.nextLabel !== null && !followed ? <p className="mt-8 border-t pt-4 text-sm font-medium text-muted-foreground">{song.nextLabel}</p> : null}
      </Scaled>
      {transition ? <TransitionBlock song={song} transition={transition} between={followed} display={display} /> : null}
    </section>
  );
}

/**
 * A transition as it's played tonight: the song's last-minute transpose
 * moves where it starts (its key and last chord), the next song's moves
 * where it goes (its key and first chord). Its chords are degrees of the
 * next song's key, so they follow by themselves.
 */
function transposedTransition(transition: SetTransitionView, steps: number, nextSteps: number): SetTransitionView {
  if (steps === 0 && nextSteps === 0) return transition;
  const fromKey = transition.fromKey ? (transposeKey(transition.fromKey, steps) ?? transition.fromKey) : null;
  const toKey = transition.toKey ? (transposeKey(transition.toKey, nextSteps) ?? transition.toKey) : null;
  return {
    ...transition,
    fromKey,
    toKey,
    lastChord: transition.lastChord ? transposeChord(transition.lastChord, steps, fromKey) : transition.lastChord,
    firstChord: transition.firstChord ? transposeChord(transition.firstChord, nextSteps, toKey) : transition.firstChord,
  };
}

/**
 * What happens after a song (issues #199, #10, #214, #217): its symbol and
 * what it says, and for a transition, its chords from the song's last chord
 * to the next one's first - drawn as the player's diagrams, each heard with
 * a tap - which who can change the set changes here. Between two stacked
 * songs, a band across the page.
 */
function TransitionBlock({ song, transition, between, display }: { song: LiveSong; transition: SetTransitionView; between: boolean; display: EffectiveDisplaySettings }) {
  const { t } = useTranslation();
  const [open, setOpen] = useTransitionOpen();
  const chords = transition.chords ?? [];
  const spelled = transition.toKey ? degreeChords(chords, transition.toKey) : chords;
  const isTransition = transition.kind === "TRANSITION";
  const editable = !!song.onTransitionChords;
  // From the song's last chord, through the transition's, into the next one's first.
  const steps: ChordStep[] = [
    ...(transition.lastChord ? [{ chord: transition.lastChord, edge: true, role: "last" }] : []),
    ...(spelled.length > 0 ? spelled.map((chord) => ({ chord, role: "step" })) : [{ chord: null, role: "gap" }]),
    ...(transition.firstChord ? [{ chord: transition.firstChord, edge: true, role: "first" }] : []),
  ];
  return (
    <div
      className={cn("flex flex-col gap-2 text-sm", between ? "my-8 rounded-lg border-2 border-dashed border-primary/50 bg-primary/5 px-4 py-3" : "mt-2")}
      data-testid="live-transition-block"
      data-between={between ? "" : undefined}
    >
      <p className="flex items-center gap-2 font-medium" data-testid="live-transition" data-kind={transition.kind}>
        <TransitionSymbol kind={transition.kind} className="size-4 text-primary" />
        {transitionText(transition, t)}
      </p>
      {isTransition && (chords.length > 0 || editable) ? (
        <>
          {/* Compact: the chords as one row of steps, each heard with a tap; opened, their diagrams and (for who changes the set) the other ways in. */}
          <div className="flex flex-wrap items-start gap-2" data-testid="live-transition-chords">
            <ChordSteps steps={steps} expanded={open} diagrams={display.chordDiagrams} notation={display.chordNotation} player={song.player} musicalKey={transition.toKey} />
            {/* The chosen way in's other variations, a tap away. */}
            {song.onTransitionChords ? (
              <span className="flex h-9 items-center">
                <TransitionVariations
                  fromKey={transition.fromKey}
                  toKey={transition.toKey}
                  lastChord={transition.lastChord}
                  firstChord={transition.firstChord}
                  degrees={chords}
                  onChange={song.onTransitionChords}
                />
              </span>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-9 shrink-0"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-label={open ? t("sets.transitionCollapse") : t(editable ? "sets.transitionExpandEdit" : "sets.transitionExpand")}
              title={open ? t("sets.transitionCollapse") : t(editable ? "sets.transitionExpandEdit" : "sets.transitionExpand")}
              data-testid="live-transition-expand"
            >
              {open ? <ChevronUp /> : editable ? <Settings2 /> : <ChevronDown />}
            </Button>
          </div>
          {open && editable ? (
            <TransitionChordsChooser
              fromKey={transition.fromKey}
              toKey={transition.toKey}
              lastChord={transition.lastChord}
              firstChord={transition.firstChord}
              degrees={chords}
              onChange={song.onTransitionChords!}
              diagrams={display.chordDiagrams}
              notation={display.chordNotation}
              player={song.player}
              framed={false}
              className="max-w-xl rounded-md border bg-background p-3"
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

const TRANSITION_OPEN_KEY = "songverse.live.transitionOpen";

/** Whether Live's transitions are opened (diagrams, the other ways in), on this device: compact unless opened. */
function useTransitionOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(localStorage.getItem(TRANSITION_OPEN_KEY) === "1");
    } catch {
      // Storage blocked: compact.
    }
  }, []);
  return [
    open,
    (next) => {
      setOpen(next);
      try {
        localStorage.setItem(TRANSITION_OPEN_KEY, next ? "1" : "0");
      } catch {
        // Storage blocked: for this page only.
      }
    },
  ];
}

const iconClass =
  "flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-5";

function IconButton({
  label,
  onClick,
  disabled,
  pressed,
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className={iconClass} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick} disabled={disabled} data-testid={testId}>
      {children}
    </button>
  );
}

/** How far the page goes to reach its songs' end: the room below them (the 40vh that lets the last line come up) isn't theirs (issue #199). */
function songDistance(scroller: HTMLElement): number {
  const content = scroller.firstElementChild;
  const room = content ? parseFloat(getComputedStyle(content).paddingBottom) : 0;
  return scroller.scrollHeight - scroller.clientHeight - room;
}

/** How long floating controls stay before fading, or hidden ones before going again. */
const CONTROLS_AWAKE_MS = 4000;
/** Faded floating controls: a faint outline, out of the way of the chart. */
const CONTROLS_FADED = 0.12;

/**
 * Live's controls over the chart (issue #224): round buttons in a corner or
 * along an edge, fading after a few seconds without a touch and back with
 * the next one, or a key. Hidden: nothing, until a tap at the bottom of the
 * screen brings them up for a moment. A faded button doesn't take the tap
 * that wakes it.
 */
function FloatingControls({ ref, layout, position, opacity, children }: { ref?: Ref<HTMLDivElement>; layout: "floating" | "hidden"; position: ControlsPositionValue; opacity: number; children: ReactNode }) {
  const { t } = useTranslation();
  const [awake, setAwake] = useState(layout === "floating");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wake = () => {
    setAwake(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setAwake(false), CONTROLS_AWAKE_MS);
  };
  useEffect(() => {
    if (layout !== "floating") {
      setAwake(false);
      return;
    }
    wake();
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [layout]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const vertical = position === "right";
  const shown = layout === "floating" || awake;
  return (
    <>
      {layout === "hidden" ? (
        // A strip along the bottom: a tap brings the controls up.
        <button type="button" className="absolute inset-x-0 bottom-0 z-20 h-8 opacity-0" aria-label={t("live.showControls")} onClick={wake} data-testid="live-controls-reveal" />
      ) : null}
      {shown ? (
        <div
          ref={ref}
          role="toolbar"
          aria-label={t("live.controls")}
          className={cn(
            "absolute z-30 flex items-center gap-2 transition-opacity duration-500",
            !awake && "pointer-events-none",
            vertical ? "top-[60%] right-3 -translate-y-1/2 flex-col" : "bottom-[max(1rem,env(safe-area-inset-bottom))]",
            position === "bottom-right" && "right-4",
            position === "bottom-left" && "left-4",
            position === "bottom-center" && "left-1/2 -translate-x-1/2",
          )}
          style={{ opacity: awake ? opacity : Math.min(opacity, CONTROLS_FADED) }}
          onPointerDown={layout === "hidden" ? wake : undefined}
          data-testid="live-controls"
          data-layout={layout}
          data-position={position}
          data-faded={awake ? undefined : ""}
        >
          {children}
        </div>
      ) : null}
    </>
  );
}

/** A floating control: round, big enough to hit on stage. */
function FloatingButton({
  label,
  onClick,
  disabled,
  pressed,
  primary = false,
  testId,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  primary?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-full border shadow-lg backdrop-blur disabled:opacity-40 [&_svg]:size-5",
        primary ? "border-primary bg-primary text-primary-foreground" : "bg-card/90 text-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function useFullScreen() {
  const [available, setAvailable] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    setAvailable(document.fullscreenEnabled);
    const onChange = () => setActive(!!document.fullscreenElement);
    onChange();
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  };
  return { available, active, toggle };
}

/**
 * The key the song is played in, top right of it (issue #68): "G", with a
 * subtle "+1" when it's moved from the song's own. Tapping it transposes,
 * for now only: this song, here, until it's left.
 */
function KeyButton({ musicalKey, shift, extraSteps, onTranspose, testId }: { musicalKey: string; shift: number; extraSteps: number; onTranspose: (steps: number) => void; testId?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const shiftText = shift > 0 ? `+${shift}` : shift < 0 ? `−${-shift}` : "";

  // Closed by a tap anywhere else.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={shiftText ? t("live.keyShifted", { key: musicalKey, shift: shiftText }) : t("live.key", { key: musicalKey })}
        className="flex items-baseline gap-0.5 rounded-lg border px-3 py-1 hover:bg-accent"
        data-testid={testId}
      >
        <span className="text-2xl font-bold sm:text-3xl">{prettyChord(musicalKey)}</span>
        {shiftText ? <span className="text-sm text-muted-foreground">{shiftText}</span> : null}
      </button>
      {open ? (
        <div className="absolute top-full right-0 z-20 mt-2 flex w-64 flex-col gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg" data-testid="live-transpose">
          <p className="text-sm font-medium">{t("live.transposeNow")}</p>
          <div className="flex items-center justify-between gap-2">
            <button type="button" className={iconClass} onClick={() => onTranspose(extraSteps - 1)} aria-label={t("live.semitoneDown")}>
              <Minus />
            </button>
            <span className="text-2xl font-bold">{prettyChord(musicalKey)}</span>
            <button type="button" className={iconClass} onClick={() => onTranspose(extraSteps + 1)} aria-label={t("live.semitoneUp")}>
              <Plus />
            </button>
          </div>
          {extraSteps !== 0 ? (
            <button type="button" className="rounded-md border px-3 py-1.5 text-sm hover:bg-accent" onClick={() => onTranspose(0)}>
              {t("live.resetKey")}
            </button>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("live.transposeHint")}</p>
        </div>
      ) : null}
    </div>
  );
}

/**
 * How much room Live's header has (#359), measured on the header itself so
 * an open sidebar counts: `narrow` (a phone: the views in one button, Search
 * in its menu), `medium` (the views as icons) or `wide` (named).
 */
function useHeaderRoom(element: HTMLElement | null): "narrow" | "medium" | "wide" {
  const [room, setRoom] = useState<"narrow" | "medium" | "wide">("narrow");
  useEffect(() => {
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      setRoom(width < 600 ? "narrow" : width < 960 ? "medium" : "wide");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return room;
}

import { composeBuiltInTemplate, deckSlides, nextPassSlide, slidesInOrder, stepSlide, type DeckDocument } from "@oneverse/core";
import type { DeckLook } from "@oneverse/screen/components/deck-slide";
import { PlayedSlide } from "@oneverse/screen/components/played-slide";
import { ScreenStage, type StageSong } from "@oneverse/screen/components/screen-stage";
import { ChevronLeft, ChevronRight, CircleDot, Eraser, Highlighter, Lock, LockOpen, Map as MapIcon, MonitorPlay, PanelRight, Pointer, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { CanvasOverview } from "#/components/canvas-overview";
import { useQuizRuns } from "#/components/quiz-runs";
import { apiClient } from "#/lib/api-client";
import { DeckGoToHere, DeckHtmlHere, DeckPressHere, useDeckPresses, type DeckHtmlControl } from "@oneverse/screen/components/deck-html";

import { DeckLiveHere } from "@oneverse/screen/components/deck-widget";
import { DeckPointingHere } from "@oneverse/screen/components/deck-pointing";
import { showPresses } from "@oneverse/screen/lib/pointing";
import { useSlideStarts } from "@oneverse/screen/lib/slide-starts";
import { usePointing } from "@oneverse/screen/lib/use-pointing";

/** A key an HTML presentation didn't use (a clicker's), pressed here instead. */
function pressKey(key: string) {
  globalThis.document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** How long the controls stay after the pointer last moved. */
const CONTROLS_MS = 2500;
/** With the laser or the highlighter, they come only for a pointer this near the bottom (px). */
const CONTROLS_NEAR_PX = 120;
/** A swipe: this far across, more across than down. */
const SWIPE_PX = 50;

/**
 * A deck played full screen from the editor (issue #679), as the screens
 * draw it: from the chosen slide, hidden ones skipped unless something pressed opens one (issue #844), each slide's
 * animations a click at a time and its transition as it comes (issue #652).
 * Arrows, space, Page Up/Down, a click or a swipe move on; Home and End go to the first and last;
 * B blacks the screen; L holds the laser pointer and H the highlighter (issue #890); O shows the whole canvas (issue #831); Escape stops, back on the slide it stopped at. The
 * presenter's view is the built-in Presenter screen template (issue #682):
 * the slide, the next one, its notes, the clock and the time, as a stage
 * screen shows them.
 */
export function DeckPlayer({ document, look: editorLook, startSlideId, deckId, publicly = false, onClose }: { document: DeckDocument; look: DeckLook; startSlideId: string | null; /** From its public link (issue #905): no presenter's view, and its quizzes aren't started. */ publicly?: boolean; /** Its deck: its editors start the quizzes it shows (issue #700). */ deckId?: string; onClose: (slideId: string | null) => void }) {
  const { t } = useTranslation();
  const shown = document.slides.filter((slide) => !slide.hidden);
  // The deck as screens cut it: a slide a step of its animations (issue #652).
  // A Quiz slide is a slide a step of its quiz (issue #649).
  const cut = useMemo(() => deckSlides({ ...document, quizzes: editorLook.quizzes }), [document, editorLook.quizzes]);
  const [index, setIndex] = useState(() => {
    const all = document.slides.findIndex((slide) => slide.id === startSlideId);
    // A hidden slide chosen: the next one shown.
    const at = shown.findIndex((slide) => document.slides.indexOf(slide) >= all);
    return Math.max(0, cut.findIndex((one) => one.passIndex === Math.max(0, at)));
  });
  const [presenter, setPresenter] = useState(false);
  const [black, setBlack] = useState(false);
  // The deck's canvas, all of it (issue #831); "closing", on its way back to the slide.
  const [overview, setOverview] = useState<"open" | "closing" | null>(null);
  const [controls, setControls] = useState(true);
  const [started] = useState(() => Date.now());
  const presenterTheme = useMemo(() => composeBuiltInTemplate("presenter")!, []);
  const box = useRef<HTMLDivElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // A swipe isn't also a click.
  const swiped = useRef(false);
  const at = cut[index];
  // Its quizzes played with phones (issue #700): a run each, moved with the slides.
  const quizRuns = useQuizRuns(document, publicly ? undefined : editorLook.quizzes, deckId, at);
  // As screens draw it: an empty box or place for a picture (a page template's, issue #680) not drawn.
  const look = useMemo(() => ({ ...editorLook, placeholders: false, quizRuns }), [editorLook, quizRuns]);
  const song = useMemo<StageSong>(() => ({ key: "playing", title: "", slides: cut, deck: { document, look } }), [cut, document, look]);
  const current = document.slides.find((slide) => slide.id === at?.deck?.slideId) ?? null;
  // The Quiz slide's run, to close joining (issue #783): told it changed, useQuizRuns reads it again.
  const quizRun = current?.quiz ? quizRuns[current.quiz.quizId] : undefined;
  // What a slide's widgets count from (issue #911): when each slide came up.
  const slideStarts = useSlideStarts(current?.id ?? null);
  const live = useMemo(() => ({ itemStartedAt: started, slideStarts }), [started, slideStarts]);
  const last = slidesInOrder(cut) - 1;
  // Past a hidden slide something pressed opened (issue #844), these go back among the others.
  const next = stepSlide(cut, index, 1);
  const previous = stepSlide(cut, index, -1);
  // The next slide, past the rest of this one's steps.
  const nextSlide = nextPassSlide(cut, index);

  // An HTML presentation (issue #768) is played under the hand: another of its pages gone to is that step; the keys it doesn't use move the slides.
  const placeRef = useRef({ cut, slideId: at?.deck?.slideId });
  placeRef.current = { cut, slideId: at?.deck?.slideId };
  const htmlControl = useMemo<DeckHtmlControl>(
    () => ({
      interactive: true,
      onPage: (page) => {
        const { cut, slideId } = placeRef.current;
        const to = cut.findIndex((one) => one.deck?.slideId === slideId && (one.deck?.step ?? 0) === page);
        if (to >= 0) setIndex(to);
      },
      onKey: pressKey,
    }),
    [],
  );
  // Something on the slide that goes to another one: to its first step.
  const goToSlide = useCallback((slideId: string) => {
    const to = placeRef.current.cut.findIndex((one) => one.deck?.slideId === slideId);
    if (to >= 0) setIndex(to);
  }, []);
  // Something on it that starts an animation (issue #832).
  const { lists, press } = useDeckPresses(current?.id);
  const pressing = useMemo(() => ({ lists, onPress: press }), [lists, press]);
  const { here: pointed, tool, pick, wipe } = usePointing();
  const pressesShown = showPresses.use();
  const close = useCallback(() => onClose(current?.id ?? startSlideId), [onClose, current?.id, startSlideId]);
  const go = useCallback((to: number | null) => {
    setBlack(false);
    if (to !== null) setIndex(to);
  }, []);

  // Full screen where the browser allows it; leaving it stops playing.
  useEffect(() => {
    const element = box.current;
    if (element?.requestFullscreen && !globalThis.document.fullscreenElement) element.requestFullscreen().catch(() => undefined);
    const left = () => {
      if (!globalThis.document.fullscreenElement) close();
    };
    globalThis.document.addEventListener("fullscreenchange", left);
    return () => globalThis.document.removeEventListener("fullscreenchange", left);
  }, [close]);
  useEffect(
    () => () => {
      if (globalThis.document.fullscreenElement) void globalThis.document.exitFullscreen().catch(() => undefined);
    },
    [],
  );

  const toggleOverview = useCallback(() => {
    setBlack(false);
    setPresenter(false);
    setOverview((now) => (now ? "closing" : "open"));
  }, []);
  // A slide pressed on the canvas: shown from its first step, already flown to.
  const fromOverview = (slideId: string) => {
    if (slideId !== current?.id) goToSlide(slideId);
    setOverview(null);
  };

  // The keys, ahead of the editor's.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const key = event.key;
      // On the canvas, a key that chooses a slide is the slide's; one that moves on goes back to where it was.
      if (overview && (key === "Enter" || key === " " || key === "Tab")) return event.stopImmediatePropagation();
      const action: (() => void) | null =
        key === "ArrowRight" || key === "ArrowDown" || key === "PageDown" || key === " " || key === "Enter" || key === "n" || key === "N"
          ? overview
            ? toggleOverview
            : () => go(next)
          : key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp" || key === "Backspace" || key === "p" || key === "P"
            ? overview
              ? toggleOverview
              : () => go(previous)
            : key === "Home"
              ? () => go(0)
              : key === "End"
                ? () => go(Math.max(0, last))
                : key === "b" || key === "B" || key === "."
                  ? () => setBlack((on) => !on)
                  : key === "o" || key === "O"
                    ? toggleOverview
                    : (key === "l" || key === "L" || key === "h" || key === "H") && !overview && !presenter
                      ? () => pick(key.toLowerCase() === "l" ? "laser" : "highlighter")
                    : key === "Escape" && tool
                      ? () => pick(null)
                    : key === "Escape"
                      ? overview
                        ? toggleOverview
                        : close
                      : null;
      if (!action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [go, next, previous, last, close, overview, presenter, toggleOverview, tool]);

  // A slide that moves on by itself (its `seconds`, PowerPoint's "After"), from its last step; not while blacked out.
  const advance = black || overview ? undefined : at?.deck?.advance;
  useEffect(() => {
    if (advance === undefined || next === null) return;
    const timer = setTimeout(() => go(next), Math.max(0, advance) * 1000);
    return () => clearTimeout(timer);
  }, [advance, index, next, go]);

  const moved = (event?: PointerEvent) => {
    if (tool && event && event.clientY < window.innerHeight - CONTROLS_NEAR_PX) return setControls(false);
    setControls(true);
    if (hide.current) clearTimeout(hide.current);
    hide.current = setTimeout(() => setControls(false), CONTROLS_MS);
  };
  useEffect(() => {
    moved();
    return () => {
      if (hide.current) clearTimeout(hide.current);
    };
  }, []);

  const stage = (
    <div
      className="relative h-full w-full cursor-pointer select-none"
      onClick={() => {
        if (swiped.current) swiped.current = false;
        // A tool in hand never moves the slides, beside the slide either.
        else if (!tool) go(next);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse" && !tool) swipe.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const from = swipe.current;
        swipe.current = null;
        if (!from) return;
        const dx = event.clientX - from.x;
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - from.y)) {
          swiped.current = true;
          go(dx < 0 ? next : previous);
        }
      }}
      data-testid="deck-player-stage"
      data-index={index}
      data-slide-id={current?.id}
      data-step={at?.deck?.step}
      data-black={black || undefined}
    >
      {current && !black ? (
        <DeckHtmlHere.Provider value={htmlControl}>
          <DeckGoToHere.Provider value={goToSlide}>
            <DeckPressHere.Provider value={pressing}>
            <DeckPointingHere.Provider value={pointed}>
            <DeckLiveHere.Provider value={live}>
            {overview ? <CanvasOverview document={document} look={look} slideId={current.id} step={at?.deck?.step ?? 0} closing={overview === "closing"} onChosen={fromOverview} /> : <PlayedSlide document={document} slide={current} step={at?.deck?.step ?? 0} look={look} />}
            </DeckLiveHere.Provider>
            </DeckPointingHere.Provider>
            </DeckPressHere.Provider>
          </DeckGoToHere.Provider>
        </DeckHtmlHere.Provider>
      ) : null}
    </div>
  );
  return (
    <div ref={box} className="fixed inset-0 z-50 flex bg-black text-white" onPointerMove={moved} onPointerDown={moved} role="dialog" aria-modal aria-label={t("slidesApp.playing")} data-testid="deck-player" data-presenter={presenter || undefined}>
      {presenter ? (
        // The Presenter template (issue #682), as a stage screen draws it; a click on it moves on too.
        <div className="relative h-full w-full cursor-pointer" onClick={() => go(next)} data-testid="deck-player-presenter" data-index={index} data-slide-id={current?.id}>
          <ScreenStage className="absolute inset-0" theme={presenterTheme} song={song} slide={index} black={black} live={live} />
        </div>
      ) : (
        stage
      )}
      <div className={cn("absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-sm shadow-lg ring-1 ring-white/10 transition-opacity", controls ? "opacity-100" : "pointer-events-none opacity-0")} data-testid="deck-player-controls">
        <Control label={t("slidesApp.playPrevious")} onClick={() => go(previous)} disabled={previous === null} testId="deck-player-previous">
          <ChevronLeft />
        </Control>
        <span className="px-2 tabular-nums">{at?.aside ? t("screens.hiddenSlide") : t("slidesApp.playCount", { n: (at?.passIndex ?? 0) + 1, count: shown.length })}</span>
        <Control label={t("slidesApp.playNextSlide")} onClick={() => go(nextSlide ?? Math.max(0, last))} disabled={next === null} testId="deck-player-next-slide">
          <ChevronRight />
        </Control>
        <span className="mx-1 h-5 w-px bg-white/20" />
        {quizRun ? (
          <Control label={t(quizRun.joiningClosed ? "screens.operator.quiz.openJoining" : "screens.operator.quiz.closeJoining")} onClick={() => void apiClient.quizRunJoining(quizRun.id, { open: quizRun.joiningClosed }).catch(() => undefined)} testId="deck-player-joining">
            {quizRun.joiningClosed ? <LockOpen /> : <Lock />}
          </Control>
        ) : null}
        <Control label={t("slidesApp.canvas.overview")} onClick={toggleOverview} pressed={overview === "open"} testId="deck-player-overview-toggle">
          <MapIcon />
        </Control>
        {!presenter && !overview ? (
          <>
            <Control label={t("screens.pointing.laser")} onClick={() => pick("laser")} pressed={tool === "laser"} testId="deck-player-laser">
              <Pointer />
            </Control>
            <Control label={t("screens.pointing.highlighter")} onClick={() => pick("highlighter")} pressed={tool === "highlighter"} testId="deck-player-highlighter">
              <Highlighter />
            </Control>
            {wipe ? (
              <Control label={t("screens.pointing.wipe")} onClick={wipe} testId="deck-player-wipe">
                <Eraser />
              </Control>
            ) : null}
            <Control label={t("screens.pointing.presses")} onClick={() => showPresses.set(!pressesShown)} pressed={pressesShown} testId="deck-player-presses">
              <CircleDot />
            </Control>
          </>
        ) : null}
        {publicly ? null : (
          <Control label={presenter ? t("slidesApp.playAudience") : t("slidesApp.playPresenter")} onClick={() => setPresenter((on) => !on)} pressed={presenter} testId="deck-player-presenter-toggle">
            {presenter ? <MonitorPlay /> : <PanelRight />}
          </Control>
        )}
        <Control label={t("slidesApp.playStop")} onClick={close} testId="deck-player-close">
          <X />
        </Control>
      </div>
    </div>
  );
}

function Control({ label, onClick, disabled, pressed, testId, children }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; testId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      className={cn("grid size-9 place-items-center rounded-full hover:bg-white/15 disabled:opacity-30 [&_svg]:size-5", pressed && "bg-white/20")}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      data-testid={testId}
    >
      {children}
    </button>
  );
}

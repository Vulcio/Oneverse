import { composeBuiltInTemplate, deckSlides, type DeckDocument, type DeckSlide, type DeckTransition } from "@oneverse/core";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { ScreenStage, type StageSong } from "@oneverse/screen/components/screen-stage";
import { ChevronLeft, ChevronRight, Lock, LockOpen, MonitorPlay, PanelRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";
import { useQuizRuns } from "#/components/quiz-runs";
import { apiClient } from "#/lib/api-client";
import { DeckGoToHere, DeckHtmlHere, type DeckHtmlControl } from "@oneverse/screen/components/deck-html";

/** A key an HTML presentation didn't use (a clicker's), pressed here instead. */
function pressKey(key: string) {
  globalThis.document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** How long the controls stay after the pointer last moved. */
const CONTROLS_MS = 2500;
/** A swipe: this far across, more across than down. */
const SWIPE_PX = 50;

/**
 * A deck played full screen from the editor (issue #679), as the screens
 * draw it: from the chosen slide, hidden ones skipped, each slide's
 * animations a click at a time and its transition as it comes (issue #652).
 * Arrows, space, Page Up/Down, a click or a swipe move on; Home and End go to the first and last;
 * B blacks the screen; Escape stops, back on the slide it stopped at. The
 * presenter's view is the built-in Presenter screen template (issue #682):
 * the slide, the next one, its notes, the clock and the time, as a stage
 * screen shows them.
 */
export function DeckPlayer({ document, look: editorLook, startSlideId, deckId, onClose }: { document: DeckDocument; look: DeckLook; startSlideId: string | null; /** Its deck: its editors start the quizzes it shows (issue #700). */ deckId?: string; onClose: (slideId: string | null) => void }) {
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
  const [controls, setControls] = useState(true);
  const [started] = useState(() => Date.now());
  const presenterTheme = useMemo(() => composeBuiltInTemplate("presenter")!, []);
  const live = useMemo(() => ({ itemStartedAt: started }), [started]);
  const box = useRef<HTMLDivElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // A swipe isn't also a click.
  const swiped = useRef(false);
  const at = cut[index];
  // Its quizzes played with phones (issue #700): a run each, moved with the slides.
  const quizRuns = useQuizRuns(document, editorLook.quizzes, deckId, at);
  // As screens draw it: an empty box or place for a picture (a page template's, issue #680) not drawn.
  const look = useMemo(() => ({ ...editorLook, placeholders: false, quizRuns }), [editorLook, quizRuns]);
  const song = useMemo<StageSong>(() => ({ key: "playing", title: "", slides: cut, deck: { document, look } }), [cut, document, look]);
  const current = at ? (shown[at.passIndex] ?? null) : null;
  // The Quiz slide's run, to close joining (issue #783): told it changed, useQuizRuns reads it again.
  const quizRun = current?.quiz ? quizRuns[current.quiz.quizId] : undefined;
  const last = cut.length - 1;
  // The next slide, past the rest of this one's steps.
  const nextSlide = cut.findIndex((one, i) => i > index && one.passIndex !== at?.passIndex);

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
  const close = useCallback(() => onClose(current?.id ?? startSlideId), [onClose, current?.id, startSlideId]);
  const go = useCallback((to: number) => {
    setBlack(false);
    setIndex(() => Math.min(Math.max(0, to), Math.max(0, last)));
  }, [last]);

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

  // The keys, ahead of the editor's.
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      const key = event.key;
      const action: (() => void) | null =
        key === "ArrowRight" || key === "ArrowDown" || key === "PageDown" || key === " " || key === "Enter" || key === "n" || key === "N"
          ? () => go(index + 1)
          : key === "ArrowLeft" || key === "ArrowUp" || key === "PageUp" || key === "Backspace" || key === "p" || key === "P"
            ? () => go(index - 1)
            : key === "Home"
              ? () => go(0)
              : key === "End"
                ? () => go(last)
                : key === "b" || key === "B" || key === "."
                  ? () => setBlack((on) => !on)
                  : key === "Escape"
                    ? close
                    : null;
      if (!action) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    };
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  }, [go, index, last, close]);

  // A slide that moves on by itself (its `seconds`, PowerPoint's "After"), from its last step; not while blacked out.
  const advance = black ? undefined : at?.deck?.advance;
  useEffect(() => {
    if (advance === undefined || index >= last) return;
    const timer = setTimeout(() => go(index + 1), Math.max(0, advance) * 1000);
    return () => clearTimeout(timer);
  }, [advance, index, last, go]);

  const moved = () => {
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
        else go(index + 1);
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") swipe.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={(event) => {
        const from = swipe.current;
        swipe.current = null;
        if (!from) return;
        const dx = event.clientX - from.x;
        if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(event.clientY - from.y)) {
          swiped.current = true;
          go(index + (dx < 0 ? 1 : -1));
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
            <PlayedSlide document={document} slide={current} step={at?.deck?.step ?? 0} look={look} />
          </DeckGoToHere.Provider>
        </DeckHtmlHere.Provider>
      ) : null}
    </div>
  );
  return (
    <div ref={box} className="fixed inset-0 z-50 flex bg-black text-white" onPointerMove={moved} role="dialog" aria-modal aria-label={t("slidesApp.playing")} data-testid="deck-player" data-presenter={presenter || undefined}>
      {presenter ? (
        // The Presenter template (issue #682), as a stage screen draws it; a click on it moves on too.
        <div className="relative h-full w-full cursor-pointer" onClick={() => go(index + 1)} data-testid="deck-player-presenter" data-index={index} data-slide-id={current?.id}>
          <ScreenStage className="absolute inset-0" theme={presenterTheme} song={song} slide={index} black={black} live={live} />
        </div>
      ) : (
        stage
      )}
      <div className={cn("absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-sm shadow-lg ring-1 ring-white/10 transition-opacity", controls ? "opacity-100" : "pointer-events-none opacity-0")} data-testid="deck-player-controls">
        <Control label={t("slidesApp.playPrevious")} onClick={() => go(index - 1)} disabled={index === 0} testId="deck-player-previous">
          <ChevronLeft />
        </Control>
        <span className="px-2 tabular-nums">{t("slidesApp.playCount", { n: (at?.passIndex ?? 0) + 1, count: shown.length })}</span>
        <Control label={t("slidesApp.playNextSlide")} onClick={() => go(nextSlide < 0 ? last : nextSlide)} disabled={index >= last} testId="deck-player-next-slide">
          <ChevronRight />
        </Control>
        <span className="mx-1 h-5 w-px bg-white/20" />
        {quizRun ? (
          <Control label={t(quizRun.joiningClosed ? "screens.operator.quiz.openJoining" : "screens.operator.quiz.closeJoining")} onClick={() => void apiClient.quizRunJoining(quizRun.id, { open: quizRun.joiningClosed }).catch(() => undefined)} testId="deck-player-joining">
            {quizRun.joiningClosed ? <LockOpen /> : <Lock />}
          </Control>
        ) : null}
        <Control label={presenter ? t("slidesApp.playAudience") : t("slidesApp.playPresenter")} onClick={() => setPresenter((on) => !on)} pressed={presenter} testId="deck-player-presenter-toggle">
          {presenter ? <MonitorPlay /> : <PanelRight />}
        </Control>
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

/**
 * The slide being played: at its step, its animations playing as they come,
 * and over the slide before it with its transition when it has one (issue
 * #652); otherwise a cut, as before.
 */
function PlayedSlide({ document, slide, step, look }: { document: DeckDocument; slide: DeckSlide; step: number | undefined; look: DeckLook }) {
  const [leaving, setLeaving] = useState<{ slide: DeckSlide; step: number | undefined; transition: DeckTransition } | null>(null);
  const was = useRef({ slide, step });
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { slide, step };
    if (before.slide.id === slide.id) return;
    const transition = slide.transition;
    if (!transition || transition.effect === "none" || transition.duration === 0) return setLeaving(null);
    setLeaving({ slide: before.slide, step: before.step, transition });
    const timer = setTimeout(() => setLeaving(null), transition.duration * 1000 + 50);
    return () => clearTimeout(timer);
  }, [slide.id]);
  useLayoutEffect(() => {
    was.current.step = step;
  }, [step]);
  return (
    <>
      {leaving ? <DeckSlideView key={`${leaving.slide.id}-out`} deck={document} slide={leaving.slide} look={look} phase="out" step={leaving.step} transition={leaving.transition} morphWith={slide} /> : null}
      <DeckSlideView key={slide.id} deck={document} slide={slide} look={look} phase={leaving ? "in" : "still"} step={step} animate wait={leaving ? leaving.transition.duration * 1000 : 0} transition={leaving?.transition} morphWith={leaving?.slide} />
    </>
  );
}

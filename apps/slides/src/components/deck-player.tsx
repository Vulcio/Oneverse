import { deckSlideName, type DeckDocument } from "@oneverse/core";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { ChevronLeft, ChevronRight, MonitorPlay, PanelRight, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";

/** How long the controls stay after the pointer last moved. */
const CONTROLS_MS = 2500;
/** A swipe: this far across, more across than down. */
const SWIPE_PX = 50;

/**
 * A deck played full screen from the editor (issue #679), as the screens
 * draw it: from the chosen slide, hidden ones skipped. Arrows, space, Page
 * Up/Down, a click or a swipe move on; Home and End go to the first and last;
 * B blacks the screen; Escape stops, back on the slide it stopped at. With
 * the presenter's view, the next slide, the notes and the time are beside it.
 */
export function DeckPlayer({ document, look, startSlideId, onClose }: { document: DeckDocument; look: DeckLook; startSlideId: string | null; onClose: (slideId: string | null) => void }) {
  const { t } = useTranslation();
  const shown = document.slides.filter((slide) => !slide.hidden);
  const [index, setIndex] = useState(() => {
    const all = document.slides.findIndex((slide) => slide.id === startSlideId);
    // A hidden slide chosen: the next one shown.
    const at = shown.findIndex((slide) => document.slides.indexOf(slide) >= all);
    return Math.max(0, at);
  });
  const [presenter, setPresenter] = useState(false);
  const [black, setBlack] = useState(false);
  const [controls, setControls] = useState(true);
  const [started] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const box = useRef<HTMLDivElement>(null);
  const hide = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // A swipe isn't also a click.
  const swiped = useRef(false);
  const current = shown[index] ?? null;
  const next = shown[index + 1] ?? null;
  const last = shown.length - 1;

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

  // The presenter's clock.
  useEffect(() => {
    if (!presenter) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [presenter]);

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
      data-black={black || undefined}
    >
      {current && !black ? <DeckSlideView key={current.id} deck={document} slide={current} look={look} /> : null}
    </div>
  );
  const elapsed = Math.max(0, Math.floor((now - started) / 1000));
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;

  return (
    <div ref={box} className="fixed inset-0 z-50 flex bg-black text-white" onPointerMove={moved} role="dialog" aria-modal aria-label={t("slidesApp.playing")} data-testid="deck-player" data-presenter={presenter || undefined}>
      {presenter ? (
        <div className="grid h-full w-full grid-cols-[1fr_22rem] gap-4 p-4">
          <div className="relative min-h-0 overflow-hidden rounded-md border border-white/10">{stage}</div>
          <aside className="flex min-h-0 flex-col gap-3" data-testid="deck-player-presenter">
            <div className="flex items-baseline justify-between text-sm text-white/70">
              <span data-testid="deck-player-count">{t("slidesApp.playCount", { n: index + 1, count: shown.length })}</span>
              <span className="font-mono text-2xl text-white tabular-nums" data-testid="deck-player-clock">
                {clock}
              </span>
            </div>
            <p className="text-xs tracking-wide text-white/50 uppercase">{t("slidesApp.playNext")}</p>
            <div className="relative aspect-video overflow-hidden rounded border border-white/10 bg-black" data-testid="deck-player-next">
              {next ? <DeckSlideView deck={document} slide={next} look={look} /> : <span className="absolute inset-0 grid place-items-center text-sm text-white/50">{t("slidesApp.playEnd")}</span>}
            </div>
            {next ? <p className="truncate text-xs text-white/60">{deckSlideName(next, t("slidesApp.slide", { n: index + 2 }))}</p> : null}
            <p className="text-xs tracking-wide text-white/50 uppercase">{t("slidesApp.notes")}</p>
            <div className="min-h-0 flex-1 overflow-y-auto text-lg leading-relaxed whitespace-pre-line" data-testid="deck-player-notes">
              {current?.notes || <span className="text-white/40">{t("slidesApp.playNoNotes")}</span>}
            </div>
          </aside>
        </div>
      ) : (
        stage
      )}
      <div className={cn("absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/70 px-2 py-1 text-sm shadow-lg ring-1 ring-white/10 transition-opacity", controls ? "opacity-100" : "pointer-events-none opacity-0")} data-testid="deck-player-controls">
        <Control label={t("slidesApp.playPrevious")} onClick={() => go(index - 1)} disabled={index === 0} testId="deck-player-previous">
          <ChevronLeft />
        </Control>
        <span className="px-2 tabular-nums">{t("slidesApp.playCount", { n: index + 1, count: shown.length })}</span>
        <Control label={t("slidesApp.playNextSlide")} onClick={() => go(index + 1)} disabled={index >= last} testId="deck-player-next-slide">
          <ChevronRight />
        </Control>
        <span className="mx-1 h-5 w-px bg-white/20" />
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

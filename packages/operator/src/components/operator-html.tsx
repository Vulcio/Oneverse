import { HTML_DECK_LIMITS, htmlActsFollow, type DeckSlide, type HtmlAct, type SetItemDeck, type SyncPresenting } from "@oneverse/core";
import { DeckGoToHere, DeckHtmlHere, DeckPressHere, useDeckPresses, type DeckHtmlControl, type DeckPressing } from "@oneverse/screen/components/deck-html";
import { DeckSlideView } from "@oneverse/screen/components/deck-slide";
import { CircleDot, Eraser, Highlighter, Maximize2, MousePointerClick, Pointer } from "lucide-react";
import { Button } from "@oneverse/ui/components/button";
import { DeckPointingHere } from "@oneverse/screen/components/deck-pointing";
import { showPresses } from "@oneverse/screen/lib/pointing";
import type { usePointing } from "@oneverse/screen/lib/use-pointing";
import { cn } from "@oneverse/ui/lib/utils";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

/** A key an HTML presentation didn't use (a clicker's), pressed here instead: the console's keys move the slides. */
function pressKey(key: string) {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

export type PanelPointing = ReturnType<typeof usePointing>;

/** The laser pointer and the highlighter for the slide shown under it (issue #890), and whether presses show on the screens. */
function PointerTools({ pointing: { tool, pick, wipe } }: { pointing: PanelPointing }) {
  const { t } = useTranslation();
  const shown = showPresses.use();
  const tools = [
    { label: t("screens.pointing.laser"), on: tool === "laser", press: () => pick("laser"), icon: <Pointer />, testId: "operator-laser" },
    { label: t("screens.pointing.highlighter"), on: tool === "highlighter", press: () => pick("highlighter"), icon: <Highlighter />, testId: "operator-highlighter" },
    ...(wipe ? [{ label: t("screens.pointing.wipe"), on: undefined, press: wipe, icon: <Eraser />, testId: "operator-wipe" }] : []),
    { label: t("screens.pointing.presses"), on: shown, press: () => showPresses.set(!shown), icon: <CircleDot />, testId: "operator-presses" },
  ];
  return (
    <div className="ml-auto flex shrink-0 gap-1">
      {tools.map(({ label, on, press, icon, testId }) => (
        <Button key={testId} size="icon" variant={on ? "secondary" : "ghost"} className="size-8" aria-label={label} title={label} aria-pressed={on} onClick={press} data-testid={testId}>
          {icon}
        </Button>
      ))}
    </div>
  );
}

/** For an HTML piece on a slide (issue #832): the keys it doesn't use still move the slides. */
const KEYS_ONLY: DeckHtmlControl = { onKey: pressKey };

/**
 * An HTML presentation's page on the screens (issue #768), under the
 * presenter's finger or mouse: another of its pages they go to is presented,
 * and what they tap or type there the screens do too.
 */
export function HtmlPanel({ onFull, ...page }: HtmlPageProps & { /** Shows it as large as the device (issue #1025). */ onFull?: () => void }) {
  const { t } = useTranslation();
  const { canPresent, pointing } = page;
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3" data-testid="operator-html">
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <MousePointerClick className="size-4 shrink-0" aria-hidden />
        {canPresent ? t("screens.operator.html.live") : t("screens.operator.html.watch")}
        {pointing ? <PointerTools pointing={pointing} /> : null}
        {onFull ? (
          <Button size="icon" variant="ghost" className={cn("size-8", !pointing && "ml-auto")} aria-label={t("screens.operator.tablet.full")} title={t("screens.operator.tablet.full")} onClick={onFull} data-testid="operator-html-full">
            <Maximize2 />
          </Button>
        ) : null}
      </div>
      <HtmlPage {...page} className="w-full rounded-md" />
    </section>
  );
}

interface HtmlPageProps {
  deck: SetItemDeck;
  slide: DeckSlide;
  step: number;
  presenting: SyncPresenting;
  canPresent: boolean;
  pointing: PanelPointing | null;
  onPage: (page: number) => void;
  onPresent: (presenting: SyncPresenting) => void;
}

/** The page itself, alone: in its panel, or most of a tablet (issue #1025). */
export function HtmlPage({ deck, slide, step, presenting, canPresent, pointing, onPage, onPresent, className }: HtmlPageProps & { className?: string }) {
  // What was sent from here, ahead of the session's answer, so quick taps aren't lost.
  const mine = useRef<{ key: string; acts: HtmlAct[] }>({ key: "", acts: [] });
  const key = `${presenting.itemId}:${presenting.slide}`;
  const latest = useRef({ presenting, onPage, onPresent });
  latest.current = { presenting, onPage, onPresent };
  const control = useMemo<DeckHtmlControl>(
    () => ({
      interactive: canPresent,
      onPage: (page) => latest.current.onPage(page),
      onAct: (act) => {
        const { presenting } = latest.current;
        const here = `${presenting.itemId}:${presenting.slide}`;
        const known = presenting.acts ?? [];
        const sent = mine.current.key === here && htmlActsFollow(known, mine.current.acts) ? mine.current.acts : known;
        if (sent.length >= HTML_DECK_LIMITS.acts) return;
        const acts = [...sent, act];
        mine.current = { key: here, acts };
        latest.current.onPresent({ ...presenting, acts });
      },
      onKey: pressKey,
    }),
    [canPresent],
  );
  if (mine.current.key !== key) mine.current = { key, acts: [] };
  const { width, height } = deck.document.size;
  return (
    <div className={cn("relative overflow-hidden bg-black", className)} style={{ aspectRatio: `${width} / ${height}` }}>
      <DeckHtmlHere.Provider value={control}>
        <DeckPointingHere.Provider value={pointing?.here ?? null}>
          <DeckSlideView deck={deck.document} slide={slide} look={{ files: deck.files, brand: deck.brand ?? null }} step={step} />
        </DeckPointingHere.Provider>
      </DeckHtmlHere.Provider>
    </div>
  );
}

/**
 * A slide on the screens with something on it to press: what goes to another
 * slide (issue #768), which is presented, and what starts animations (issue
 * #832), played on the screens, or an HTML piece touched live.
 */
export function LinksPanel({ deck, slide, step, steps, words, pointing, presenting, onSlide, onPresent }: { deck: SetItemDeck; slide: DeckSlide; step: number; /** Its first and last steps among the item's slides. */ steps?: [from: number, to: number]; /** What it says above, for whoever may present. */ words?: string; pointing?: PanelPointing | null; presenting?: SyncPresenting | null; onSlide: ((slideId: string) => void) | null; onPresent?: ((presenting: SyncPresenting) => void) | null }) {
  const { t } = useTranslation();
  const { width, height } = deck.document.size;
  const { lists, press } = useDeckPresses(slide.id, presenting?.pressed);
  const latest = useRef({ presenting, onPresent, steps });
  latest.current = { presenting, onPresent, steps };
  const pressable = !!onPresent && !!presenting;
  const pressing = useMemo<DeckPressing>(
    () => ({
      lists,
      onPress: pressable
        ? (on, step, act) => {
            const list = press(on, step, act);
            const { presenting, onPresent, steps } = latest.current;
            if (list && presenting && onPresent && steps) onPresent({ ...presenting, pressed: { slide: slide.id, from: steps[0], to: steps[1], list: [...list] } });
          }
        : null,
    }),
    [lists, press, pressable, slide.id],
  );
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3" data-testid="operator-links">
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <MousePointerClick className="size-4 shrink-0" aria-hidden />
        {onSlide ? (words ?? t("screens.operator.links.live")) : t("screens.operator.html.watch")}
        {pointing ? <PointerTools pointing={pointing} /> : null}
      </div>
      <div className="relative w-full overflow-hidden rounded-md bg-black" style={{ aspectRatio: `${width} / ${height}` }}>
        <DeckHtmlHere.Provider value={KEYS_ONLY}>
        <DeckGoToHere.Provider value={onSlide}>
          <DeckPressHere.Provider value={pressing}>
          <DeckPointingHere.Provider value={pointing?.here ?? null}>
          <DeckSlideView deck={deck.document} slide={slide} look={{ files: deck.files, brand: deck.brand ?? null, passages: deck.passages, calendars: deck.calendars, quizzes: deck.quizzes }} step={step} />
          </DeckPointingHere.Provider>
          </DeckPressHere.Provider>
        </DeckGoToHere.Provider>
        </DeckHtmlHere.Provider>
      </div>
    </section>
  );
}

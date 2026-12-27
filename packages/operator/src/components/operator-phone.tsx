import { autoProgress, formatTimer, passName, setItemDeck } from "@oneverse/core";
import { ChevronLeft, LayoutGrid, Timer } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@oneverse/ui/components/sheet";
import { cn } from "@oneverse/ui/lib/utils";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { useOperatorHost } from "../host";
import { useAutoHere } from "../lib/auto-here";
import { useConsole, viewOf } from "../lib/console";
import type { OperatorTool } from "../lib/display-options";
import { ContinueOnPulse } from "./continue-on-pulse";
import { MediaControls } from "./media-controls";
import { MovesOn } from "./moves-on";
import { BackButton, BlackButton, NextButton, useForwardSaid, WordsButton } from "./operator-bar";
import { WhoControl } from "./operator-header";
import { LivePicture, usePlaceSaid } from "./operator-program";
import type { OperatorItem } from "./operator-rundown";
import { LivePanels, LockedSaid, NoWords, SlideMark, slideOutline, useStepLabel } from "./operator-slides";
import { LeftOn, ToolContent, ToolIcon, useRunningTime, useTools } from "./operator-tools";
import { PhoneSharingButton } from "./phone-sharing";
import { ProgressOutline } from "./progress-outline";

/**
 * The console on a phone (issue #1025), always Simple: what's on the screens
 * small on top, the whole set as one list, a row a slide, and what's pressed
 * all the time under the thumb. A slide of the item on the screens goes up at
 * once; one further away is looked at, then sent. Turned sideways, a clicker.
 */
export function PhoneConsole({ back, sideways }: { back?: ReactNode; sideways: boolean }) {
  const { t, i18n } = useTranslation();
  const { copy, items, moves, itemId, onLook } = useConsole();
  const { present, phones } = useOperatorHost();
  const [tools, setTools] = useState<OperatorTool | "all" | null>(null);
  const said = usePlaceSaid();
  const { presenting } = moves;
  const list = useRef<HTMLDivElement>(null);
  const goTo = (id: string) => list.current?.querySelector(`[data-heading="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  // The slide on the screens stays in sight, a little under the top, as the set goes on.
  const at = presenting ? `${presenting.itemId}:${presenting.slide}` : null;
  useEffect(() => {
    if (at) list.current?.querySelector(`[data-place="${CSS.escape(at)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [at, sideways]);
  const sheet = <ToolsSheet tool={tools} onTool={setTools} phones={phones ? <PhoneSharingButton sharing={phones} title={setlistTitle(copy.set, t, i18n.language)} /> : null} />;

  if (sideways) return <Clicker>{sheet}</Clicker>;
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col" data-testid="operator-phone">
      <header className="flex shrink-0 items-center gap-2 border-b bg-card p-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        {back}
        <LivePicture bare className="w-28 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="flex items-center gap-1.5 text-xs">
            <span className={cn("size-2 shrink-0 rounded-full", presenting && !presenting.black ? "bg-red-500" : "bg-muted-foreground/40")} aria-hidden />
            <span className="truncate" data-testid="operator-state-presenting">
              {said}
            </span>
          </p>
          <select
            value={itemId ?? ""}
            onChange={(event) => {
              onLook(event.target.value);
              goTo(event.target.value);
            }}
            aria-label={t("screens.operator.goToItem")}
            className="h-10 w-full min-w-0 truncate rounded-md border bg-background px-2 text-base font-medium"
            data-testid="operator-phone-item"
          >
            {items.map((item) => (
              <option key={item.itemId} value={item.itemId}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
      </header>
      <LeftOn className="shrink-0" />
      <ContinueOnPulse className="m-2 shrink-0" />
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2" data-testid="operator-phone-list">
        <LockedSaid />
        <div className="flex flex-col gap-2 empty:hidden">
          <LivePanels />
        </div>
        {items.map((item) => (
          <PhoneItem key={item.itemId} item={item} />
        ))}
      </div>
      <footer className="flex shrink-0 flex-col gap-2 border-t bg-card p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <MediaControls slides={moves.item?.slides ?? []} presenting={presenting} onPresent={present} />
        <MovesOn titleOf={(id) => items.find((one) => one.itemId === id)?.title} compact className="border-0 px-1" />
        <div className="grid grid-cols-3 gap-2">
          <WordsButton className="h-11 gap-1.5 px-1" />
          <BlackButton className="h-11 gap-1.5 px-1" />
          <Button variant="outline" className="h-11 px-1" onClick={() => setTools("all")} data-testid="operator-phone-tools">
            <LayoutGrid />
            {t("screens.operator.tools.button")}
          </Button>
        </div>
        <div className="flex gap-2">
          <BackButton icon className="h-16 w-16 px-0" />
          <NextButton className="min-h-16 flex-1" />
        </div>
      </footer>
      {sheet}
    </div>
  );
}

/** An item of the set, a row a slide: its section, its words on two lines at most. */
function PhoneItem({ item }: { item: OperatorItem }) {
  const { t } = useTranslation();
  const { copy, moves } = useConsole();
  const labelOf = useStepLabel();
  const auto = useAutoHere();
  const view = viewOf(copy, item.itemId);
  const deck = view ? setItemDeck(view) : null;
  const { presenting, picked, forward, canPresent } = moves;
  return (
    <section data-heading={item.itemId} className="scroll-mt-1 pb-3" aria-label={item.title}>
      <h2 className="flex items-baseline gap-2 py-2 text-sm">
        <span className="truncate font-semibold">{item.title}</span>
        {item.unplanned ? <span className="shrink-0 rounded-full border border-dashed px-2 text-xs text-muted-foreground">{t("screens.operator.unplanned.badge")}</span> : null}
        {item.segment ? <span className="ml-auto truncate text-xs text-muted-foreground">{item.segment.name}</span> : null}
      </h2>
      {item.slides.length === 0 ? <p className="text-xs text-muted-foreground">{t("screens.operator.slideCount", { count: 0 })}</p> : null}
      <ul className="flex flex-col gap-1.5">
        {item.slides.map((slide, index) => {
          const pass = item.chart?.passes[slide.passIndex];
          const step = labelOf(deck, slide);
          // An HTML presentation's page has its title for words already.
          const label = pass ? passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) : [t(slide.aside ? "screens.hiddenSlide" : "screens.slideNumber", { number: index + 1 }), step?.kind === "page" && slide.lines.length ? null : step?.said].filter(Boolean).join(" · ");
          const live = presenting?.itemId === item.itemId && presenting.slide === index;
          const state = live ? "live" : picked?.itemId === item.itemId && picked.slide === index ? "ready" : forward?.kind !== "send" && forward?.item.itemId === item.itemId && forward.slide === index ? "next" : null;
          const timed = live && !!auto && autoProgress(auto, auto.slideSince, 0) !== null;
          const seconds = slide.deck?.advance;
          return (
            <li key={index} className="relative" data-place={`${item.itemId}:${index}`}>
              <button
                type="button"
                disabled={!canPresent}
                onClick={() => moves.press({ itemId: item.itemId, slide: index })}
                data-section-color={pass?.section.type}
                className={cn("flex min-h-12 w-full flex-col gap-0.5 rounded-lg border-2 px-3 py-1.5 text-left", pass ? "bg-[var(--section-tint)]" : "bg-card", slideOutline(state, timed) ?? (pass ? "border-[var(--section-line)]/40" : "border-border"), live && presenting?.black && "opacity-60")}
                aria-current={live ? "true" : undefined}
                data-testid="operator-slide"
                data-item={item.itemId}
                data-slide={index}
                data-state={state ?? undefined}
              >
                <span className="flex w-full items-center gap-2 text-xs">
                  <span className={cn("truncate font-semibold", pass ? "text-[var(--section-ink)]" : "text-muted-foreground")}>{label}</span>
                  {seconds !== undefined ? (
                    <span className="flex items-center gap-1 text-muted-foreground tabular-nums">
                      <Timer className="size-3" aria-hidden />
                      {seconds < 60 ? t("screens.operator.seconds", { count: Math.round(seconds) }) : formatTimer(Math.round(seconds))}
                    </span>
                  ) : null}
                  <span className="ml-auto">
                    <SlideMark state={state} />
                  </span>
                </span>
                {slide.lines.length ? <span className="line-clamp-2 text-base leading-snug whitespace-pre-line">{slide.lines.join("\n")}</span> : slide.deck ? null : <NoWords />}
              </button>
              {live && auto ? <ProgressOutline key={auto.slideSince} auto={auto} from={auto.slideSince} radius={10} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Sideways, for a hand that only presses Next (issue #1025): it takes a third of the screen, the slide it brings written on it. */
function Clicker({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { items, moves } = useConsole();
  const { verb, what } = useForwardSaid();
  const { forward } = moves;
  const lines = forward ? (forward.item.slides[forward.slide]?.lines ?? []) : [];
  const said = usePlaceSaid();
  return (
    <div className="flex h-full min-w-0 flex-1 gap-2 p-2 pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.5rem,env(safe-area-inset-left))]" data-testid="operator-clicker">
      <div className="grid w-20 shrink-0 grid-rows-3 gap-2">
        <BackButton icon className="h-auto px-0" />
        <WordsButton column />
        <BlackButton column />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">
        <p className="flex items-center gap-2 text-xs">
          <span className={cn("size-2 shrink-0 rounded-full", moves.presenting && !moves.presenting.black ? "bg-red-500" : "bg-muted-foreground/40")} aria-hidden />
          <span className="truncate" data-testid="operator-state-presenting">
            {said}
          </span>
        </p>
        {/* As tall as there's room for, whatever the phone. */}
        <div className="mx-auto w-full max-w-[calc((100dvh-6rem)*16/9)]">
          <LivePicture bare />
        </div>
        <MovesOn titleOf={(id) => items.find((one) => one.itemId === id)?.title} compact className="border-0 px-1 py-0" />
      </div>
      <ClickerNext verb={verb} what={what} lines={lines} />
      <span className="sr-only">{t("screens.operator.turnBack")}</span>
      {children}
    </div>
  );
}

function ClickerNext({ verb, what, lines }: { verb: string; what: string; lines: string[] }) {
  const { moves } = useConsole();
  const { ready } = useOperatorHost().useLive();
  if (!ready) return <NextButton className="w-[34%] flex-col justify-center text-center" />;
  return (
    <button type="button" disabled={!moves.canPresent || !moves.forward} onClick={moves.on} className={cn("flex w-[34%] shrink-0 flex-col gap-1 overflow-hidden rounded-xl bg-primary p-4 text-left text-primary-foreground outline-none focus-visible:ring-4 focus-visible:ring-ring/50 disabled:opacity-50", moves.forward?.kind === "send" && "bg-amber-400 text-black")} data-testid="operator-next" data-kind={moves.forward?.kind}>
      <span className="text-3xl font-bold">{verb}</span>
      <span className="truncate font-semibold">{what}</span>
      <span className="line-clamp-5 text-lg leading-snug whitespace-pre-line">{lines.join("\n")}</span>
    </button>
  );
}

/** The sidebar's tools, in a sheet over the phone's list. */
function ToolsSheet({ tool, onTool, phones }: { tool: OperatorTool | "all" | null; onTool: (tool: OperatorTool | "all" | null) => void; phones: ReactNode }) {
  const { t } = useTranslation();
  const time = useRunningTime();
  const tools = useTools().filter((one) => one !== "set");
  const picked = tool === "all" || tool === null ? null : tool;
  return (
    <Sheet open={tool !== null} onOpenChange={(open) => (open ? null : onTool(null))}>
      <SheetContent side="bottom" className="flex max-h-[85dvh] flex-col gap-3 rounded-t-xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]" data-testid="operator-tools-sheet">
        <div className="flex min-h-9 items-center gap-1 pr-8">
          {picked ? (
            <Button variant="ghost" size="icon" className="-ml-2" onClick={() => onTool("all")} aria-label={t("screens.operator.tools.all")} data-testid="operator-tools-back">
              <ChevronLeft />
            </Button>
          ) : null}
          <SheetTitle>{t(picked ? `screens.operator.tools.${picked}` : "screens.operator.tools.button")}</SheetTitle>
          <SheetDescription className="sr-only">{t("screens.operator.tools.hint")}</SheetDescription>
        </div>
        {picked ? (
          <div className="min-h-[45dvh] overflow-y-auto" data-testid="operator-panel" data-tool={picked}>
            <ToolContent tool={picked} onAdded={() => onTool(null)} />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {tools.map((one) => (
                <button key={one} type="button" onClick={() => onTool(one)} className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-lg border bg-card text-sm hover:bg-muted [&_svg]:size-5" data-testid={`operator-tool-${one}`}>
                  <ToolIcon tool={one} />
                  {one === "timers" && time ? <span className="tabular-nums">{time}</span> : t(`screens.operator.tools.${one}`)}
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-3 border-t pt-3">
              <WhoControl />
              {phones}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

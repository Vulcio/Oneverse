import { slidesInOrder } from "@oneverse/core";
import { ArrowLeft, Ellipsis, Eraser, Highlighter, ListMusic, MonitorOff, Pointer as PointerIcon, Rows3, Hand } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { useMediaQuery } from "@oneverse/ui/hooks/use-media-query";
import { cn } from "@oneverse/ui/lib/utils";
import { showPresses } from "@oneverse/screen/lib/pointing";
import { useConsole } from "../lib/console";
import { changeOperatorDisplay, useOperatorDisplay } from "../lib/display-options";
import { MovesOn } from "./moves-on";
import { BackButton, NextButton } from "./operator-bar";
import { ScreensButton } from "./operator-header";
import { HtmlPage } from "./operator-html";
import { useSlideName } from "./operator-program";
import type { useHtmlHere } from "./operator-slides";
import { useRunningTime } from "./operator-tools";

/**
 * Whether it's a tablet held in the hand, where an HTML presentation takes
 * the whole of it by itself. A laptop with a touch screen isn't one: it says
 * the same of its pointer, so its system tells; it opens it with a button.
 */
export function isTablet(): boolean {
  if (typeof navigator === "undefined" || navigator.maxTouchPoints < 2) return false;
  // An iPad says it's a Mac, which has no touch screen.
  return /iPad|Macintosh|Android/.test(navigator.userAgent);
}

/**
 * An HTML presentation in the hand (issue #1025): its page as large as the
 * tablet lets it, touched as it is on the screens, and one bar - what the
 * finger does, one thing at a time, and Back and Next in the corners, where
 * the thumbs are. Upright, its pages are listed under it.
 */
export function TabletView({ page, onClose }: { page: NonNullable<ReturnType<typeof useHtmlHere>>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const { items, moves } = useConsole();
  const { nextLeft } = useOperatorDisplay();
  const upright = useMediaQuery("(max-aspect-ratio: 1/1)");
  // Wider than the slide: every line kept for it, the strip's words in the bar.
  const wide = useMediaQuery("(min-aspect-ratio: 3/2)");
  const time = useRunningTime();
  const clock = useClock(i18n.language);
  const presses = showPresses.use();
  const { width, height } = page.deck.document.size;
  const { pointing } = page;
  const { item, presenting } = moves;
  const tool = pointing?.tool ?? null;
  const black = !!presenting?.black;
  const place = item && presenting ? t("screens.operator.tablet.page", { page: presenting.slide + 1, count: slidesInOrder(item.slides) }) : null;
  const button = "h-full min-h-16 min-w-14 flex-col gap-1 px-2 text-xs lg:min-w-18 [&_svg]:size-6";
  const back = <BackButton icon className="h-full min-h-16 w-20 px-0 lg:w-24 [&_svg]:size-8" />;
  const next = <NextButton tall className={cn("h-full min-h-16", upright ? "flex-1" : "w-44 lg:w-58")} />;
  const tools = (
    <div className={cn("flex min-w-0 flex-1 items-stretch gap-1.5", upright ? "justify-between" : "justify-center")}>
      {wide ? (
        <Button variant="ghost" className={button} onClick={onClose} aria-label={t("screens.operator.tablet.back")} data-testid="operator-tablet-close">
          <ListMusic />
          {t("screens.operator.tools.set")}
        </Button>
      ) : null}
      {pointing ? (
        <div className="flex gap-0.5 rounded-xl bg-muted p-1" role="group" aria-label={t("screens.operator.tablet.finger")}>
          {[
            { id: null, label: t("screens.operator.tablet.touch"), icon: <Hand /> },
            { id: "laser" as const, label: t("screens.operator.tablet.pointer"), icon: <PointerIcon /> },
            { id: "highlighter" as const, label: t("screens.pointing.highlighter"), icon: <Highlighter /> },
          ].map((one) => (
            <Button key={one.id ?? "touch"} variant={tool === one.id ? "default" : "ghost"} className={cn(button, "min-h-14 px-3")} aria-pressed={tool === one.id} onClick={() => tool !== one.id && pointing.pick(one.id ?? tool)} data-testid={`operator-tablet-${one.id ?? "touch"}`}>
              {one.icon}
              {one.label}
            </Button>
          ))}
        </div>
      ) : null}
      {pointing ? (
        <Button variant="ghost" className={button} disabled={!pointing.wipe} onClick={() => pointing.wipe?.()} data-testid="operator-tablet-wipe">
          <Eraser />
          {t("screens.operator.tablet.wipe")}
        </Button>
      ) : null}
      {upright ? null : <PagesButton className={button} />}
      <Button variant={black ? "default" : "ghost"} className={button} aria-pressed={black} disabled={!moves.canPresent} onClick={moves.black} data-testid="operator-black">
        <MonitorOff />
        {t(black ? "screens.operator.pictureBack" : "screens.operator.tablet.black")}
      </Button>
      <Popover>
        <PopoverTrigger render={<Button variant="ghost" className={button} data-testid="operator-tablet-more" />}>
          <Ellipsis />
          {t("screens.operator.tablet.more")}
        </PopoverTrigger>
        <PopoverContent side="top" className="flex w-72 flex-col gap-1">
          {pointing ? (
            <Check on={presses} onChange={(on) => showPresses.set(on)} testId="operator-presses">
              {t("screens.pointing.presses")}
            </Check>
          ) : null}
          <Check on={nextLeft} onChange={(on) => changeOperatorDisplay({ nextLeft: on })} testId="operator-tablet-next-left">
            {t("screens.operator.tablet.nextLeft")}
          </Check>
        </PopoverContent>
      </Popover>
      {wide ? (
        <p className="ml-2 hidden flex-col items-end justify-center text-sm tabular-nums xl:flex">
          <span className="font-semibold">{clock}</span>
          {time ? <span className="text-muted-foreground">{time}</span> : null}
        </p>
      ) : null}
    </div>
  );
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col select-none" data-testid="operator-tablet" data-shape={upright ? "upright" : wide ? "wide" : "tablet"}>
      {wide ? null : (
        <header className="flex h-12 shrink-0 items-center gap-3 bg-card pr-4 pl-1 text-sm tabular-nums">
          <Button variant="ghost" size="icon" className="size-11" onClick={onClose} aria-label={t("screens.operator.tablet.back")} data-testid="operator-tablet-close">
            <ArrowLeft />
          </Button>
          <h1 className="truncate font-semibold">{item?.title}</h1>
          <span className="shrink-0 text-muted-foreground" data-testid="operator-tablet-place">
            {place}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-3">
            <ScreensButton
              onOpen={() => {
                changeOperatorDisplay({ tool: "screens" });
                onClose();
              }}
              narrow
            />
            {time ? <span className="text-muted-foreground">{time}</span> : null}
            <span className="font-semibold">{clock}</span>
          </span>
        </header>
      )}
      {/* The page as large as fits, in its own shape. */}
      <main className={cn("flex items-center justify-center bg-black [container-type:size]", upright ? "w-full shrink-0" : "min-h-0 flex-1")} style={upright ? { aspectRatio: `${width} / ${height}` } : undefined}>
        <div className={cn("relative", tool && "touch-none ring-4 ring-primary ring-inset after:pointer-events-none after:absolute after:inset-0 after:z-10 after:border-4 after:border-primary")} style={{ width: `min(100cqw, ${(100 * width) / height}cqh)` }} data-tool={tool ?? "touch"}>
          <HtmlPage {...page} className="w-full" />
          {black ? <p className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-black/75 text-xl font-semibold text-white">{t("screens.operator.tablet.isBlack")}</p> : null}
        </div>
      </main>
      {upright ? (
        <section className="min-h-0 flex-1 overflow-y-auto px-3 py-4" aria-label={t("screens.operator.tablet.pages")}>
          <PagesList className="grid-cols-2" />
        </section>
      ) : null}
      <MovesOn titleOf={(id) => items.find((one) => one.itemId === id)?.title} compact className="rounded-none border-x-0 border-b-0" />
      <footer className={cn("flex shrink-0 gap-2.5 bg-card p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]", upright ? "flex-col" : cn("h-22 items-stretch", nextLeft && "flex-row-reverse"))} data-next={nextLeft ? "left" : "right"}>
        {upright ? (
          <>
            {tools}
            <div className={cn("flex h-20 gap-2.5", nextLeft && "flex-row-reverse")}>
              {back}
              {next}
            </div>
          </>
        ) : (
          <>
            {back}
            {tools}
            {next}
          </>
        )}
      </footer>
    </div>
  );
}

function Check({ on, onChange, testId, children }: { on: boolean; onChange: (on: boolean) => void; testId: string; children: ReactNode }) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input type="checkbox" className="size-5 accent-primary" checked={on} onChange={(event) => onChange(event.target.checked)} data-testid={testId} />
      {children}
    </label>
  );
}

function PagesButton({ className }: { className: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" className={className} data-testid="operator-tablet-pages" />}>
        <Rows3 />
        {t("screens.operator.tablet.pages")}
      </PopoverTrigger>
      <PopoverContent side="top" className="max-h-[70dvh] w-90 overflow-y-auto">
        <p className="mb-2 px-1 text-xs text-muted-foreground">{t("screens.operator.tablet.pagesHint")}</p>
        <PagesList onPicked={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** Its pages by name: pressed, one goes on the screens. */
function PagesList({ className, onPicked }: { className?: string; onPicked?: () => void }) {
  const { t } = useTranslation();
  const { item, presenting, put, canPresent } = useConsole().moves;
  const nameOf = useSlideName();
  if (!item) return null;
  return (
    <ul className={cn("grid gap-1.5", className)}>
      {item.slides.map((slide, index) => {
        const live = presenting?.slide === index;
        return (
          <li key={index}>
            <button
              type="button"
              disabled={!canPresent}
              onClick={() => {
                put({ itemId: item.itemId, slide: index });
                onPicked?.();
              }}
              aria-current={live ? "true" : undefined}
              className={cn("flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-1.5 text-left font-medium hover:bg-muted", live ? "border-red-500 bg-muted" : "border-transparent")}
              data-testid="operator-tablet-page"
            >
              <span className="w-5 shrink-0 text-muted-foreground tabular-nums">{index + 1}</span>
              <span className="min-w-0 flex-1 truncate">{nameOf(item, index)}</span>
              {live ? <span className="shrink-0 text-xs font-semibold">{t("screens.operator.marks.live")}</span> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The time of day, to the minute. */
function useClock(locale: string): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 5000);
    return () => clearInterval(timer);
  }, []);
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(now);
}

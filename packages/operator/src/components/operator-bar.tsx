import { ArrowLeftToLine, ChevronLeft, ChevronRight, Eye, MonitorOff, Square, Type, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive, useOperatorHost } from "../host";
import { useConsole } from "../lib/console";
import { MovesOn } from "./moves-on";
import { useSlideName } from "./operator-program";

/** What Next does, in words: "Verse 4", the next item's name, or the slide of the set gone back to. */
export function useForwardSaid(): { verb: string; what: string } {
  const { t } = useTranslation();
  const { moves } = useConsole();
  const nameOf = useSlideName();
  const { forward, presenting } = moves;
  if (!forward) return { verb: t("screens.operator.next"), what: t("screens.operator.noNext") };
  const same = forward.item.itemId === presenting?.itemId;
  if (forward.kind === "back") return { verb: t("screens.operator.unplanned.backShort"), what: `${forward.item.title}, ${nameOf(forward.item, forward.slide)}` };
  return { verb: t(forward.kind === "send" ? "screens.operator.sendSlide" : presenting ? "screens.operator.next" : "screens.operator.start"), what: same ? nameOf(forward.item, forward.slide) : forward.item.title };
}

/** The big button (issue #1025): what's next on the screens, named; without a connection, what that means and a way to try again. */
export function NextButton({ className, tall = false }: { className?: string; /** What's next under the word, on a tablet. */ tall?: boolean }) {
  const { t } = useTranslation();
  const { ready } = useLive();
  const { reconnect } = useOperatorHost();
  const { moves } = useConsole();
  const { verb, what } = useForwardSaid();
  if (!ready)
    return (
      <div role="alert" className={cn("flex min-h-14 min-w-0 items-center gap-3 rounded-lg bg-destructive px-4 py-2 text-destructive-foreground", className)} data-testid="operator-offline">
        <WifiOff className="size-5 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1 text-sm leading-tight">
          <span className="block font-semibold">{t("screens.operator.offline.title")}</span>
          <span className="block opacity-90">{t("screens.operator.offline.hint")}</span>
        </span>
        {reconnect ? (
          <Button size="sm" variant="secondary" onClick={reconnect} data-testid="operator-reconnect">
            {t("screens.operator.offline.again")}
          </Button>
        ) : null}
      </div>
    );
  return (
    <button
      type="button"
      disabled={!moves.canPresent || !moves.forward}
      onClick={moves.on}
      className={cn(
        "flex min-h-14 min-w-0 items-center gap-2.5 rounded-lg bg-primary px-5 text-left text-primary-foreground shadow-xs outline-none hover:bg-primary/90 focus-visible:ring-4 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        moves.forward?.kind === "send" && "bg-amber-400 text-black hover:bg-amber-400/90",
        className,
      )}
      data-testid="operator-next"
      data-kind={moves.forward?.kind}
    >
      <span className={cn("flex min-w-0 flex-1 gap-x-2.5", tall ? "flex-col" : "items-center")}>
        <span className={cn("shrink-0 font-semibold", tall ? "text-xl leading-tight" : "text-lg")}>{verb}</span>
        <span className={cn("min-w-0 truncate text-sm", !tall && "flex-1")}>{what}</span>
      </span>
      <ChevronRight className="size-5 shrink-0" aria-hidden />
    </button>
  );
}

/** Words off until the next slide, and the screens black (issue #1025): each its own way back. */
export function WordsButton({ className, column = false }: { className?: string; column?: boolean }) {
  const { t } = useTranslation();
  const { moves } = useConsole();
  return (
    <Button variant={moves.wordsOff ? "default" : "outline"} className={cn("h-14 px-4", column && "h-auto flex-col gap-1 px-1 text-xs whitespace-normal", className)} aria-pressed={moves.wordsOff} disabled={!moves.presenting} onClick={moves.words} title={t("screens.operator.wordsHint")} data-testid="operator-words">
      <Type />
      {t(moves.wordsOff ? "screens.operator.wordsBack" : "screens.operator.wordsOff")}
    </Button>
  );
}

export function BlackButton({ className, column = false }: { className?: string; column?: boolean }) {
  const { t } = useTranslation();
  const { moves } = useConsole();
  const black = !!moves.presenting?.black;
  return (
    <Button variant={black ? "default" : "outline"} className={cn("h-14 px-4", column && "h-auto flex-col gap-1 px-1 text-xs whitespace-normal", className)} aria-pressed={black} disabled={!moves.canPresent || !moves.presenting} onClick={moves.black} data-testid="operator-black">
      <MonitorOff />
      {t(black ? "screens.operator.pictureBack" : "screens.blackButton")}
    </Button>
  );
}

export function BackButton({ className, icon = false }: { className?: string; icon?: boolean }) {
  const { t } = useTranslation();
  const { moves } = useConsole();
  const label = t("screens.operator.stepBack");
  return (
    <Button variant="outline" className={cn("h-14 px-4", className)} disabled={!moves.canPresent || !moves.canGoBack} onClick={moves.back} aria-label={icon ? label : undefined} title={t("screens.previousSlide")} data-testid="operator-previous">
      <ChevronLeft />
      {icon ? null : label}
    </Button>
  );
}

/**
 * The bar along the bottom (issue #1025), always in the same place: Back, a
 * big Next that says what's next, the set's own moves, the words off and the
 * screens black; Advanced adds Check first and Stop presenting. While
 * something unplanned is up, the way back to where the set was left.
 */
export function BottomBar({ narrow }: { narrow: boolean }) {
  const { t } = useTranslation();
  const { items, moves, advanced } = useConsole();
  const small = cn("h-14", narrow && "px-3 [&>span]:sr-only");
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-card px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]" data-testid="operator-bar">
      <BackButton icon={narrow} />
      <NextButton className={cn("min-w-52 flex-1", narrow ? "max-w-none" : "max-w-md")} />
      {moves.left && moves.forward?.kind !== "back" ? (
        <Button variant="outline" className="h-14 max-w-60" onClick={() => moves.put({ itemId: moves.left!.item.itemId, slide: moves.left!.slide })} disabled={!moves.canPresent} data-testid="operator-back-to-set">
          <ArrowLeftToLine />
          <span className="min-w-0 text-left leading-tight">
            <span className="block">{t("screens.operator.unplanned.back")}</span>
            <span className="block truncate text-xs font-normal text-muted-foreground">{moves.left.item.title}</span>
          </span>
        </Button>
      ) : null}
      <MovesOn titleOf={(id) => items.find((one) => one.itemId === id)?.title} compact />
      {advanced ? (
        <Button variant="outline" className={cn(small, moves.checking && "border-amber-500 bg-amber-400 text-black hover:bg-amber-400/90 hover:text-black")} aria-pressed={moves.checking} onClick={() => moves.setChecking(!moves.checking)} title={t("screens.operator.checkHint")} data-testid="operator-check">
          <Eye />
          <span>{t("screens.operator.check")}</span>
        </Button>
      ) : null}
      <div className="ml-auto flex items-center gap-2">
        {advanced ? (
          <Button variant="outline" className={small} disabled={!moves.canPresent || !moves.presenting} onClick={moves.stop} title={t("screens.stopPresenting")} data-testid="operator-stop">
            <Square />
            <span>{t("screens.stopPresenting")}</span>
          </Button>
        ) : null}
        <WordsButton />
        <BlackButton />
      </div>
    </div>
  );
}

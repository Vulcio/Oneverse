import { readSyncLayers, setItemDeck, slidesInOrder, type ScreenTheme, type ScreenThemeAsset, type ScreenWidgetKind, type SetlistOfflineCopy, type SetScreenLooks, type SyncPresenting } from "@oneverse/core";
import { ChevronRight, Highlighter, Pointer } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { DeckHtmlHere, DeckPressesHeard } from "@oneverse/screen/components/deck-html";
import { DeckPlaysOnline } from "@oneverse/screen/components/deck-slide";
import { ScreenStage } from "@oneverse/screen/components/screen-stage";
import { setlistTitle } from "@oneverse/screen/lib/set-items";
import { useStageShowing } from "@oneverse/screen/lib/stage-showing";
import { useLive } from "../host";
import { useConsole, viewOf } from "../lib/console";
import { type OperatorItem } from "./operator-rundown";
import { useStepLabel } from "./operator-slides";

type Look = SetScreenLooks["screens"][number];

/**
 * A slide of the set as a screen draws it (issues #358, #1025): in that
 * screen's template, or another one to try. `now`: with the stage's layers,
 * timers and message, as it is on the screens; left out, the slide alone.
 */
export function StagePicture({ presenting, look, theme, assets, copy: other, now = false, className }: { presenting: SyncPresenting | null; look: Look | null; theme?: ScreenTheme; assets?: ScreenThemeAsset[]; /** The set with something in it that isn't yet: what's found, before it's added. */ copy?: SetlistOfflineCopy; now?: boolean; className?: string }) {
  const { t, i18n } = useTranslation();
  const { stage, offset } = useLive();
  const { copy: own, looks, quizRuns } = useConsole();
  const copy = other ?? own;
  // What the presenter did on an HTML presentation's page (issue #768), done in the picture too.
  const actsKey = JSON.stringify(presenting?.acts ?? []);
  const htmlControl = useMemo(() => ({ acts: presenting?.acts ?? [] }), [actsKey]);
  const showing = useStageShowing({ set: copy, credits: looks?.credits, presenting, stage: now ? stage : null, offset: offset ?? 0, screen: { id: look?.id ?? "", hiddenLayers: look?.hiddenLayers }, theme: theme ?? look?.theme, itemThemes: theme ? undefined : look?.itemThemes, calendars: looks?.calendars, quizRuns });
  const slide = presenting?.slide ?? 0;
  const idle = <div className="flex size-full items-center justify-center p-[6%] text-center text-[clamp(0.6rem,4cqw,1.4rem)] text-neutral-400">{setlistTitle(copy.set, t, i18n.language)}</div>;
  return (
    <div className={cn("relative overflow-hidden rounded-md bg-black [container-type:size]", className)} style={{ aspectRatio: "16/9" }} aria-hidden>
      <DeckPlaysOnline.Provider value={false}>
        <DeckHtmlHere.Provider value={htmlControl}>
          <DeckPressesHeard slideId={showing.song?.slides[slide]?.deck?.slideId} presenting={presenting}>
            <ScreenStage className="absolute inset-0" theme={showing.look} song={showing.presented ? showing.song : null} slide={slide} line={presenting?.line} black={!!presenting?.black && look?.blackOut !== false} idle={idle} assets={assets ?? looks?.assets ?? []} live={showing.live} />
          </DeckPressesHeard>
        </DeckHtmlHere.Provider>
      </DeckPlaysOnline.Provider>
    </div>
  );
}

/** What a template for the people on the stage has, and the room's doesn't. */
const STAGE_WIDGETS: ScreenWidgetKind[] = ["next-slide", "next-section", "next-song", "next-item", "message", "count-up", "notes"];

/** The screen the live and next pictures are drawn as: one the room sees rather than the stage's own, connected if there is one. */
export function useMainLook(): Look | null {
  const { screens, looks } = useConsole();
  const known = looks?.screens ?? [];
  const connected = known.filter((look) => screens.some((screen) => screen.id === look.id && screen.connected));
  const from = connected.length ? connected : known;
  return from.find((look) => !look.theme.grid?.widgets.some((widget) => STAGE_WIDGETS.includes(widget.kind))) ?? from[0] ?? null;
}

/** What's on the screens, in words: "Be Thou My Vision · 5 of 8". */
export function usePlaceSaid(): string {
  const { t } = useTranslation();
  const { presenting, item } = useConsole().moves;
  if (!presenting || !item) return t("screens.operator.state.nothing");
  if (presenting.black) return t("screens.operator.state.black", { title: item.title });
  if (item.slides[presenting.slide]?.aside) return t("screens.operator.state.upHidden", { title: item.title });
  return t("screens.operator.state.up", { title: item.title, slide: presenting.slide + 1, count: slidesInOrder(item.slides) });
}

/** A slide's section or number within its item: "Verse 3", "Slide 2". */
export function useSlideName(): (item: OperatorItem, slide: number) => string {
  const { t } = useTranslation();
  const { copy } = useConsole();
  const labelOf = useStepLabel();
  return (item, slide) => {
    // An HTML presentation's page by its own title (issue #768).
    const view = item.slides[slide]?.deck ? viewOf(copy, item.itemId) : null;
    const label = view ? labelOf(setItemDeck(view), item.slides[slide]!) : null;
    if (label?.kind === "page") return label.said;
    return [...item.sections].reverse().find((one) => one.slide <= slide)?.label ?? t("screens.slideNumber", { number: slide + 1 });
  };
}

/**
 * What's on the screens now: a picture of it as the audience sees it, black,
 * without its words or with the stage's message as they are, and in words
 * beside it (issues #358, #1025).
 */
export function LivePicture({ bare = false, className }: { /** Without the line above: on a phone. */ bare?: boolean; className?: string }) {
  const { t } = useTranslation();
  const { stage } = useLive();
  const { moves } = useConsole();
  const look = useMainLook();
  const { presenting, item } = moves;
  const said = usePlaceSaid();
  const on = !!presenting && !presenting.black;
  const slide = presenting && item ? item.slides[presenting.slide] : undefined;
  const hidden = readSyncLayers(stage?.layers).hidden.includes("content");
  return (
    <section className={cn("flex min-w-0 flex-col gap-1.5", className)} aria-label={t("screens.operator.onScreens")}>
      {bare ? null : (
        <p className="flex items-center gap-2 text-xs">
          <span className={cn("size-2 shrink-0 rounded-full", on ? "bg-red-500" : "bg-muted-foreground/40")} aria-hidden />
          <span className="shrink-0 font-semibold">{t("screens.operator.onScreens")}</span>
          <span className="ml-auto truncate text-muted-foreground tabular-nums" data-testid="operator-state-presenting">
            {said}
          </span>
        </p>
      )}
      <div className={cn("relative rounded-lg border-2 p-0", on ? "border-red-500" : "border-transparent")} data-testid="operator-on-screens" data-state={!presenting ? "none" : presenting.black ? "black" : hidden ? "hidden" : "shown"}>
        <StagePicture presenting={presenting} look={look} now />
        <span className="sr-only">{slide?.lines.length ? slide.lines.join(" ") : presenting ? t("screens.noWords") : t("screens.operator.nothingUp")}</span>
        {!bare && (presenting?.black || moves.wordsOff) ? <span className="absolute inset-x-0 bottom-2 text-center text-xs font-semibold tracking-wide text-white/90 [text-shadow:0_1px_2px_black]">{presenting?.black ? t("screens.black") : t("screens.operator.wordsHidden")}</span> : null}
        {stage?.message ? (
          <p className={cn("absolute inset-x-0 bottom-0 truncate rounded-b-md bg-red-600/90 px-2 py-0.5 text-center text-xs text-white", bare && "sr-only")} data-testid="operator-on-screens-message">
            {stage.message.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** What comes next, or the slide looked at before it's sent (issue #1025), as a picture that puts it up. */
export function NextPicture({ className }: { className?: string }) {
  const { t } = useTranslation();
  const { moves } = useConsole();
  const look = useMainLook();
  const nameOf = useSlideName();
  const { forward, presenting, canPresent } = moves;
  const lines = forward ? (forward.item.slides[forward.slide]?.lines ?? []) : [];
  const elsewhere = forward && forward.item.itemId !== presenting?.itemId;
  return (
    <section className={cn("flex min-w-0 flex-col gap-1.5", className)} aria-label={t("screens.operator.next")}>
      <p className="flex items-center gap-2 text-xs">
        <span className="shrink-0 font-semibold">{t(forward?.kind === "send" ? "screens.operator.readyToSend" : "screens.operator.next")}</span>
        <span className="ml-auto truncate text-muted-foreground">{forward ? (elsewhere ? forward.item.title : nameOf(forward.item, forward.slide)) : null}</span>
      </p>
      <button
        type="button"
        disabled={!canPresent || !forward}
        onClick={moves.on}
        className={cn("group relative rounded-lg border-2 border-transparent bg-black bg-clip-padding text-left enabled:hover:border-primary disabled:cursor-not-allowed", forward?.kind === "send" && "border-dashed border-amber-500")}
        data-testid="operator-next-slide"
        aria-label={forward ? t("screens.operator.goNext", { title: forward.item.title }) : t("screens.operator.noNext")}
      >
        {forward ? (
          <>
            <StagePicture presenting={{ itemId: forward.item.itemId, slide: forward.slide, black: false }} look={look} className="opacity-80 group-hover:opacity-100" />
            <span className="sr-only">{lines.length ? lines.join(" ") : t("screens.noWords")}</span>
            <span className="absolute right-2 bottom-2 flex items-center gap-0.5 rounded bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground opacity-0 group-enabled:group-hover:opacity-100" aria-hidden>
              {t("screens.operator.go")}
              <ChevronRight className="size-3" />
            </span>
          </>
        ) : (
          <span className="flex aspect-video items-center justify-center rounded-md bg-muted text-xs text-muted-foreground">{t("screens.operator.noNext")}</span>
        )}
      </button>
    </section>
  );
}

/** Pointing at a presentation's slide on the screens (issue #890), from under its picture: either tool opens it large. */
export function PointButtons() {
  const { t } = useTranslation();
  const { moves, pointing, pointOpen, setPointOpen, onLook } = useConsole();
  const slide = moves.item?.slides[moves.presenting?.slide ?? 0];
  if (!pointing || !moves.item || !slide?.deck) return null;
  const pick = (tool: "laser" | "highlighter") => {
    if (pointOpen && pointing.tool === tool) return setPointOpen(false);
    setPointOpen(true);
    if (pointing.tool !== tool) pointing.pick(tool);
    onLook(moves.item!.itemId);
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button size="sm" variant={pointOpen && pointing.tool === "laser" ? "default" : "outline"} aria-pressed={pointOpen && pointing.tool === "laser"} onClick={() => pick("laser")} data-testid="operator-point">
        <Pointer />
        {t("screens.pointing.laser")}
      </Button>
      <Button size="sm" variant={pointOpen && pointing.tool === "highlighter" ? "default" : "outline"} aria-pressed={pointOpen && pointing.tool === "highlighter"} onClick={() => pick("highlighter")} data-testid="operator-mark">
        <Highlighter />
        {t("screens.pointing.highlighter")}
      </Button>
    </div>
  );
}

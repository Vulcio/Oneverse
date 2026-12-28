import { passName, slideKey, slidesInOrder, stepSlide, type RenderedChart, type ScreenSlide, type SetlistOfflineCopy, type SetlistSongView, type SetSegment, type SyncPresenting } from "@oneverse/core";
import { MonitorUp } from "lucide-react";
import { Fragment, useMemo } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { setItemTitle, setItemView } from "@oneverse/screen/lib/set-items";
import { useAutoHere } from "../lib/auto-here";
import { useConsole } from "../lib/console";
import { ProgressOutline } from "./progress-outline";

/** A set item as the console steps through it (issues #277, #358): its slides, what they say, its sections' first slides. */
export interface OperatorItem {
  itemId: string;
  title: string;
  chart: RenderedChart | null;
  slides: ScreenSlide[];
  /** What its slides say (issue #247), sent with what's presented. */
  key: string;
  /** Each pass of the song, by the slide it starts on (issue #358): what the section jumps go to. */
  sections: { label: string; slide: number; type: string }[];
  /** The segment of the set it's in (issue #887). */
  segment: SetSegment | null;
  /** Put up only for now (issue #1025): the set's own order passes over it. */
  unplanned: boolean;
}

/** The set's items as the console steps through them, cut as the screens cut them. */
export function useOperatorItems(copy: SetlistOfflineCopy): OperatorItem[] {
  const { t } = useTranslation();
  return useMemo(
    () => {
      const segments = new Map((copy.set.segments ?? []).map((segment) => [segment.id, segment]));
      const unplanned = new Set(copy.set.items.filter((item) => item.unplanned).map((item) => item.id));
      const segmentOf = new Map(copy.set.items.map((item) => [item.id, (item.segmentId && segments.get(item.segmentId)) || null]));
      return copy.songs.map((view) => {
        const { chart, slides } = setItemView(view);
        const sections: OperatorItem["sections"] = [];
        slides.forEach((slide, index) => {
          if (index > 0 && slides[index - 1]!.passIndex === slide.passIndex) return;
          const pass = chart?.passes[slide.passIndex];
          if (pass) sections.push({ label: passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) ?? t(`chart.sections.${pass.section.type}`), slide: index, type: pass.section.type });
        });
        return { itemId: view.item.id, title: setItemTitle(view, t), chart, slides, key: slideKey(slides), sections, segment: segmentOf.get(view.item.id) ?? null, unplanned: unplanned.has(view.item.id) || !!view.item.unplanned };
      });
    },
    [copy, t],
  );
}

/** Which of an item's slides is on the screens, in words: a deck's hidden one a button opened has no number (issue #844). */
export function slidePlace(t: TFunction, slides: readonly Pick<ScreenSlide, "aside">[], slide: number): string {
  return slides[slide]?.aside ? t("screens.hiddenSlide") : t("screens.slideOf", { slide: slide + 1, count: slidesInOrder(slides) });
}

/**
 * The slide the screens go to next (issue #358): the one after what's on
 * them, into the next item with slides past a song's last - never one put up
 * only for now (issue #1025); with nothing up, the first slide of the item
 * looked at.
 */
export function nextSlide(items: OperatorItem[], presenting: Pick<SyncPresenting, "itemId" | "slide"> | null, lookedAt: string | null): { item: OperatorItem; slide: number } | null {
  if (!presenting) {
    const item = items.find((one) => one.itemId === lookedAt) ?? items.find((one) => one.slides.length > 0 && !one.unplanned);
    return item?.slides.length ? { item, slide: 0 } : null;
  }
  const at = items.findIndex((one) => one.itemId === presenting.itemId);
  if (at < 0) return null;
  const slide = stepSlide(items[at]!.slides, presenting.slide, 1);
  if (slide !== null) return { item: items[at]!, slide };
  const item = items.slice(at + 1).find((one) => one.slides.length > 0 && !one.unplanned);
  return item ? { item, slide: 0 } : null;
}

/** What an item is, in a word: under its name in the running order. */
function kindOf(t: TFunction, view: SetlistSongView | undefined): string {
  if (view?.song) return t("screens.operator.kinds.song");
  if (view?.passage) return t("screens.operator.kinds.passage");
  if (view?.deck) return t(view.deck.media ? "screens.operator.kinds.media" : "screens.operator.kinds.deck");
  if (view?.quiz) return t("screens.operator.kinds.quiz");
  return t("screens.operator.kinds.text");
}

/**
 * The set's running order (issues #358, #1025), in the sidebar's Set panel:
 * every item under its segment's name, the one on the screens marked and how
 * far it's come, those before it faded, the one looked at picked out. An item
 * looks at itself; its button puts it up. One added only for now says so.
 */
export function Rundown() {
  const { t } = useTranslation();
  const { copy, items, itemId, onLook, moves } = useConsole();
  const auto = useAutoHere();
  const { presenting, canPresent } = moves;
  // Those the set has gone past: before the item on the screens, or before where an unplanned one goes back to.
  const at = items.findIndex((item) => item.itemId === (presenting?.from?.itemId ?? presenting?.itemId));
  return (
    <nav aria-label={t("screens.operator.rundown")} className="flex min-w-0 flex-col" data-testid="operator-rundown">
      <ol className="flex flex-col gap-0.5">
        {items.map((item, index) => {
          const live = presenting?.itemId === item.itemId;
          const looked = item.itemId === itemId;
          const count = slidesInOrder(item.slides);
          return (
            <Fragment key={item.itemId}>
              {/* Its segment's name (issue #887), above the first of its items. */}
              {item.segment && item.segment.id !== items[index - 1]?.segment?.id ? (
                <li className="truncate px-2.5 pt-3 pb-1 text-xs font-semibold text-muted-foreground first:pt-1" data-testid="operator-rundown-segment">
                  {item.segment.name}
                </li>
              ) : null}
              <li className={cn("group relative flex items-center rounded-md border", looked ? "border-primary/60 bg-primary/10" : "border-transparent hover:bg-muted", item.unplanned && !looked && "border-dashed border-border")} data-testid="operator-rundown-card">
                <button type="button" onClick={() => onLook(item.itemId)} aria-current={looked ? "true" : undefined} className={cn("flex min-w-0 flex-1 flex-col gap-0.5 px-2.5 py-1.5 text-left text-sm", !live && index < at && "opacity-60")} data-testid="operator-rundown-item" data-live={live ? "" : undefined}>
                  <span className="w-full truncate font-medium">{item.title}</span>
                  <span className="w-full truncate text-xs text-muted-foreground">
                    {live ? (
                      <span className="font-medium text-red-600 dark:text-red-400">
                        {t("screens.operator.live")} · {slidePlace(t, item.slides, presenting?.slide ?? 0)}
                      </span>
                    ) : item.unplanned ? (
                      t("screens.operator.unplanned.badge")
                    ) : (
                      `${kindOf(t, copy.songs.find((one) => one.item.id === item.itemId))} · ${t("screens.operator.slideCount", { count })}`
                    )}
                  </span>
                  {live && count > 1 ? (
                    <span className="mt-0.5 h-0.5 w-full overflow-hidden rounded-full bg-muted-foreground/20" aria-hidden>
                      <span className="block h-full rounded-full bg-red-500 transition-[width]" style={{ width: `${Math.min(100, (((presenting?.slide ?? 0) + 1) / count) * 100)}%` }} />
                    </span>
                  ) : null}
                </button>
                {live ? (
                  <span className="mr-3 size-2 shrink-0 rounded-full bg-red-500" aria-hidden />
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="mr-1 size-8 shrink-0 pointer-fine:not-group-hover:not-focus-visible:opacity-0"
                    disabled={!canPresent || item.slides.length === 0}
                    onClick={() => moves.press({ itemId: item.itemId, slide: 0 })}
                    title={t("screens.operator.putUp")}
                    aria-label={t("screens.operator.putUpItem", { title: item.title })}
                    data-testid="operator-rundown-present"
                  >
                    <MonitorUp />
                  </Button>
                )}
                {/* The time until it starts the next item (issue #895), as the slide's own tile shows its. */}
                {live && auto?.item ? <ProgressOutline key={`${auto.itemId}-${auto.since}`} auto={auto} from={auto.since} radius={8} className="text-red-500" /> : null}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

import { passName, slideKey, slidesInOrder, stepSlide, type RenderedChart, type ScreenSlide, type SetlistOfflineCopy, type SetSegment, type SyncPresenting } from "@oneverse/core";
import { MonitorUp } from "lucide-react";
import { Fragment, useMemo } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { setItemTitle, setItemView } from "@oneverse/screen/lib/set-items";
import { useLive, useOperatorHost } from "../host";
import { useAutoHere } from "../lib/auto-here";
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
}

/** The set's items as the console steps through them, cut as the screens cut them. */
export function useOperatorItems(copy: SetlistOfflineCopy): OperatorItem[] {
  const { t } = useTranslation();
  return useMemo(
    () => {
      const segments = new Map((copy.set.segments ?? []).map((segment) => [segment.id, segment]));
      const segmentOf = new Map(copy.set.items.map((item) => [item.id, (item.segmentId && segments.get(item.segmentId)) || null]));
      return copy.songs.map((view) => {
        const { chart, slides } = setItemView(view);
        const sections: OperatorItem["sections"] = [];
        slides.forEach((slide, index) => {
          if (index > 0 && slides[index - 1]!.passIndex === slide.passIndex) return;
          const pass = chart?.passes[slide.passIndex];
          if (pass) sections.push({ label: passName(pass, pass.section, pass.section.number, (type) => t(`chart.sections.${type}`)) ?? t(`chart.sections.${pass.section.type}`), slide: index, type: pass.section.type });
        });
        return { itemId: view.item.id, title: setItemTitle(view, t), chart, slides, key: slideKey(slides), sections, segment: segmentOf.get(view.item.id) ?? null };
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
 * them, into the next item with slides past a song's last; with nothing up,
 * the first slide of the item looked at.
 */
export function nextSlide(items: OperatorItem[], presenting: Pick<SyncPresenting, "itemId" | "slide"> | null, lookedAt: string | null): { item: OperatorItem; slide: number } | null {
  if (!presenting) {
    const item = items.find((one) => one.itemId === lookedAt) ?? items.find((one) => one.slides.length > 0);
    return item?.slides.length ? { item, slide: 0 } : null;
  }
  const at = items.findIndex((one) => one.itemId === presenting.itemId);
  if (at < 0) return null;
  const slide = stepSlide(items[at]!.slides, presenting.slide, 1);
  if (slide !== null) return { item: items[at]!, slide };
  const item = items.slice(at + 1).find((one) => one.slides.length > 0);
  return item ? { item, slide: 0 } : null;
}

/**
 * The set's running order (issue #358): every item, the one on the screens
 * marked live, the one looked at picked out. An item looks at itself; its
 * button puts it up. `layout`: a column down the left, or a row along the
 * top that scrolls sideways (Display options). Each item is a card of its
 * own, so it can show more than the sidebar's list does - a timer, autoplay -
 * as those come.
 */
export function Rundown({ items, itemId, onLook, layout = "column" }: { items: OperatorItem[]; itemId: string | null; onLook: (itemId: string) => void; layout?: "column" | "row" }) {
  const { t } = useTranslation();
  const { session, canPresent } = useLive();
  const { present } = useOperatorHost();
  const presenting = session?.presenting ?? null;
  const putUp = (item: OperatorItem) => {
    present({ itemId: item.itemId, slide: 0, black: false, slideKey: item.key });
    if (item.itemId !== itemId) onLook(item.itemId);
  };
  const row = layout === "row";
  const auto = useAutoHere();
  return (
    <nav aria-label={t("screens.operator.rundown")} className={cn("flex min-w-0 flex-col gap-2", row && "-mx-1 px-1")} data-testid="operator-rundown" data-layout={layout} data-strip={row ? "" : undefined}>
      {row ? null : <h2 className="text-sm font-semibold">{t("screens.operator.rundown")}</h2>}
      <ol className={cn("flex gap-1", row ? "gap-2 overflow-x-auto pb-1" : "flex-col")}>
        {items.map((item, index) => {
          const live = presenting?.itemId === item.itemId;
          const looked = item.itemId === itemId;
          return (
            <Fragment key={item.itemId}>
            {/* Its segment's name (issue #887), above the first of its items; in a row, on each. */}
            {!row && item.segment && item.segment.id !== items[index - 1]?.segment?.id ? (
              <li className="truncate px-2 pt-2 text-xs font-semibold text-muted-foreground" data-testid="operator-rundown-segment">
                {item.segment.name}
              </li>
            ) : null}
            <li
              className={cn("group relative flex items-center gap-1 rounded-md border", row ? "w-56 shrink-0 bg-card" : null, looked ? "border-primary bg-primary/10" : row ? null : "border-transparent hover:bg-muted", live && "border-red-500/60")}
              data-testid="operator-rundown-card"
            >
              <button type="button" onClick={() => onLook(item.itemId)} aria-current={looked ? "true" : undefined} className={cn("flex min-w-0 flex-1 items-center gap-2 text-left text-sm", row ? "px-2.5 py-1.5" : "px-2 py-2")} data-testid="operator-rundown-item" data-live={live ? "" : undefined}>
                <span className={cn("shrink-0 text-xs text-muted-foreground tabular-nums", row ? null : "w-5 text-right")}>{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {row && item.segment ? `${item.segment.name} · ` : null}
                    {live ? (
                      <span className="font-medium text-red-600 dark:text-red-400">
                        {t("screens.operator.live")} · {slidePlace(t, item.slides, presenting?.slide ?? 0)}
                      </span>
                    ) : (
                      t("screens.operator.slideCount", { count: slidesInOrder(item.slides) })
                    )}
                  </span>
                </span>
              </button>
              <Button
                size="icon"
                variant="ghost"
                className="mr-1 size-8 shrink-0"
                disabled={!canPresent || item.slides.length === 0}
                onClick={() => putUp(item)}
                title={t("screens.operator.putUp")}
                aria-label={t("screens.operator.putUpItem", { title: item.title })}
                data-testid="operator-rundown-present"
              >
                <MonitorUp />
              </Button>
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

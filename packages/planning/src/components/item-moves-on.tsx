import { formatTimer, type SetAutoNext, type SetlistItem, type UpdateSetlistItemRequest } from "@oneverse/core";
import { StepForward } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { NativeSelect } from "@oneverse/ui/components/native-select";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";

/** The times an item stays up before the next one, to pick from (seconds). */
const AFTER_SECONDS = [5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 900, 1800, 3600];
const nextValue = (next: SetAutoNext | null) => (!next ? "" : next.when === "finished" ? "finished" : String(next.seconds));
const nextFrom = (value: string): SetAutoNext | null => (!value ? null : value === "finished" ? { when: "finished" } : { when: "after", seconds: Number(value) });

/** What an item does by itself on the screens (issue #895), in a few words: null when someone moves it on. */
function useMovesOn(item: SetlistItem): string | null {
  const { t } = useTranslation();
  const next = item.autoNext ?? null;
  const said = [
    item.deck?.timed && !item.deck.media && item.autoplay !== false ? t("sets.movesOn.autoplay") : null,
    next?.when === "finished" ? t("sets.movesOn.nextFinished") : next ? t("sets.movesOn.nextAfter", { time: formatTimer(next.seconds) }) : null,
  ].filter(Boolean);
  return said.length ? said.join(" · ") : null;
}

/**
 * What an item of a set does by itself on the screens (issue #895): whether
 * a presentation plays by the times set in Slides, and what starts the next
 * item. Said in words beside its button once there's something to say; the
 * words alone for who can't change it.
 */
export function ItemMovesOn({ item, title, canEdit, onChange, className }: { item: SetlistItem; title: string; canEdit: boolean; onChange: (change: UpdateSetlistItemRequest) => void; className?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const summary = useMovesOn(item);
  const next = item.autoNext ?? null;
  const custom = next?.when === "after" && !AFTER_SECONDS.includes(next.seconds) ? [next.seconds] : [];
  const finishes = item.timer?.kind === "countdown" || (!!item.deck?.timed && item.autoplay !== false);

  if (!canEdit) {
    return summary ? (
      <span className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground", className)} data-testid="set-item-moves-on">
        <StepForward className="size-3.5 shrink-0" aria-hidden />
        {summary}
      </span>
    ) : null;
  }
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn("h-7 max-w-full gap-1 px-1.5 text-xs font-normal", summary ? "text-foreground" : "text-muted-foreground", className)}
            aria-label={summary ? `${t("sets.movesOn.label", { title })} (${summary})` : t("sets.movesOn.label", { title })}
            title={t("sets.movesOn.title")}
            data-testid="set-item-moves-on"
          />
        }
      >
        <StepForward className={cn("size-3.5 shrink-0", summary && "text-primary")} />
        {summary ? <span className="truncate">{summary}</span> : null}
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3" data-testid="set-item-moves-on-panel">
        <p className="text-sm font-medium">{t("sets.movesOn.title")}</p>
        {/* Photos and a video say when they move on themselves. */}
        {item.deck && !item.deck.media ? (
          <div className="flex flex-col gap-1">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4 accent-primary" checked={!!item.deck.timed && item.autoplay !== false} disabled={!item.deck.timed} onChange={(event) => onChange({ autoplay: event.target.checked })} data-testid="set-item-autoplay" />
              {t("sets.movesOn.autoplay")}
            </label>
            <p className="text-xs text-muted-foreground">{t(item.deck.timed ? "sets.movesOn.autoplayHint" : "sets.movesOn.noTimes")}</p>
          </div>
        ) : null}
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-sm">
            {t("sets.movesOn.next")}
          </label>
          <NativeSelect id={id} value={nextValue(next)} onChange={(event) => onChange({ autoNext: nextFrom(event.target.value) })} className="w-full text-sm" data-testid="set-item-next">
            <option value="">{t("sets.movesOn.someone")}</option>
            <option value="finished">{t("sets.movesOn.finished")}</option>
            {[...AFTER_SECONDS, ...custom].map((seconds) => (
              <option key={seconds} value={seconds}>
                {t("sets.movesOn.after", { time: formatTimer(seconds) })}
              </option>
            ))}
          </NativeSelect>
          {next?.when === "finished" ? <p className="text-xs text-muted-foreground">{t(finishes ? "sets.movesOn.finishedHint" : item.deck?.media ? "sets.movesOn.mediaCantFinish" : "sets.movesOn.cantFinish")}</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

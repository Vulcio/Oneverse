import { formatTimer } from "@oneverse/core";
import { Pause, Play, SkipForward, StepForward } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { useLive, useOperatorHost } from "../host";
import { useAutoHere } from "../lib/auto-here";
import { useServerNow } from "../lib/server-now";

/**
 * What the set does next by itself (issue #895), and when: held where it is,
 * let go on, or sent on at once. Nothing when someone moves it on. `titleOf`
 * names an item, where the page knows the set's.
 */
export function MovesOn({ titleOf, disabled = false, compact = false, className }: { titleOf?: (itemId: string) => string | undefined; disabled?: boolean; /** In the operator's bar (issue #1025): Go now by its icon alone. */ compact?: boolean; className?: string }) {
  const { t } = useTranslation();
  const { session, canPresent } = useLive();
  const { hold, present } = useOperatorHost();
  const now = useServerNow();
  const auto = useAutoHere();
  const presenting = session?.presenting;
  if (!auto || !presenting) return null;
  const time = auto.at === null ? null : formatTimer(Math.max(0, Math.round((auto.at - now) / 1000)));
  const said = presenting.black
    ? t("screens.movesOn.black")
    : auto.held
      ? t("screens.movesOn.held")
      : presenting.playback?.playing === false && time === null
        ? t("screens.movesOn.paused")
      : time === null
        ? t("screens.movesOn.waiting")
        : auto.item
          ? t("screens.movesOn.item", { title: titleOf?.(auto.to.itemId) ?? t("screens.movesOn.nextItem"), time })
          : t("screens.movesOn.slide", { time });
  const off = disabled || !canPresent;
  return (
    <div className={cn("flex items-center gap-2 rounded-md border bg-card px-2.5 py-1", className)} data-testid="moves-on" data-held={auto.held ? "" : undefined}>
      <StepForward className="size-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 truncate text-sm tabular-nums" data-testid="moves-on-said">
        {said}
      </p>
      {hold ? (
        <Button type="button" size="sm" variant={auto.held ? "default" : "outline"} className="h-8" disabled={off} onClick={() => hold(!auto.held)} data-testid="moves-on-hold">
          {auto.held ? <Play /> : <Pause />}
          {t(auto.held ? "screens.movesOn.goOn" : "screens.movesOn.hold")}
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="ghost" className={cn("h-8", compact && "px-2")} disabled={off} onClick={() => present(auto.to)} aria-label={t("screens.movesOn.now")} title={compact ? t("screens.movesOn.now") : undefined} data-testid="moves-on-now">
        <SkipForward />
        {compact ? null : t("screens.movesOn.now")}
      </Button>
    </div>
  );
}

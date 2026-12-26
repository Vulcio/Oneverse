import { cn } from "@oneverse/ui/lib/utils";
import { ChevronsDown, Pause } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** Autoscroll's own icon (issue #414): the page going down, a pause while it does - never Play, which is for sound. */
function AutoscrollIcon({ playing }: { playing: boolean }) {
  return playing ? <Pause /> : <ChevronsDown />;
}

/**
 * Autoscroll's control, in Live and in Practice (issue #963): one pill saying
 * what it does, with the time the song takes beside it (`SongTimeButton`),
 * which is how fast the page goes. While the music plays, the page goes with
 * it, and the pill says so instead of a time.
 */
export function AutoscrollControl({
  playing,
  onToggle,
  disabled,
  following = false,
  time,
  stacked = false,
  className,
  testId,
}: {
  playing: boolean;
  onToggle: () => void;
  disabled?: boolean;
  /** The music plays: autoscroll follows it, at its pace. */
  following?: boolean;
  /** The song's time, a button that changes it; `className` is how it's drawn here. */
  time?: (className: string) => ReactNode;
  /** One over the other, for controls along the side of the screen. */
  stacked?: boolean;
  className?: string;
  testId: string;
}) {
  const { t } = useTranslation();
  const side = "flex items-center justify-center text-sm font-medium tabular-nums";
  return (
    <div
      className={cn("flex shrink-0 overflow-hidden rounded-full border bg-card text-card-foreground", stacked ? "w-16 flex-col rounded-3xl" : "h-11", className)}
      role="group"
      aria-label={t("live.autoscroll")}
      data-testid={testId}
      data-playing={playing ? "" : undefined}
    >
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-label={playing ? t("live.pause") : t("live.play")}
        title={playing ? t("live.pause") : t("live.autoscrollHint")}
        aria-pressed={playing}
        className={cn(
          "flex items-center justify-center font-medium disabled:opacity-40 [&_svg]:size-5 [&_svg]:shrink-0",
          stacked ? "flex-col gap-0.5 px-1 pt-2.5 pb-1.5 text-[0.65rem] leading-tight" : "gap-1.5 pr-3 pl-3.5 text-sm",
          playing ? "bg-primary text-primary-foreground" : "hover:bg-accent hover:text-accent-foreground",
        )}
      >
        <AutoscrollIcon playing={playing} />
        <span>{playing ? t("live.pauseShort") : t("live.autoscroll")}</span>
      </button>
      {playing && following ? (
        <span className={cn(side, "text-muted-foreground", stacked ? "px-1 py-2 text-center text-[0.65rem] leading-tight" : "border-l px-3")}>{t("live.withTheMusic")}</span>
      ) : (
        time?.(cn(side, "hover:bg-accent hover:text-accent-foreground", stacked ? "border-t py-2.5" : "border-l pr-3.5 pl-3"))
      )}
    </div>
  );
}

/** Practice's: at the bottom right, above whatever is docked there. */
export function FloatingAutoscroll({ onHide, ...control }: Omit<Parameters<typeof AutoscrollControl>[0], "stacked" | "className" | "testId"> & { /** It's gone (another view): autoscroll stops. */ onHide?: () => void }) {
  const hide = useRef(onHide);
  hide.current = onHide;
  useEffect(() => () => hide.current?.(), []);
  return (
    <div className="fixed right-4 z-30 sm:right-6" style={{ bottom: "calc(var(--stem-dock-height, 0px) + 1rem)" }}>
      <AutoscrollControl {...control} className="bg-background/95 shadow-md backdrop-blur" testId="practice-autoscroll" />
    </div>
  );
}

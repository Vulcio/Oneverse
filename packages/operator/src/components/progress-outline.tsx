import { autoProgress, type SyncAuto } from "@oneverse/core";
import { cn } from "@oneverse/ui/lib/utils";
import { useServerNow } from "../lib/server-now";

/**
 * The time to the set's next move (issue #895), drawn as the outline of what
 * it's about: a line that goes round it, whole as the move comes, still while
 * the time is held. Laid over a `relative` parent; `radius` is that parent's
 * corners. The words of `MovesOn` say the same to a screen reader. `from`:
 * when that time began. Key it by what's shown, so it starts over, not back.
 */
export function ProgressOutline({ auto, from, radius, className }: { auto: SyncAuto; from: number; radius: number; className?: string }) {
  const passed = autoProgress(auto, from, useServerNow());
  if (passed === null) return null;
  return (
    <svg className={cn("pointer-events-none absolute inset-0.5 size-[calc(100%-0.25rem)] overflow-visible text-primary", className)} aria-hidden data-testid="progress-outline" data-passed={passed.toFixed(2)}>
      <rect
        width="100%"
        height="100%"
        rx={radius - 2}
        fill="none"
        stroke="currentColor"
        strokeWidth={4}
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset={1 - passed}
        className="transition-[stroke-dashoffset] duration-250 ease-linear motion-reduce:transition-none"
      />
    </svg>
  );
}

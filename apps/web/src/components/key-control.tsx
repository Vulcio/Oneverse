import { prettyChord, TRANSPOSE_STEP_OPTIONS, transposeKey } from "@oneverse/core";
import { ChevronsUpDown, Minus, Plus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@oneverse/ui/lib/utils";

/** The same transposition by the smaller move, -5 to +6: eleven up is one down. */
export const nearestSteps = (steps: number) => ((((steps + 5) % 12) + 12) % 12) - 5;

const signed = (steps: number) => (steps > 0 ? `+${steps}` : steps < 0 ? `−${-steps}` : "0");

const STEP = "flex h-9 w-10 shrink-0 cursor-pointer items-center justify-center text-primary transition-colors hover:bg-primary/15 active:bg-primary/25 pointer-coarse:h-11 pointer-coarse:w-12 [&_svg]:size-4.5";

/**
 * The key a song's practised in (issue #965): − and + around it, always in
 * view, and any other key a tap on it away. `songKey` is what it's in
 * before `steps`: the song's own, or the set's. The song itself never
 * changes. A song without a key is moved all the same, shown by how far.
 */
export function KeyControl({ songKey, steps, onChange, hint, testId, children }: { songKey: string | null; steps: number; onChange: (steps: number) => void; /** Whose it is: "Yours, for practising". */ hint: string; testId: string; /** Beside the way back, while it's changed. */ children?: ReactNode }) {
  const { t } = useTranslation();
  const nameOf = (by: number) => {
    const key = songKey ? transposeKey(songKey, by) : null;
    return key ? prettyChord(key) : null;
  };
  const key = nameOf(steps);
  const title = key ? t("transpose.key") : t("transpose.title");
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span
        role="group"
        aria-label={t("transpose.title")}
        title={hint}
        className={cn("inline-flex items-center overflow-hidden rounded-full border border-primary/40 bg-primary/5 text-sm font-medium", steps !== 0 && "border-primary bg-primary/15")}
        data-testid={testId}
        data-steps={steps}
      >
        <button type="button" className={STEP} onClick={() => onChange(nearestSteps(steps - 1))} aria-label={t("transpose.down")} title={t("transpose.down")} data-testid={`${testId}-down`}>
          <Minus />
        </button>
        <label className="relative flex h-9 cursor-pointer items-center gap-1.5 px-1.5 hover:bg-primary/15 pointer-coarse:h-11 has-focus-visible:ring-2 has-focus-visible:ring-ring">
          <span className="text-muted-foreground">{title}</span>
          {/* As wide in every key: + stays under the finger as it's tapped again. */}
          <span className="min-w-8 text-center text-base font-bold" aria-live="polite" data-testid={`${testId}-now`}>
            {key ?? signed(steps)}
          </span>
          {key ? <span className="min-w-4.5 text-xs text-primary tabular-nums">{steps !== 0 ? signed(steps) : null}</span> : null}
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <select className="absolute inset-0 cursor-pointer text-base opacity-0" value={steps} onChange={(event) => onChange(Number(event.target.value))} aria-label={t("transpose.pick")} data-testid={`${testId}-select`}>
            {TRANSPOSE_STEP_OPTIONS.map((by) => {
              const name = nameOf(by);
              return (
                <option key={by} value={by}>
                  {name ? (by === 0 ? name : `${name} (${signed(by)})`) : signed(by)}
                </option>
              );
            })}
          </select>
        </label>
        <button type="button" className={STEP} onClick={() => onChange(nearestSteps(steps + 1))} aria-label={t("transpose.up")} title={t("transpose.up")} data-testid={`${testId}-up`}>
          <Plus />
        </button>
      </span>
      {steps !== 0 ? (
        <>
          <button type="button" className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/15 pointer-coarse:h-11 [&_svg]:size-4" onClick={() => onChange(0)} data-testid={`${testId}-reset`}>
            <RotateCcw />
            {t("transpose.reset", { key: nameOf(0) ?? signed(0) })}
          </button>
          {children}
        </>
      ) : null}
    </span>
  );
}

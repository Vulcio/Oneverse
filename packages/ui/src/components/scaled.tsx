import { createContext, useContext, type ComponentProps, type CSSProperties } from "react";

/**
 * Everything in it bigger or smaller together (a chart's text size, small
 * chord diagrams): its text, its spacing and its icons, by changing what
 * Tailwind's sizes are made of (`--text-*`, `--spacing`).
 *
 * Not CSS `zoom` (issue #962): Safari on iPad puts zoomed text back to its own size and
 * zooms only what's around it (its text autosizing, which an iPhone does
 * another way), and older Safaris measure zoomed elements in other pixels.
 *
 * A size in it that isn't one of Tailwind's (`text-[10px]`, an inline style)
 * follows with `calc(… * var(--scale, 1))`, or `useScale()` in code.
 */

/** Tailwind's text sizes, in rem. */
const TEXT_REM = { xs: 0.75, sm: 0.875, base: 1, lg: 1.125, xl: 1.25, "2xl": 1.5, "3xl": 1.875, "4xl": 2.25, "5xl": 3, "6xl": 3.75, "7xl": 4.5, "8xl": 6, "9xl": 8 };
/** Tailwind's spacing step, in rem. */
const SPACING_REM = 0.25;

const ScaleContext = createContext(1);

/** How much bigger than usual things are here: 1 outside a `Scaled`. */
export function useScale(): number {
  return useContext(ScaleContext);
}

function scaleStyle(by: number, total: number): CSSProperties {
  const style: Record<string, string | number> = { "--scale": total, "--spacing": `${SPACING_REM * total}rem`, fontSize: `${by}em` };
  for (const [name, rem] of Object.entries(TEXT_REM)) style[`--text-${name}`] = `${rem * total}rem`;
  return style;
}

/** `by`: how many times bigger, on top of the `Scaled` it's in; `alone`, whatever that is (in a card or a menu, drawn outside it). */
export function Scaled({ by, alone = false, style, ...props }: ComponentProps<"div"> & { by: number; alone?: boolean }) {
  const around = useScale();
  const total = alone ? by : around * by;
  return (
    <ScaleContext.Provider value={total}>
      <div style={{ ...scaleStyle(by, total), ...style }} data-scale={by} {...props} />
    </ScaleContext.Provider>
  );
}

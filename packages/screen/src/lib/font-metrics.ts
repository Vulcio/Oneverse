import type { DeckFontMetrics } from "@oneverse/core";
import { useSyncExternalStore } from "react";

/**
 * A font's vertical measures as the browser draws it (issue #723): its ascent and descent from a canvas, its line
 * gap from what a line of it takes when nothing sets its height. Kept until another font finishes loading, since
 * until then the browser measures a fallback.
 */
const measured = new Map<string, DeckFontMetrics | null>();
let version = 1;
let probe: { context: CanvasRenderingContext2D; line: HTMLSpanElement } | null = null;

const AT = 200;

export function fontMetrics(family: string, weight: number | string | undefined, style: string | undefined, stretch: string | undefined): DeckFontMetrics | null {
  if (typeof document === "undefined") return null;
  const key = [family, weight ?? 400, style ?? "normal", stretch ?? "normal"].join("|");
  if (measured.has(key)) return measured.get(key)!;
  let metrics: DeckFontMetrics | null = null;
  try {
    if (!probe) {
      const context = document.createElement("canvas").getContext("2d");
      const line = document.createElement("span");
      line.setAttribute("aria-hidden", "true");
      Object.assign(line.style, { position: "absolute", left: "-10000px", top: "0", visibility: "hidden", lineHeight: "normal", whiteSpace: "pre", display: "inline-block", padding: "0", margin: "0", border: "0" });
      line.textContent = "H";
      document.body.appendChild(line);
      if (context) probe = { context, line };
    }
    if (probe) {
      const font = `${style ?? "normal"} ${weight ?? 400} ${AT}px ${family}`;
      probe.context.font = font;
      const found = probe.context.measureText("H");
      const ascent = found.fontBoundingBoxAscent / AT;
      const descent = found.fontBoundingBoxDescent / AT;
      Object.assign(probe.line.style, { fontFamily: family, fontWeight: String(weight ?? 400), fontStyle: style ?? "normal", fontStretch: stretch ?? "normal", fontSize: `${AT}px` });
      const whole = probe.line.getBoundingClientRect().height / AT;
      if (ascent > 0 && descent >= 0 && whole > 0) metrics = { ascent, descent, gap: Math.max(0, whole - ascent - descent) };
    }
  } catch {
    metrics = null;
  }
  measured.set(key, metrics);
  return metrics;
}

function subscribe(changed: () => void): () => void {
  if (typeof document === "undefined" || !document.fonts) return () => {};
  const loaded = () => {
    measured.clear();
    version += 1;
    changed();
  };
  document.fonts.addEventListener("loadingdone", loaded);
  return () => document.fonts.removeEventListener("loadingdone", loaded);
}

/** 0 while the page is drawn on the server and hydrated, then a number that changes each time fonts finish loading. */
export function useFontsLoaded(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
}

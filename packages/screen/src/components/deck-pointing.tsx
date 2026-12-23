import type { PointPlace, SyncPoint } from "@oneverse/core";
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type PointerEvent, type PointerEventHandler } from "react";
import { PRESS_SHOWN_MS, showPresses, type PointerTool, type Pointing } from "../lib/pointing.js";

/**
 * Pointing at the slides drawn inside (issue #890): what's drawn (`pointing`),
 * and under the hand of whoever presents, the tool they hold and what they do
 * with it (`onPoint`). Null where nothing's pointed at: a thumbnail, a preview.
 */
export interface DeckPointed {
  pointing: Pointing;
  tool?: PointerTool | null;
  onPoint?: ((slide: string, point: SyncPoint) => void) | null;
}
export const DeckPointingHere = createContext<DeckPointed | null>(null);

/** Tells where something on the slide was pressed, for a circle to show it on the screens: null where it isn't to be. */
export function usePressShown(slideId: string): ((place: PointPlace) => void) | null {
  const onPoint = useContext(DeckPointingHere)?.onPoint;
  const shown = showPresses.use();
  return onPoint && shown ? (place) => onPoint(slideId, { kind: "press", place }) : null;
}

const within = (value: number) => Math.min(1, Math.max(0, value));
/** Where on `box` a point of the page is, as fractions of it. */
export const placeIn = (box: DOMRect, x: number, y: number): PointPlace => [within((x - box.left) / (box.width || 1)), within((y - box.top) / (box.height || 1))];

/** The laser's colour, a warm red seen on light and dark alike. */
const LASER = "#ff3b30";
const HIGHLIGHT = "#ffd60a";
/** How long the laser's trail is. */
const TRAIL_MS = 160;
/** The nearest two places of a highlighter's line are (fractions of the slide). */
const LINE_STEP = 0.004;

/** Over a slide: what's pointed at, and with a tool held, where it's used. In the slide's own units. */
export function PointedAt({ slideId, width, height, here: { pointing, tool, onPoint } }: { slideId: string; width: number; height: number; here: DeckPointed }) {
  const presses = useSyncExternalStore(pointing.subscribe, pointing.presses, pointing.presses);
  const { laser, lines } = useSyncExternalStore(pointing.subscribe, () => pointing.of(slideId), () => pointing.of(slideId));
  useEffect(() => () => pointing.drop(slideId), [pointing, slideId]);
  const dot = useRef<SVGGElement>(null);
  const trail = useRef<SVGPolylineElement>(null);
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const draw = () => {
      const { places, gone } = pointing.of(slideId).laser;
      const now = performance.now();
      const shown = places.length > 0 && (gone === null || now < gone);
      const after = places.findIndex((one) => one.at > now);
      const to = after < 0 ? places.at(-1) : places[after];
      const from = after > 0 ? places[after - 1] : to;
      if (dot.current) dot.current.style.visibility = shown ? "visible" : "hidden";
      if (shown && from && to) {
        const part = to.at > from.at ? within((now - from.at) / (to.at - from.at)) : 1;
        const head = [0, 1].map((axis) => (from.place[axis]! + (to.place[axis]! - from.place[axis]!) * part) * (axis ? height : width));
        dot.current?.setAttribute("transform", `translate(${head.join(" ")})`);
        const behind = still ? [] : places.filter((one) => one.at <= now && one.at > now - TRAIL_MS).map((one) => `${one.place[0] * width},${one.place[1] * height}`);
        trail.current?.setAttribute("points", behind.length ? [...behind, head.join(",")].join(" ") : "");
      } else trail.current?.setAttribute("points", "");
      if (shown) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [laser, pointing, slideId, width, height]);

  const unit = Math.min(width, height);
  const line = useRef<{ id: string; last: PointPlace } | null>(null);
  const placeOf = (event: PointerEvent<SVGSVGElement>) => placeIn(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
  const held = tool && onPoint ? tool : null;
  // The laser follows a mouse, and a finger or a pen while it's down.
  const lets: PointerEventHandler<SVGSVGElement> = (event) => {
    if (held === "laser" && (event.type === "pointerleave" || event.pointerType !== "mouse")) onPoint!(slideId, { kind: "laser", places: [] });
    line.current = null;
  };
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: "absolute", inset: 0, width, height, overflow: "hidden", pointerEvents: held ? "auto" : "none", touchAction: held ? "none" : undefined, cursor: held === "laser" ? "none" : held ? "crosshair" : undefined }}
      onPointerDown={(event) => {
        if (!held || event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        const place = placeOf(event);
        if (held === "laser") return onPoint!(slideId, { kind: "laser", places: [place] });
        line.current = { id: crypto.randomUUID(), last: place };
        onPoint!(slideId, { kind: "line", line: line.current.id, places: [place] });
      }}
      onPointerMove={(event) => {
        if (!held) return;
        const place = placeOf(event);
        if (held === "laser") {
          if (event.pointerType === "mouse" || event.buttons) onPoint!(slideId, { kind: "laser", places: [place] });
          return;
        }
        const now = line.current;
        if (!now || Math.hypot(place[0] - now.last[0], place[1] - now.last[1]) < LINE_STEP) return;
        now.last = place;
        onPoint!(slideId, { kind: "line", line: now.id, places: [place] });
      }}
      onPointerUp={(event) => {
        event.stopPropagation();
        lets(event);
      }}
      onPointerCancel={lets}
      onPointerLeave={lets}
      // A tool never moves the slides.
      onClick={(event) => held && event.stopPropagation()}
      aria-hidden
      data-testid="deck-pointed"
      data-tool={held ?? undefined}
    >
      {lines.map(({ id, places }) => (
        <polyline key={id} points={(places.length === 1 ? [places[0]!, places[0]!] : places).map(([x, y]) => `${x * width},${y * height}`).join(" ")} fill="none" stroke={HIGHLIGHT} strokeOpacity={0.45} strokeWidth={unit * 0.045} strokeLinecap="round" strokeLinejoin="round" data-testid="deck-highlight" />
      ))}
      {presses.map(({ id, place, at }) => (
        <Pressed key={id} since={at} x={place[0] * width} y={place[1] * height} r={unit * 0.06} />
      ))}
      <polyline ref={trail} fill="none" stroke={LASER} strokeOpacity={0.45} strokeWidth={unit * 0.012} strokeLinecap="round" strokeLinejoin="round" />
      <g ref={dot} style={{ visibility: "hidden" }} data-testid="deck-laser">
        <circle r={unit * 0.022} fill={LASER} opacity={0.3} />
        <circle r={unit * 0.012} fill={LASER} />
        <circle r={unit * 0.005} fill="#ffffff" />
      </g>
    </svg>
  );
}

/** A circle where something was pressed: it spreads and fades, or with less motion wanted, only fades. */
function Pressed({ since, x, y, r }: { since: number; x: number; y: number; r: number }) {
  const circle = useRef<SVGGElement>(null);
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const at = `translate(${x}px, ${y}px)`;
    const shown = circle.current?.animate([{ transform: `${at} scale(${still ? 1 : 0.25})`, opacity: 1 }, { transform: `${at} scale(1)`, opacity: 0 }], { duration: PRESS_SHOWN_MS, easing: "ease-out", fill: "forwards" });
    // Drawn again on the slide it brought: it goes on from there.
    if (shown) shown.currentTime = performance.now() - since;
  }, [since, x, y]);
  // White in a dark ring, seen on any slide.
  return (
    <g ref={circle} style={{ transform: `translate(${x}px, ${y}px)` }} data-testid="deck-pressed">
      <circle r={r} fill="#ffffff" fillOpacity={0.35} stroke="#ffffff" strokeWidth={r * 0.1} />
      <circle r={r * 1.08} fill="none" stroke="#000000" strokeOpacity={0.35} strokeWidth={r * 0.06} />
    </g>
  );
}

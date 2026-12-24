import { POINT_EVERY_MS, POINTS_MAX, type PointPlace, type SyncPoint, type SyncPointed } from "@oneverse/core";
import { createDeviceStore } from "@oneverse/ui/lib/device-store";

export type PointerTool = "laser" | "highlighter";

/** What's pointed at on a slide now (issue #890). */
export interface SlidePointed {
  /** Where the laser goes, each place with when it's there; `gone`, when it was let go. */
  laser: { places: { place: PointPlace; at: number }[]; gone: number | null };
  lines: readonly { id: string; places: readonly PointPlace[] }[];
}

/** Something pressed, and when: shown on whatever slide is there now, since pressing it may have brought another. */
export interface PointedPress {
  id: number;
  place: PointPlace;
  at: number;
}

const NOTHING: SlidePointed = { laser: { places: [], gone: 0 }, lines: [] };
/** How much of the laser's way is kept: where it comes from, on its way to the next place. */
const LASER_KEPT_MS = 1000;
/** How long a press's circle shows. */
export const PRESS_SHOWN_MS = 700;
const LINES_MAX = 200;

/**
 * What's pointed at on the slides, as this device drew it or was told
 * (issue #890): in memory only, and a slide's gone with it.
 */
export function createPointing() {
  const slides = new Map<string, SlidePointed>();
  const listeners = new Set<() => void>();
  let presses: readonly PointedPress[] = [];
  let pressed = 0;
  const tell = () => {
    for (const listener of listeners) listener();
  };
  const set = (slide: string, next: SlidePointed | null) => {
    if (next) slides.set(slide, next);
    else if (!slides.delete(slide)) return;
    tell();
  };
  return {
    of: (slide: string): SlidePointed => slides.get(slide) ?? NOTHING,
    presses: () => presses,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `spread`: heard from another device, its places played over the time they took. */
    add({ slide, point }: SyncPointed, spread = false) {
      const now = performance.now();
      const was = slides.get(slide) ?? NOTHING;
      if (point.kind === "wipe") return set(slide, { ...was, lines: [] });
      if (point.kind === "laser") {
        const last = was.laser.places.at(-1)?.at ?? 0;
        if (!point.places.length) return set(slide, { ...was, laser: { ...was.laser, gone: Math.max(now, last) } });
        // Behind already (a slow connection): caught up at once.
        const from = !spread || last > now + POINT_EVERY_MS * 3 ? now : Math.max(now, last);
        const each = spread ? POINT_EVERY_MS / point.places.length : 0;
        const kept = was.laser.gone === null || was.laser.gone > now ? was.laser.places.filter((one) => one.at > now - LASER_KEPT_MS && one.at <= from) : [];
        return set(slide, { ...was, laser: { places: [...kept, ...point.places.map((place, index) => ({ place, at: from + each * (index + 1) }))], gone: null } });
      }
      if (point.kind === "press") {
        const id = ++pressed;
        presses = [...presses, { id, place: point.place, at: now }];
        setTimeout(() => {
          presses = presses.filter((one) => one.id !== id);
          tell();
        }, PRESS_SHOWN_MS);
        return tell();
      }
      const at = was.lines.findIndex((one) => one.id === point.line);
      const lines = at < 0 ? [...was.lines, { id: point.line, places: point.places }].slice(-LINES_MAX) : was.lines.map((one, index) => (index === at ? { ...one, places: [...one.places, ...point.places] } : one));
      set(slide, { ...was, lines });
    },
    /** A slide with highlighter lines on it. */
    lined: () => [...slides].find(([, one]) => one.lines.length > 0)?.[0] ?? null,
    /** The slide's gone: what was drawn on it too. */
    drop: (slide: string) => set(slide, null),
  };
}
export type Pointing = ReturnType<typeof createPointing>;

/** Sends what's pointed at, places gathered for a moment so a few messages a second say it all. */
export function pointSender(send: (pointed: SyncPointed) => void) {
  let waiting: SyncPointed | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (waiting) send(waiting);
    waiting = null;
  };
  const same = (a: SyncPoint, b: SyncPoint) => (a.kind === "laser" && b.kind === "laser" && a.places.length > 0 && b.places.length > 0) || (a.kind === "line" && b.kind === "line" && a.line === b.line);
  return (pointed: SyncPointed) => {
    const { slide, point } = pointed;
    if (waiting && waiting.slide === slide && same(waiting.point, point) && "places" in waiting.point && "places" in point) {
      const places = [...waiting.point.places, ...point.places];
      waiting = { slide, point: { ...waiting.point, places } };
      if (places.length >= POINTS_MAX) flush();
      return;
    }
    flush();
    waiting = pointed;
    if (point.kind === "laser" ? point.places.length > 0 : point.kind === "line") timer = setTimeout(flush, POINT_EVERY_MS);
    else flush();
  };
}

/** Whether a circle shows what this device's person presses on a slide: on, until they say otherwise. */
export const showPresses = createDeviceStore<boolean>("oneverse.showPresses", { fallback: true, parse: (raw) => raw !== "off", format: (on) => (on ? null : "off") });

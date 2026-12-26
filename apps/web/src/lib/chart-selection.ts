import type { SongDocumentV2 } from "@oneverse/core";
import { useEffect, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { dockHeight } from "#/lib/follow-view";

/**
 * Part of a chart selected as text is (issue #974): dragged across, by a
 * mouse or a finger going sideways (up and down scrolls the page), then by
 * the handles at its two ends. It goes from chord to chord: each word is
 * with the chord sounding on it, so what's highlighted is what's chosen.
 */

type End = "from" | "to";

export interface ChartSelectionOptions {
  /** Where the chart is drawn (`SongChart`). */
  area: RefObject<HTMLElement | null>;
  enabled: boolean;
  /** The song as written, for the chord a word is under. */
  song: Pick<SongDocumentV2, "sections">;
  /** The chords there are to choose from, in the order they're written. */
  chordIds: readonly string[];
  /** The first and last chosen, as places in `chordIds`. */
  from: number;
  to: number;
  /** Where the chart is seen from, on the screen: under what's stuck at the top. */
  top: () => number;
  onSelect: (from: number, to: number) => void;
  /** A tap, on a word or a chord. */
  onTap: (from: number, to: number) => void;
}

/** A piece of a line on the page, and the chords it's with (places in `chordIds`). */
interface Cell {
  element: HTMLElement;
  from: number;
  to: number;
}

/** How far a mouse or a finger goes before it's selecting, not tapping, in pixels. */
const START_PX = 5;
/** This near the top or the bottom of what's seen, the page scrolls, in pixels. */
const EDGE_PX = 48;
/** How fast at most, in pixels a frame. */
const EDGE_SPEED = 12;

export function useChartSelection(options: ChartSelectionOptions) {
  const latest = useRef(options);
  latest.current = options;
  const { area, enabled, song, chordIds } = options;
  const layer = useRef<HTMLDivElement>(null);
  const handles = useRef<Record<End, HTMLElement | null>>({ from: null, to: null });

  /** Each line's chords, by where they are in it. */
  const lines = useMemo(() => {
    const places = new Map(chordIds.map((id, i) => [id, i]));
    const found = new Map<string, { at: number; place: number }[]>();
    for (const section of song.sections)
      for (const line of section.lines) {
        const own = line.chords.flatMap((chord) => (places.has(chord.id) ? [{ at: chord.at, place: places.get(chord.id)! }] : []));
        if (own.length > 0) found.set(line.id, own);
      }
    return { places, found };
  }, [song, chordIds]);

  /** The chart's pieces, each line where it's first sung. */
  const cellsOf = () => {
    const cells: Cell[] = [];
    const seen = new Set<string>();
    for (const line of area.current?.querySelectorAll<HTMLElement>("[data-line-id]") ?? []) {
      const id = line.dataset.lineId!;
      const chords = lines.found.get(id);
      if (!chords || seen.has(id) || line.getClientRects().length === 0) continue;
      seen.add(id);
      for (const element of line.querySelectorAll<HTMLElement>("[data-cell]")) {
        const own = [...element.querySelectorAll<HTMLElement>("[data-chord-ref]")].flatMap((chord) => lines.places.get(chord.dataset.chordRef!) ?? []);
        const at = Number(element.dataset.cell);
        // The words before a line's first chord go with it.
        const sounding = chords.reduce((found, chord) => (chord.at <= at ? chord : found), chords[0]!).place;
        cells.push({ element, from: own.length > 0 ? Math.min(...own) : sounding, to: own.length > 0 ? Math.max(...own) : sounding });
      }
    }
    return cells;
  };

  /** The piece at a place on the screen, or the nearest: on its row first. */
  const cellAt = (x: number, y: number): Cell | null => {
    let best: Cell | null = null;
    let least = Infinity;
    for (const cell of cellsOf()) {
      const box = cell.element.getBoundingClientRect();
      const across = Math.max(box.left - x, 0, x - box.right);
      const down = Math.max(box.top - y, 0, y - box.bottom);
      const far = down * 1000 + across;
      if (far < least) {
        least = far;
        best = cell;
      }
    }
    return best;
  };

  // Highlighted, with a handle at each end: drawn again after every render, as the chart may have been.
  const draw = () => {
    const element = area.current;
    if (!element) return;
    const { from, to } = latest.current;
    const on = latest.current.enabled;
    const lit = new Set<Element>();
    const chosen = on ? cellsOf().filter((cell) => cell.from <= to && cell.to >= from) : [];
    for (const cell of chosen) {
      lit.add(cell.element);
      for (const chord of cell.element.querySelectorAll("[data-chord-ref]")) lit.add(chord);
    }
    for (const one of element.querySelectorAll("[data-cell], [data-chord-ref]")) one.toggleAttribute("data-chosen", lit.has(one));
    const over = layer.current?.getBoundingClientRect();
    // Not at a space at the end of a line.
    const words = chosen.filter((cell) => cell.element.textContent?.trim());
    const place = (end: End, cell: Cell | undefined) => {
      const handle = handles.current[end];
      if (!handle || !over || !cell) return;
      const box = cell.element.getBoundingClientRect();
      handle.style.left = `${(end === "from" ? box.left : box.right) - over.left}px`;
      handle.style.top = `${box.top - over.top}px`;
      handle.style.height = `${box.height}px`;
    };
    place("from", words[0]);
    place("to", words.at(-1));
  };
  useLayoutEffect(draw);
  const drawing = useRef(draw);
  drawing.current = draw;
  useEffect(() => {
    const element = area.current;
    if (!enabled || !element) return;
    const observer = new ResizeObserver(() => drawing.current());
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled]);

  /** Selecting, from a chord that stays to wherever the pointer goes; the page scrolls under it near an edge. */
  const drag = useRef<{ from: number; to: number; dx: number; dy: number; x: number; y: number; frame: number } | null>(null);
  const follow = () => {
    const at = drag.current;
    if (!at) return;
    const cell = cellAt(at.x + at.dx, at.y + at.dy);
    if (!cell) return;
    const from = Math.min(at.from, cell.from);
    const to = Math.max(at.to, cell.to);
    if (from !== latest.current.from || to !== latest.current.to) latest.current.onSelect(from, to);
  };
  const followRef = useRef(follow);
  followRef.current = follow;
  const start = (kept: { from: number; to: number }, x: number, y: number, dx = 0, dy = 0) => {
    stop();
    const scroll = () => {
      const at = drag.current;
      if (!at) return;
      const above = latest.current.top() + EDGE_PX - at.y;
      const below = at.y - (window.innerHeight - dockHeight() - EDGE_PX);
      const by = above > 0 ? -above : Math.max(0, below);
      if (by !== 0) {
        window.scrollBy({ top: Math.max(-EDGE_SPEED, Math.min(EDGE_SPEED, by / 4)), behavior: "instant" });
        followRef.current();
      }
      at.frame = requestAnimationFrame(scroll);
    };
    drag.current = { from: kept.from, to: kept.to, dx, dy, x, y, frame: requestAnimationFrame(scroll) };
  };
  const move = (x: number, y: number) => {
    if (!drag.current) return;
    drag.current.x = x;
    drag.current.y = y;
    followRef.current();
  };
  const stop = () => {
    if (drag.current) cancelAnimationFrame(drag.current.frame);
    drag.current = null;
  };
  const tools = useRef({ cellAt, start, move, stop });
  tools.current = { cellAt, start, move, stop };

  // On the chart itself, whose taps are the selection's while it's on: no diagram, no note.
  useEffect(() => {
    const element = area.current;
    if (!enabled || !element) return;
    let pressed: { id: number; x: number; y: number; cell: Cell } | null = null;
    let selected = false;
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary) {
        // A second finger: a pinch.
        pressed = null;
        tools.current.stop();
        return;
      }
      selected = false;
      const cell = event.button === 0 ? tools.current.cellAt(event.clientX, event.clientY) : null;
      pressed = cell && { id: event.pointerId, x: event.clientX, y: event.clientY, cell };
    };
    const onMove = (event: PointerEvent) => {
      if (pressed?.id !== event.pointerId) return;
      if (!selected) {
        if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < START_PX) return;
        selected = true;
        element.setPointerCapture(event.pointerId);
        tools.current.start(pressed.cell, event.clientX, event.clientY);
      }
      tools.current.move(event.clientX, event.clientY);
    };
    // The browser took the finger, to scroll the page.
    const onCancel = () => {
      pressed = null;
      tools.current.stop();
    };
    // A tap is told as it's lifted: the browser may keep back the click of one just after a swipe.
    const onUp = (event: PointerEvent) => {
      if (pressed?.id === event.pointerId && !selected) latest.current.onTap(pressed.cell.from, pressed.cell.to);
      onCancel();
    };
    const onClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      // Enter or the space bar on a chord: no pointer.
      if (event.detail !== 0) return;
      const box = (event.target as Element).getBoundingClientRect();
      const cell = tools.current.cellAt(box.left + box.width / 2, box.top + box.height / 2);
      if (cell) latest.current.onTap(cell.from, cell.to);
    };
    element.addEventListener("pointerdown", onDown);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerup", onUp);
    element.addEventListener("pointercancel", onCancel);
    element.addEventListener("click", onClick, { capture: true });
    element.setAttribute("data-selecting", "");
    return () => {
      tools.current.stop();
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerup", onUp);
      element.removeEventListener("pointercancel", onCancel);
      element.removeEventListener("click", onClick, { capture: true });
      element.removeAttribute("data-selecting");
    };
  }, [enabled]);

  /** An end's handle: dragged past the other, they change places; the arrow keys move it a chord. */
  const handle = (end: End) => ({
    ref: (element: HTMLElement | null) => {
      handles.current[end] = element;
    },
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (!event.isPrimary || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const { from, to } = latest.current;
      const other = end === "from" ? to : from;
      // From where it's held to the word beside it, wherever on the handle the finger is.
      const x = Number.parseFloat(event.currentTarget.style.left) + (layer.current?.getBoundingClientRect().left ?? 0) + (end === "from" ? 4 : -4);
      const box = event.currentTarget.getBoundingClientRect();
      start({ from: other, to: other }, event.clientX, event.clientY, x - event.clientX, box.top + box.height / 2 - event.clientY);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => move(event.clientX, event.clientY),
    onPointerUp: stop,
    onPointerCancel: stop,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const by = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : 0;
      if (by === 0) return;
      event.preventDefault();
      event.stopPropagation();
      const { from, to, onSelect } = latest.current;
      const next = end === "from" ? Math.max(0, Math.min(to, from + by)) : Math.max(from, Math.min(chordIds.length - 1, to + by));
      onSelect(end === "from" ? next : from, end === "from" ? to : next);
    },
  });

  return { layer, handle };
}

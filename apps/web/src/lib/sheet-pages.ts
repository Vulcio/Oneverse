import { lineAfter, rowAhead, rowTurned, sheetRows, type SheetMusic, type SheetRows, type Span } from "@oneverse/core";
import { useEffect, useMemo } from "react";
import { dialogOpen } from "@oneverse/ui/lib/open-dialog";
import { dockHeight, followingPaused, pauseFollowing } from "#/lib/follow-view";
import { scrollerOf } from "#/lib/pinch-zoom";
import type { DrawnBar } from "#/lib/sheet-drawing";

/**
 * Turning a sheet's pages (issue #1046): a page is as many whole lines of
 * music as the screen shows, never a line cut in half. The music turns them
 * a little ahead, so the next line is there to read before it's played; so
 * does a pedal, or the keyboard, with the page keys (issue #192).
 */

/** The page's header (`h-14`), over what scrolls under it; Live's is outside what scrolls. */
const HEADER = 56;
const MARGIN = 8;
/** A turn under way: where it's going, for the next one asked before it's there. */
let turning: { scroller: HTMLElement; top: number; until: number } | null = null;

/** What's seen of the page, from the sheet's top, once any turn under way is done. */
function viewOf(sheet: HTMLElement): Span & { scroller: HTMLElement } {
  const scroller = scrollerOf(sheet);
  const whole = scroller === document.scrollingElement;
  const full = document.documentElement.hasAttribute("data-pdf-full-screen");
  const box = whole ? { top: full ? 0 : HEADER, bottom: window.innerHeight - dockHeight() } : scroller.getBoundingClientRect();
  // Full screen, its buttons are where the header was.
  const screen = { top: box.top + (full ? HEADER : 0), bottom: box.bottom };
  // The loop's bar stays over the sheet.
  const over = sheet.closest("[data-testid=sheet-music]")?.querySelector<HTMLElement>("[data-testid=sheet-loop-bar]")?.offsetHeight ?? 0;
  const ahead = turning && turning.scroller === scroller && performance.now() < turning.until ? turning.top - scroller.scrollTop : 0;
  const from = sheet.getBoundingClientRect().top - ahead;
  return { scroller, top: screen.top + over + MARGIN - from, bottom: screen.bottom - from };
}

function putOnTop(sheet: HTMLElement, row: Span, behavior: ScrollBehavior = "smooth"): void {
  const { scroller, top: seenFrom } = viewOf(sheet);
  const from = turning && turning.scroller === scroller && performance.now() < turning.until ? turning.top : scroller.scrollTop;
  const top = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, from + row.top - seenFrom));
  turning = behavior === "smooth" ? { scroller, top, until: performance.now() + 600 } : null;
  scroller.scrollTo({ top, behavior });
}

/** Turned ahead of the music, going from a line to another. */
function turnAhead(sheet: HTMLElement, { rows }: SheetRows, now: number, coming: number): void {
  if (!rows[now] || !rows[coming]) return;
  const row = rowAhead(rows, viewOf(sheet), now, coming);
  if (row !== null) putOnTop(sheet, rows[row]!);
}

/** The line being played brought back, when it's nowhere to be seen (the music started or taken elsewhere, the page scrolled away). */
function bringBack(sheet: HTMLElement, { rows }: SheetRows, now: number): void {
  const row = rows[now];
  if (!row) return;
  const view = viewOf(sheet);
  const tall = row.bottom - row.top > view.bottom - view.top + 1;
  if (tall ? row.top <= view.top + 1 && row.bottom > view.top + (view.bottom - view.top) / 2 : row.top >= view.top - 1 && row.bottom <= view.bottom + 1) return;
  putOnTop(sheet, row);
}

/** The sheets on the page, read by the keys: a set's next song may be under this one. */
const sheets = new Map<HTMLElement, SheetRows>();

const KEYS: Record<string, 1 | -1> = { PageDown: 1, ArrowDown: 1, PageUp: -1, ArrowUp: -1 };

/** Before Live's own keys, which scroll where a sheet has no page to turn. */
function onKey(event: KeyboardEvent) {
  const by = KEYS[event.key];
  if (!by || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || dialogOpen()) return;
  if ((event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true], [aria-roledescription=sortable], [role=slider], [role=menu], [role=listbox], [role=radiogroup], [role=tablist]")) return;
  for (const [sheet, { rows }] of sheets) {
    const row = rowTurned(rows, viewOf(sheet), by);
    if (row === null) continue;
    event.preventDefault();
    event.stopPropagation();
    // As scrolled by hand: the music leaves the page there a moment.
    pauseFollowing();
    putOnTop(sheet, rows[row]!);
    return;
  }
}

/** The bar a sheet is being read from, to come back to once it's drawn at another width. */
let reading: { sheet: HTMLElement; bar: number; until: number } | null = null;

/** The sheet kept where it's read as it goes full screen or comes back: at once, and again once it's drawn for its new width. */
export function keepSheetPlace(): () => void {
  for (const [sheet, { rows, rowOf }] of sheets) {
    const { top, bottom } = viewOf(sheet);
    const row = rows.findIndex((one) => one.bottom > top + 1);
    if (row < 0 || rows[row]!.top >= bottom) continue;
    // Not read into yet: from the start.
    const bar = row === 0 ? -1 : rowOf.indexOf(row);
    reading = { sheet, bar, until: performance.now() + 3_000 };
    return () => backToPlace(sheet, { rows, rowOf });
  }
  return () => {};
}

function backToPlace(sheet: HTMLElement, { rows, rowOf }: SheetRows): void {
  if (!reading || reading.sheet !== sheet || performance.now() > reading.until) return;
  if (reading.bar < 0) scrollerOf(sheet).scrollTo({ top: 0, behavior: "instant" });
  else putOnTop(sheet, rows[rowOf[reading.bar]!]!, "instant");
}

/** A sheet's lines, its pages turned by the page keys while it's there. */
export function useSheetRows(sheet: () => HTMLElement | null, bars: DrawnBar[]): SheetRows {
  const rows = useMemo(() => sheetRows(bars, sheet()?.offsetHeight ?? 0), [bars]);
  useEffect(() => {
    const element = sheet();
    if (!element || rows.rows.length === 0) return;
    if (sheets.size === 0) window.addEventListener("keydown", onKey, true);
    sheets.set(element, rows);
    backToPlace(element, rows);
    return () => {
      sheets.delete(element);
      if (sheets.size === 0) window.removeEventListener("keydown", onKey, true);
    };
  }, [rows]);
  return rows;
}

let lit = 0;
/** The sheet follows the music, turning its own pages: autoscroll leaves the page to it. */
export function sheetLeads(): boolean {
  return lit > 0;
}
export function leadPages(): () => void {
  lit++;
  return () => {
    lit--;
  };
}

/** Turned this many beats before the line is played: read in time, as slides are. */
const BEATS_AHEAD = 2;

/** The pages following the music: told, at each frame, the quarter note reached and its bar's place in the order played. */
export function pageFollower(sheet: HTMLElement, rows: SheetRows, { score }: SheetMusic, loop: () => { first: number; last: number } | null): (at: number, index: number) => void {
  let last = -1;
  /** The line it has turned to, ahead of it being played. */
  let turned: number | null = null;
  let from = -1;
  return (at, index) => {
    const now = rows.rowOf[score.order[index]!.bar]!;
    const moved = index !== last;
    // Reached, or the music taken elsewhere.
    if (moved && (now !== from || index < last)) turned = null;
    last = index;
    if (followingPaused()) return;
    if (moved && turned === null) bringBack(sheet, rows, now);
    if (turned !== null) return;
    const next = lineAfter(score, rows.rowOf, index, loop());
    if (!next || at < next.at - (BEATS_AHEAD * 4) / score.time.denominator) return;
    turned = next.row;
    from = now;
    turnAhead(sheet, rows, now, next.row);
  };
}

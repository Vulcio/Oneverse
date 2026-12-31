import type { SheetMusic } from "./read.js";

/**
 * A sheet's pages on a screen (issue #1046): as many whole lines of music as
 * it shows, never one cut in half. Where the lines are, and which goes to the
 * top: ahead of the music, or turned by hand (a pedal, a key).
 */

/** From the sheet's top, or the screen's: in pixels. */
export interface Span {
  top: number;
  bottom: number;
}

/** The sheet's lines of music, each with its chords above and its words below, and the one each bar is on. */
export interface SheetRows {
  rows: Span[];
  rowOf: number[];
}

/** Room for the chords over the first line. */
const ABOVE = 48;

export function sheetRows(bars: readonly { top: number; height: number }[], height: number): SheetRows {
  const staves: Span[] = [];
  const rowOf = bars.map((bar) => {
    const last = staves.at(-1);
    // A bar that isn't drawn is where the one before is.
    if (bar.height > 0 && (!last || bar.top > last.bottom)) staves.push({ top: bar.top, bottom: bar.top + bar.height });
    return Math.max(0, staves.length - 1);
  });
  // Between two lines of music, more is written under the first (its words) than over the second.
  const starts = staves.map(({ top }, index) => Math.max(0, index ? top - (top - staves[index - 1]!.bottom) * 0.4 : top - ABOVE));
  return { rowOf, rows: starts.map((top, index) => ({ top, bottom: starts[index + 1] ?? Math.max(height, staves[index]!.bottom) })) };
}

const seen = (row: Span, view: Span) => row.top >= view.top - 1 && row.bottom <= view.bottom + 1;
const fit = (first: Span, last: Span, view: Span) => last.bottom - first.top <= view.bottom - view.top + 1;

/**
 * The line to put at the top as the music is about to go from one to
 * another; null while that one is seen, and the one after it when both fit.
 * The line still being played stays when it can.
 */
export function rowAhead(rows: readonly Span[], view: Span, now: number, coming: number): number | null {
  const [playing, next, after] = [rows[now]!, rows[coming]!, rows[coming + 1]];
  if (seen(next, view) && (!after || seen(after, view) || !fit(next, after, view))) return null;
  return coming > now && fit(playing, next, view) ? now : coming;
}

/** The line at the top of the next page, or the one before; null when the sheet ends there, or a line is taller than the screen. */
export function rowTurned(rows: readonly Span[], view: Span, by: 1 | -1): number | null {
  if (by > 0) {
    const next = rows.findIndex(({ bottom }) => bottom > view.bottom + 1);
    const row = rows[next];
    return row && row.top > view.top + 1 && row.top <= view.bottom + 1 ? next : null;
  }
  let last = rows.length - 1;
  while (last >= 0 && rows[last]!.top >= view.top - 1) last--;
  const end = rows[last];
  // Already past the whole sheet: what's between is seen first.
  if (!end || end.bottom < view.top - 1) return null;
  const first = rows.findIndex((row) => fit(row, end, view));
  return first >= 0 && first <= last ? first : null;
}

/** The bar played on the line after this one's, by its place in the order played, and when it comes; through the bars looped when there are. */
export function lineAfter({ order, bars }: Pick<SheetMusic["score"], "order" | "bars">, rowOf: readonly number[], index: number, loop: { first: number; last: number } | null): { row: number; at: number } | null {
  const here = rowOf[order[index]!.bar]!;
  let at = order[index]!.start;
  for (let place = index, steps = 0; steps < order.length; steps++) {
    at += bars[order[place]!.bar]!.beats;
    place = loop && place === loop.last ? loop.first : place + 1;
    const next = order[place];
    if (!next) return null;
    const row = rowOf[next.bar]!;
    if (row !== here) return { row, at };
  }
  return null;
}

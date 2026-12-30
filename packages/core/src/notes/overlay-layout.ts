/**
 * Where notes go over a chart (issue #264), once what they're on has been
 * measured: the margin's width (or none), notes side by side under a line in
 * rows that don't overlap, and margin notes level with what they're on, one
 * under the other where they'd overlap. In the chart's own units.
 */

/** The margin's width when there's room, and the narrowest it gets. */
export const NOTE_MARGIN_WIDTH = 256;
export const NOTE_MARGIN_MIN = 180;
/** Between the chart and the margin. */
export const NOTE_MARGIN_GAP = 40;
/** The chart keeps at least this much beside the margin; with less, notes meant for it go beside what they're on. */
export const NOTE_MARGIN_MIN_CHART = 340;
/** Between two notes side by side under a line: enough that two plain ones don't read as one. */
export const NOTE_ROW_GAP = 12;

/** The margin's width for a chart this wide: as wide as it can be up to NOTE_MARGIN_WIDTH, leaving the chart its room; null when it's too narrow. */
export function noteMarginWidth(chartWidth: number): number | null {
  const width = Math.min(NOTE_MARGIN_WIDTH, chartWidth - NOTE_MARGIN_GAP - NOTE_MARGIN_MIN_CHART);
  return width >= NOTE_MARGIN_MIN ? width : null;
}

/** One row of notes under a line: where its last note ends, and its height. */
export type NoteRow = { right: number; height: number };

/**
 * A note under a line, at `x` (held on the chart, `chartWidth` wide): the
 * first row with room left of it, else a new row. Changes `rows`; gives its
 * x and how far below the line it goes.
 */
export function placeInRows(rows: NoteRow[], x: number, size: { width: number; height: number }, chartWidth: number): { x: number; top: number } {
  const left = Math.max(0, Math.min(x, chartWidth - size.width));
  let row = rows.findIndex((one) => one.right + NOTE_ROW_GAP <= left);
  if (row < 0) {
    row = rows.length;
    rows.push({ right: 0, height: size.height });
  }
  const top = rows.slice(0, row).reduce((sum, one) => sum + one.height + NOTE_ROW_GAP, 0);
  rows[row] = { right: left + size.width, height: Math.max(rows[row]!.height, size.height) };
  return { x: left, top };
}

/** The room a line's rows of notes take under it. */
export const rowsRoom = (rows: NoteRow[]) => rows.reduce((sum, one) => sum + one.height + NOTE_ROW_GAP, 0) + 2;

/** Margin notes, each where it would like to be (`y`), stacked top to bottom: none above 0, 6 apart at least, numbered in that order. */
export function stackInMargin<T extends { id: string; y: number; height: number }>(items: T[]): (T & { top: number; number: number })[] {
  let bottom = -Infinity;
  return [...items]
    .sort((a, b) => a.y - b.y)
    .map((item, index) => {
      const top = Math.max(item.y, bottom + 6, 0);
      bottom = top + item.height;
      return { ...item, top, number: index + 1 };
    });
}

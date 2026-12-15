import { generateId, ID_PREFIXES, type DeckElement } from "@oneverse/core";

/** A chart as pptxtojson reads it: its kind, its series (a value per category) and their colours. */
export interface PptxChart {
  chartType: string;
  data?: { key: string | number; values: { x: string | number; y: number }[]; xlabels?: Record<string, string> }[];
  colors?: (string | undefined | null)[];
  barDir?: string;
  grouping?: string;
  holeSize?: number;
}

type Box = { x: number; y: number; w: number; h: number };

/** Office's own series colours, for a series that names none. */
const PALETTE = ["#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47", "#264478", "#9e480e", "#636363", "#997300"];
const INK = "#595959";
const GRID = "#d9d9d9";

/**
 * A PowerPoint chart drawn as the deck's own shapes and words, from the
 * figures it holds: columns and bars (side by side, stacked or stacked to
 * 100%), lines, pies and doughnuts, with the categories under them, a scale
 * and a key when there's more than one series. Grouped, so it moves as one,
 * and editable like anything else. Null for a kind we don't draw (counted
 * as left out instead), or one with nothing to draw.
 */
export function chartElements(chart: PptxChart, at: Box): DeckElement[] | null {
  const series = (chart.data ?? []).map((one, index) => ({
    name: String(one.key),
    values: one.values.map((value) => (Number.isFinite(value.y) ? value.y : 0)),
    color: chart.colors?.[index] || PALETTE[index % PALETTE.length]!,
    labels: one.xlabels ?? {},
  }));
  if (series.length === 0 || series.every((one) => one.values.length === 0) || at.w < 20 || at.h < 20) return null;
  const categories = Array.from({ length: Math.max(...series.map((one) => one.values.length)) }, (_, index) => series.find((one) => one.labels[String(index)] !== undefined)?.labels[String(index)] ?? "");
  const group = generateId(ID_PREFIXES.slideGroup);
  const size = Math.round(Math.max(12, Math.min(28, Math.min(at.w, at.h) * 0.05)));
  const drawn = draw(chart, series, categories, at, size);
  return drawn && drawn.length ? drawn.map((element) => ({ ...element, group })) : null;
}

type Series = { name: string; values: number[]; color: string };

function draw(chart: PptxChart, series: Series[], categories: string[], at: Box, size: number): DeckElement[] | null {
  switch (chart.chartType) {
    case "barChart":
    case "bar3DChart":
      return bars(series, categories, at, size, chart.barDir === "bar", chart.grouping === "stacked" ? "stacked" : chart.grouping === "percentStacked" ? "percent" : "side");
    case "lineChart":
    case "line3DChart":
      return lines(series, categories, at, size);
    case "pieChart":
    case "pie3DChart":
    case "doughnutChart":
      return pie(series[0]!, categories, at, size, chart.chartType === "doughnutChart" ? Math.min(90, Math.max(10, chart.holeSize ?? 50)) / 100 : 0);
    default:
      return null;
  }
}

const id = () => generateId(ID_PREFIXES.slideElement);
const r = (value: number) => Math.round(value * 100) / 100;

function words(text: string, box: Box, size: number, align: "left" | "center" | "right", valign: "top" | "middle" | "bottom" = "top"): DeckElement {
  return { id: id(), kind: "text", x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)), paragraphs: [{ runs: [{ text: text.slice(0, 200) }], align }], size, color: INK, valign };
}

function rect(box: Box, fill: string): DeckElement {
  return { id: id(), kind: "shape", shape: "rect", x: r(box.x), y: r(box.y), w: Math.max(0, r(box.w)), h: Math.max(0, r(box.h)), fill };
}

/** The key: each series' colour and name, in a row over the chart. */
function legend(series: Series[], at: Box, size: number): { elements: DeckElement[]; height: number } {
  if (series.length < 2) return { elements: [], height: 0 };
  const height = size * 1.6;
  const each = at.w / series.length;
  const elements = series.flatMap((one, index) => {
    const x = at.x + index * each;
    return [rect({ x: x + size * 0.3, y: at.y + height / 2 - size * 0.35, w: size * 0.7, h: size * 0.7 }, one.color), words(one.name, { x: x + size * 1.2, y: at.y, w: each - size * 1.3, h: height }, size, "left", "middle")];
  });
  return { elements, height };
}

/** A round scale from 0 (or the lowest value, when under 0) to the highest: its steps. */
function scale(low: number, high: number): number[] {
  const from = Math.min(0, low);
  const to = high > from ? high : from + 1;
  const rough = (to - from) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((one) => one * power).find((one) => one >= rough) ?? rough;
  const ticks: number[] = [];
  for (let value = Math.floor(from / step) * step; value < to + step * 0.999; value += step) ticks.push(Math.round(value * 1e6) / 1e6);
  return ticks;
}

const figure = (value: number, percent = false) => (percent ? `${Math.round(value * 100)}%` : Math.abs(value) >= 1000 ? value.toLocaleString("en-US") : String(Math.round(value * 100) / 100));

function bars(series: Series[], categories: string[], at: Box, size: number, across: boolean, grouping: "side" | "stacked" | "percent"): DeckElement[] {
  const key = legend(series, at, size);
  const area = { x: at.x, y: at.y + key.height, w: at.w, h: at.h - key.height };
  const count = categories.length;
  const totals = categories.map((_, index) => series.reduce((sum, one) => sum + Math.max(0, one.values[index] ?? 0), 0));
  const values = series.flatMap((one) => one.values);
  const ticks = grouping === "percent" ? [0, 0.25, 0.5, 0.75, 1] : scale(grouping === "stacked" ? 0 : Math.min(...values), grouping === "stacked" ? Math.max(...totals) : Math.max(...values));
  const low = ticks[0]!;
  const high = ticks[ticks.length - 1]!;
  const labelRoom = across ? Math.min(area.w * 0.3, size * 7) : size * 1.8;
  const scaleRoom = across ? size * 1.8 : size * 3.5;
  const plot = across ? { x: area.x + labelRoom, y: area.y, w: area.w - labelRoom - size, h: area.h - scaleRoom } : { x: area.x + scaleRoom, y: area.y + size * 0.5, w: area.w - scaleRoom, h: area.h - labelRoom - size * 0.5 };
  if (plot.w < 10 || plot.h < 10 || count === 0) return key.elements;
  /** Where a value sits along the value axis, from the plot's start. */
  const along = (value: number) => ((value - low) / (high - low || 1)) * (across ? plot.w : plot.h);
  const elements: DeckElement[] = [...key.elements];
  for (const tick of ticks) {
    const at0 = along(tick);
    if (across) {
      elements.push(rect({ x: plot.x + at0 - 0.75, y: plot.y, w: 1.5, h: plot.h }, GRID));
      elements.push(words(figure(tick, grouping === "percent"), { x: plot.x + at0 - size * 3, y: plot.y + plot.h + size * 0.2, w: size * 6, h: size * 1.5 }, size, "center"));
    } else {
      elements.push(rect({ x: plot.x, y: plot.y + plot.h - at0 - 0.75, w: plot.w, h: 1.5 }, GRID));
      elements.push(words(figure(tick, grouping === "percent"), { x: area.x, y: plot.y + plot.h - at0 - size * 0.75, w: scaleRoom - size * 0.4, h: size * 1.5 }, size, "right", "middle"));
    }
  }
  const band = (across ? plot.h : plot.w) / count;
  const gap = band * 0.25;
  const zero = along(Math.max(low, Math.min(0, high)));
  categories.forEach((label, index) => {
    // Bars go top to bottom in the order PowerPoint draws them from the bottom up: the first category is at the bottom.
    const start = across ? plot.y + plot.h - (index + 1) * band : plot.x + index * band;
    if (label && across) elements.push(words(label, { x: area.x, y: start, w: labelRoom - size * 0.4, h: band }, size, "right", "middle"));
    else if (label) elements.push(words(label, { x: start, y: plot.y + plot.h + size * 0.3, w: band, h: labelRoom - size * 0.3 }, size, "center"));
    let stacked = 0;
    series.forEach((one, which) => {
      const raw = one.values[index] ?? 0;
      const value = grouping === "percent" ? (totals[index] ? Math.max(0, raw) / totals[index]! : 0) : raw;
      const thick = grouping === "side" ? (band - gap) / series.length : band - gap;
      const offset = start + gap / 2 + (grouping === "side" ? which * thick : 0);
      const from = grouping === "side" ? zero : along(stacked);
      const to = grouping === "side" ? along(value) : along(stacked + Math.max(0, value));
      if (grouping !== "side") stacked += Math.max(0, value);
      const [a, b] = [Math.min(from, to), Math.max(from, to)];
      if (b - a <= 0) return;
      elements.push(across ? rect({ x: plot.x + a, y: offset, w: b - a, h: thick }, one.color) : rect({ x: offset, y: plot.y + plot.h - b, w: thick, h: b - a }, one.color));
    });
  });
  return elements;
}

function lines(series: Series[], categories: string[], at: Box, size: number): DeckElement[] {
  const key = legend(series, at, size);
  const area = { x: at.x, y: at.y + key.height, w: at.w, h: at.h - key.height };
  const ticks = scale(Math.min(...series.flatMap((one) => one.values)), Math.max(...series.flatMap((one) => one.values)));
  const low = ticks[0]!;
  const high = ticks[ticks.length - 1]!;
  const scaleRoom = size * 3.5;
  const plot = { x: area.x + scaleRoom, y: area.y + size * 0.5, w: area.w - scaleRoom, h: area.h - size * 2.3 };
  if (plot.w < 10 || plot.h < 10 || categories.length === 0) return key.elements;
  const elements: DeckElement[] = [...key.elements];
  const height = (value: number) => plot.h - ((value - low) / (high - low || 1)) * plot.h;
  for (const tick of ticks) {
    elements.push(rect({ x: plot.x, y: plot.y + height(tick) - 0.75, w: plot.w, h: 1.5 }, GRID));
    elements.push(words(figure(tick), { x: area.x, y: plot.y + height(tick) - size * 0.75, w: scaleRoom - size * 0.4, h: size * 1.5 }, size, "right", "middle"));
  }
  const band = plot.w / categories.length;
  categories.forEach((label, index) => {
    if (label) elements.push(words(label, { x: plot.x + index * band, y: plot.y + plot.h + size * 0.3, w: band, h: size * 1.5 }, size, "center"));
  });
  for (const one of series) {
    const points = one.values.map((value, index) => `${r(index * band + band / 2)} ${r(height(value))}`);
    if (points.length < 2) continue;
    elements.push({ id: id(), kind: "shape", shape: "path", x: r(plot.x), y: r(plot.y), w: r(plot.w), h: r(plot.h), path: `M${points.join("L")}`, pathBox: [r(plot.w), r(plot.h)], stroke: one.color, strokeWidth: Math.max(2, Math.round(size * 0.18)) });
  }
  return elements;
}

function pie(one: Series, categories: string[], at: Box, size: number, hole: number): DeckElement[] {
  const values = one.values.map((value) => Math.max(0, value));
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return [];
  // The key on the right, one line a slice; the pie a circle in what's left.
  const keyWidth = Math.min(at.w * 0.35, size * 10);
  const diameter = Math.min(at.w - keyWidth - size, at.h);
  if (diameter < 10) return [];
  const radius = diameter / 2;
  const box = { x: at.x + (at.w - keyWidth - size - diameter) / 2, y: at.y + (at.h - diameter) / 2, w: diameter, h: diameter };
  const colors = values.map((_, index) => PALETTE[index % PALETTE.length]!);
  const elements: DeckElement[] = [];
  const point = (angle: number, distance: number) => `${r(radius + distance * Math.sin(angle))} ${r(radius - distance * Math.cos(angle))}`;
  let angle = 0;
  values.forEach((value, index) => {
    if (value <= 0) return;
    const sweep = (value / total) * Math.PI * 2;
    // A whole circle is two halves (an arc can't end where it starts).
    const halves = sweep >= Math.PI * 2 - 1e-6 ? [angle, angle + Math.PI, angle + Math.PI * 2] : [angle, angle + sweep];
    const outer = halves.slice(1).map((end, at0) => `A${r(radius)} ${r(radius)} 0 ${end - halves[at0]! > Math.PI ? 1 : 0} 1 ${point(end, radius)}`).join("");
    const path = hole
      ? `M${point(halves[0]!, radius)}${outer}L${point(halves[halves.length - 1]!, radius * hole)}${halves
          .slice(0, -1)
          .reverse()
          .map((end, at0) => `A${r(radius * hole)} ${r(radius * hole)} 0 ${halves[halves.length - 1 - at0]! - end > Math.PI ? 1 : 0} 0 ${point(end, radius * hole)}`)
          .join("")}Z`
      : `M${r(radius)} ${r(radius)}L${point(halves[0]!, radius)}${outer}Z`;
    elements.push({ id: id(), kind: "shape", shape: "path", x: r(box.x), y: r(box.y), w: r(diameter), h: r(diameter), path, pathBox: [r(diameter), r(diameter)], fill: colors[index]!, stroke: "#ffffff", strokeWidth: 2 });
    angle += sweep;
  });
  const line = size * 1.6;
  const keyTop = at.y + Math.max(0, (at.h - line * values.length) / 2);
  const keyX = at.x + at.w - keyWidth;
  values.forEach((value, index) => {
    const y = keyTop + index * line;
    if (y + line > at.y + at.h + 1) return;
    elements.push(rect({ x: keyX, y: y + line / 2 - size * 0.35, w: size * 0.7, h: size * 0.7 }, colors[index]!));
    elements.push(words(`${categories[index] ?? ""} (${Math.round((value / total) * 100)}%)`, { x: keyX + size, y, w: keyWidth - size, h: line }, size, "left", "middle"));
  });
  return elements;
}

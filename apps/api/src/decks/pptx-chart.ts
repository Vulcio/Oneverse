import { generateId, ID_PREFIXES, type DeckElement } from "@oneverse/core";
import { allOf, childOf, elementsOf, wordsIn, type XmlNode } from "./office-xml.js";
import { fillNode, pptxColor, pptxFill, pptxLine, solidOf, type PaintContext, type PptxFill } from "./pptx-paint.js";
import { fontOf, type PptxFonts } from "./pptx-text.js";

/** A chart as its part writes it: its kind (`bar`, `pie`, `scatter`…), its series and how it's laid out. */
export interface PptxChart {
  kind: string;
  series: PptxSeries[];
  categories: string[];
  /** Bars lying down. */
  across?: boolean;
  /** The room between categories' bars, as a share of one bar. */
  gap?: number;
  /** A doughnut's hole, in percent of it. */
  hole?: number;
  title?: string;
  /** Where its key is (none when it has none). */
  key?: "t" | "b" | "l" | "r";
  /** Where its bars or points, its key and its title are put by hand: shares of the chart. */
  placed?: { plot?: Box; key?: Box; title?: Box };
  /** The scale of its values, then of its second axis' (on the right). A scatter's `x` is under it. */
  values: PptxAxis;
  second?: PptxAxis;
  x?: PptxAxis;
  /** Whether its categories are named; where it's said, how far the names are turned (in degrees) and that only every second or third one is written. */
  named: boolean;
  turned?: number;
  every?: number;
  /** Its words' colour, and how those of each of its parts look (their size in points). */
  ink?: string;
  looks?: Partial<Record<"all" | "title" | "names" | "key", PptxChartWords>>;
  /** Its words' font: its own, or the theme's for words. */
  font?: string;
  /** What it's drawn on. */
  paper?: PptxFill;
}
export interface PptxChartWords {
  size?: number;
  bold?: boolean;
}
/** How figures are written: as percents, with so many digits after the point (as many as they need, when it isn't said). */
export interface PptxFigures {
  percent?: boolean;
  digits?: number;
}
export interface PptxSeries {
  name: string;
  /** Drawn as bars, lines or areas: a chart may have several kinds of them on the same categories. */
  kind: "bar" | "line" | "area";
  /** A value for each category; null for none. */
  values: (number | null)[];
  /** A scatter's place along the other axis, and a bubble's size. */
  xs?: (number | null)[];
  sizes?: (number | null)[];
  color?: string;
  /** Colours of single values (a pie's slices). */
  points?: Record<number, string>;
  grouping: "side" | "stacked" | "percent";
  /** Measured on the second axis. */
  second?: boolean;
  /** Whether a line is drawn between its points, and a mark on each. */
  line?: boolean;
  marks?: boolean;
  /** How big the marks are, in points. */
  mark?: number;
  /** Its values written beside them, or on them. */
  told?: PptxChartWords & PptxFigures & { color?: string; inside?: boolean };
}
export interface PptxAxis extends PptxFigures {
  min?: number;
  max?: number;
  step?: number;
  /** Its figures are written. */
  shown: boolean;
  look?: PptxChartWords;
  /** The colour of the lines across; none without them. */
  grid?: string;
}

type Box = { x: number; y: number; w: number; h: number };

/** Office's own series colours, for a series that names none. */
const PALETTE = ["#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47", "#264478", "#9e480e", "#636363", "#997300"];
const INK = "#595959";
const GRID = "#d9d9d9";
/** Categories and values read of one series. */
const MOST_POINTS = 1000;

/** A chart's part read (`c:chartSpace`); null when it has no chart in it. */
export function readChart(root: XmlNode, context: PaintContext, fonts: PptxFonts = { heading: {}, body: {} }): PptxChart | null {
  const chart = childOf(root, "c:chart");
  const area = childOf(chart, "c:plotArea");
  const all = elementsOf(area).filter((one) => /Chart$/.test(one.name));
  if (!all.length) return null;
  const kindOf = (one: XmlNode) => one.name.slice(2).replace(/(3D)?Chart$/, "");
  const kind = kindOf(all[0]!);
  // Kinds measured on the same axes are drawn together; of any others, the first.
  const mixed = /^(bar|line|area)$/;
  const charts = all.filter((one) => (mixed.test(kind) ? mixed.test(kindOf(one)) : kindOf(one) === kind));
  const valueOf = (node: XmlNode | undefined, name: string) => childOf(node, name)?.attrs.val;
  const truth = (node: XmlNode | undefined, name: string) => !!childOf(node, name) && !/^(0|false)$/.test(valueOf(node, name) ?? "1");
  // Its style, by number: greys, the theme's accents one after another, or one accent from dark to light.
  const style = ((Number(valueOf(root, "c:style") ?? valueOf(root, "c14:style")) || 2) - 1) % 8;
  const accent = (index: number, count: number) => {
    const named = (name: string, change?: XmlNode) => pptxColor({ name: "a:schemeClr", attrs: { val: name }, children: change ? [change] : [] }, context)?.color;
    if (style === 1) return named(`accent${(index % 6) + 1}`);
    const by = -0.7 + (1.4 * (index + 1)) / (count + 1);
    return named(style ? `accent${style - 1}` : "dk1", { name: by < 0 ? "a:shade" : "a:tint", attrs: { val: String(Math.round((1 - Math.abs(by)) * 100000)) }, children: [] });
  };
  const rows = charts.reduce((sum, one) => sum + elementsOf(one).filter((child) => child.name === "c:ser").length, 0);
  const axes = elementsOf(area).filter((one) => one.name === "c:valAx");
  const axisOf = (one: XmlNode) => axes.filter((axis) => elementsOf(one).some((child) => child.name === "c:axId" && child.attrs.val === valueOf(axis, "c:axId")));
  const [first] = axisOf(charts[0]!).slice(-1);

  /** How a part's words look: its own say (`c:txPr`), or what its words say themselves. */
  const lookOf = (part: XmlNode | undefined): PptxChartWords | undefined => {
    const said = [allOf(childOf(part, "c:tx"), "a:rPr")[0], allOf(childOf(part, "c:tx"), "a:defRPr")[0], allOf(childOf(part, "c:txPr"), "a:defRPr")[0]];
    const size = said.map((one) => Number(one?.attrs.sz) / 100).find((one) => one > 0);
    const bold = said.map((one) => one?.attrs.b).find((one) => one !== undefined);
    return size || bold ? { ...(size ? { size } : {}), ...(bold ? { bold: /^(1|true)$/.test(bold) } : {}) } : undefined;
  };
  const toldAs = (labels: XmlNode | undefined, values: XmlNode | undefined): PptxSeries["told"] => {
    const color = pptxColor(childOf(allOf(childOf(labels, "c:txPr"), "a:defRPr")[0], "a:solidFill"), context)?.color;
    const format = childOf(labels, "c:numFmt");
    const own = allOf(values, "c:formatCode")[0];
    return { ...lookOf(labels), ...figuresAs(format && !/^(1|true)$/.test(format.attrs.sourceLinked ?? "") ? format.attrs.formatCode : own && wordsIn(own)), ...(color ? { color } : {}), ...(/^(ctr|inEnd|inBase)$/.test(valueOf(labels, "c:dLblPos") ?? "") ? { inside: true } : {}) };
  };
  const series = charts.flatMap((one) =>
    elementsOf(one)
      .filter((child) => child.name === "c:ser")
      .map((row): PptxSeries => {
        const own = kindOf(one);
        const look = childOf(row, "c:spPr");
        const drawnAsLine = own === "line" || own === "scatter" || own === "radar";
        const lineNode = childOf(look, "a:ln");
        const mark = childOf(row, "c:marker");
        const colorOf = (from: XmlNode | undefined, line = false) => {
          const stroke = line ? pptxLine([childOf(from, "a:ln")], context)?.color.color : undefined;
          const fill = stroke ? undefined : pptxFill(from, context);
          return stroke ?? (fill?.kind === "solid" ? fill.color.color : fill?.kind === "gradient" ? solidOf(fill.gradient) : undefined);
        };
        const order = Number(valueOf(row, "c:idx") ?? valueOf(row, "c:order")) || 0;
        const color = (drawnAsLine ? (colorOf(look, true) ?? colorOf(childOf(mark, "c:spPr"))) : colorOf(look)) ?? accent(order, rows);
        const values = figuresOf(childOf(row, own === "scatter" || own === "bubble" ? "c:yVal" : "c:val"));
        const points: Record<number, string> = {};
        if (/pie|doughnut/i.test(own)) for (const at of values.keys()) points[at] = accent(at, values.length) ?? PALETTE[at % PALETTE.length]!;
        for (const point of elementsOf(row).filter((child) => child.name === "c:dPt")) {
          const said = colorOf(childOf(point, "c:spPr"));
          if (said) points[Number(valueOf(point, "c:idx")) || 0] = said;
        }
        const grouping = valueOf(one, "c:grouping");
        const labels = childOf(row, "c:dLbls") ?? childOf(one, "c:dLbls");
        const lined = fillNode(lineNode)?.name !== "a:noFill" && !(own === "scatter" && !lineNode && valueOf(one, "c:scatterStyle") === "marker");
        const xs = own === "scatter" || own === "bubble" ? figuresOf(childOf(row, "c:xVal")) : undefined;
        return {
          name: allOf(childOf(row, "c:tx"), "c:v").map(wordsIn).join(" ") || `Series ${order + 1}`,
          kind: own === "line" || own === "area" ? own : "bar",
          values,
          // Named rather than measured, they're one after another.
          ...(xs ? { xs: xs.some((x) => x !== null) ? xs : values.map((_, at) => at + 1) } : {}),
          ...(own === "bubble" ? { sizes: figuresOf(childOf(row, "c:bubbleSize")) } : {}),
          ...(color ? { color } : {}),
          ...(Object.keys(points).length ? { points } : {}),
          grouping: grouping === "stacked" ? "stacked" : grouping === "percentStacked" ? "percent" : "side",
          ...(first && !axisOf(one).includes(first) ? { second: true } : {}),
          ...(drawnAsLine && lined ? { line: true } : {}),
          ...((drawnAsLine && (mark ? valueOf(mark, "c:symbol") !== "none" : own === "scatter" || (own === "line" && truth(one, "c:marker")))) || own === "bubble" ? { marks: true } : {}),
          ...(Number(valueOf(mark, "c:size")) ? { mark: Number(valueOf(mark, "c:size")) } : {}),
          ...(truth(labels, "c:showVal") && !truth(labels, "c:delete") ? { told: toldAs(labels, childOf(row, "c:val")) } : {}),
        };
      }),
  );
  const categories = charts
    .flatMap((one) => elementsOf(one).filter((child) => child.name === "c:ser"))
    .map((row) => pointsOf(childOf(row, "c:cat")))
    .reduce<(string | undefined)[]>((most, one) => (one.length > most.length ? one : most), []);

  const soft = pptxColor({ name: "a:schemeClr", attrs: { val: "tx1" }, children: [{ name: "a:tint", attrs: { val: "75000" }, children: [] }] }, context)?.color ?? GRID;
  const readAxis = (axis: XmlNode | undefined): PptxAxis => {
    const scaling = childOf(axis, "c:scaling");
    const [min, max] = ["c:min", "c:max"].map((name) => (childOf(scaling, name) ? Number(valueOf(scaling, name)) : undefined));
    const grid = childOf(axis, "c:majorGridlines");
    const line = grid && childOf(childOf(grid, "c:spPr"), "a:ln");
    const gridColor = line ? (pptxLine([line], context)?.color.color ?? (fillNode(line)?.name === "a:noFill" ? undefined : soft)) : grid && soft;
    return {
      ...(Number.isFinite(min) ? { min: min! } : {}),
      ...(Number.isFinite(max) ? { max: max! } : {}),
      ...(Number(valueOf(axis, "c:majorUnit")) > 0 ? { step: Number(valueOf(axis, "c:majorUnit")) } : {}),
      shown: !!axis && !truth(axis, "c:delete") && valueOf(axis, "c:tickLblPos") !== "none",
      ...figuresAs(childOf(axis, "c:numFmt")?.attrs.formatCode),
      ...(gridColor ? { grid: gridColor } : {}),
      ...(lookOf(axis) ? { look: lookOf(axis)! } : {}),
    };
  };
  const measured = kind === "scatter" || kind === "bubble";
  const other = charts.map((one) => axisOf(one).at(-1)).find((axis) => axis && axis !== first);
  const names = elementsOf(area).find((one) => one.name === "c:catAx" || one.name === "c:dateAx" || one.name === "c:serAx");
  const heading = childOf(chart, "c:title");
  const written = allOf(heading, "a:p").map((line) => allOf(line, "a:t").map(wordsIn).join("")).join("\n").trim();
  const title = heading && (written || (childOf(heading, "c:tx") || series.length > 1 ? "" : series[0]?.name));
  const legend = childOf(chart, "c:legend");
  // How its words look: the chart's own say, else its axes'.
  const looks = [childOf(root, "c:txPr"), childOf(names, "c:txPr"), childOf(first, "c:txPr"), childOf(legend, "c:txPr")].map((one) => allOf(one, "a:defRPr")[0]);
  const ink = looks.map((look) => pptxColor(childOf(look, "a:solidFill"), context)?.color).find(Boolean) ?? (context.colors.tx1 && `#${context.colors.tx1}`);
  const font = fontOf(looks.map((look) => childOf(look, "a:latin")?.attrs.typeface).find(Boolean) ?? "+mn-lt", fonts)?.slice(0, 80);
  // PowerPoint writes -1000 degrees for "as they fit".
  const turned = childOf(childOf(names, "c:txPr"), "a:bodyPr")?.attrs.rot;
  const turn = turned === undefined ? NaN : Number(turned) / 60_000;
  const every = Math.round(Number(valueOf(names, "c:tickLblSkip")));
  const said = { all: lookOf(root), title: lookOf(heading), names: lookOf(names), key: lookOf(legend) };
  const paper = pptxFill(childOf(root, "c:spPr"), context);
  /** Where a part is put by hand, in shares of the chart. */
  const placeOf = (part: XmlNode | undefined): Box | undefined => {
    const layout = childOf(childOf(part, "c:layout"), "c:manualLayout");
    const [x, y, w, h] = ["c:x", "c:y", "c:w", "c:h"].map((name) => Number(valueOf(layout, name)));
    return layout && valueOf(layout, "c:xMode") === "edge" && valueOf(layout, "c:yMode") === "edge" && Number.isFinite(x) && Number.isFinite(y) ? { x: x!, y: y!, w: w || 0, h: h || 0 } : undefined;
  };
  const inner = valueOf(childOf(childOf(area, "c:layout"), "c:manualLayout"), "c:layoutTarget") === "inner" ? placeOf(area) : undefined;
  const placed = { plot: inner && inner.w > 0.05 && inner.h > 0.05 ? inner : undefined, key: placeOf(legend), title: placeOf(heading) };
  const hole = Number(valueOf(charts[0], "c:holeSize"));
  return {
    kind: /^(pie|ofPie)$/.test(kind) ? "pie" : mixed.test(kind) ? "bar" : kind,
    series,
    categories: categories.map((one) => one ?? ""),
    ...(charts.some((one) => valueOf(one, "c:barDir") === "bar") ? { across: true } : {}),
    ...(charts.map((one) => valueOf(one, "c:gapWidth")).find(Boolean) ? { gap: (Number(charts.map((one) => valueOf(one, "c:gapWidth")).find(Boolean)) || 0) / 100 } : {}),
    ...(hole ? { hole } : {}),
    ...(title ? { title } : {}),
    ...(legend ? { key: (/^[tblr]$/.exec(valueOf(legend, "c:legendPos") ?? "")?.[0] ?? "r") as "r" } : {}),
    values: readAxis(first),
    ...(other && !measured ? { second: readAxis(other) } : {}),
    ...(measured ? { x: readAxis(axisOf(charts[0]!)[0]) } : {}),
    named: !names || (!truth(names, "c:delete") && valueOf(names, "c:tickLblPos") !== "none"),
    ...(Math.abs(turn) <= 90 ? { turned: turn } : {}),
    ...(every >= 1 ? { every } : {}),
    ...(ink ? { ink } : {}),
    looks: said,
    placed,
    ...(font ? { font } : {}),
    ...(paper ? { paper } : {}),
  };
}

/** A number format ("0.0%", "#,##0") as how figures are written. */
function figuresAs(format: string | undefined): PptxFigures {
  const code = (format ?? "").split(";")[0]!;
  const digits = /0(?:\.(0+))?/.exec(code);
  return { ...(code.includes("%") ? { percent: true } : {}), ...(digits && !/general/i.test(code) ? { digits: digits[1]?.length ?? 0 } : {}) };
}

/** The words or figures kept of a range, by their place in it. Written on more than one level (years over quarters), the first. */
function pointsOf(range: XmlNode | undefined): (string | undefined)[] {
  const list = allOf(range, "c:lvl")[0] ?? elementsOf(elementsOf(range)[0]).find((one) => /Cache$/.test(one.name)) ?? elementsOf(range)[0];
  const count = Math.min(MOST_POINTS, Number(allOf(range, "c:ptCount")[0]?.attrs.val) || 0);
  const points = Array<string | undefined>(count).fill(undefined);
  for (const point of elementsOf(list)) if (point.name === "c:pt" && Number(point.attrs.idx) < MOST_POINTS) points[Number(point.attrs.idx) || 0] = wordsIn(childOf(point, "c:v"));
  return Array.from(points);
}
const figuresOf = (range: XmlNode | undefined) => pointsOf(range).map((one) => (one === undefined || !one.trim() || !Number.isFinite(Number(one)) ? null : Number(one)));

/**
 * A PowerPoint chart drawn as the deck's own shapes and words, from the
 * figures it holds: bars, lines and areas (side by side, stacked or stacked
 * to 100%, together on the same categories), pies and doughnuts, points and
 * bubbles, radars; with its title, its key and its scales. Grouped, so it
 * moves as one, and editable like anything else. `scale`: canvas units a
 * point. Null for a kind we don't draw (counted as left out instead), or one
 * with nothing to draw.
 */
export function chartElements(chart: PptxChart, at: Box, scale = 0): DeckElement[] | null {
  if (!chart.series.some((one) => one.values.some((value) => value !== null)) || at.w < 20 || at.h < 20) return null;
  const drawer = new ChartDrawer(chart, at, scale);
  if (!drawer.draw()) return null;
  const group = generateId(ID_PREFIXES.slideGroup);
  return drawer.elements.length ? drawer.elements.map((element) => ({ ...element, group })) : null;
}

const r = (value: number) => Math.round(value * 100) / 100;
function figure(value: number, { percent, digits }: PptxFigures = {}): string {
  const shown = percent ? value * 100 : value;
  const written = shown.toLocaleString("en-US", digits === undefined ? { maximumFractionDigits: percent ? 1 : 2 } : { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return percent ? `${written}%` : written;
}

/** A round scale from 0 (or the lowest value, when under 0) to the highest, or between the ends an axis sets: its steps. */
function steps(low: number, high: number, axis?: PptxAxis): number[] {
  const from = axis?.min ?? Math.min(0, low);
  const highest = axis?.max ?? high;
  const to = highest > from ? highest : from + 1;
  const rough = (to - from) / 5;
  const power = 10 ** Math.floor(Math.log10(rough));
  // An axis' own step, unless it would be lines on lines.
  const step = axis?.step && (to - from) / axis.step <= 50 ? axis.step : [1, 2, 2.5, 5, 10].map((one) => one * power).find((one) => one >= rough * 0.999) ?? rough;
  const ticks: number[] = [];
  const round = (value: number) => Number(value.toPrecision(12));
  if (axis?.min !== undefined) for (let value = from; value < to + (axis.max === undefined ? step * 0.999 : step * 0.001); value += step) ticks.push(round(value));
  else for (let value = Math.floor(from / step) * step; value < to + (axis?.max === undefined ? step * 0.999 : step * 0.001); value += step) ticks.push(round(value));
  return ticks;
}

type Series = PptxSeries & { color: string };
interface Scale {
  ticks: number[];
  /** Where a value is between the scale's ends, 0 to 1 (outside them, at the end). */
  at: (value: number) => number;
  axis: PptxAxis;
}
const scaleOf = (values: number[], axis: PptxAxis): Scale => {
  const ticks = steps(Math.min(...values, 0), values.length ? Math.max(...values) : 1, axis);
  const [low, high] = [axis.min ?? ticks[0]!, axis.max ?? ticks.at(-1)!];
  return { ticks, axis, at: (value) => Math.max(0, Math.min(1, (value - low) / (high - low || 1))) };
};

class ChartDrawer {
  readonly elements: DeckElement[] = [];
  /** How big its words are, unless a part of it says otherwise. */
  private readonly size: number;
  /** How wide its font's letters are, against most fonts'. */
  private readonly wide: number;
  private readonly ink: string;
  private readonly series: Series[];
  /** What's left of its box: its title, its key and its scales each take their side of it. */
  private area: Box;

  constructor(
    private readonly chart: PptxChart,
    private readonly at: Box,
    private readonly scale: number,
  ) {
    this.wide = WIDTHS.find(([fonts]) => fonts.test(chart.font ?? ""))?.[1] ?? 1;
    this.size = this.sizeOf(chart.looks?.all) ?? Math.round(Math.max(12, Math.min(28, Math.min(at.w, at.h) * 0.05)));
    this.ink = chart.ink ?? INK;
    this.series = chart.series.map((one, index) => ({ ...one, color: one.color ?? PALETTE[index % PALETTE.length]! }));
    this.area = { ...at };
  }

  /** Whether it's a kind that's drawn. */
  draw(): boolean {
    const { chart } = this;
    const how = { bar: () => (chart.across ? this.lying() : this.standing()), pie: () => this.pie(0), doughnut: () => this.pie(Math.min(90, Math.max(10, chart.hole ?? 50)) / 100), scatter: () => this.points(), bubble: () => this.points(), radar: () => this.radar() }[chart.kind];
    if (!how) return false;
    if (chart.title) this.title(chart.title);
    how();
    return true;
  }

  /** About how wide words are in the chart's font, in their size. */
  private widthOf(text: string): number {
    return widthOf(text) * this.wide;
  }

  /** A look's size on the canvas, never too big for the chart. */
  private sizeOf(look: PptxChartWords | undefined): number | undefined {
    return look?.size && this.scale ? Math.round(Math.max(8, Math.min(look.size * this.scale, Math.min(this.at.w, this.at.h) * 0.12))) : undefined;
  }

  private look(part: PptxChartWords | undefined): { size: number; bold?: boolean } {
    const bold = part?.bold ?? this.chart.looks?.all?.bold;
    return { size: this.sizeOf(part) ?? this.size, ...(bold ? { bold } : {}) };
  }

  /** How values written on the chart look. */
  private told(told: NonNullable<PptxSeries["told"]>) {
    return { ...this.look(told), ...(told.color ? { color: told.color } : {}), valign: "middle" as const };
  }

  /** A part put by hand: its box. */
  private placed(part: "plot" | "key" | "title"): Box | undefined {
    const box = this.chart.placed?.[part];
    const { x, y, w, h } = this.at;
    return box && { x: x + box.x * w, y: y + box.y * h, w: box.w * w, h: box.h * h };
  }

  private title(title: string) {
    const said = this.chart.looks?.title;
    const look = { size: this.sizeOf(said) ?? Math.round(this.size * 1.2), bold: said?.bold ?? this.chart.looks?.all?.bold ?? true };
    const lines = title.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil((this.widthOf(line) * look.size) / this.at.w)), 0);
    const at = this.placed("title");
    if (at) return this.words(title, { ...at, w: Math.min(this.widthOf(title) * look.size * 1.1, this.at.x + this.at.w - at.x), h: look.size * 1.3 * lines }, look);
    this.words(title, this.take("top", look.size * (1.25 * lines + 0.5)), { ...look, valign: "middle" });
  }

  // Its parts ----------------------------------------------------------------

  /** A strip taken off a side of what's left. */
  private take(side: "top" | "bottom" | "left" | "right", room: number): Box {
    const { x, y, w, h } = this.area;
    const [across, down] = [Math.min(room, w), Math.min(room, h)];
    if (side === "top") this.area = { x, y: y + down, w, h: h - down };
    if (side === "bottom") this.area = { x, y, w, h: h - down };
    if (side === "left") this.area = { x: x + across, y, w: w - across, h };
    if (side === "right") this.area = { x, y, w: w - across, h };
    return side === "top" ? { x, y, w, h: down } : side === "bottom" ? { x, y: y + h - down, w, h: down } : side === "left" ? { x, y, w: across, h } : { x: x + w - across, y, w: across, h };
  }

  private words(text: string, box: Box, look: { color?: string; align?: "left" | "center" | "right"; valign?: "top" | "middle" | "bottom"; size?: number; bold?: boolean; rotate?: number; nowrap?: boolean } = {}) {
    if (!text) return;
    const { align = "center", valign = "top", size = this.size, color = this.ink, bold, rotate, nowrap } = look;
    this.elements.push({ id: generateId(ID_PREFIXES.slideElement), kind: "text", x: Math.round(box.x), y: Math.round(box.y), w: Math.max(1, Math.round(box.w)), h: Math.max(1, Math.round(box.h)), ...(rotate ? { rotate } : {}), paragraphs: text.split("\n").map((line) => ({ runs: [{ text: line.slice(0, 200), ...(bold ? { bold } : {}) }], align })), size, color, ...(this.chart.font ? { font: this.chart.font } : {}), valign, ...(nowrap ? { nowrap: true } : {}) });
  }

  private rect(box: Box, fill: string) {
    if (box.w > 0 && box.h > 0) this.elements.push({ id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "rect", x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h), fill });
  }

  private path(path: string, box: Box, look: { fill?: string; stroke?: string; strokeWidth?: number; opacity?: number }) {
    if (path && path.length <= 20000 && box.w > 0 && box.h > 0) this.elements.push({ id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "path", x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h), path, pathBox: [r(box.w), r(box.h)], ...look });
  }

  /** The key: what each colour is, in a row over or under the chart, or one under another beside it. */
  private key(entries: { name: string; color: string }[]) {
    const { key, looks } = this.chart;
    if (!key || !entries.length) return;
    const look = this.look(looks?.key);
    const { size } = look;
    const at = this.placed("key");
    const long = entries.reduce((sum, one) => sum + size * (1.9 + this.widthOf(one.name)), 0);
    const row = at && at.w > 0 ? long <= at.w || at.h < size * 3 : key === "t" || key === "b";
    const mark = (x: number, middle: number, color: string) => this.rect({ x, y: middle - size * 0.35, w: size * 0.7, h: size * 0.7 }, color);
    if (row) {
      const box = at?.w ? at : this.take(key === "t" ? "top" : "bottom", size * 1.6);
      const widths = entries.map((one) => size * (1.9 + this.widthOf(one.name)));
      const total = widths.reduce((sum, one) => sum + one, 0);
      const fit = Math.min(1, box.w / total);
      let x = box.x + (box.w - total * fit) / 2;
      entries.forEach((one, index) => {
        const w = widths[index]! * fit;
        mark(x + size * 0.3, box.y + box.h / 2, one.color);
        this.words(one.name, { x: x + size * 1.2, y: box.y, w: Math.max(1, w - size * 1.3), h: box.h }, { ...look, align: "left", valign: "middle", nowrap: true });
        x += w;
      });
      return;
    }
    const box = at?.w ? at : this.take(key === "l" ? "left" : "right", Math.min(this.area.w * 0.35, size * (1.9 + Math.max(...entries.map((one) => this.widthOf(one.name))))));
    // Closer together when that lets them all in.
    const line = Math.max(size * 1.25, Math.min(size * 1.6, box.h / entries.length));
    const shown = entries.slice(0, Math.max(1, Math.floor(box.h / line + 0.01)));
    const top = box.y + (box.h - line * shown.length) / 2;
    shown.forEach((one, index) => {
      mark(box.x + size * 0.3, top + (index + 0.5) * line, one.color);
      this.words(one.name, { x: box.x + size * 1.2, y: top + index * line, w: box.w - size * 1.2, h: line }, { ...look, align: "left", valign: "middle", nowrap: true });
    });
  }

  /** Marks on points, as one drawing: `place` of each and how big it is. */
  private marks(points: { x: number; y: number; radius: number }[], box: Box, color: string, opacity?: number) {
    this.path(points.map(({ x, y, radius }) => `M${r(x - radius)} ${r(y)}A${r(radius)} ${r(radius)} 0 1 1 ${r(x + radius)} ${r(y)}A${r(radius)} ${r(radius)} 0 1 1 ${r(x - radius)} ${r(y)}Z`).join(""), box, { fill: color, ...(opacity ? { opacity } : {}) });
  }

  /** How big a series' marks are, from their middle. */
  private markOf(one: Series): number {
    return Math.max(2, one.mark && this.scale ? (one.mark * this.scale) / 2 : this.size * 0.25);
  }

  /** Lines through points, broken where there's none. */
  private line(points: ([number, number] | null)[], box: Box, color: string, closed = false) {
    let path = "";
    let run = 0;
    points.forEach((point, index) => {
      if (point && (run || points[index + 1])) path += `${run ? "L" : "M"}${r(point[0])} ${r(point[1])}`;
      run = point ? run + 1 : 0;
    });
    this.path(path && closed && points.every(Boolean) ? `${path}Z` : path, box, { stroke: color, strokeWidth: Math.max(2, Math.round(this.size * 0.15)) });
  }

  /** Room for a scale's figures beside the chart, and what writes them there. */
  private figures(scale: Scale, side: "left" | "right") {
    if (!scale.axis.shown) return () => undefined;
    const texts = scale.ticks.map((tick) => figure(tick, scale.axis));
    const look = this.look(scale.axis.look);
    const room = look.size * (0.8 + Math.max(...texts.map((one) => this.widthOf(one))));
    const plot = this.placed("plot");
    const box = plot ? { x: side === "left" ? plot.x - room : plot.x + plot.w, w: room } : this.take(side, room);
    return (plot: Box) => texts.forEach((text, index) => this.words(text, { x: side === "left" ? box.x : box.x + look.size * 0.4, y: plot.y + plot.h * (1 - scale.at(scale.ticks[index]!)) - look.size * 0.75, w: box.w - look.size * 0.4, h: look.size * 1.5 }, { ...look, align: side === "left" ? "right" : "left", valign: "middle", nowrap: true }));
  }

  // Its kinds ----------------------------------------------------------------

  private get categories(): string[] {
    return Array.from({ length: Math.max(...this.series.map((one) => one.values.length)) }, (_, index) => this.chart.categories[index] ?? "");
  }

  /** Series' values where they're drawn: from what's stacked under each, to it. */
  private spans(): { from: number; to: number }[][] {
    const tops = new Map<string, number>();
    return this.series.map((one) =>
      one.values.map((value, index) => {
        if (one.grouping === "side") return { from: 0, to: value ?? 0 };
        const beside = this.series.filter((other) => other.kind === one.kind && !!other.second === !!one.second && other.grouping === one.grouping);
        const total = one.grouping === "percent" ? beside.reduce((sum, other) => sum + Math.abs(other.values[index] ?? 0), 0) || 1 : 1;
        const own = (value ?? 0) / total;
        // What's under zero is stacked downwards.
        const place = `${one.kind} ${!!one.second} ${index} ${own < 0}`;
        const from = tops.get(place) ?? 0;
        tops.set(place, from + own);
        return { from, to: from + own };
      }),
    );
  }

  private scales(spans: { from: number; to: number }[][]): [Scale, Scale | null] {
    const of = (second: boolean, axis: PptxAxis) => {
      const mine = this.series.flatMap((one, index) => (!!one.second === second ? [{ one, spans: spans[index]! }] : []));
      const percent = mine.length > 0 && mine.every(({ one }) => one.grouping === "percent");
      const values = mine.flatMap(({ one, spans }) => spans.filter((_, index) => one.values[index] !== null).map((span) => span.to));
      return scaleOf(values, percent ? { max: 1, ...axis, percent: true, digits: 0 } : axis);
    };
    return [of(false, this.chart.values), this.chart.second && this.series.some((one) => one.second) ? of(true, this.chart.second) : null];
  }

  private seriesKey() {
    this.key(this.series.map(({ name, color }) => ({ name, color })));
  }

  /**
   * How the categories' names go under a chart, as PowerPoint places them unless it's told: on as many lines as
   * there's room for, else tilted, else upright, and then not all of them. `high` is the room they take, `long` how
   * long one can be.
   */
  private namesUnder(size: number, band: number, room: number): { turn: number; every: number; high: number; long: number } {
    const { turned, every: said } = this.chart;
    const { categories } = this;
    const flat = (every: number) => size * (0.4 + 1.25 * Math.max(...categories.map((one) => linesOf(one, (band * every * 0.95) / size / this.wide))));
    const longest = Math.max(...categories.flatMap((one) => one.split(/\s+/)).map((one) => this.widthOf(one))) * size;
    if (turned === 0 || (turned === undefined && longest <= band * (said ?? 1) && flat(said ?? 1) <= room)) {
      const every = said ?? Math.max(1, Math.ceil(longest / band));
      return { turn: 0, every, high: Math.min(room, flat(every)), long: Infinity };
    }
    const widest = Math.max(...categories.map((one) => this.widthOf(one))) * size * 1.1;
    const slant = (turn: number) => Math.abs(Math.sin((turn * Math.PI) / 180));
    const high = (turn: number) => size + widest * slant(turn);
    // Tilted, one's line has to clear the next one's. A long one is cut either way, less than it would be upright.
    const turn = turned ?? (band * (said ?? 1) * slant(45) >= size * 1.2 ? -45 : -90);
    const every = said ?? Math.max(1, Math.ceil(Math.min((size * 1.2) / slant(turn), widest) / band));
    return { turn, every, high: Math.min(room, high(turn)), long: (room - size) / slant(turn) / 1.1 };
  }

  /** Bars standing up, lines and areas, on the same categories. */
  private standing() {
    const { series, categories } = this;
    const look = this.look(this.chart.looks?.names);
    const { size } = look;
    const spans = this.spans();
    const [scale, second] = this.scales(spans);
    this.seriesKey();
    this.take("top", size * 0.8);
    const set = this.placed("plot");
    const right = second && this.figures(second, "right");
    const left = this.figures(scale, "left");
    // The categories along the foot: down to the chart's own foot, or to a key put under it by hand.
    const names = this.chart.named && categories.some(Boolean);
    const band = (set ?? this.area).w / categories.length;
    const key = this.placed("key");
    const under = set && Math.max(size * 1.5, (key?.w && key.y > set.y + set.h ? key.y : this.at.y + this.at.h) - set.y - set.h);
    const placed = this.namesUnder(size, band, under ?? this.area.h * 0.45);
    const foot = set ? { y: set.y + set.h, h: under! } : this.take("bottom", names ? placed.high : size * 0.6);
    const plot = set ?? this.area;
    if (plot.w < 10 || plot.h < 10) return;
    const y = (value: number, on: Scale) => plot.h * (1 - on.at(value));
    if (scale.axis.grid) for (const tick of scale.ticks) this.rect({ x: plot.x, y: plot.y + y(tick, scale) - 0.75, w: plot.w, h: 1.5 }, scale.axis.grid);
    left(plot);
    right?.(plot);
    if (names) {
      categories.forEach((label, index) => {
        if (index % placed.every) return;
        const middle = plot.x + (index + 0.5) * band;
        const across = band * placed.every;
        if (!placed.turn) return this.words(label, { x: middle - across / 2, y: foot.y + size * 0.3, w: across, h: Math.max(size, foot.h - size * 0.3) }, look);
        // Turned about its own middle, so that its end (its start, when it goes down) is under its category.
        const angle = (placed.turn * Math.PI) / 180;
        const text = shortened(label, placed.long / size / this.wide);
        const long = this.widthOf(text) * size * 1.1;
        const high = size * 1.2;
        const away = placed.turn < 0 ? -long / 2 : long / 2;
        this.words(text, { x: middle + Math.cos(angle) * away - long / 2, y: foot.y + size * 0.5 + Math.sin(angle) * away - high / 2, w: long, h: high }, { ...look, align: placed.turn < 0 ? "right" : "left", valign: "middle", rotate: placed.turn, nowrap: true });
      });
    }
    const on = (one: Series) => (one.second && second ? second : scale);
    // Areas at the back, then bars, then lines.
    series.forEach((one, which) => {
      if (one.kind !== "area") return;
      const across = (index: number) => (one.values.length > 1 ? (index / (one.values.length - 1)) * plot.w : plot.w / 2);
      const points = spans[which]!;
      this.path(`M${[...points.map((span, index) => [across(index), y(span.to, on(one))]), ...points.map((span, index) => [across(index), y(span.from, on(one))]).reverse()].map(([a, b]) => `${r(a!)} ${r(b!)}`).join("L")}Z`, plot, { fill: one.color });
    });
    const bars = series.flatMap((one, which) => (one.kind === "bar" ? [{ one, spans: spans[which]! }] : []));
    const beside = Math.max(1, bars.filter(({ one }) => one.grouping === "side").length);
    const thick = band / (beside + (this.chart.gap ?? 1.5));
    const start = (band - thick * beside) / 2;
    let place = 0;
    for (const { one, spans: at } of bars) {
      const offset = one.grouping === "side" ? place++ * thick : 0;
      at.forEach((span, index) => {
        if (one.values[index] === null) return;
        const [a, b] = [y(span.from, on(one)), y(span.to, on(one))];
        const x = plot.x + index * band + start + offset;
        const w = one.grouping === "side" ? thick : thick * beside;
        this.rect({ x, y: plot.y + Math.min(a, b), w, h: Math.abs(a - b) }, one.points?.[index] ?? one.color);
        const { told } = one;
        if (!told) return;
        const look = this.told(told);
        const high = look.size * 1.3;
        const inside = one.grouping !== "side" || told.inside;
        this.words(figure(one.values[index]!, told), { x: x - look.size, y: plot.y + (inside ? (a + b) / 2 - high / 2 : b > a ? b : b - high), w: w + look.size * 2, h: high }, look);
      });
    }
    series.forEach((one, which) => {
      if (one.kind !== "line") return;
      const points = one.values.map((value, index): [number, number] | null => (value === null ? null : [(index + 0.5) * band, y(spans[which]![index]!.to, on(one))]));
      if (one.line) this.line(points, plot, one.color);
      if (one.marks) this.marks(points.flatMap((point) => (point ? [{ x: point[0], y: point[1], radius: this.markOf(one) }] : [])), plot, one.color);
      const { told } = one;
      if (!told) return;
      const look = this.told(told);
      points.forEach((point, index) => point && this.words(figure(one.values[index]!, told), { x: plot.x + point[0] - look.size * 3, y: plot.y + point[1] - look.size * 1.6, w: look.size * 6, h: look.size * 1.3 }, look));
    });
  }

  /** Bars lying down: the first category at the foot, as PowerPoint draws them. */
  private lying() {
    const { size, series, categories } = this;
    const spans = this.spans();
    const [scale] = this.scales(spans);
    this.seriesKey();
    const names = this.chart.named && categories.some(Boolean) ? this.take("left", Math.min(this.area.w * 0.35, size * (0.8 + Math.max(...categories.map((one) => this.widthOf(one)))))) : null;
    this.take("right", size);
    const foot = this.take("bottom", scale.axis.shown ? size * 1.8 : size * 0.4);
    const plot = this.area;
    if (plot.w < 10 || plot.h < 10) return;
    const x = (value: number) => plot.x + plot.w * scale.at(value);
    for (const tick of scale.ticks) {
      if (scale.axis.grid) this.rect({ x: x(tick) - 0.75, y: plot.y, w: 1.5, h: plot.h }, scale.axis.grid);
      if (scale.axis.shown) this.words(figure(tick, scale.axis), { x: x(tick) - size * 3, y: foot.y + size * 0.2, w: size * 6, h: size * 1.5 });
    }
    const band = plot.h / categories.length;
    const top = (index: number) => plot.y + plot.h - (index + 1) * band;
    if (names) categories.forEach((label, index) => this.words(label, { x: names.x, y: top(index), w: names.w - size * 0.4, h: band }, { align: "right", valign: "middle" }));
    const beside = Math.max(1, series.filter((one) => one.grouping === "side").length);
    const single = band / (beside + (this.chart.gap ?? 1.5));
    const start = (band + single * beside) / 2;
    series.forEach((one, which) => {
      const thick = one.grouping === "side" ? single : single * beside;
      one.values.forEach((value, index) => {
        if (value === null) return;
        const [a, b] = [x(spans[which]![index]!.from), x(spans[which]![index]!.to)];
        // The first series is nearest the foot too.
        const y = top(index) + start - (one.grouping === "side" ? (which + 1) * thick : thick);
        this.rect({ x: Math.min(a, b), y, w: Math.abs(b - a), h: thick }, one.points?.[index] ?? one.color);
        const { told } = one;
        if (told && one.grouping === "side" && !told.inside) this.words(figure(value, told), { x: Math.max(a, b) + size * 0.3, y, w: size * 5, h: thick }, { ...this.told(told), align: "left" });
        else if (told) this.words(figure(value, told), { x: Math.min(a, b), y, w: Math.max(1, Math.abs(b - a)), h: thick }, this.told(told));
      });
    });
  }

  /** Points and bubbles, measured both ways. */
  private points() {
    const { size, series } = this;
    const known = (values: (number | null)[]) => values.filter((one): one is number => one !== null);
    const scale = scaleOf(series.flatMap((one) => known(one.values)), this.chart.values);
    const along = scaleOf(series.flatMap((one) => known(one.xs ?? [])), this.chart.x ?? { shown: true });
    this.seriesKey();
    this.take("top", size * 0.8);
    this.take("right", size);
    const left = this.figures(scale, "left");
    const foot = this.take("bottom", along.axis.shown ? size * 1.8 : size * 0.4);
    const plot = this.area;
    if (plot.w < 10 || plot.h < 10) return;
    for (const tick of scale.ticks) if (scale.axis.grid) this.rect({ x: plot.x, y: plot.y + plot.h * (1 - scale.at(tick)) - 0.75, w: plot.w, h: 1.5 }, scale.axis.grid);
    for (const tick of along.ticks) {
      if (along.axis.grid) this.rect({ x: plot.x + plot.w * along.at(tick) - 0.75, y: plot.y, w: 1.5, h: plot.h }, along.axis.grid);
      if (along.axis.shown) this.words(figure(tick, along.axis), { x: plot.x + plot.w * along.at(tick) - size * 3, y: foot.y + size * 0.3, w: size * 6, h: size * 1.5 });
    }
    left(plot);
    const biggest = Math.max(1e-9, ...series.flatMap((one) => known(one.sizes ?? [])));
    for (const one of series) {
      const points = one.values.map((value, index): [number, number] | null => (value === null || typeof one.xs?.[index] !== "number" ? null : [plot.w * along.at(one.xs[index]!), plot.h * (1 - scale.at(value))]));
      if (one.line) this.line(points, plot, one.color);
      // A bubble's room is its size; the biggest is an eighth of the chart high.
      const radius = (index: number) => (one.sizes ? (Math.min(plot.w, plot.h) / 8) * Math.sqrt(Math.max(0, one.sizes[index] ?? 0) / biggest) : this.markOf(one));
      if (one.marks) this.marks(points.flatMap((point, index) => (point ? [{ x: point[0], y: point[1], radius: radius(index) }] : [])), plot, one.color, one.sizes ? 0.75 : undefined);
    }
  }

  /** A radar: a spoke for each category, a line around for each series. */
  private radar() {
    const { size, series, categories } = this;
    const scale = scaleOf(series.flatMap((one) => one.values.filter((value): value is number => value !== null)), this.chart.values);
    this.seriesKey();
    const side = Math.min(this.area.w - size * 6, this.area.h - size * 3.4);
    if (side < 10 || categories.length < 2) return;
    const plot = { x: this.area.x + (this.area.w - side) / 2, y: this.area.y + (this.area.h - side) / 2, w: side, h: side };
    const point = (index: number, share: number): [number, number] => {
      const angle = (index / categories.length) * Math.PI * 2;
      return [side / 2 + (side / 2) * share * Math.sin(angle), side / 2 - (side / 2) * share * Math.cos(angle)];
    };
    const ring = (shares: number[]) => `M${shares.map((share, index) => point(index, share).map(r).join(" ")).join("L")}Z`;
    this.path([...scale.ticks.slice(1).map((tick) => ring(categories.map(() => scale.at(tick)))), ...categories.map((_, index) => `M${r(side / 2)} ${r(side / 2)}L${point(index, 1).map(r).join(" ")}`)].join(""), plot, { stroke: scale.axis.grid ?? GRID, strokeWidth: 2 });
    if (this.chart.named)
      categories.forEach((label, index) => {
        const [x, y] = point(index, 1);
        const [across, down] = [(x - side / 2) / (side / 2), (y - side / 2) / (side / 2)];
        const align = Math.abs(across) < 0.2 ? "center" : across > 0 ? "left" : "right";
        const w = size * 9;
        this.words(label, { x: plot.x + x + across * size * 0.5 - (align === "center" ? w / 2 : align === "right" ? w : 0), y: plot.y + y + down * size - size * 0.75, w, h: size * 1.5 }, { align, valign: "middle" });
      });
    for (const one of series) {
      const points = categories.map((_, index): [number, number] | null => (typeof one.values[index] === "number" ? point(index, scale.at(one.values[index])) : null));
      if (one.line) this.line(points, plot, one.color, true);
      else this.path(`M${points.map((at) => (at ?? [side / 2, side / 2]).map(r).join(" ")).join("L")}Z`, plot, { fill: one.color, opacity: 0.6 });
      if (one.marks) this.marks(points.flatMap((at) => (at ? [{ x: at[0], y: at[1], radius: this.markOf(one) }] : [])), plot, one.color);
    }
    if (scale.axis.shown) for (const tick of scale.ticks) this.words(figure(tick, scale.axis), { x: plot.x + side / 2 - size * 5, y: plot.y + (side / 2) * (1 - scale.at(tick)) - size * 0.75, w: size * 4.6, h: size * 1.5 }, { align: "right", valign: "middle" });
  }

  /** A pie, or a doughnut with its hole (a share of it), of the first series. */
  private pie(hole: number) {
    const { size, categories } = this;
    const one = this.series[0]!;
    const values = one.values.map((value) => Math.max(0, value ?? 0));
    const total = values.reduce((sum, value) => sum + value, 0);
    if (total <= 0) return;
    const colors = values.map((_, index) => one.points?.[index] ?? PALETTE[index % PALETTE.length]!);
    const share = (value: number) => `${Math.round((value / total) * 100)}%`;
    this.key(values.map((value, index) => ({ name: one.told ? (categories[index] ?? "") : `${categories[index] ?? ""} (${share(value)})`.trim(), color: colors[index]! })));
    this.take("top", size * 0.4);
    this.take("bottom", size * 0.4);
    const { area } = this;
    const diameter = Math.min(area.w, area.h);
    if (diameter < 10) return;
    const radius = diameter / 2;
    const box = { x: area.x + (area.w - diameter) / 2, y: area.y + (area.h - diameter) / 2, w: diameter, h: diameter };
    const point = (angle: number, distance: number) => `${r(radius + distance * Math.sin(angle))} ${r(radius - distance * Math.cos(angle))}`;
    let angle = 0;
    values.forEach((value, index) => {
      if (value <= 0) return;
      const sweep = (value / total) * Math.PI * 2;
      // A whole circle is two halves (an arc can't end where it starts).
      const halves = sweep >= Math.PI * 2 - 1e-6 ? [angle, angle + Math.PI, angle + Math.PI * 2] : [angle, angle + sweep];
      const outer = halves.slice(1).map((end, at) => `A${r(radius)} ${r(radius)} 0 ${end - halves[at]! > Math.PI ? 1 : 0} 1 ${point(end, radius)}`).join("");
      const path = hole
        ? `M${point(halves[0]!, radius)}${outer}L${point(halves.at(-1)!, radius * hole)}${halves
            .slice(0, -1)
            .reverse()
            .map((end, at) => `A${r(radius * hole)} ${r(radius * hole)} 0 ${halves[halves.length - 1 - at]! - end > Math.PI ? 1 : 0} 0 ${point(end, radius * hole)}`)
            .join("")}Z`
        : `M${r(radius)} ${r(radius)}L${point(halves[0]!, radius)}${outer}Z`;
      this.path(path, box, { fill: colors[index]!, stroke: "#ffffff", strokeWidth: 2 });
      angle += sweep;
    });
    const { told } = one;
    if (!told) return;
    const look = this.told(told);
    let from = 0;
    values.forEach((value) => {
      const middle = ((from + value / 2) / total) * Math.PI * 2;
      from += value;
      const far = radius * (hole ? (1 + hole) / 2 : 0.7);
      if (value > 0) this.words(figure(value, told), { x: box.x + radius + far * Math.sin(middle) - look.size * 3, y: box.y + radius - far * Math.cos(middle) - look.size * 0.75, w: look.size * 6, h: look.size * 1.5 }, look);
    });
  }
}

/** How wide the fonts whose letters are narrower or wider than most are, against the rest. */
const WIDTHS: [RegExp, number][] = [
  [/narrow|condensed/i, 0.8],
  [/^(calibri|carlito|candara|corbel|garamond|gill sans|times|aptos narrow)/i, 0.88],
  [/^(verdana|century gothic|bookman|courier|consolas|arial black)/i, 1.12],
];
const NARROW = /[\s.,:;'’|!()[\]/ijltfrI-]/;
const WIDE = /[mwMW%@\u3000-\u9fff\uac00-\ud7af\u{1f000}-\u{1ffff}]/u;
const CAPITAL = /\p{Lu}/u;

/** About how wide words are, in their size. */
function widthOf(text: string): number {
  return Math.max(...text.split("\n").map((line) => Array.from(line).reduce((sum, letter) => sum + (NARROW.test(letter) ? 0.32 : WIDE.test(letter) ? 0.88 : CAPITAL.test(letter) ? 0.7 : 0.57), 0)));
}

/** About how many lines words take in a width (in their size), broken between words. */
function linesOf(text: string, width: number): number {
  let lines = 0;
  for (const line of text.split("\n")) {
    let taken = Infinity;
    for (const word of line.split(/\s+/)) {
      const long = widthOf(word);
      if (taken + widthOf(" ") + long > width) {
        lines++;
        taken = long;
      } else taken += widthOf(" ") + long;
    }
  }
  return lines;
}

/** Words that fit a length (in their size), cut with an ellipsis as PowerPoint does. */
function shortened(text: string, long: number): string {
  const line = text.replace(/\s+/g, " ");
  return widthOf(line) <= long + 0.01 ? line : `${line.slice(0, Math.max(1, Math.floor((line.length * long) / widthOf(line)) - 2)).trimEnd()}…`;
}

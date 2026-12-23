import { childOf, elementsOf, type OdpNode } from "./odp-xml.js";
import { arc } from "./ppt-geometry.js";

type Point = [number, number];

/** One line of an outline: where it starts, its straight and curved steps, and whether it's closed. */
export interface OdpLine {
  start: Point;
  steps: { to: Point; by?: [Point, Point] }[];
  closed: boolean;
}

/** Lines drawn together: filled, and with a line round them, or not. */
export interface OdpOutline {
  lines: OdpLine[];
  filled: boolean;
  stroked: boolean;
}

/** More than any drawing's: what's after is passed over. */
const MOST_STEPS = 60_000;

/** Draws the lines of an outline, a step after another. */
class Pen {
  readonly lines: OdpLine[] = [];
  at: Point = [0, 0];
  private line: OdpLine | null = null;
  private steps = 0;

  move(to: Point) {
    this.line = null;
    this.at = to;
  }
  to(to: Point, by?: [Point, Point]) {
    if (this.steps++ > MOST_STEPS || ![...to, ...(by?.flat() ?? [])].every(Number.isFinite)) return;
    if (!this.line) {
      this.line = { start: this.at, steps: [], closed: false };
      this.lines.push(this.line);
    }
    this.line.steps.push(by ? { to, by } : { to });
    this.at = to;
  }
  /** On to a point, or from it when nothing's drawn yet. */
  reach(to: Point) {
    if (this.line) this.to(to);
    else this.move(to);
  }
  close() {
    if (!this.line) return;
    this.line.closed = true;
    this.at = this.line.start;
    this.line = null;
  }
  curve = (a: Point, b: Point, to: Point) => this.to(to, [a, b]);
  /** Part of an ellipse, from an angle on (in radians, clockwise), joined to what's before it or not. */
  arc(middle: Point, radii: Point, start: number, sweep: number, joined: boolean) {
    if (!joined) this.line = null;
    arc(middle, radii, start, sweep, (to) => this.reach(to), this.curve);
  }
}

// SVG's paths ----------------------------------------------------------------

const TAKES: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** The lines of a path written as SVG writes them (`svg:d`). */
export function pathLines(path: string): OdpLine[] {
  const pen = new Pen();
  let before: { kind: string; by: Point } | null = null;
  for (const [, letter, rest] of path.matchAll(/([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi)) {
    const kind = letter!.toLowerCase();
    const relative = letter === kind;
    if (kind === "z") {
      pen.close();
      before = null;
      continue;
    }
    const numbers = (rest!.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []).map(Number);
    const each = TAKES[kind]!;
    for (let index = 0; index + each <= numbers.length; index += each) {
      const from = pen.at;
      const point = (at: number): Point => [numbers[index + at]! + (relative ? from[0] : 0), numbers[index + at + 1]! + (relative ? from[1] : 0)];
      const mirrored = (kinds: string): Point => (before && kinds.includes(before.kind) ? [2 * from[0] - before.by[0], 2 * from[1] - before.by[1]] : from);
      let by: Point | null = null;
      if (kind === "m") {
        if (index) pen.to(point(0));
        else pen.move(point(0));
      } else if (kind === "l") pen.to(point(0));
      else if (kind === "h") pen.to([numbers[index]! + (relative ? from[0] : 0), from[1]]);
      else if (kind === "v") pen.to([from[0], numbers[index]! + (relative ? from[1] : 0)]);
      else if (kind === "c") pen.curve(point(0), (by = point(2)), point(4));
      else if (kind === "s") pen.curve(mirrored("cs"), (by = point(0)), point(2));
      else if (kind === "q") bend(pen, (by = point(0)), point(2));
      else if (kind === "t") bend(pen, (by = mirrored("qt")), point(0));
      else svgArc(pen, [Math.abs(numbers[index]!), Math.abs(numbers[index + 1]!)], (numbers[index + 2]! * Math.PI) / 180, !!numbers[index + 3], !!numbers[index + 4], point(5));
      before = by && { kind, by };
    }
  }
  return pen.lines;
}

/** A curve with one point to bend it (SVG's "q") as one with two. */
function bend(pen: Pen, by: Point, to: Point) {
  const [x, y] = pen.at;
  pen.curve([x + (2 / 3) * (by[0] - x), y + (2 / 3) * (by[1] - y)], [to[0] + (2 / 3) * (by[0] - to[0]), to[1] + (2 / 3) * (by[1] - to[1])], to);
}

/** SVG's arc, by its radii, turn and ends (its specification's own way to find its middle). */
function svgArc(pen: Pen, radii: Point, turn: number, large: boolean, sweeps: boolean, to: Point) {
  const from = pen.at;
  if (!radii[0] || !radii[1]) return pen.to(to);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [hx, hy] = [(from[0] - to[0]) / 2, (from[1] - to[1]) / 2];
  const [x, y] = [cos * hx + sin * hy, cos * hy - sin * hx];
  const over = Math.sqrt((x / radii[0]) ** 2 + (y / radii[1]) ** 2);
  const [rx, ry] = over > 1 ? [radii[0] * over, radii[1] * over] : radii;
  const share = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y * y - ry * ry * x * x) / (rx * rx * y * y + ry * ry * x * x || 1))) * (large === sweeps ? -1 : 1);
  const [mx, my] = [(share * rx * y) / ry, (-share * ry * x) / rx];
  const start = Math.atan2((y - my) / ry, (x - mx) / rx);
  let sweep = Math.atan2((-y - my) / ry, (-x - mx) / rx) - start;
  if (sweeps && sweep < 0) sweep += 2 * Math.PI;
  if (!sweeps && sweep > 0) sweep -= 2 * Math.PI;
  const place = ([px, py]: Point): Point => [cos * px - sin * py + cos * mx - sin * my + (from[0] + to[0]) / 2, sin * px + cos * py + sin * mx + cos * my + (from[1] + to[1]) / 2];
  arc([0, 0], [rx, ry], start, sweep, () => undefined, (a, b, end) => pen.curve(place(a), place(b), place(end)));
}

/** A `draw:polygon`'s or `draw:polyline`'s points. */
export function pointLines(points: string, closed: boolean): OdpLine[] {
  const numbers = (points.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const pen = new Pen();
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    if (index) pen.to([numbers[index]!, numbers[index + 1]!]);
    else pen.move([numbers[0]!, numbers[1]!]);
  }
  if (closed) pen.close();
  return pen.lines;
}

/** Part of an ellipse: whole, a slice, what a straight cut leaves, or its edge alone. Angles in degrees, against the clock from the right. */
export function ellipseLines(kind: string, start: number, end: number, w: number, h: number): OdpLine[] {
  const pen = new Pen();
  const middle: Point = [w / 2, h / 2];
  const from = (-end * Math.PI) / 180;
  let sweep = (((end - start) % 360) + 360) % 360;
  if (!sweep) sweep = 360;
  if (kind === "section") pen.move(middle);
  if (kind === "section") pen.to([middle[0] + (w / 2) * Math.cos(from), middle[1] + (h / 2) * Math.sin(from)]);
  pen.arc(middle, [w / 2, h / 2], from, (sweep * Math.PI) / 180, kind === "section");
  if (kind !== "arc") pen.close();
  return pen.lines;
}

const VIEW_BOX = /-?[\d.]+/g;

/** Lines drawn in one room (`svg:viewBox`) put in a box of `w` by `h`. */
export function fitted(lines: OdpLine[], viewBox: string | undefined, w: number, h: number): OdpLine[] {
  const [x, y, across, down] = (viewBox?.match(VIEW_BOX) ?? []).map(Number);
  if (x === undefined || y === undefined) return lines;
  // LibreOffice's room is one unit past the last point.
  const [sx, sy] = [across && across > 1 ? w / across : 1, down && down > 1 ? h / down : 1];
  return placed(lines, ([px, py]) => [(px - x) * sx, (py - y) * sy]);
}

export const placed = (lines: OdpLine[], place: (point: Point) => Point): OdpLine[] =>
  lines.map((line) => ({ ...line, start: place(line.start), steps: line.steps.map((step) => ({ to: place(step.to), ...(step.by ? { by: [place(step.by[0]), place(step.by[1])] as [Point, Point] } : {}) })) }));

/** Outlines as a .pptx's (`a:custGeom`), in EMU. */
export function outlineXml(outlines: OdpOutline[], w: number, h: number): string {
  const point = ([x, y]: Point) => `<a:pt x="${Math.round(x)}" y="${Math.round(y)}"/>`;
  const paths = outlines
    .filter((one) => one.lines.length && (one.filled || one.stroked))
    .map(({ lines, filled, stroked }) => {
      const drawn = lines.map(({ start, steps, closed }) => `<a:moveTo>${point(start)}</a:moveTo>${steps.map(({ to, by }) => (by ? `<a:cubicBezTo>${point(by[0])}${point(by[1])}${point(to)}</a:cubicBezTo>` : `<a:lnTo>${point(to)}</a:lnTo>`)).join("")}${closed ? "<a:close/>" : ""}`);
      return `<a:path w="${Math.max(1, Math.round(w))}" h="${Math.max(1, Math.round(h))}"${filled ? "" : ' fill="none"'}${stroked ? "" : ' stroke="0"'}>${drawn.join("")}</a:path>`;
    });
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${paths.join("")}</a:pathLst></a:custGeom>`;
}

// Custom shapes --------------------------------------------------------------

/** A shape drawn by its own rules (`draw:enhanced-geometry`): its outlines in a box of `w` by `h` EMU, and where its words go in it. */
export interface OdpDrawn {
  outlines: OdpOutline[];
  /** How far in from each side its words are: left, top, right, bottom. */
  text: [number, number, number, number] | null;
}

const COMMAND = /[A-Z]|[^\s,A-Z]+/g;
/** A hundredth of a millimetre, the unit its rules reckon a shape's size in. */
const LOGIC = 360;

export function customShape(geometry: OdpNode, w: number, h: number): OdpDrawn | null {
  const { attrs } = geometry;
  const path = attrs["drawooo:enhanced-path"] ?? attrs["draw:enhanced-path"];
  if (!path) return null;
  const [left = 0, top = 0, boxW = 0, boxH = 0] = (attrs["svg:viewBox"]?.match(VIEW_BOX) ?? []).map(Number);
  // A box of no size: its rules work in the shape's own.
  const [roomW, roomH] = [boxW || w / LOGIC || 1, boxH || h / LOGIC || 1];
  const rules = new Rules(geometry, { left, top, width: roomW, height: roomH, logwidth: w / LOGIC, logheight: h / LOGIC });
  const stretch = (name: string) => (attrs[name] ? Number(attrs[name]) : NaN);
  const [stretchX, stretchY] = [stretch("draw:path-stretchpoint-x"), stretch("draw:path-stretchpoint-y")];
  // Longer than it's drawn: only its middle is stretched, where it says so.
  const ratio = w / roomW / (h / roomH || 1);
  const [scaleX, scaleY] = [stretchX && ratio > 1 ? h / roomH : w / roomW, stretchY && ratio < 1 ? w / roomW : h / roomH];
  const [mirrorH, mirrorV] = [attrs["draw:mirror-horizontal"] === "true", attrs["draw:mirror-vertical"] === "true"];
  const place = ([x, y]: Point): Point => {
    const px = (x - left) * scaleX + (stretchX && ratio > 1 && x > stretchX ? w - roomW * scaleX : 0);
    const py = (y - top) * scaleY + (stretchY && ratio < 1 && y > stretchY ? h - roomH * scaleY : 0);
    return [mirrorH ? w - px : px, mirrorV ? h - py : py];
  };

  const sizes = (attrs["drawooo:sub-view-size"]?.match(/[\d.]+/g) ?? []).map(Number);
  const outlines: OdpOutline[] = [];
  let pen = new Pen();
  let [filled, stroked] = [true, true];
  const finish = () => {
    // Each part may be drawn in a room of its own size.
    const [subW, subH] = [sizes[outlines.length * 2], sizes[outlines.length * 2 + 1]];
    const lines = subW && subH && !boxW ? placed(pen.lines, ([x, y]) => [(x * roomW) / subW, (y * roomH) / subH]) : pen.lines;
    outlines.push({ lines: placed(lines, place), filled, stroked });
    pen = new Pen();
    [filled, stroked] = [true, true];
  };
  for (const { letter, values } of commands(path)) {
    const numbers = values.map((value) => rules.value(value));
    if (!numbers.every(Number.isFinite)) return null;
    if (letter === "N") finish();
    else draw(pen, letter, numbers, (what) => (what === "F" ? (filled = false) : (stroked = false)));
  }
  if (pen.lines.length) finish();
  if (!outlines.some((one) => one.lines.length)) return null;

  const area = attrs["draw:text-areas"]?.trim().split(/\s+/).slice(0, 4).map((value) => rules.value(value));
  let text: OdpDrawn["text"] = null;
  if (area?.length === 4 && area.every(Number.isFinite)) {
    const [a, b] = [place([area[0]!, area[1]!]), place([area[2]!, area[3]!])];
    text = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), w - Math.max(a[0], b[0]), h - Math.max(a[1], b[1])];
  }
  return { outlines, text };
}

function commands(path: string): { letter: string; values: string[] }[] {
  const found: { letter: string; values: string[] }[] = [];
  for (const [token] of path.matchAll(COMMAND)) {
    if (/^[A-Z]$/.test(token)) found.push({ letter: token, values: [] });
    else found.at(-1)?.values.push(token);
  }
  return found;
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** One command of an enhanced path, by its letter in the standard (and LibreOffice's own `G`). */
function draw(pen: Pen, letter: string, n: number[], without: (what: string) => void) {
  const each = (count: number, one: (at: number) => void) => {
    for (let at = 0; at + count <= n.length; at += count) one(at);
  };
  const point = (at: number): Point => [n[at]!, n[at + 1]!];
  switch (letter) {
    case "M":
      each(2, (at) => (at ? pen.to(point(at)) : pen.move(point(at))));
      break;
    case "L":
      each(2, (at) => pen.to(point(at)));
      break;
    case "C":
      each(6, (at) => pen.curve(point(at), point(at + 2), point(at + 4)));
      break;
    case "Q":
      each(4, (at) => bend(pen, point(at), point(at + 2)));
      break;
    case "Z":
      pen.close();
      break;
    case "F":
    case "S":
      without(letter);
      break;
    case "T":
    case "U":
      each(6, (at) => {
        const [start, end] = [n[at + 4]!, n[at + 5]!];
        let sweep = (end - start) % 360;
        if (sweep <= 0) sweep += 360;
        pen.arc(point(at), [Math.abs(n[at + 2]!), Math.abs(n[at + 3]!)], radians(start), radians(sweep), letter === "T");
      });
      break;
    case "A":
    case "B":
    case "W":
    case "V":
      each(8, (at) => {
        const [a, b, from, to] = [point(at), point(at + 2), point(at + 4), point(at + 6)];
        const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const radii: Point = [Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2];
        const towards = ([x, y]: Point) => Math.atan2((y - middle[1]) / (radii[1] || 1), (x - middle[0]) / (radii[0] || 1));
        const start = towards(from);
        let sweep = towards(to) - start;
        const clockwise = letter === "W" || letter === "V";
        if (clockwise && sweep <= 0) sweep += 2 * Math.PI;
        if (!clockwise && sweep >= 0) sweep -= 2 * Math.PI;
        pen.arc(middle, radii, start, sweep, letter === "A" || letter === "W");
      });
      break;
    case "X":
    case "Y":
      each(2, (at) => {
        // A quarter of an ellipse to each point, leaving across then down, or the other way about.
        const [from, to] = [pen.at, point(at)];
        const k = 0.5523;
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        if (((at / 2) % 2 === 0) === (letter === "X")) pen.curve([from[0] + dx * k, from[1]], [to[0], to[1] - dy * k], to);
        else pen.curve([from[0], from[1] + dy * k], [to[0] - dx * k, to[1]], to);
      });
      break;
    case "G":
      // PowerPoint's arc: its radii, the angle it starts at and how far it goes, from where the line is.
      each(4, (at) => {
        const [rx, ry, start, sweep] = [n[at]!, n[at + 1]!, radians(n[at + 2]!), radians(n[at + 3]!)];
        pen.arc([pen.at[0] - rx * Math.cos(start), pen.at[1] - ry * Math.sin(start)], [rx, ry], start, sweep, true);
      });
      break;
    default:
  }
}

// Their rules ----------------------------------------------------------------

const MOST_NESTED = 100;

/** The sums a custom shape works its points out with (`draw:equation`), and the settings its handles change (`draw:modifiers`). */
class Rules {
  private readonly formulas = new Map<string, string>();
  private readonly known = new Map<string, number>();
  private readonly settings: number[];
  private readonly words: Record<string, number>;
  private nested = 0;

  constructor(geometry: OdpNode, size: { left: number; top: number; width: number; height: number; logwidth: number; logheight: number }) {
    for (const one of elementsOf(geometry)) if (one.name === "draw:equation") this.formulas.set(one.attrs["draw:name"] ?? "", one.attrs["draw:formula"] ?? "");
    this.settings = (geometry.attrs["draw:modifiers"]?.trim().split(/[\s,]+/) ?? []).map(Number);
    this.words = { ...size, right: size.left + size.width, bottom: size.top + size.height, xstretch: Number(geometry.attrs["draw:path-stretchpoint-x"]) || 0, ystretch: Number(geometry.attrs["draw:path-stretchpoint-y"]) || 0, hasstroke: 1, hasfill: 1, pi: Math.PI };
  }

  /** What a point's place says: a number, a setting (`$0`), a sum (`?f1`) or a word (`left`). */
  value(token: string): number {
    if (/^[-+]?[\d.]/.test(token)) return Number(token);
    if (token[0] === "$") return this.settings[Number(token.slice(1))] ?? 0;
    if (token[0] === "?") return this.sum(token.slice(1));
    const minus = token[0] === "-";
    const word = this.words[minus ? token.slice(1) : token];
    return word === undefined ? NaN : minus ? -word : word;
  }

  private sum(name: string): number {
    const known = this.known.get(name);
    if (known !== undefined) return known;
    const formula = this.formulas.get(name);
    if (formula === undefined || this.nested > MOST_NESTED) return NaN;
    this.nested += 1;
    // One that names itself is no number.
    this.known.set(name, NaN);
    const value = this.reckon(formula.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|\?[\w-]*\w|\$\d+|[a-z]\w*|[-+*/(),]/gi) ?? []);
    this.nested -= 1;
    this.known.set(name, value);
    return value;
  }

  private reckon(tokens: string[]): number {
    let at = 0;
    let depth = 0;
    const sum = (): number => {
      let value = product();
      while (tokens[at] === "+" || tokens[at] === "-") value = tokens[at++] === "+" ? value + product() : value - product();
      return value;
    };
    const product = (): number => {
      let value = one();
      while (tokens[at] === "*" || tokens[at] === "/") {
        const times = tokens[at++] === "*";
        const by = one();
        value = times ? value * by : by ? value / by : 0;
      }
      return value;
    };
    const one = (): number => {
      const token = tokens[at++];
      if (token === undefined || depth > MOST_NESTED) return NaN;
      depth += 1;
      try {
        if (token === "-") return -one();
        if (token === "+") return one();
        if (token === "(") {
          const value = sum();
          at += 1;
          return value;
        }
        if (tokens[at] !== "(") return this.value(token);
        const given: number[] = [];
        do {
          at += 1;
          given.push(sum());
        } while (tokens[at] === ",");
        at += 1;
        return work(token, given);
      } finally {
        depth -= 1;
      }
    };
    return sum();
  }
}

function work(name: string, [a = 0, b = 0, c = 0]: number[]): number {
  switch (name) {
    case "abs":
      return Math.abs(a);
    case "sqrt":
      return Math.sqrt(Math.max(0, a));
    case "sin":
      return Math.sin(a);
    case "cos":
      return Math.cos(a);
    case "tan":
      return Math.tan(a);
    case "atan":
      return Math.atan(a);
    case "atan2":
      return Math.atan2(a, b);
    case "min":
      return Math.min(a, b);
    case "max":
      return Math.max(a, b);
    case "if":
      return a > 0 ? b : c;
    default:
      return NaN;
  }
}

// Where shapes are -----------------------------------------------------------

/** A turn and a move (`draw:transform`), as the six numbers SVG's matrix has. */
export type OdpMatrix = [number, number, number, number, number, number];
const STILL: OdpMatrix = [1, 0, 0, 1, 0, 0];

/** `one` after `before`. */
const then = (before: OdpMatrix, one: OdpMatrix): OdpMatrix => [
  one[0] * before[0] + one[2] * before[1],
  one[1] * before[0] + one[3] * before[1],
  one[0] * before[2] + one[2] * before[3],
  one[1] * before[2] + one[3] * before[3],
  one[0] * before[4] + one[2] * before[5] + one[4],
  one[1] * before[4] + one[3] * before[5] + one[5],
];

/** What a `draw:transform` does, in order; lengths in EMU by `length`. */
export function transformOf(text: string | undefined, length: (value: string) => number): OdpMatrix {
  let matrix = STILL;
  for (const [, name, inside] of (text ?? "").matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
    const values = inside!.trim().split(/[\s,]+/);
    const angle = Number(values[0]!.replace(/[a-z]+$/i, "")) * (/deg$/.test(values[0]!) ? Math.PI / 180 : 1) || 0;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    // Turned against the clock, as the standard has it.
    if (name === "rotate") matrix = then(matrix, [cos, -sin, sin, cos, 0, 0]);
    else if (name === "translate") matrix = then(matrix, [1, 0, 0, 1, length(values[0]!), length(values[1] ?? "0")]);
    else if (name === "scale") matrix = then(matrix, [Number(values[0]) || 1, 0, 0, Number(values[1] ?? values[0]) || 1, 0, 0]);
    else if (name === "skewX") matrix = then(matrix, [1, 0, -Math.tan(angle), 1, 0, 0]);
    else if (name === "skewY") matrix = then(matrix, [1, -Math.tan(angle), 0, 1, 0, 0]);
    else if (name === "matrix" && values.length === 6) matrix = then(matrix, [Number(values[0]), Number(values[1]), Number(values[2]), Number(values[3]), length(values[4]!), length(values[5]!)]);
  }
  return matrix.every(Number.isFinite) ? matrix : STILL;
}

export const through = (matrix: OdpMatrix, [x, y]: Point): Point => [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];

/** The geometry a custom shape names, when it's one of these plain ones. */
export function plainShape(shape: OdpNode): "rect" | "ellipse" | null {
  const type = childOf(shape, "draw:enhanced-geometry")?.attrs["draw:type"];
  return type === "rectangle" || type === "ooxml-rect" ? "rect" : type === "ellipse" || type === "ooxml-ellipse" ? "ellipse" : null;
}

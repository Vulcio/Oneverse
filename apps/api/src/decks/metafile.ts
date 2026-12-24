import sharp from "sharp";
import { bitmapPixels } from "./bitmap.js";
import { signsOf } from "./symbol-fonts.js";

/**
 * Windows' old drawings (WMF, EMF) drawn as a picture a screen shows. They're
 * lists of what to draw - lines, shapes, words, small pictures - that old
 * PowerPoints are full of (clip art, equations, pasted charts). Each is written
 * as an SVG here, then drawn by sharp. What a drawing asks for that isn't
 * followed (mixing colours with what's under them, fonts the server hasn't) is
 * drawn plainly. Null when it's neither, is damaged, or draws nothing (a newer
 * EMF that holds only GDI+ drawing).
 */
export async function metafilePicture(file: Buffer): Promise<{ png: Buffer; width: number; height: number } | null> {
  const canvas = file.length >= 22 && file.readUInt32LE(0) === 0x9ac6cdd7 ? readWmf(file) : file.length >= 24 && file.readUInt32LE(0) === 0x00090001 ? readWmf(withPage(file)) : file.length >= 88 && file.readUInt32LE(0) === 1 && file.toString("latin1", 40, 44) === " EMF" ? readEmf(file) : null;
  const svg = await canvas?.svg();
  if (!canvas || !svg) return null;
  const png = await sharp(Buffer.from(svg), { limitInputPixels: LONGEST * LONGEST, unlimited: true }).timeout({ seconds: 30 }).png().toBuffer();
  return { png, width: canvas.width, height: canvas.height };
}

/** How many pixels a drawing's longest side is drawn at: a slide's width on most screens. */
const LONGEST = 1920;
const MOST_PARTS = 100_000;
const MOST_TEXT = 40 * 1024 * 1024;

type Point = [number, number];
type Matrix = [number, number, number, number, number, number];
interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}
type Tool =
  | { kind: "pen"; style: number; width: number; color: string }
  | { kind: "brush"; color: string | null }
  | { kind: "font"; height: number; turn: number; bold: boolean; italic: boolean; underline: boolean; charset: number; name: string }
  | { kind: "other" };

interface State {
  pen: Extract<Tool, { kind: "pen" }>;
  brush: Extract<Tool, { kind: "brush" }>;
  font: Extract<Tool, { kind: "font" }>;
  textColor: string;
  backColor: string;
  align: number;
  evenOdd: boolean;
  mode: number;
  /** How a line mixes with what's under it: 11 draws nothing. */
  mix: number;
  windowOrigin: Point;
  windowSize: Point;
  viewOrigin: Point;
  viewSize: Point;
  world: Matrix;
  at: Point;
  clip: string | null;
  clipRect: Rect | null;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const times = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const BLACK_PEN: State["pen"] = { kind: "pen", style: 0, width: 0, color: "#000000" };
const NO_PEN: State["pen"] = { kind: "pen", style: 5, width: 0, color: "#000000" };
const USUAL_FONT: State["font"] = { kind: "font", height: -12, turn: 0, bold: false, italic: false, underline: false, charset: 0, name: "Arial" };
const n = (value: number) => String(Math.round(value * 100) / 100);
const color = (value: number) => `#${[value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff].map((part) => part.toString(16).padStart(2, "0")).join("")}`;
const escape = (text: string) => text.replace(/[\p{Surrogate}\ufffe\uffff]|\p{Cc}/gu, "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

/** What a drawing's been told so far, and the SVG it's made: both kinds draw on it the same way. */
class Canvas {
  readonly width: number;
  readonly height: number;
  private readonly parts: (string | Promise<string>)[] = [];
  private readonly defs: string[] = [];
  private text = 0;
  private readonly saved: State[] = [];
  state: State;
  /** A path being drawn, to be filled or lined at its end. */
  path: string[] | null = null;
  finished: string | null = null;
  private mask: { rect: string; data: Buffer; width: number; height: number } | null = null;

  /** `toPage`: where the drawing's own page starts, and its size, in its units. */
  constructor(private readonly page: { x: number; y: number; w: number; h: number }) {
    const scale = LONGEST / Math.max(page.w, page.h);
    this.width = Math.max(1, Math.round(page.w * scale));
    this.height = Math.max(1, Math.round(page.h * scale));
    this.state = { pen: BLACK_PEN, brush: { kind: "brush", color: "#ffffff" }, font: USUAL_FONT, textColor: "#000000", backColor: "#ffffff", align: 0, evenOdd: true, mode: 1, mix: 13, windowOrigin: [0, 0], windowSize: [1, 1], viewOrigin: [0, 0], viewSize: [1, 1], world: IDENTITY, at: [0, 0], clip: null, clipRect: null };
  }

  /** A point as the drawing says it, on the picture. */
  on([x, y]: Point): Point {
    const { world, windowOrigin, windowSize, viewOrigin, viewSize } = this.state;
    const wx = x * world[0] + y * world[2] + world[4];
    const wy = x * world[1] + y * world[3] + world[5];
    const [sx, sy] = this.pageScale(windowSize, viewSize);
    const px = (wx - windowOrigin[0]) * sx + viewOrigin[0];
    const py = (wy - windowOrigin[1]) * sy + viewOrigin[1];
    return [((px - this.page.x) * this.width) / this.page.w, ((py - this.page.y) * this.height) / this.page.h];
  }

  private pageScale(window: Point, view: Point): Point {
    // The ways of measuring: in dots; in tenths or hundredths of a millimetre, hundredths or thousandths of an inch, 1,440ths of one (up the page); or as the drawing sets it.
    const inch = { 2: 254, 3: 2540, 4: 100, 5: 1000, 6: 1440 }[this.state.mode];
    if (this.state.mode === 1) return [1, 1];
    if (inch) return [this.dotsPerInch / inch, -this.dotsPerInch / inch];
    return [view[0] / (window[0] || 1), view[1] / (window[1] || 1)];
  }
  dotsPerInch = 96;

  /** How much bigger a length is on the picture. */
  scale(): number {
    const [o, x, y] = [this.on([0, 0]), this.on([1, 0]), this.on([0, 1])];
    return Math.sqrt(Math.abs((x[0] - o[0]) * (y[1] - o[1]) - (x[1] - o[1]) * (y[0] - o[0])));
  }

  save() {
    if (this.saved.length < 1000) this.saved.push({ ...this.state });
  }
  restore(which: number) {
    const index = which < 0 ? this.saved.length + which : which - 1;
    const state = this.saved[index];
    if (!state) return;
    this.saved.length = index;
    this.state = state;
  }

  private add(part: string | Promise<string>, length = typeof part === "string" ? part.length : 0) {
    this.text += length;
    if (this.parts.length >= MOST_PARTS || this.text > MOST_TEXT) return;
    const clip = this.state.clip;
    this.parts.push(clip ? (typeof part === "string" ? `<g clip-path="url(#${clip})">${part}</g>` : part.then((one) => `<g clip-path="url(#${clip})">${one}</g>`)) : part);
  }

  private look(filled: boolean, lined: boolean): string {
    const { pen, brush, evenOdd, mix } = this.state;
    const style = pen.style & 0xf;
    const width = Math.max(LONGEST / 1000, pen.width * this.scale());
    const dash = { 1: [3, 2], 2: [1, 1], 3: [3, 1, 1, 1], 4: [3, 1, 1, 1, 1, 1] }[style];
    const line = !lined || style === 5 || mix === 11 ? "none" : pen.color;
    const [cap, join] = [["round", "square", "butt"][(pen.style >> 8) & 0xf] ?? "round", ["round", "bevel", "miter"][(pen.style >> 12) & 0xf] ?? "round"];
    return `fill="${filled && brush.color ? brush.color : "none"}"${evenOdd ? ' fill-rule="evenodd"' : ""} stroke="${line}"${line === "none" ? "" : ` stroke-width="${n(width)}" stroke-linecap="${dash ? "butt" : cap}" stroke-linejoin="${join}"${dash ? ` stroke-dasharray="${dash.map((part) => n(part * width * 1.5)).join(" ")}"` : ""}`}`;
  }

  /** An outline: drawn now, or kept for the path being made. */
  draw(outline: string, filled: boolean, lined = true) {
    if (!outline) return;
    if (this.path) this.path.push(outline);
    else this.add(`<path d="${outline}" ${this.look(filled, lined)}/>`);
  }

  finishPath(filled: boolean, lined: boolean) {
    if (this.finished) this.add(`<path d="${this.finished}" ${this.look(filled, lined)}/>`);
    this.finished = null;
  }

  pt(point: Point): string {
    const [x, y] = this.on(point);
    return `${n(x)} ${n(y)}`;
  }

  lines(points: Point[], closed: boolean): string {
    if (points.length < 2) return "";
    return `M${points.map((point) => this.pt(point)).join("L")}${closed ? "Z" : ""}`;
  }

  /** Curves from the first point, three points each. */
  curves(points: Point[]): string {
    if (points.length < 4) return "";
    const whole = points.slice(1, 1 + Math.floor((points.length - 1) / 3) * 3);
    return `M${this.pt(points[0]!)}C${whole.map((point) => this.pt(point)).join(" ")}`;
  }

  /** From where the pen is: a path being made goes on from there. */
  onwards(points: Point[], curved: boolean) {
    const start = this.path?.length ? "" : `M${this.pt(this.state.at)}`;
    const list = points.map((point) => this.pt(point));
    if (list.length) this.draw(`${start}${curved ? `C${list.join(" ")}` : `L${list.join("L")}`}`, false);
    this.state.at = points.at(-1) ?? this.state.at;
  }

  moveTo(point: Point) {
    this.state.at = point;
    this.path?.push(`M${this.pt(point)}`);
  }

  rect({ l, t, r, b }: Rect): string {
    return this.lines([[l, t], [r, t], [r, b], [l, b]], true);
  }

  /** An ellipse in a box, or the part of it between two directions: open, closed by a straight line, or by its middle. */
  ellipse({ l, t, r, b }: Rect, between?: { from: Point; to: Point; kind: "arc" | "chord" | "pie" }): string {
    const [cx, cy, rx, ry] = [(l + r) / 2, (t + b) / 2, Math.abs(r - l) / 2, Math.abs(b - t) / 2];
    const towards = ([x, y]: Point) => Math.atan2(((y - cy) * rx) / (ry || 1), x - cx);
    const start = between ? towards(between.from) : 0;
    // Against the clock, as Windows draws them.
    let sweep = between ? towards(between.to) - start : -2 * Math.PI;
    if (between && sweep >= 0) sweep -= 2 * Math.PI;
    const steps = 8;
    const k = (4 / 3) * Math.tan(sweep / steps / 4);
    const at = (turn: number): Point => [cx + rx * Math.cos(turn), cy + ry * Math.sin(turn)];
    let path = `M${this.pt(at(start))}`;
    for (let step = 0; step < steps; step++) {
      const [a, z] = [start + (sweep * step) / steps, start + (sweep * (step + 1)) / steps];
      const [from, to] = [at(a), at(z)];
      path += `C${this.pt([from[0] - k * rx * Math.sin(a), from[1] + k * ry * Math.cos(a)])} ${this.pt([to[0] + k * rx * Math.sin(z), to[1] - k * ry * Math.cos(z)])} ${this.pt(to)}`;
    }
    if (!between || between.kind === "chord") return `${path}Z`;
    return between.kind === "pie" ? `${path}L${this.pt([cx, cy])}Z` : path;
  }

  roundRect({ l, t, r, b }: Rect, w: number, h: number): string {
    const [x, y] = [Math.min(Math.abs(w), Math.abs(r - l)) / 2, Math.min(Math.abs(h), Math.abs(b - t)) / 2];
    return `M${this.pt([l + x, t])}L${this.pt([r - x, t])}Q${this.pt([r, t])} ${this.pt([r, t + y])}L${this.pt([r, b - y])}Q${this.pt([r, b])} ${this.pt([r - x, b])}L${this.pt([l + x, b])}Q${this.pt([l, b])} ${this.pt([l, b - y])}L${this.pt([l, t + y])}Q${this.pt([l, t])} ${this.pt([l + x, t])}Z`;
  }

  fill(rect: Rect, by: string) {
    this.add(`<path d="${this.rect(rect)}" fill="${by}"/>`);
  }

  clipTo(rect: Rect | null, path?: string | null) {
    if (!rect && !path) {
      this.state.clip = null;
      this.state.clipRect = null;
      return;
    }
    let outline = path;
    if (rect) {
      const [a, b] = [this.on([rect.l, rect.t]), this.on([rect.r, rect.b])];
      this.clipOn({ l: Math.min(a[0], b[0]), t: Math.min(a[1], b[1]), r: Math.max(a[0], b[0]), b: Math.max(a[1], b[1]) }, true);
      return;
    }
    outline ??= "";
    if (this.defs.length > 5000) return;
    this.defs.push(`<clipPath id="c${this.defs.length}"><path d="${outline}"/></clipPath>`);
    this.state.clip = `c${this.defs.length - 1}`;
    this.state.clipRect = null;
  }

  /** A box of the picture to draw in: with the one before, or in its place. */
  clipOn(box: Rect, within: boolean) {
    const before = within ? this.state.clipRect : null;
    const next = before ? { l: Math.max(before.l, box.l), t: Math.max(before.t, box.t), r: Math.min(before.r, box.r), b: Math.min(before.b, box.b) } : box;
    if (this.defs.length > 5000) return;
    this.defs.push(`<clipPath id="c${this.defs.length}"><rect x="${n(next.l)}" y="${n(next.t)}" width="${n(Math.max(0, next.r - next.l))}" height="${n(Math.max(0, next.b - next.t))}"/></clipPath>`);
    this.state.clip = `c${this.defs.length - 1}`;
    this.state.clipRect = next;
  }

  words(text: string, at: Point, widths: number[] | null, options: number, box: Rect | null) {
    const { font, align, textColor, backColor } = this.state;
    if (options & 2 && box) this.fill(box, backColor);
    const start = align & 1 ? this.state.at : at;
    const [o, x] = [this.on([0, 0]), this.on([1, 0])];
    const [across, up] = [Math.hypot(x[0] - o[0], x[1] - o[1]), Math.hypot(this.on([0, 1])[0] - o[0], this.on([0, 1])[1] - o[1])];
    // Over 0 a line's height, under 0 a letter's.
    const size = Math.max(1, Math.abs(font.height || 12) * up * (font.height > 0 ? 0.87 : 1));
    const total = widths?.reduce((sum, width) => sum + width, 0) ?? 0;
    const flipped = x[0] < o[0] ? Math.PI : 0;
    const turn = (Math.atan2(x[1] - o[1], x[0] - o[0]) + flipped) * (180 / Math.PI) - font.turn / 10;
    const [px, py] = this.on(start);
    const down = (align & 24) === 24 ? 0 : align & 8 ? -0.21 * size : 0.9 * size;
    const anchor = (align & 6) === 6 ? "middle" : align & 2 ? "end" : "start";
    if (align & 1 && widths) this.state.at = [start[0] + total, start[1]];
    if (!text.trim()) return;
    const look = `font-family="${escape(family(font.name))}" font-size="${n(size)}"${font.bold ? ' font-weight="bold"' : ""}${font.italic ? ' font-style="italic"' : ""}${font.underline ? ' text-decoration="underline"' : ""} fill="${textColor}"`;
    let inside: string;
    if (widths && widths.length >= text.length && text.length > 1) {
      // Each letter where the drawing puts it, whatever the font drawn with.
      let along = anchor === "middle" ? (-total * across) / 2 : anchor === "end" ? -total * across : 0;
      inside = [...text.slice(0, 2000)]
        .map((char, index) => {
          const one = char.trim() ? `<text x="${n(along)}" y="${n(down)}">${escape(char)}</text>` : "";
          along += (widths[index] ?? 0) * across;
          return one;
        })
        .join("");
    } else inside = `<text y="${n(down)}" text-anchor="${anchor}" xml:space="preserve">${escape(text.slice(0, 2000))}</text>`;
    this.add(`<g transform="translate(${n(px)} ${n(py)})${turn ? ` rotate(${n(turn)})` : ""}" ${look}>${inside}</g>`);
  }

  /** A picture in it, over a box; `how` says how it mixes with what's there. */
  picture(bitmap: Buffer | null, box: Rect, from: Rect | null, how: number) {
    const outline = this.rect(box);
    if (how === 0x42) return this.fill(box, "#000000");
    if (how === 0xff0062) return this.fill(box, "#ffffff");
    if (!bitmap) {
      if (how === 0xf00021 && this.state.brush.color) this.fill(box, this.state.brush.color);
      return;
    }
    const pixels = bitmapPixels(bitmap);
    if (!pixels) return;
    const { data, width, height } = pixels;
    // A picture with holes is drawn in two: where it goes (black), then itself with black around it.
    if (how === 0x8800c6) {
      this.mask = { rect: outline, data, width, height };
      return;
    }
    if ((how === 0xee0086 || how === 0x660046) && this.mask?.rect === outline && this.mask.width === width && this.mask.height === height) for (let at = 0; at < data.length; at += 4) if (this.mask.data[at]! > 127) data[at + 3] = 0;
    this.mask = null;
    const [a, b] = [this.on([box.l, box.t]), this.on([box.r, box.b])];
    const place = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
    if (place.w < 0.01 || place.h < 0.01) return;
    const image = sharp(data, { raw: { width, height, channels: 4 } });
    const part = from && { left: Math.max(0, Math.round(from.l)), top: Math.max(0, Math.round(from.t)), width: Math.round(from.r - from.l), height: Math.round(from.b - from.t) };
    if (part && part.width > 0 && part.height > 0 && part.left + part.width <= width && part.top + part.height <= height && (part.width < width || part.height < height)) image.extract(part);
    this.add(
      image
        .png()
        .toBuffer()
        .then((png) => `<image x="${n(place.x)}" y="${n(place.y)}" width="${n(place.w)}" height="${n(place.h)}" preserveAspectRatio="none" href="data:image/png;base64,${png.toString("base64")}"/>`)
        .catch(() => ""),
      (data.length * 4) / 3,
    );
  }

  async svg(): Promise<string | null> {
    if (!this.parts.length) return null;
    const parts: string[] = [];
    for (const part of this.parts) parts.push(await part);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><defs>${this.defs.join("")}</defs>${parts.join("")}</svg>`;
  }
}

/** A font's name with one the server has that looks like it. */
function family(name: string): string {
  const like = /times|roman|serif|georgia|garamond|palatino|book|symbol|cambria/i.test(name) && !/sans/i.test(name) ? "Liberation Serif, Tinos, serif" : /courier|mono|console/i.test(name) ? "Liberation Mono, Cousine, monospace" : "Liberation Sans, Arimo, sans-serif";
  return `${name.replace(/[,;'"\\]/g, " ").trim() || "Arial"}, ${like}`;
}

/** MathType's own fonts, for the signs its equations are pieced together from. */
const MATH_EXTRA: Record<string, string> = { $: "ˆ", K: "…", L: "⋯", M: "⋮", O: "⋱", h: "ℏ", l: "ℓ", o: "∘", m: "∓", "%": "˜", r: "→" };
const FENCES: Record<string, string> = { a: "(", c: "(", b: "(", f: ")", h: ")", g: ")", L: "⎡", M: "⎢", N: "⎣", O: "⎤", P: "⎥", Q: "⎦", X: "∑", Z: "∫", z: "∫" };
const CODEPAGES: Record<number, string> = { 77: "macintosh", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254", 163: "windows-1258", 177: "windows-1255", 178: "windows-1256", 186: "windows-1257", 204: "windows-1251", 222: "windows-874", 238: "windows-1250" };

/** Words as the font's own letters say them. */
function wordsOf(bytes: Buffer, wide: boolean, font: State["font"]): string {
  const signsShown = signsOf(font.name, wide ? bytes.toString("utf16le") : bytes.toString("latin1"));
  if (signsShown !== null) return signsShown;
  const signs = /^mt extra/i.test(font.name) ? MATH_EXTRA : /^fences/i.test(font.name) ? FENCES : null;
  if (signs) return [...(wide ? bytes.toString("utf16le") : bytes.toString("latin1"))].map((char) => signs[char] ?? char).join("");
  if (wide) return bytes.toString("utf16le");
  try {
    return new TextDecoder(CODEPAGES[font.charset] ?? "windows-1252").decode(bytes);
  } catch {
    return bytes.toString("latin1");
  }
}

function fontFrom(data: Buffer, wide: boolean): Tool {
  const at = wide ? 4 : 2;
  const read = (index: number) => (wide ? data.readInt32LE(index * 4) : data.readInt16LE(index * 2));
  if (data.length < at * 5 + 8) return { kind: "other" };
  const flags = at * 5;
  const name = (wide ? data.toString("utf16le", flags + 8, Math.min(data.length, flags + 72)) : data.toString("latin1", flags + 8, Math.min(data.length, flags + 40))).split("\0")[0]!;
  const charset = data[flags + 3]!;
  return { kind: "font", height: read(0), turn: read(2), bold: read(4) >= 600, italic: data[flags]! !== 0, underline: data[flags + 1]! !== 0, charset, name };
}

/** A brush: one colour, none, or (hatched, or tiled with a picture) the grey it looks like. */
const brushFrom = (style: number, value: number): Tool => ({ kind: "brush", color: style === 1 ? null : style === 0 || style === 2 ? color(value) : "#c0c0c0" });

/** A bitmap in a drawing, given the file header it's kept without. */
function dib(data: Buffer): Buffer | null {
  if (data.length < 40) return null;
  const head = data.readUInt32LE(0);
  if (head < 40 || head > 200) return null;
  const depth = data.readUInt16LE(14);
  const colors = data.readUInt32LE(32) || (depth <= 8 ? 2 ** depth : 0);
  const start = 14 + head + (head === 40 && data.readUInt32LE(16) === 3 ? 12 : 0) + Math.min(256, colors) * 4;
  const header = Buffer.alloc(14);
  header.write("BM", 0, "latin1");
  header.writeUInt32LE(start, 10);
  return Buffer.concat([header, data]);
}

function use(canvas: Canvas, tool: Tool | undefined) {
  if (tool?.kind === "pen") canvas.state.pen = tool;
  else if (tool?.kind === "brush") canvas.state.brush = tool;
  else if (tool?.kind === "font") canvas.state.font = tool;
}

// WMF ------------------------------------------------------------------------

/** A drawing without the header that says its page (as an object's picture is kept): given one, from the window its first records set. */
function withPage(file: Buffer): Buffer {
  const header = Buffer.alloc(22);
  let [x, y] = [0, 0];
  for (let at = 18; at + 10 <= file.length; at += Math.max(6, file.readUInt32LE(at) * 2)) {
    const type = file.readUInt16LE(at + 4);
    if (type === 0x20b) [y, x] = [file.readInt16LE(at + 6), file.readInt16LE(at + 8)];
    if (type !== 0x20c) continue;
    const [height, width] = [file.readInt16LE(at + 6), file.readInt16LE(at + 8)];
    [x, y, x + width, y + height].forEach((side, index) => header.writeInt16LE(Math.max(-32768, Math.min(32767, side)), 6 + index * 2));
    break;
  }
  return Buffer.concat([header, file]);
}

function readWmf(file: Buffer): Canvas | null {
  const box = [6, 8, 10, 12].map((at) => file.readInt16LE(at)) as [number, number, number, number];
  const page = { x: Math.min(box[0], box[2]), y: Math.min(box[1], box[3]), w: Math.abs(box[2] - box[0]), h: Math.abs(box[3] - box[1]) };
  if (!page.w || !page.h) return null;
  const canvas = new Canvas(page);
  // Until it says otherwise, its window is its page; the view always is.
  Object.assign(canvas.state, { mode: 8, windowOrigin: [page.x, page.y], windowSize: [page.w, page.h], viewOrigin: [page.x, page.y], viewSize: [page.w, page.h] } satisfies Partial<State>);
  const tools: (Tool | undefined)[] = [];
  const keep = (tool: Tool) => {
    const free = tools.findIndex((one) => one === undefined);
    if (free >= 0) tools[free] = tool;
    else if (tools.length < 65536) tools.push(tool);
  };
  let at = 22 + file.readUInt16LE(22 + 2) * 2;
  while (at + 6 <= file.length) {
    const length = file.readUInt32LE(at) * 2;
    if (length < 6) break;
    const type = file.readUInt16LE(at + 4);
    const data = file.subarray(at + 6, at + length);
    at += length;
    if (type === 0) break;
    try {
      wmfRecord(canvas, type, data, tools, keep);
    } catch (error) {
      // One cut short is passed over.
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return canvas;
}

function wmfRecord(canvas: Canvas, type: number, data: Buffer, tools: (Tool | undefined)[], keep: (tool: Tool) => void) {
  const { state } = canvas;
  const s = (index: number) => data.readInt16LE(index * 2);
  const u = (index: number) => data.readUInt16LE(index * 2);
  /** A box is written bottom, right, top, left. */
  const box = (index: number): Rect => ({ b: s(index), r: s(index + 1), t: s(index + 2), l: s(index + 3) });
  const points = (index: number, count: number): Point[] => Array.from({ length: Math.min(count, Math.floor((data.length / 2 - index) / 2)) }, (_, one) => [s(index + one * 2), s(index + one * 2 + 1)]);
  switch (type) {
    case 0x1e:
      return canvas.save();
    case 0x127:
      return canvas.restore(s(0));
    case 0x102:
    case 0x103:
      // Some say they measure in dots, then give a window all the same: the window's followed.
      return;
    case 0x104:
      state.mix = u(0);
      return;
    case 0x106:
      state.evenOdd = u(0) !== 2;
      return;
    case 0x12e:
      state.align = u(0);
      return;
    case 0x201:
      state.backColor = color(data.readUInt32LE(0));
      return;
    case 0x209:
      state.textColor = color(data.readUInt32LE(0));
      return;
    case 0x20b:
      state.windowOrigin = [s(1), s(0)];
      return;
    case 0x20c:
      if (s(0) && s(1)) state.windowSize = [s(1), s(0)];
      return;
    case 0x20f:
      state.windowOrigin = [state.windowOrigin[0] + s(1), state.windowOrigin[1] + s(0)];
      return;
    case 0x410:
    case 0x412: {
      // Its window (or what the window's shown in) made so many times bigger: down first, each divided, then multiplied.
      if (!s(0) || !s(1) || !s(2) || !s(3)) return;
      const bigger = ([x, y]: Point): Point => [(x * s(3)) / s(2), (y * s(1)) / s(0)];
      if (type === 0x410) state.windowSize = bigger(state.windowSize);
      else state.viewSize = bigger(state.viewSize);
      return;
    }
    case 0x213:
      return canvas.onwards([[s(1), s(0)]], false);
    case 0x214:
      return canvas.moveTo([s(1), s(0)]);
    case 0x416:
      return canvas.clipTo(box(0));
    case 0x12c:
      // A region: only "none", which takes the clip away.
      if (tools[u(0)]?.kind !== "other") canvas.clipTo(null);
      return;
    case 0x418:
      return canvas.draw(canvas.ellipse(box(0)), true);
    case 0x41b:
      return canvas.draw(canvas.rect(box(0)), true);
    case 0x61c:
      return canvas.draw(canvas.roundRect(box(2), s(1), s(0)), true);
    case 0x41f:
      return canvas.fill({ l: s(3), t: s(2), r: s(3) + 1, b: s(2) + 1 }, color(data.readUInt32LE(0)));
    case 0x817:
    case 0x81a:
    case 0x830: {
      const kind = type === 0x817 ? "arc" : type === 0x81a ? "pie" : "chord";
      return canvas.draw(canvas.ellipse(box(4), { to: [s(1), s(0)], from: [s(3), s(2)], kind }), kind !== "arc");
    }
    case 0x324:
      return canvas.draw(canvas.lines(points(1, u(0)), true), true);
    case 0x325:
      return canvas.draw(canvas.lines(points(1, u(0)), false), false);
    case 0x538: {
      const counts = Array.from({ length: u(0) }, (_, index) => u(1 + index));
      let from = 1 + counts.length;
      const outlines = counts.map((count) => {
        const outline = canvas.lines(points(from, count), true);
        from += count * 2;
        return outline;
      });
      return canvas.draw(outlines.join(""), true);
    }
    case 0x521: {
      const count = u(0);
      const after = 1 + Math.ceil(count / 2);
      return canvas.words(wordsOf(data.subarray(2, 2 + count), false, state.font), [s(after + 1), s(after)], null, 0, null);
    }
    case 0xa32: {
      const count = u(2);
      const options = u(3);
      const boxed = (options & 6) !== 0;
      const from = boxed ? 16 : 8;
      const after = (from + count + 1) >> 1;
      const text = wordsOf(data.subarray(from, from + count), false, state.font);
      const widths = data.length >= after * 2 + count * 2 && count > 0 ? Array.from({ length: count }, (_, index) => s(after + index)) : null;
      return canvas.words(text, [s(1), s(0)], widths, options, boxed ? { l: s(4), t: s(5), r: s(6), b: s(7) } : null);
    }
    case 0x61d:
      return canvas.picture(null, { l: s(5), t: s(4), r: s(5) + s(3), b: s(4) + s(2) }, null, data.readUInt32LE(0));
    case 0x940:
      return canvas.picture(dib(data.subarray(16)), { l: s(7), t: s(6), r: s(7) + s(5), b: s(6) + s(4) }, null, data.readUInt32LE(0));
    case 0xb41:
      return canvas.picture(dib(data.subarray(20)), { l: s(9), t: s(8), r: s(9) + s(7), b: s(8) + s(6) }, { l: s(5), t: s(4), r: s(5) + s(3), b: s(4) + s(2) }, data.readUInt32LE(0));
    case 0xf43:
      return canvas.picture(dib(data.subarray(22)), { l: s(10), t: s(9), r: s(10) + s(8), b: s(9) + s(7) }, null, data.readUInt32LE(0));
    case 0x12d:
      return use(canvas, tools[u(0)]);
    case 0x1f0:
      tools[u(0)] = undefined;
      return;
    case 0x2fa:
      return keep({ kind: "pen", style: u(0), width: Math.abs(s(1)), color: color(data.readUInt32LE(6)) });
    case 0x2fb:
      return keep(fontFrom(data, false));
    case 0x2fc:
      return keep(brushFrom(u(0), data.readUInt32LE(2)));
    case 0x142:
    case 0x1f9:
      return keep(brushFrom(3, 0));
    case 0xf7:
    case 0x6ff:
      return keep({ kind: "other" });
  }
}

// EMF ------------------------------------------------------------------------

function readEmf(file: Buffer): Canvas | null {
  const i = (at: number) => file.readInt32LE(at);
  const [across, down, wide, tall] = [i(72), i(76), i(80), i(84)];
  if (across <= 0 || down <= 0 || wide <= 0 || tall <= 0) return null;
  // The page is given in hundredths of a millimetre, the drawing in the dots of the screen it was made on.
  const page = { x: (i(24) * across) / wide / 100, y: (i(28) * down) / tall / 100, w: ((i(32) - i(24)) * across) / wide / 100, h: ((i(36) - i(28)) * down) / tall / 100 };
  if (!(page.w > 0 && page.h > 0)) return null;
  const canvas = new Canvas(page);
  canvas.dotsPerInch = (across / wide) * 25.4;
  const tools = new Map<number, Tool>();
  let at = 0;
  while (at + 8 <= file.length) {
    const length = file.readUInt32LE(at + 4);
    if (length < 8) break;
    const type = file.readUInt32LE(at);
    const record = file.subarray(at, at + length);
    at += length;
    if (type === 14) break;
    try {
      emfRecord(canvas, type, record, tools, page);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return canvas;
}

/** The tools Windows always has. */
function stock(index: number): Tool | undefined {
  const brushes = ["#ffffff", "#c0c0c0", "#808080", "#404040", "#000000", null];
  if (index < 6) return { kind: "brush", color: brushes[index]! };
  if (index === 6) return { ...BLACK_PEN, color: "#ffffff" };
  if (index === 7) return BLACK_PEN;
  if (index === 8) return NO_PEN;
  return index >= 10 && index <= 17 ? USUAL_FONT : undefined;
}

function emfRecord(canvas: Canvas, type: number, data: Buffer, tools: Map<number, Tool>, page: { x: number; y: number; w: number; h: number }) {
  const { state } = canvas;
  const i = (index: number) => data.readInt32LE(8 + index * 4);
  const u = (index: number) => data.readUInt32LE(8 + index * 4);
  const f = (index: number) => data.readFloatLE(8 + index * 4);
  const box = (index: number): Rect => ({ l: i(index), t: i(index + 1), r: i(index + 2), b: i(index + 3) });
  /** Points from a byte on, in short numbers or long ones. */
  const points = (from: number, count: number, short: boolean): Point[] => {
    const size = short ? 4 : 8;
    return Array.from({ length: Math.max(0, Math.min(count, Math.floor((data.length - from) / size))) }, (_, one) => (short ? [data.readInt16LE(from + one * 4), data.readInt16LE(from + one * 4 + 2)] : [data.readInt32LE(from + one * 8), data.readInt32LE(from + one * 8 + 4)]));
  };
  /** The same drawing with short numbers comes 83 (or 82) further on. */
  const short = type >= 85 && type <= 91;
  const list = () => points(28, u(4), short);
  switch (type) {
    case 2:
    case 85:
      return canvas.draw(canvas.curves(list()), false);
    case 3:
    case 86:
      return canvas.draw(canvas.lines(list(), true), true);
    case 4:
    case 87:
      return canvas.draw(canvas.lines(list(), false), false);
    case 5:
    case 88: {
      const all = list();
      return canvas.onwards(all.slice(0, Math.floor(all.length / 3) * 3), true);
    }
    case 6:
    case 89:
      return canvas.onwards(list(), false);
    case 7:
    case 8:
    case 90:
    case 91: {
      const closed = type === 8 || type === 91;
      const groups = Math.min(u(4), Math.floor(data.length / 4));
      let from = 32 + groups * 4;
      const outlines: string[] = [];
      for (let index = 0; index < groups; index++) {
        const count = u(6 + index);
        outlines.push(canvas.lines(points(from, count, short), closed));
        from += count * (short ? 4 : 8);
      }
      return canvas.draw(outlines.join(""), closed);
    }
    case 9:
      state.windowSize = [i(0), i(1)];
      return;
    case 10:
      state.windowOrigin = [i(0), i(1)];
      return;
    case 11:
      state.viewSize = [i(0), i(1)];
      return;
    case 12:
      state.viewOrigin = [i(0), i(1)];
      return;
    case 15:
      return canvas.fill({ l: i(0), t: i(1), r: i(0) + 1, b: i(1) + 1 }, color(u(2)));
    case 17:
      state.mode = u(0);
      return;
    case 19:
      state.evenOdd = u(0) !== 2;
      return;
    case 20:
      state.mix = u(0);
      return;
    case 22:
      state.align = u(0);
      return;
    case 24:
      state.textColor = color(u(0));
      return;
    case 25:
      state.backColor = color(u(0));
      return;
    case 27:
      return canvas.moveTo([i(0), i(1)]);
    case 30:
      return canvas.clipTo(box(0));
    case 33:
      return canvas.save();
    case 34:
      return canvas.restore(i(0));
    case 35:
      state.world = [f(0), f(1), f(2), f(3), f(4), f(5)];
      return;
    case 36: {
      const by: Matrix = [f(0), f(1), f(2), f(3), f(4), f(5)];
      state.world = u(6) === 1 ? IDENTITY : u(6) === 2 ? times(by, state.world) : u(6) === 3 ? times(state.world, by) : by;
      return;
    }
    case 37:
      return use(canvas, u(0) & 0x80000000 ? stock(u(0) & 0xff) : tools.get(u(0)));
    case 38:
      tools.set(u(0), { kind: "pen", style: u(1), width: Math.abs(i(2)), color: color(u(4)) });
      return;
    case 95: {
      // Its own bitmaps aside: style, width, kind of brush, colour.
      const fixed = (u(5) & 0xf0000) === 0;
      tools.set(u(0), { kind: "pen", style: u(7) === 1 ? 5 : u(5), width: fixed ? 0 : u(6), color: color(u(8)) });
      return;
    }
    case 39:
      tools.set(u(0), brushFrom(u(1), u(2)));
      return;
    case 93:
    case 94:
      tools.set(u(0), brushFrom(3, 0));
      return;
    case 40:
      tools.delete(u(0));
      return;
    case 82:
      tools.set(u(0), fontFrom(data.subarray(12), true));
      return;
    case 42:
      return canvas.draw(canvas.ellipse(box(0)), true);
    case 43:
      return canvas.draw(canvas.rect(box(0)), true);
    case 44:
      return canvas.draw(canvas.roundRect(box(0), i(4), i(5)), true);
    case 45:
    case 46:
    case 47: {
      const kind = type === 45 ? "arc" : type === 46 ? "chord" : "pie";
      return canvas.draw(canvas.ellipse(box(0), { from: [i(4), i(5)], to: [i(6), i(7)], kind }), kind !== "arc");
    }
    case 54:
      return canvas.onwards([[i(0), i(1)]], false);
    case 59:
      canvas.path = [];
      return;
    case 60:
      canvas.finished = canvas.path?.join("") ?? null;
      canvas.path = null;
      return;
    case 61:
      canvas.path?.push("Z");
      return;
    case 62:
      return canvas.finishPath(true, false);
    case 63:
      return canvas.finishPath(true, true);
    case 64:
      return canvas.finishPath(false, true);
    case 67:
      if (canvas.finished) canvas.clipTo(null, canvas.finished);
      canvas.finished = null;
      return;
    case 75: {
      // A region, in the screen's dots: its bounds are kept to; with none, all's drawn again.
      if (u(0) < 32) return canvas.clipTo(null);
      const bounds = { l: i(6), t: i(7), r: i(8), b: i(9) };
      const on = (x: number, y: number): Point => [((x - page.x) * canvas.width) / page.w, ((y - page.y) * canvas.height) / page.h];
      const [a, b] = [on(bounds.l, bounds.t), on(bounds.r, bounds.b)];
      return canvas.clipOn({ l: a[0], t: a[1], r: b[0], b: b[1] }, u(1) === 1);
    }
    case 76:
    case 77: {
      const place = { l: i(4), t: i(5), r: i(4) + i(6), b: i(5) + i(7) };
      return canvas.picture(bitmapIn(data, u(19), u(20), u(21), u(22)), place, null, u(8));
    }
    case 81: {
      const place = { l: i(4), t: i(5), r: i(4) + i(16), b: i(5) + i(17) };
      const from = { l: i(6), t: i(7), r: i(6) + i(8), b: i(7) + i(9) };
      return canvas.picture(bitmapIn(data, u(10), u(11), u(12), u(13)), place, from, u(15));
    }
    case 83:
    case 84: {
      const [count, from, options, widthsFrom] = [Math.min(u(9), 10_000), u(10), u(11), u(16)];
      const wide = type === 84;
      const text = options & 0x10 ? "" : wordsOf(data.subarray(from, from + count * (wide ? 2 : 1)), wide, state.font);
      const widths = widthsFrom && widthsFrom + count * 4 <= data.length ? Array.from({ length: count }, (_, index) => data.readUInt32LE(widthsFrom + index * 4)) : null;
      return canvas.words(text, [i(7), i(8)], widths, options, options & 6 ? box(12) : null);
    }
  }
}

/** A bitmap in an EMF's record: its head and its pixels, each somewhere in it. */
function bitmapIn(data: Buffer, head: number, headLength: number, pixels: number, length: number): Buffer | null {
  if (headLength < 40 || headLength > 2000 || head + headLength > data.length || !length) return null;
  const header = Buffer.alloc(14);
  header.write("BM", 0, "latin1");
  header.writeUInt32LE(14 + headLength, 10);
  return Buffer.concat([header, data.subarray(head, head + headLength), data.subarray(pixels, pixels + length)]);
}

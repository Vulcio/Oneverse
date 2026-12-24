import { listOf, OPT, SHAPE_FLAGS, type PptOptions, type PptShape } from "./ppt-drawing.js";
import { angle, geometryXml, isLine } from "./ppt-geometry.js";
import type { PptParagraph, PptParagraphLook, PptRunLook } from "./ppt-text.js";

/** EMU (a .pptx's unit) in one of the file's (576 to an inch). */
export const EMU = 1587.5;
const emu = (value: number) => Math.round(value * EMU);

/** A .pptx's words and attributes; what XML can't hold (control characters, half a pair) is dropped. */
export const escapeXml = (text: string) =>
  text
    .replace(/[\p{Surrogate}\ufffe\uffff]|(?![\t\n\r])\p{Cc}/gu, "")
    .replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

/** The eight colours of a slide's scheme, as RRGGBB: background, words, shadows, titles, fills, accent, links, links followed. */
export type PptScheme = string[];

const hex = (value: number) => [value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff].map((part) => part.toString(16).padStart(2, "0")).join("");

/** A colour of a text: one of the scheme's, or its own. */
export function textColor(value: number, scheme: PptScheme): string {
  const index = value >>> 24;
  return (index < 8 ? scheme[index] : undefined) ?? hex(value);
}

/**
 * A shape's look worked out: what it says itself, else its master's shape
 * says, else the document's usual one.
 */
export class PptLook {
  constructor(
    private readonly options: PptOptions[],
    private readonly scheme: PptScheme,
  ) {}

  get(id: number): number | undefined {
    for (const options of this.options) {
      const option = options.get(id);
      if (option) return option.value | 0;
    }
    return undefined;
  }

  data(id: number): Buffer | undefined {
    return this.options.find((options) => options.has(id))?.get(id)?.data;
  }

  text(id: number): string {
    return this.data(id)?.toString("utf16le").replace(/\0+$/, "") ?? "";
  }

  /** A yes-or-no one: said only where its bit 16 places up is set. */
  is(id: number, bit: number, usual: boolean): boolean {
    for (const options of this.options) {
      const value = options.get(id)?.value;
      if (value !== undefined && (value >>> 16) & bit) return (value & bit) !== 0;
    }
    return usual;
  }

  /** Its own colour, one of the scheme's, or one made from its others (darker, lighter). */
  color(value: number, depth = 0): string {
    const flags = value >>> 24;
    if (flags & 0x08) return this.scheme[value & 0xff] ?? "000000";
    if (!(flags & 0x10)) return hex(value);
    const from = { 0xf0: OPT.fillColor, 0xf1: OPT.lineColor, 0xf2: OPT.lineColor, 0xf5: OPT.fillBackColor, 0xf7: OPT.fillColor }[value & 0xff];
    const base = from !== undefined && depth < 3 ? this.color(this.get(from) ?? 0xffffff, depth + 1) : "808080";
    const amount = ((value >> 16) & 0xff) / 255;
    const each = (change: (part: number) => number) => [0, 2, 4].map((at) => Math.max(0, Math.min(255, Math.round(change(parseInt(base.slice(at, at + 2), 16))))).toString(16).padStart(2, "0")).join("");
    switch ((value >> 8) & 0x0f) {
      case 1:
        return each((part) => part * amount);
      case 2:
        return each((part) => 255 - (255 - part) * amount);
      case 3:
        return each((part) => part + amount * 255);
      case 4:
        return each((part) => part - amount * 255);
      case 5:
        return each((part) => amount * 255 - part);
      default:
        return base;
    }
  }
}

/** A colour, see-through by its opacity (65,536 for solid). */
const colorXml = (color: string, opacity: number | undefined) => (opacity === undefined || opacity >= 65536 || opacity < 0 ? `<a:srgbClr val="${color}"/>` : `<a:srgbClr val="${color}"><a:alpha val="${Math.round((opacity / 65536) * 100000)}"/></a:srgbClr>`);
const solidXml = (color: string, opacity?: number) => `<a:solidFill>${colorXml(color, opacity)}</a:solidFill>`;

/** A shape's fill (or a background's). `picture` gives the relationship of one of the document's pictures. */
export function fillXml(look: PptLook, picture: (number: number) => string | null, usual = true): string {
  if (!look.is(OPT.fillFlags, 0x10, usual)) return "<a:noFill/>";
  const fore = look.color(look.get(OPT.fillColor) ?? 0xffffff);
  const back = look.color(look.get(OPT.fillBackColor) ?? 0xffffff);
  const opacity = look.get(OPT.fillOpacity);
  const type = look.get(OPT.fillType) ?? 0;
  if (type >= 1 && type <= 3) {
    const rel = type === 1 ? null : picture(look.get(OPT.fillPicture) ?? 0);
    // A pattern of two colours: what it looks like from afar, halfway between them.
    if (type === 1) return solidXml(between(fore, back), opacity);
    if (!rel) return solidXml(fore, opacity);
    return `<a:blipFill><a:blip r:embed="${rel}"/>${type === 2 ? '<a:tile tx="0" ty="0" sx="100000" sy="100000" flip="none" algn="tl"/>' : "<a:stretch><a:fillRect/></a:stretch>"}</a:blipFill>`;
  }
  if (type >= 4 && type <= 8) {
    const focus = Math.max(-100, Math.min(100, look.get(OPT.fillFocus) ?? 0));
    const see = (color: string, own: number | undefined) => colorXml(color, own);
    const listed = listOf(look.data(OPT.fillStops)).flatMap((item) => (item.length >= 8 ? [{ at: Math.max(0, Math.min(1, item.readInt32LE(4) / 65536)), color: colorXml(look.color(item.readInt32LE(0)), opacity) }] : []));
    // From its first colour to its other, then turned about or folded on itself by where its middle is.
    const written = listed.length > 1 ? listed : [{ at: 0, color: see(fore, opacity) }, { at: 1, color: see(back, look.get(OPT.fillBackOpacity)) }];
    const reversed = written.map(({ at, color }) => ({ at: 1 - at, color })).reverse();
    // An angle under 0 also swaps its two ends, as PowerPoint draws it.
    const [stops, turned] = (look.get(OPT.fillAngle) ?? 0) < 0 ? [reversed, written] : [written, reversed];
    const [first, second, middle] = focus > 0 ? [stops, turned, focus / 100] : focus < 0 ? [turned, stops, -focus / 100] : [turned, [], 1];
    const placed = [...first.map(({ at, color }) => ({ at: at * middle, color })), ...(middle < 1 ? second.map(({ at, color }) => ({ at: middle + at * (1 - middle), color })) : [])];
    const list = placed.map(({ at, color }) => `<a:gs pos="${Math.round(at * 100000)}">${color}</a:gs>`).join("");
    if (type === 5 || type === 6) return `<a:gradFill rotWithShape="1"><a:gsLst>${list}</a:gsLst><a:path path="rect"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>`;
    return `<a:gradFill rotWithShape="1"><a:gsLst>${list}</a:gsLst><a:lin ang="${angle(90 * 65536 - (look.get(OPT.fillAngle) ?? 0))}" scaled="0"/></a:gradFill>`;
  }
  return solidXml(fore, opacity);
}

const between = (a: string, b: string) => [0, 2, 4].map((at) => Math.round((parseInt(a.slice(at, at + 2), 16) + parseInt(b.slice(at, at + 2), 16)) / 2).toString(16).padStart(2, "0")).join("");

const DASHES = ["solid", "sysDash", "sysDot", "sysDashDot", "sysDashDotDot", "dot", "dash", "lgDash", "dashDot", "lgDashDot", "lgDashDotDot"];
const ENDS = ["none", "triangle", "stealth", "diamond", "oval", "arrow"];
const END_SIZES = ["sm", "med", "lg"];

/** A shape's line. */
export function lineXml(look: PptLook, usual = true): string {
  if (!look.is(OPT.lineFlags, 0x08, usual)) return "<a:ln><a:noFill/></a:ln>";
  const end = (tag: string, kind: number, width: number, length: number) => {
    const name = ENDS[look.get(kind) ?? 0];
    return name && name !== "none" ? `<a:${tag} type="${name}" w="${END_SIZES[look.get(width) ?? 1] ?? "med"}" len="${END_SIZES[look.get(length) ?? 1] ?? "med"}"/>` : "";
  };
  const width = Math.max(0, Math.min(20116800, look.get(OPT.lineWidth) ?? 9525));
  return `<a:ln w="${width}">${solidXml(look.color(look.get(OPT.lineColor) ?? 0), look.get(OPT.lineOpacity))}<a:prstDash val="${DASHES[look.get(OPT.lineDash) ?? 0] ?? "solid"}"/>${end("headEnd", OPT.lineStart, OPT.lineStartWidth, OPT.lineStartLength)}${end("tailEnd", OPT.lineEnd, OPT.lineEndWidth, OPT.lineEndLength)}</a:ln>`;
}

/** A shape's shadow, or none: an old PowerPoint's falls down and right by 2 points, sharp and grey, unless it says. */
export function shadowXml(look: PptLook): string {
  if (!look.is(OPT.shadowFlags, 0x2, false)) return "";
  const [across, down] = [look.get(OPT.shadowAcross) ?? 25400, look.get(OPT.shadowDown) ?? 25400];
  const way = Math.round(((Math.atan2(down, across) * 180) / Math.PI + 360) * 60000) % 21600000;
  return `<a:effectLst><a:outerShdw blurRad="${Math.max(0, Math.min(1270000, look.get(OPT.shadowBlur) ?? 0))}" dist="${Math.min(12700000, Math.round(Math.hypot(across, down)))}" dir="${way}" algn="ctr" rotWithShape="0">${colorXml(look.color(look.get(OPT.shadowColor) ?? 0x808080), look.get(OPT.shadowOpacity))}</a:outerShdw></a:effectLst>`;
}

/** Where a shape is: its box on the slide, its turn and mirroring. */
export interface PptPlace {
  x: number;
  y: number;
  w: number;
  h: number;
  turn: number;
  flipH: boolean;
  flipV: boolean;
}

/** A shape's place, in the slide's units. One on its side is given the box it takes up, so its own is that box's turned back. */
export function placeOf(shape: PptShape, look: PptLook, on: (box: { x: number; y: number; w: number; h: number }) => { x: number; y: number; w: number; h: number }): PptPlace {
  const box = shape.box ?? { left: 0, top: 0, right: 0, bottom: 0 };
  let { x, y, w, h } = on({ x: Math.min(box.left, box.right), y: Math.min(box.top, box.bottom), w: Math.abs(box.right - box.left), h: Math.abs(box.bottom - box.top) });
  const turn = angle(look.get(OPT.rotation) ?? 0);
  const quarter = (turn / 60000) % 180;
  if (quarter >= 45 && quarter < 135) [x, y, w, h] = [x + (w - h) / 2, y + (h - w) / 2, h, w];
  return { x, y, w, h, turn, flipH: !!(shape.flags & SHAPE_FLAGS.flipH), flipV: !!(shape.flags & SHAPE_FLAGS.flipV) };
}

export function xfrmXml(place: PptPlace, tag = "a:xfrm", inside = ""): string {
  const attributes = `${place.turn ? ` rot="${place.turn}"` : ""}${place.flipH ? ' flipH="1"' : ""}${place.flipV ? ' flipV="1"' : ""}`;
  return `<${tag}${attributes}><a:off x="${emu(place.x)}" y="${emu(place.y)}"/><a:ext cx="${emu(place.w)}" cy="${emu(place.h)}"/>${inside}</${tag}>`;
}

/** An arc, brackets and braces: only lines, unless they say they're filled. */
const OPEN = new Set([19, 85, 86, 87, 88]);

/** A shape's place, outline, fill and line. */
export function shapeXml(shape: PptShape, look: PptLook, place: PptPlace, picture: (number: number) => string | null): string {
  const { xml, upsideDown } = geometryXml(shape.type, shape.options, place.w, place.h);
  const line = isLine(shape.type);
  return `<p:spPr>${xfrmXml(upsideDown ? { ...place, flipV: !place.flipV } : place)}${xml}${line ? "<a:noFill/>" : fillXml(look, picture, !OPEN.has(shape.type))}${lineXml(look)}${shadowXml(look)}</p:spPr>`;
}

/** How a shape's words sit in it. */
export function bodyXml(look: PptLook): string {
  const inset = (id: number, usual: number) => Math.max(0, Math.min(5e7, look.get(id) ?? usual));
  const anchor = look.get(OPT.anchor) ?? 0;
  const flow = look.get(OPT.textFlow) ?? 0;
  const vertical = flow === 2 ? ' vert="vert270"' : [1, 3, 5].includes(flow) ? ' vert="vert"' : "";
  return `<a:bodyPr${vertical} wrap="${look.get(OPT.wrap) === 2 ? "none" : "square"}" lIns="${inset(OPT.textLeft, 91440)}" tIns="${inset(OPT.textTop, 45720)}" rIns="${inset(OPT.textRight, 91440)}" bIns="${inset(OPT.textBottom, 45720)}" anchor="${[1, 4].includes(anchor) ? "ctr" : [2, 5, 7, 9].includes(anchor) ? "b" : "t"}"${anchor === 3 || anchor === 4 || anchor === 5 ? ' anchorCtr="1"' : ""}/>`;
}

export interface PptTextContext {
  scheme: PptScheme;
  fonts: string[];
  /** The relationship of a link, by the document's number for it. */
  link: (id: number) => string | null;
  /** The relationship of a picture drawn as a bullet, by the document's number for it. */
  bullet: (number: number) => string | null;
}

const ALIGN = ["l", "ctr", "r", "just", "dist"];
const NUMBERS = ["alphaLcPeriod", "alphaUcPeriod", "arabicParenR", "arabicPeriod", "romanLcParenBoth", "romanLcParenR", "romanLcPeriod", "romanUcPeriod", "alphaLcParenBoth", "alphaLcParenR", "alphaUcParenBoth", "alphaUcParenR", "arabicParenBoth", "arabicPlain", "romanUcParenBoth", "romanUcParenR"];

/** A length under 0 as points, over 0 as a percentage. */
const spacing = (tag: string, value: number | undefined) => (value === undefined ? "" : `<a:${tag}>${value < 0 ? `<a:spcPts val="${Math.min(158400, Math.round((-value / 8) * 100))}"/>` : `<a:spcPct val="${Math.min(1320, value) * 1000}"/>`}</a:${tag}>`);

/** A paragraph's look (`a:pPr`, or a level of a master's styles). */
export function paragraphXml(look: PptParagraphLook, context: PptTextContext, tag = "a:pPr", level = 0, inside = ""): string {
  const left = Math.max(0, look.left ?? 0);
  const indent = (look.indent ?? left) - left;
  let bullet = "<a:buNone/>";
  if (look.bullet) {
    const color = look.ownBulletColor && look.bulletColor !== undefined ? `<a:buClr><a:srgbClr val="${textColor(look.bulletColor, context.scheme)}"/></a:buClr>` : "";
    const size = look.ownBulletSize && look.bulletSize ? (look.bulletSize > 0 ? `<a:buSzPct val="${Math.max(25, Math.min(400, look.bulletSize)) * 1000}"/>` : `<a:buSzPts val="${Math.min(400000, -look.bulletSize * 100)}"/>`) : "";
    const font = look.ownBulletFont && look.bulletFont !== undefined && context.fonts[look.bulletFont] ? `<a:buFont typeface="${escapeXml(context.fonts[look.bulletFont]!)}"/>` : "";
    const picture = look.numbered || look.bulletPicture === undefined || look.bulletPicture === null ? null : context.bullet(look.bulletPicture);
    const char = picture ? `<a:buBlip><a:blip r:embed="${picture}"/></a:buBlip>` : look.numbered ? `<a:buAutoNum type="${NUMBERS[look.numbered.scheme] ?? "arabicPeriod"}" startAt="${Math.max(1, Math.min(32767, look.numbered.start))}"/>` : `<a:buChar char="${escapeXml(String.fromCharCode(look.bulletChar ?? 0x2022)) || "•"}"/>`;
    bullet = `${color}${size}${font}${char}`;
  }
  const tabs = look.tabs?.length ? `<a:tabLst>${look.tabs.slice(0, 32).map(({ at, kind }) => `<a:tab pos="${emu(at)}" algn="${["l", "ctr", "r", "dec"][kind] ?? "l"}"/>`).join("")}</a:tabLst>` : "";
  return `<${tag} marL="${emu(left)}" indent="${emu(indent)}" algn="${ALIGN[look.align ?? 0] ?? "l"}"${look.tabEvery ? ` defTabSz="${emu(look.tabEvery)}"` : ""}${look.rightToLeft ? ' rtl="1"' : ""}${level && tag === "a:pPr" ? ` lvl="${level}"` : ""}>${spacing("lnSpc", look.lineSpacing || undefined)}${spacing("spcBef", look.before)}${spacing("spcAft", look.after)}${bullet}${tabs}${inside}</${tag}>`;
}

/** Shadowed words, as PowerPoint writes them when it opens an old file: a light grey behind dark words, a see-through black behind light ones. */
function wordShadow(color: string): string {
  const light = parseInt(color.slice(0, 2), 16) * 0.3 + parseInt(color.slice(2, 4), 16) * 0.59 + parseInt(color.slice(4, 6), 16) * 0.11 > 64;
  return `<a:effectLst><a:outerShdw blurRad="38100" dist="38100" dir="2700000" algn="tl"><a:srgbClr val="${light ? "000000" : "C0C0C0"}">${light ? '<a:alpha val="43137"/>' : ""}</a:srgbClr></a:outerShdw></a:effectLst>`;
}

/** A run's look (`a:rPr`, `a:defRPr`, `a:endParaRPr`). */
export function runXml(look: PptRunLook, context: PptTextContext, tag = "a:rPr", link: string | null = null, linked = false): string {
  const color = linked ? context.scheme[6]! : textColor(look.color ?? 0x01000000, context.scheme);
  const font = context.fonts[look.font ?? 0];
  const eastAsian = look.eastAsianFont !== undefined ? context.fonts[look.eastAsianFont] : undefined;
  const symbol = look.symbolFont !== undefined ? context.fonts[look.symbolFont] : undefined;
  const face = (kind: string, name: string | undefined) => (name ? `<a:${kind} typeface="${escapeXml(name)}"/>` : "");
  return `<${tag} lang="en-US" sz="${Math.max(100, Math.min(400000, Math.round((look.size ?? 18) * 100)))}" b="${look.bold ? 1 : 0}" i="${look.italic ? 1 : 0}"${look.underline || linked ? ' u="sng"' : ""}${look.strike ? ' strike="sngStrike"' : ""}${look.position ? ` baseline="${Math.max(-100, Math.min(100, look.position)) * 1000}"` : ""}><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${look.shadow ? wordShadow(color) : ""}${face("latin", symbol ?? font)}${face("ea", eastAsian)}${face("sym", symbol)}${link ? `<a:hlinkClick r:id="${link}"/>` : ""}</${tag}>`;
}

/** A text's paragraphs (`a:p`). */
export function paragraphsXml(paragraphs: PptParagraph[], context: PptTextContext): string {
  return paragraphs
    .map((paragraph) => {
      const runs = paragraph.runs.map((run) => {
        const link = run.link === undefined ? null : context.link(run.link);
        // Its symbol font is for the signs in it alone (Unicode's private letters, U+F000 on); the words have their own.
        const plain = { ...run.look, symbolFont: undefined };
        const [look, signs] = [plain, run.look].map((one) => runXml(one, context, "a:rPr", link, run.link !== undefined));
        // A line broken inside a paragraph is a character of its own.
        return run.text
          .split("\v")
          .map((words) => (words.match(/[\uf000-\uf0ff]+|[^\uf000-\uf0ff]+/g) ?? []).map((part) => `<a:r>${/^[\uf000-\uf0ff]/.test(part) ? signs : look}<a:t>${escapeXml(part)}</a:t></a:r>`).join(""))
          .join(`<a:br>${runXml(run.look, context)}</a:br>`);
      });
      return `<a:p>${paragraphXml(paragraph.look, context, "a:pPr", paragraph.level)}${runs.join("")}${runXml(paragraph.end, context, "a:endParaRPr")}</a:p>`;
    })
    .join("");
}

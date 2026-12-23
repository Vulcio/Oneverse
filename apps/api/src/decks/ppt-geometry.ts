import { listOf, OPT, type PptOptions } from "./ppt-drawing.js";

/** PowerPoint's ready-made shapes by their old number (MS-ODRAW's MSOSPT), as a .pptx names them. Those not here are drawn as their box. */
const PRESETS: Record<number, string> = {
  1: "rect", 2: "roundRect", 3: "ellipse", 4: "diamond", 5: "triangle", 6: "rtTriangle", 7: "parallelogram", 8: "trapezoid", 9: "hexagon", 10: "octagon", 11: "plus", 12: "star5", 13: "rightArrow", 14: "rightArrow", 15: "homePlate", 16: "cube",
  17: "wedgeRoundRectCallout", 18: "star16", 19: "arc", 20: "line", 21: "plaque", 22: "can", 23: "donut", 32: "straightConnector1", 33: "bentConnector2", 34: "bentConnector3", 35: "bentConnector4", 36: "bentConnector5", 37: "curvedConnector2",
  38: "curvedConnector3", 39: "curvedConnector4", 40: "curvedConnector5", 41: "callout1", 42: "callout2", 43: "callout3", 44: "accentCallout1", 45: "accentCallout2", 46: "accentCallout3", 47: "borderCallout1", 48: "borderCallout2", 49: "borderCallout3",
  50: "accentBorderCallout1", 51: "accentBorderCallout2", 52: "accentBorderCallout3", 53: "ribbon", 54: "ribbon2", 55: "chevron", 56: "pentagon", 57: "noSmoking", 58: "star8", 59: "star16", 60: "star32", 61: "wedgeRectCallout",
  62: "wedgeRoundRectCallout", 63: "wedgeEllipseCallout", 64: "wave", 65: "foldedCorner", 66: "leftArrow", 67: "downArrow", 68: "upArrow", 69: "leftRightArrow", 70: "upDownArrow", 71: "irregularSeal1", 72: "irregularSeal2", 73: "lightningBolt",
  74: "heart", 75: "rect", 76: "quadArrow", 77: "leftArrowCallout", 78: "rightArrowCallout", 79: "upArrowCallout", 80: "downArrowCallout", 81: "leftRightArrowCallout", 82: "upDownArrowCallout", 83: "quadArrowCallout", 84: "bevel", 85: "leftBracket",
  86: "rightBracket", 87: "leftBrace", 88: "rightBrace", 89: "leftUpArrow", 90: "bentUpArrow", 91: "bentArrow", 92: "star24", 93: "stripedRightArrow", 94: "notchedRightArrow", 95: "blockArc", 96: "smileyFace", 97: "verticalScroll", 98: "horizontalScroll",
  99: "circularArrow", 101: "uturnArrow", 102: "curvedRightArrow", 103: "curvedLeftArrow", 104: "curvedUpArrow", 105: "curvedDownArrow", 106: "cloudCallout", 107: "ellipseRibbon", 108: "ellipseRibbon2", 109: "flowChartProcess", 110: "flowChartDecision",
  111: "flowChartInputOutput", 112: "flowChartPredefinedProcess", 113: "flowChartInternalStorage", 114: "flowChartDocument", 115: "flowChartMultidocument", 116: "flowChartTerminator", 117: "flowChartPreparation", 118: "flowChartManualInput",
  119: "flowChartManualOperation", 120: "flowChartConnector", 121: "flowChartPunchedCard", 122: "flowChartPunchedTape", 123: "flowChartSummingJunction", 124: "flowChartOr", 125: "flowChartCollate", 126: "flowChartSort", 127: "flowChartExtract",
  128: "flowChartMerge", 129: "flowChartOfflineStorage", 130: "flowChartOnlineStorage", 131: "flowChartMagneticTape", 132: "flowChartMagneticDisk", 133: "flowChartMagneticDrum", 134: "flowChartDisplay", 135: "flowChartDelay",
  176: "flowChartAlternateProcess", 177: "flowChartOffpageConnector", 178: "callout1", 179: "accentCallout1", 180: "borderCallout1", 181: "accentBorderCallout1", 182: "leftRightUpArrow", 183: "sun", 184: "moon", 185: "bracketPair", 186: "bracePair",
  187: "star4", 188: "doubleWave", 189: "actionButtonBlank", 190: "actionButtonHome", 191: "actionButtonHelp", 192: "actionButtonInformation", 193: "actionButtonForwardNext", 194: "actionButtonBackPrevious", 195: "actionButtonEnd",
  196: "actionButtonBeginning", 197: "actionButtonReturn", 198: "actionButtonDocument", 199: "actionButtonSound", 200: "actionButtonMovie", 201: "rect", 202: "rect",
};

export const isLine = (type: number) => type === 20 || (type >= 32 && type <= 40);

/** The side the old shapes' handles are measured on. */
const SIDE = 21600;

/**
 * Where a ready-made shape's handles are: PowerPoint 97 to 2003 gives them on a
 * square of 21,600, a .pptx as shares (of 100,000) of the shape's side or of
 * its shorter one. Only the shapes whose handles say the same thing in both;
 * the others keep a .pptx's usual ones. `v` gives a handle, or its usual place.
 */
function handles(type: number, v: (index: number, usual: number) => number, w: number, h: number): Record<string, number> | null {
  const short = Math.max(1, Math.min(w, h));
  const share = (value: number) => (value / SIDE) * 100000;
  const along = (value: number) => share(value) * (w / short);
  const down = (value: number) => share(value) * (h / short);
  switch (type) {
    case 2:
      return { adj: share(v(0, 3600)) };
    case 5:
      return { adj: share(v(0, 10800)) };
    case 7:
    case 8:
      return { adj: along(v(0, 5400)) };
    case 9:
      return { adj: along(v(0, 5400)) };
    case 10:
      return { adj: share(v(0, 6326)) };
    case 11:
    case 16:
      return { adj: share(v(0, 5400)) };
    case 21:
      return { adj: share(v(0, 3600)) };
    case 84:
      return { adj: share(v(0, 2700)) };
    case 13:
    case 94:
      return { adj1: share(SIDE - 2 * v(1, 5400)), adj2: along(SIDE - v(0, 16200)) };
    case 66:
      return { adj1: share(SIDE - 2 * v(1, 5400)), adj2: along(v(0, 5400)) };
    case 67:
      return { adj1: share(SIDE - 2 * v(1, 5400)), adj2: down(SIDE - v(0, 16200)) };
    case 68:
      return { adj1: share(SIDE - 2 * v(1, 5400)), adj2: down(v(0, 5400)) };
    case 69:
      return { adj1: share(SIDE - 2 * v(1, 5400)), adj2: along(v(0, 4320)) };
    case 70:
      return { adj1: share(SIDE - 2 * v(0, 5400)), adj2: down(v(1, 4320)) };
    case 15:
    case 55:
      return { adj: along(SIDE - v(0, 16200)) };
    case 19:
      return { adj1: angle(v(0, -90 * 65536)), adj2: angle(v(1, 0)) };
    case 22:
      return { adj: down(v(0, 5400)) };
    case 23:
    case 57:
      return { adj: share(v(0, type === 23 ? 5400 : 2700)) };
    case 61:
    case 63:
    case 106:
      return { adj1: share(v(0, 1350) - 10800), adj2: share(v(1, 25920) - 10800) };
    case 17:
    case 62:
      return { adj1: share(v(0, 1350) - 10800), adj2: share(v(1, 25920) - 10800), adj3: 16667 };
    case 34:
    case 38:
      return { adj1: share(v(0, 10800)) };
    case 65:
      return { adj: share(SIDE - v(0, 18900)) };
    case 85:
    case 86:
      return { adj: down(v(0, 1800)) };
    case 87:
    case 88:
      return { adj1: down(v(0, 1800)), adj2: share(v(1, 10800)) };
    case 185:
      return { adj: share(v(0, 3600)) };
    case 186:
      return { adj: share(v(0, 1800)) };
    case 187:
      return { adj: share(10800 - v(0, 8100)) };
    case 58:
    case 59:
    case 60:
    case 92:
      return { adj: share(10800 - v(0, 2700)) };
    case 183:
      return { adj: share(v(0, 5400)) };
    case 184:
      return { adj: share(v(0, 10800)) };
    default:
      return null;
  }
}

/** Degrees with 16 bits after the point, clockwise, as a .pptx's 60,000ths of one. */
export const angle = (fixed: number) => ((Math.round((fixed / 65536) * 60000) % 21600000) + 21600000) % 21600000;

/** A shape's outline as a .pptx's, and whether that one is the old one upside down. */
export function geometryXml(type: number, options: PptOptions, w: number, h: number): { xml: string; upsideDown: boolean } {
  const drawn = options.has(OPT.vertices) && (type === 0 || type === 100 || !PRESETS[type]) ? pathXml(options) : null;
  if (drawn) return { xml: drawn, upsideDown: false };
  const preset = PRESETS[type] ?? "rect";
  const guides = handles(type, (index, usual) => signed(options.get(OPT.adjust + index)?.value) ?? usual, w, h);
  const list = Object.entries(guides ?? {}).map(([name, value]) => `<a:gd name="${name}" fmla="val ${Math.round(Math.max(-1e7, Math.min(3e7, value)))}"/>`);
  return { xml: `<a:prstGeom prst="${preset}"><a:avLst>${list.join("")}</a:avLst></a:prstGeom>`, upsideDown: type === 8 };
}

const signed = (value: number | undefined) => (value === undefined ? undefined : value | 0);

type Point = [number, number];

/** A shape drawn by hand: its points, and what's drawn from one to the next. */
function pathXml(options: PptOptions): string | null {
  const left = signed(options.get(OPT.geoLeft)?.value) ?? 0;
  const top = signed(options.get(OPT.geoTop)?.value) ?? 0;
  const width = (signed(options.get(OPT.geoRight)?.value) ?? SIDE) - left;
  const height = (signed(options.get(OPT.geoBottom)?.value) ?? SIDE) - top;
  if (width <= 0 || height <= 0) return null;
  const points = listOf(options.get(OPT.vertices)?.data).map((item): Point => (item.length >= 8 ? [item.readInt32LE(0) - left, item.readInt32LE(4) - top] : [item.readInt16LE(0) - left, item.readInt16LE(2) - top]));
  if (points.length < 2) return null;
  const segments = listOf(options.get(OPT.segments)?.data).map((item) => item.readUInt16LE(0));
  const pt = ([x, y]: Point) => `<a:pt x="${Math.round(x)}" y="${Math.round(y)}"/>`;
  const out: string[] = [];
  let next = 0;
  let open = false;
  let filled = true;
  let stroked = true;
  let here: Point = points[0]!;
  const take = () => points[next++] ?? null;
  const go = (to: Point) => {
    out.push(`<a:${open ? "lnTo" : "moveTo"}>${pt(to)}</a:${open ? "lnTo" : "moveTo"}>`);
    open = true;
    here = to;
  };
  const curve = (a: Point, b: Point, to: Point) => {
    if (!open) go(here);
    out.push(`<a:cubicBezTo>${pt(a)}${pt(b)}${pt(to)}</a:cubicBezTo>`);
    here = to;
  };
  if (!segments.length) for (const point of points) go(point);
  for (const segment of segments) {
    const kind = segment >> 13;
    const count = segment & 0x1fff;
    if (kind === 0) {
      for (let step = 0; step < Math.max(1, count); step++) {
        const to = take();
        if (to) go(to);
      }
    } else if (kind === 1) {
      for (let step = 0; step < Math.max(1, count); step++) {
        const [a, b, to] = [take(), take(), take()];
        if (a && b && to) curve(a, b, to);
      }
    } else if (kind === 2) {
      open = false;
      const to = take();
      if (to) go(to);
    } else if (kind === 3) {
      if (open) out.push("<a:close/>");
    } else if (kind === 4) {
      open = false;
    } else if (kind === 5 || kind === 6) {
      const escape = (segment >> 8) & 0x1f;
      const vertices = segment & 0xff;
      if (escape === 10) filled = false;
      else if (escape === 11) stroked = false;
      else if (escape === 1 || escape === 2) {
        // A middle, its two radii, and the angles it goes from and through.
        for (let step = 0; step + 3 <= vertices; step += 3) {
          const [middle, radii, turn] = [take(), take(), take()];
          if (!middle || !radii || !turn) break;
          if (escape === 2) open = false;
          arc(middle, [radii[0] + left, radii[1] + top], ((turn[0] + left) / 65536 / 180) * Math.PI, ((turn[1] + top) / 65536 / 180) * Math.PI, go, curve);
        }
      } else if (escape >= 3 && escape <= 6) {
        // The box of an ellipse, and the points its arc starts and ends towards.
        for (let step = 0; step + 4 <= vertices; step += 4) {
          const [a, b, from, to] = [take(), take(), take(), take()];
          if (!a || !b || !from || !to) break;
          if (escape === 4 || escape === 6) open = false;
          const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const radii: Point = [Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2];
          const towards = (point: Point) => Math.atan2((point[1] - middle[1]) / (radii[1] || 1), (point[0] - middle[0]) / (radii[0] || 1));
          const start = towards(from);
          let sweep = towards(to) - start;
          if (escape >= 5 && sweep <= 0) sweep += 2 * Math.PI;
          if (escape < 5 && sweep >= 0) sweep -= 2 * Math.PI;
          arc(middle, radii, start, sweep, go, curve);
        }
      } else if (escape === 7 || escape === 8) {
        // A quarter of an ellipse to each point, leaving across then down, or the other way about.
        for (let step = 0; step < vertices; step++) {
          const to = take();
          if (!to) break;
          const k = 0.5523;
          const across = (step % 2 === 0) === (escape === 7);
          const from = here;
          const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
          if (across) curve([from[0] + dx * k, from[1]], [to[0], to[1] - dy * k], to);
          else curve([from[0], from[1] + dy * k], [to[0] - dx * k, to[1]], to);
        }
      } else next += [0, 9].includes(escape) ? 0 : vertices;
    }
  }
  if (!out.length) return null;
  return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${width}" h="${height}"${filled ? "" : ' fill="none"'}${stroked ? "" : ' stroke="0"'}>${out.join("")}</a:path></a:pathLst></a:custGeom>`;
}

/** An arc as curves, a quarter of a turn at most each. */
export function arc(middle: Point, radii: Point, start: number, sweep: number, go: (to: Point) => void, curve: (a: Point, b: Point, to: Point) => void) {
  if (!Number.isFinite(start) || !Number.isFinite(sweep)) return;
  const through = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, sweep));
  const at = (turn: number): Point => [middle[0] + radii[0] * Math.cos(turn), middle[1] + radii[1] * Math.sin(turn)];
  go(at(start));
  const steps = Math.max(1, Math.ceil(Math.abs(through) / (Math.PI / 2) - 1e-6));
  const step = through / steps;
  const k = (4 / 3) * Math.tan(step / 4);
  for (let index = 0; index < steps; index++) {
    const from = start + step * index;
    const to = from + step;
    const [a, b] = [at(from), at(to)];
    curve([a[0] - k * radii[0] * Math.sin(from), a[1] + k * radii[1] * Math.cos(from)], [b[0] + k * radii[0] * Math.sin(to), b[1] - k * radii[1] * Math.cos(to)], b);
  }
}

import { childOf, elementsOf, type XmlNode } from "./office-xml.js";
import { EMU_PER_POINT } from "./pptx-paint.js";
import { PPTX_PRESETS } from "./pptx-presets.js";

/**
 * A shape's outline as PowerPoint draws it: one of its ready-made shapes, its handles where the file says, or one
 * drawn by hand (`a:custGeom`). Both are formulas over the shape's size, worked out the same way.
 */

type Point = [number, number];

/** A step of an outline: SVG's letters, its points in the shape's box, and for an arc its radii and which way round. */
export type PptxStep = { kind: "M" | "L"; to: Point } | { kind: "C"; by: [Point, Point]; to: Point } | { kind: "Q"; by: Point; to: Point } | { kind: "A"; radii: Point; clockwise: boolean; to: Point } | { kind: "Z" };

export interface PptxOutline {
  steps: PptxStep[];
  /** How the shape's fill is drawn in it: as it is, lighter or darker (a cube's sides), or not at all. */
  fill: "norm" | "none" | "lighten" | "lightenLess" | "darken" | "darkenLess";
  /** Whether the shape's line goes round it. */
  stroked: boolean;
}

export interface PptxGeometry {
  outlines: PptxOutline[];
  /** Where its words go: left, top, right and bottom in its box. */
  words: [number, number, number, number];
}

interface Definition {
  handles: [string, string][];
  formulas: [string, string][];
  words: string[] | null;
  outlines: { width: number; height: number; fill: PptxOutline["fill"]; stroked: boolean; steps: { kind: string; values: string[] }[] }[];
}

/** More than any drawing's: what's after is passed over. */
const MOST_STEPS = 60_000;
const TAKES: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4, A: 4, Z: 0 };
const definitions = new Map<string, Definition | null>();

/** The outline of a shape `width` by `height` (in points, as the outline is), from its properties: null when they name none we know. */
export function pptxGeometry(node: XmlNode | undefined, width: number, height: number): PptxGeometry | null {
  if (node?.name === "a:custGeom") return worked(written(node), {}, width, height);
  const definition = presetOf(node?.attrs.prst ?? "");
  return definition && worked(definition, handlesOf(node), width, height);
}

/** A ready-made shape's handles, where the file puts them. */
export function handlesOf(node: XmlNode | undefined): Record<string, string> {
  return Object.fromEntries(elementsOf(childOf(node, "a:avLst")).flatMap(({ attrs }) => (attrs.name && attrs.fmla ? [[attrs.name, attrs.fmla]] : [])));
}

function presetOf(name: string): Definition | null {
  let known = definitions.get(name);
  if (known !== undefined) return known;
  const short = Object.hasOwn(PPTX_PRESETS, name) ? PPTX_PRESETS[name]! : null;
  if (short === null) return null;
  const [handles, formulas, words, ...outlines] = short.split("#");
  const pairs = (list: string) => (list ? list.split(";").map((one) => one.split("=") as [string, string]) : []);
  known = {
    handles: pairs(handles!),
    formulas: pairs(formulas!),
    words: words ? words.split(" ") : null,
    outlines: outlines.map((one) => {
      const [head, steps] = one.split(":");
      const [width, height, fill, stroked] = head!.split(",");
      const values = steps!.split(" ");
      const made: Definition["outlines"][number]["steps"] = [];
      for (let at = 0; at < values.length; ) {
        const kind = values[at]!;
        made.push({ kind, values: values.slice(at + 1, at + 1 + TAKES[kind]!) });
        at += 1 + TAKES[kind]!;
      }
      return { width: Number(width), height: Number(height), fill: (fill || "norm") as PptxOutline["fill"], stroked: stroked !== "0", steps: made };
    }),
  };
  definitions.set(name, known);
  return known;
}

const STEPS: Record<string, string> = { "a:moveTo": "M", "a:lnTo": "L", "a:cubicBezTo": "C", "a:quadBezTo": "Q", "a:arcTo": "A", "a:close": "Z" };

/** An outline drawn by hand, as the ready-made ones are kept. */
function written(node: XmlNode): Definition {
  const pairs = (name: string) => elementsOf(childOf(node, name)).map(({ attrs }): [string, string] => [attrs.name ?? "", attrs.fmla ?? "val 0"]);
  const rect = childOf(node, "a:rect")?.attrs;
  return {
    handles: pairs("a:avLst"),
    formulas: pairs("a:gdLst"),
    words: rect ? [rect.l ?? "l", rect.t ?? "t", rect.r ?? "r", rect.b ?? "b"] : null,
    outlines: elementsOf(childOf(node, "a:pathLst")).map((path) => ({
      width: Number(path.attrs.w) || 0,
      height: Number(path.attrs.h) || 0,
      fill: (path.attrs.fill || "norm") as PptxOutline["fill"],
      stroked: !/^(0|false)$/.test(path.attrs.stroke ?? ""),
      steps: elementsOf(path).flatMap((step) => {
        const kind = STEPS[step.name];
        if (!kind) return [];
        const { wR, hR, stAng, swAng } = step.attrs;
        const values = kind === "A" ? [wR ?? "0", hR ?? "0", stAng ?? "0", swAng ?? "0"] : elementsOf(step).flatMap(({ attrs }) => [attrs.x ?? "0", attrs.y ?? "0"]);
        return values.length === TAKES[kind] ? [{ kind, values }] : [];
      }),
    })),
  };
}

const FULL = 21_600_000;
/** An angle as OOXML writes one (60,000 to the degree) in radians. */
const radians = (angle: number) => (angle / FULL) * 2 * Math.PI;

function worked(definition: Definition, handles: Record<string, string>, width: number, height: number): PptxGeometry {
  // Worked out in the file's own units, which a hand-drawn outline's numbers may be in.
  const [pointsWide, pointsHigh] = [width, height];
  width *= EMU_PER_POINT;
  height *= EMU_PER_POINT;
  const known: Record<string, number> = { l: 0, t: 0, r: width, b: height, w: width, h: height, hc: width / 2, vc: height / 2, ss: Math.min(width, height), ls: Math.max(width, height), cd2: FULL / 2, cd4: FULL / 4, cd8: FULL / 8, "3cd4": (FULL * 3) / 4, "3cd8": (FULL * 3) / 8, "5cd8": (FULL * 5) / 8, "7cd8": (FULL * 7) / 8 };
  for (const by of [2, 3, 4, 5, 6, 8, 10, 12, 16, 32]) {
    known[`wd${by}`] = width / by;
    known[`hd${by}`] = height / by;
    known[`ssd${by}`] = known.ss! / by;
  }
  const value = (said: string | undefined): number => (said === undefined ? 0 : Object.hasOwn(known, said) ? known[said]! : Number(said) || 0);
  const work = (formula: string): number => {
    const [kind, ...rest] = formula.trim().split(/\s+/);
    const [x, y, z] = [value(rest[0]), value(rest[1]), value(rest[2])];
    const made = ((): number => {
      switch (kind) {
        case "val": return x;
        case "*/": return z ? (x * y) / z : 0;
        case "+-": return x + y - z;
        case "+/": return z ? (x + y) / z : 0;
        case "?:": return x > 0 ? y : z;
        case "abs": return Math.abs(x);
        case "max": return Math.max(x, y);
        case "min": return Math.min(x, y);
        case "pin": return y < x ? x : y > z ? z : y;
        case "mod": return Math.hypot(x, y, z);
        case "sqrt": return Math.sqrt(Math.max(0, x));
        case "sin": return x * Math.sin(radians(y));
        case "cos": return x * Math.cos(radians(y));
        case "tan": return x * Math.tan(radians(y));
        case "at2": return (Math.atan2(y, x) / (2 * Math.PI)) * FULL;
        case "cat2": return x * Math.cos(Math.atan2(z, y));
        case "sat2": return x * Math.sin(Math.atan2(z, y));
        default: return Number(kind) || 0;
      }
    })();
    return Number.isFinite(made) ? made : 0;
  };
  for (const [name, formula] of definition.handles) known[name] = work(Object.hasOwn(handles, name) ? handles[name]! : formula);
  for (const [name, formula] of definition.formulas) known[name] = work(formula);

  let left = MOST_STEPS;
  const outlines = definition.outlines.map(({ steps, fill, stroked, ...own }): PptxOutline => {
    // An outline may have a size of its own, stretched over the shape's.
    const [sx, sy] = [own.width > 0 ? pointsWide / own.width : 1 / EMU_PER_POINT, own.height > 0 ? pointsHigh / own.height : 1 / EMU_PER_POINT];
    const drawn: PptxStep[] = [];
    let at: Point = [0, 0];
    let start: Point = [0, 0];
    const placed = ([x, y]: Point): Point => [x * sx, y * sy];
    for (const { kind, values } of steps) {
      if (left-- <= 0) break;
      const n = values.map(value);
      const point = (index: number): Point => [n[index]!, n[index + 1]!];
      if (kind === "M") {
        at = start = point(0);
        drawn.push({ kind, to: placed(at) });
      } else if (kind === "L") {
        at = point(0);
        drawn.push({ kind, to: placed(at) });
      } else if (kind === "C") {
        at = point(4);
        drawn.push({ kind, by: [placed(point(0)), placed(point(2))], to: placed(at) });
      } else if (kind === "Q") {
        at = point(2);
        drawn.push({ kind, by: placed(point(0)), to: placed(at) });
      } else if (kind === "Z") {
        at = start;
        drawn.push({ kind });
      } else {
        // An arc goes on from where the outline is, its angles seen from its middle: on an ellipse, not those of a circle stretched.
        const [across, down] = [n[0]!, n[1]!];
        const seen = (angle: number) => {
          const turns = Math.floor(angle / FULL + 0.5);
          const rest = radians(angle - turns * FULL);
          return Math.atan2(across * Math.sin(rest), down * Math.cos(rest)) + turns * 2 * Math.PI;
        };
        const sweep = Math.max(-FULL, Math.min(FULL, n[3]!));
        const [from, to] = [seen(n[2]!), seen(n[2]! + sweep)];
        const through = Math.abs(sweep) >= FULL ? Math.sign(sweep) * 2 * Math.PI : to - from;
        const middle: Point = [at[0] - across * Math.cos(from), at[1] - down * Math.sin(from)];
        // Half a turn at most each: an arc can't end where it starts.
        const parts = Math.max(1, Math.ceil(Math.abs(through) / Math.PI - 1e-6));
        for (let part = 1; part <= parts; part++) {
          const turn = from + (through * part) / parts;
          at = [middle[0] + across * Math.cos(turn), middle[1] + down * Math.sin(turn)];
          drawn.push({ kind: "A", radii: [Math.abs(across * sx), Math.abs(down * sy)], clockwise: through > 0, to: placed(at) });
        }
      }
    }
    return { steps: drawn, fill, stroked };
  });
  const [l, t, r, b] = definition.words ? definition.words.map((one) => value(one) / EMU_PER_POINT) : [0, 0, pointsWide, pointsHigh];
  return { outlines, words: [l!, t!, r!, b!] };
}

/** An outline as SVG's path data, its numbers to a two-thousandth of `size` (finer than a screen shows). */
export function outlinePath(outlines: PptxOutline[], size: number): string {
  const decimals = Math.max(0, Math.min(6, Math.ceil(Math.log10(2000 / Math.max(size, 1e-6)))));
  const number = (value: number) => String(Math.round(value * 10 ** decimals) / 10 ** decimals + 0);
  const point = ([x, y]: Point) => `${number(x)} ${number(y)}`;
  return outlines
    .flatMap(({ steps }) => steps)
    .map((step) => {
      switch (step.kind) {
        case "C": return `C${point(step.by[0])} ${point(step.by[1])} ${point(step.to)}`;
        case "Q": return `Q${point(step.by)} ${point(step.to)}`;
        case "A": return step.radii[0] && step.radii[1] ? `A${point(step.radii)} 0 0 ${step.clockwise ? 1 : 0} ${point(step.to)}` : `L${point(step.to)}`;
        case "Z": return "Z";
        default: return `${step.kind}${point(step.to)}`;
      }
    })
    .join("");
}

/** The points of outlines made of straight lines only, end to end; null when one bends, is closed, or starts again. */
export function straightPoints(outlines: PptxOutline[]): Point[] | null {
  const steps = outlines.flatMap((one) => one.steps);
  if (steps[0]?.kind !== "M" || steps.slice(1).some((step) => step.kind !== "L")) return null;
  return steps.map((step) => (step as { to: Point }).to);
}

/** A box's corners, across and down, one after another either way round. */
const ROUNDS = new Set(["00011110", "00101101", "01001011", "01111000", "10000111", "10110100", "11010010", "11100001"]);

/** Whether an outline is its whole box. */
export function isBox(outline: PptxOutline, width: number, height: number): boolean {
  const steps = outline.steps.filter((step) => step.kind !== "Z");
  const near = (a: number, b: number, size: number) => Math.abs(a - b) <= Math.max(size, 1e-6) * 0.001;
  const corners = steps.map((step) => (step.kind === "M" || step.kind === "L" ? `${near(step.to[0], 0, width) ? 0 : near(step.to[0], width, width) ? 1 : "?"}${near(step.to[1], 0, height) ? 0 : near(step.to[1], height, height) ? 1 : "?"}` : "?"));
  if (corners.length === 5 && corners[4] === corners[0]) corners.pop();
  return corners.length === 4 && steps[0]!.kind === "M" && steps.slice(1).every((step) => step.kind === "L") && ROUNDS.has(corners.join(""));
}

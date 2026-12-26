import { DECK_LIMITS, DeckElementSchema, deckFont, deckYouTubeLink, generateId, ID_PREFIXES, newDeckSlide, type DeckElement, type DeckLeftOut, type DeckLeftOutPlace, type DeckLineEnd, type DeckParagraph, type DeckSlide, type DeckTextRun } from "@oneverse/core";
import { pptxMediaType } from "./deck-files.js";
import { allOf, childOf, elementsOf, type XmlNode } from "./office-xml.js";
import { chartElements, readChart } from "./pptx-chart.js";
import type { PptxSlide } from "./pptx-deck.js";
import { handlesOf, isBox, outlinePath, pptxGeometry, straightPoints, type PptxGeometry, type PptxOutline } from "./pptx-geometry.js";
import { deckShadow, effectsOf, EMU_PER_POINT, pictureFill, pptxColor, pptxFill, pptxLine, pptxShadow, shareOf, solidOf, styleOf, type PaintContext, type PptxFill, type PptxLine } from "./pptx-paint.js";
import type { PptxPart } from "./pptx-parts.js";
import { pptxTable, type PptxSide } from "./pptx-table.js";
import { pptxWords, type PptxWords, type TextContext } from "./pptx-text.js";

/**
 * A PowerPoint's slides made into a deck's (Oneverse Slides, issues #647 and #903), straight from the file's XML: text
 * boxes keep their words and looks (runs, lists, alignment), shapes their outlines and colours, pictures their place
 * and crop, tables their style, slides their backgrounds and notes; what a slide doesn't say is its layout's, its
 * master's or its theme's. Charts are drawn from their figures as shapes and words (pptx-chart.ts); videos and sounds
 * it holds play as ours (issue #722). What a deck can't hold yet is counted, not guessed at.
 *
 * Lengths are in points until they're put on the deck's canvas, scaled and centred when the shapes differ.
 */
export interface PptxPlacement {
  /** Canvas units per PowerPoint point. */
  scale: number;
  /** Where the PowerPoint's page starts on the canvas (letterboxed when the shapes differ). */
  x: number;
  y: number;
}

/** What wasn't brought in, by kind: the import's summary. */
export type PptxLeftOut = DeckLeftOut;

export function pptxPlacement(page: { width: number; height: number }, canvas: { width: number; height: number }): PptxPlacement {
  const scale = Math.min(canvas.width / page.width, canvas.height / page.height);
  return { scale, x: (canvas.width - page.width * scale) / 2, y: (canvas.height - page.height * scale) / 2 };
}

/** The files a slide shows (pictures, bullets, videos and sounds), by their names in the package: stored once each before the slide is made. */
export function pptxFiles(slide: PptxSlide): string[] {
  const found = new Set<string>();
  const drawer = new SlideDrawer(slide, { scale: 1, x: 0, y: 0 }, (ref) => (found.add(ref), "file"), {});
  drawer.draw();
  drawer.background();
  return [...found];
}

/** At most this many shapes and words for one chart: a busier one is left out (counted), to keep within a slide's elements. */
const CHART_ELEMENTS = 200;

/**
 * Where a group puts what's in it: how much it stretches it, where a point of
 * its room, stretched so, is on the slide (both in points), and the turn and
 * mirroring it adds.
 */
interface Frame {
  place: (x: number, y: number) => [number, number];
  across: number;
  down: number;
  angle: number;
  mirrorH: boolean;
  mirrorV: boolean;
}
const SLIDE_FRAME: Frame = { place: (x, y) => [x, y], across: 1, down: 1, angle: 0, mirrorH: false, mirrorV: false };

/** A box as the file places it, in points. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rotate: number;
  flipH: boolean;
  flipV: boolean;
}

/** What's being drawn, and what it's drawn with: the slide's own shapes, or those of the layout or master under it. */
interface Layer {
  part: PptxPart;
  own: boolean;
  group?: PptxFill;
}

/** A placeholder's shape in the layout or the master, whose looks a slide's takes. */
interface Above {
  node: XmlNode;
  part: PptxPart;
}

type TextExtra = Partial<Extract<DeckElement, { kind: "text" }>>;
type Placed = { id: string; x: number; y: number; w: number; h: number; rotate?: number; flip?: "h" | "v" | "hv" };

/**
 * One PowerPoint slide as a deck's: `fileOf` gives the deck's file for a part
 * of the package (stored already), or nothing when it couldn't be. `shapes`
 * takes the elements each of its shapes became, by its id there.
 */
export function slideFromPptx(slide: PptxSlide, place: PptxPlacement, fileOf: (ref: string) => string | undefined, source: { name: string; page: number }, leftOut: PptxLeftOut = {}, places: DeckLeftOutPlace[] = [], shapes?: Map<string, string[]>): DeckSlide {
  const drawer = new SlideDrawer(slide, place, fileOf, leftOut, shapes);
  // One a deck can't hold as it came out is left out (and counted), never the whole import.
  const elements = drawer.draw().filter((element) => DeckElementSchema.safeParse(element).success || drawer.count("elements"));
  const kept = mostSeen(elements, DECK_LIMITS.elements);
  if (elements.length > kept.length) drawer.count("elements", elements.length - kept.length);
  const made = newDeckSlide({
    background: drawer.background(),
    elements: kept,
    notes: slide.notes.slice(0, DECK_LIMITS.notes),
    source: { kind: "pptx", name: source.name.slice(0, 200), page: source.page },
  });
  places.push(...drawer.spots.map((spot) => ({ ...spot, slideId: made.id })));
  return made;
}

/** What a slide too full for a deck keeps: its words first, then the biggest of the rest, stacked as they were. */
function mostSeen(elements: DeckElement[], most: number): DeckElement[] {
  if (elements.length <= most) return elements;
  const seen = (one: DeckElement) => (one.kind === "text" ? Infinity : Math.max(1, one.w) * Math.max(1, one.h));
  const kept = new Set([...elements].sort((a, b) => (seen(a) === seen(b) ? 0 : seen(b) - seen(a))).slice(0, most));
  return elements.filter((one) => kept.has(one));
}

class SlideDrawer {
  readonly spots: Omit<DeckLeftOutPlace, "slideId">[] = [];
  private readonly elements: DeckElement[] = [];

  constructor(
    private readonly slide: PptxSlide,
    private readonly place: PptxPlacement,
    private readonly fileOf: (ref: string) => string | undefined,
    private readonly leftOut: PptxLeftOut,
    private readonly shapes?: Map<string, string[]>,
  ) {}

  /** Counted, and where when it had a box (issue #683). */
  count(kind: keyof PptxLeftOut, by = 1, at?: { x: number; y: number; w: number; h: number }) {
    this.leftOut[kind] = (this.leftOut[kind] ?? 0) + by;
    this.spots.push(at ? { kind, x: at.x, y: at.y, w: at.w, h: at.h } : { kind });
  }

  draw(): DeckElement[] {
    const { part, layout, master } = this.slide;
    // What's under a slide, unless it (or its layout, for the master's) hides it.
    if (layout && shown(part)) {
      if (master && shown(layout)) this.walk(treeOf(master), SLIDE_FRAME, { part: master, own: false });
      this.walk(treeOf(layout), SLIDE_FRAME, { part: layout, own: false });
    }
    this.walk(treeOf(part), SLIDE_FRAME, { part, own: true });
    return this.elements;
  }

  // The canvas -------------------------------------------------------------

  private context(part: PptxPart | null, group?: PptxFill): PaintContext {
    return { part, colors: this.slide.colors, styles: this.slide.styles, ...(group ? { group } : {}) };
  }

  /** Points in the canvas's units, to a hundredth. */
  private units(points: number) {
    return Math.round(points * this.place.scale * 100) / 100;
  }

  /** A box's place on the canvas, turned and mirrored as it is; words are never mirrored (upside down is turned instead). */
  private put(box: Box, frame: Frame, mirror = true): Placed {
    const { scale } = this.place;
    // In a turned or mirrored group: its middle placed by the group, its own turn and mirroring added to the group's.
    const flipH = box.flipH !== frame.mirrorH;
    const flipV = box.flipV !== frame.mirrorV;
    const own = box.rotate * (frame.mirrorH !== frame.mirrorV ? -1 : 1);
    const flip = mirror ? `${flipH ? "h" : ""}${flipV ? "v" : ""}` : "";
    const turn = turned(frame.angle + own + (!mirror && flipV ? 180 : 0));
    const [cx, cy] = frame.place(box.x + box.w / 2, box.y + box.h / 2);
    const { w, h } = box;
    // Shapes side by side stay so: one's far edge rounded as the next one's near edge is, unless it's turned. Words keep all their room.
    const size = (middle: number, long: number) => Math.min(DECK_LIMITS.canvas, Math.max(0, turn || !mirror ? Math.round(long * scale) : Math.round((middle + long / 2) * scale) - Math.round((middle - long / 2) * scale)));
    return {
      id: generateId(ID_PREFIXES.slideElement),
      x: onCanvas(Math.round(this.place.x) + (cx - w / 2) * scale),
      y: onCanvas(Math.round(this.place.y) + (cy - h / 2) * scale),
      w: size(cx, w),
      h: size(cy, h),
      ...(turn ? { rotate: turn } : {}),
      ...(flip ? { flip: flip as "h" | "v" | "hv" } : {}),
    };
  }

  // Shapes, in the order they're stacked -----------------------------------

  private walk(tree: XmlNode | undefined, frame: Frame, layer: Layer) {
    for (const node of elementsOf(tree)) {
      const draw = this.drawers[node.name];
      if (!draw) continue;
      const own = allOf(elementsOf(node).find((one) => /^p:nv/.test(one.name)), "p:cNvPr")[0]?.attrs ?? {};
      // Hidden in PowerPoint's selection pane.
      if (/^(1|true)$/.test(own.hidden ?? "")) continue;
      const from = this.elements.length;
      try {
        draw(node, frame, layer);
      } catch {
        // One that's written in no way that can be read is left out, never the whole file.
        this.elements.length = from;
        this.count("elements");
      }
      const made = this.elements.slice(from);
      // The elements a slide's own shape became, for its animations (issue #652).
      if (layer.own && this.shapes && own.id && made.length) this.shapes.set(own.id, [...(this.shapes.get(own.id) ?? []), ...made.map((one) => one.id)]);
      // What pairs them with the slide before's in a Morph (issue #652): a shape's name, or any "!!" one PowerPoint forces a pair with.
      const name = own.name?.trim();
      if (name) for (const one of made) if (!one.morph && (one.kind === "shape" || name.startsWith("!!"))) one.morph = name.slice(0, DECK_LIMITS.name).trim();
    }
  }

  private readonly drawers: Record<string, (node: XmlNode, frame: Frame, layer: Layer) => void> = {
    "p:sp": (node, frame, layer) => this.shape(node, frame, layer),
    "p:cxnSp": (node, frame, layer) => this.shape(node, frame, layer),
    "p:pic": (node, frame, layer) => this.picture(node, frame, layer),
    "p:grpSp": (node, frame, layer) => {
      const properties = childOf(node, "p:grpSpPr");
      const fill = pptxFill(properties, this.context(layer.part, layer.group));
      this.walk(node, inGroup(frame, properties), { ...layer, ...(fill ? { group: fill } : {}) });
    },
    "p:graphicFrame": (node, frame, layer) => this.frame(node, frame, layer),
  };

  private shape(node: XmlNode, frame: Frame, layer: Layer) {
    const ph = placeholderOf(node);
    // A layout's or a master's placeholders are only prompts.
    if (ph && !layer.own) return;
    const above = ph ? this.aboveOf(ph) : [];
    const properties = childOf(node, "p:spPr");
    const body = childOf(node, "p:txBody");
    const hasWords = !!body && allOf(body, "a:t").some((words) => words.children.some((one) => typeof one === "string" && one.trim()));
    // One left empty isn't shown, as in PowerPoint's slide show (only its "Click to add text", in the editor).
    if (ph && !hasWords && !childOf(properties, "a:blipFill")) return;
    const box = boxOf([properties, ...above.map((one) => childOf(one.node, "p:spPr"))], frame);
    if (!box) return;
    const context = this.context(layer.part, layer.group);
    const drawn = geometryNode(properties) ?? firstOf(above, (one) => geometryNode(childOf(one.node, "p:spPr")));
    const geometry = pptxGeometry(drawn, box.w, box.h);
    const fill = this.fillFor(node, above, box, context);
    const line = this.lineFor(node, above, context);
    const at = this.put(box, frame);
    const words = this.put(box, frame, false);
    const shadow = deckShadow(this.shadowFor(node, above, context), words.rotate ?? 0, this.place.scale);
    const before = this.elements.length;
    this.outline(at, box, geometry, drawn, fill, line);
    // Thrown by what it's drawn as: a see-through fill under its line, once; an elbow's parts, each.
    const made = this.elements.slice(before);
    if (shadow) for (const one of made.every((part) => part.kind === "shape" && part.shape === "line") ? made : made.slice(0, 1)) one.shadow = shadow;
    if (hasWords) {
      const filled = made.some((one) => one.kind === "picture" || (one.kind === "shape" && one.fill));
      this.words(node, body, above, ph, box, frame, geometry, context, filled ? undefined : shadow);
    }
  }

  /** What's drawn of a shape: its fill and its line, as the simplest elements that show the same. */
  private outline(at: Placed, box: Box, geometry: PptxGeometry | null, drawn: XmlNode | undefined, fill: PptxFill | undefined, line: PptxLine | undefined) {
    const picture = fill?.kind === "picture" && fill.ref ? this.fileOf(fill.ref) : undefined;
    if (fill?.kind === "picture" && !picture) this.count("pictures", 1, at);
    const preset = drawn?.name === "a:prstGeom" ? (drawn.attrs.prst ?? "") : "";
    const outlines = geometry?.outlines ?? [];
    const [paint, stroke] = [paintOf(fill), line && { stroke: line.color.color, strokeWidth: Math.min(200, Math.max(1, Math.round(this.units(line.width)))), ...(line.dash ? { dash: line.dash } : {}) }];
    const add = (shape: Record<string, unknown>) => this.elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", ...shape } as DeckElement);

    if (picture && fill?.kind === "picture") this.elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "picture", file: picture, fit: "fill", ...this.cutTo(geometry, drawn, at, box), ...(fill.crop ? { crop: fill.crop } : {}), ...(fill.alpha < 1 ? { opacity: hundredth(fill.alpha) } : {}) });
    if (!paint && !stroke) return;

    // The outline a line goes along, and whether its ends carry a mark.
    const stroked = outlines.filter((one) => one.stroked && one.steps.length > 1);
    const filled = outlines.filter((one) => one.fill !== "none" && one.steps.length > 1);
    const points = stroke && (!paint || !filled.length) ? straightPoints(stroked) : null;
    if (stroke && line && points && (points.length === 2 || line.start || line.end || /^bentConnector/.test(preset))) {
      // A straight line, or an elbow as its straight parts: the deck's lines, which carry its ends.
      const opacity = line.color.alpha < 1 ? { opacity: hundredth(line.color.alpha) } : {};
      const parts = points.length === 2 && points[0]![0] === 0 && points[0]![1] === 0 ? [at] : lineParts(points, at, box);
      parts.forEach((part, index) => add({ ...part, id: generateId(ID_PREFIXES.slideElement), shape: "line", ...stroke, ...opacity, ...(index === 0 && line.start ? { start: line.start } : {}), ...(index === parts.length - 1 && line.end ? { end: line.end } : {}) }));
      return;
    }

    if (stroke && line && (!box.w || !box.h) && stroked.length) {
      // Flat: only its line shows.
      add({ shape: "line", ...stroke, ...(line.color.alpha < 1 ? { opacity: hundredth(line.color.alpha) } : {}) });
      return;
    }

    const looks = (fill: Paint | undefined, given = stroke) => looksOf(fill, given && line ? { ...given, alpha: line.color.alpha } : undefined);
    const simple = ["rect", "flowChartProcess"].includes(preset) || (outlines.length === 1 && outlines[0]!.stroked && outlines[0]!.fill === "norm" && isBox(outlines[0]!, box.w, box.h)) ? { shape: "rect", radius: undefined } : ["ellipse", "flowChartConnector"].includes(preset) ? { shape: "ellipse", radius: undefined } : preset === "roundRect" ? { shape: "rect", radius: this.radiusOf(drawn, at) } : null;
    if (simple) {
      for (const look of looks(paint)) add({ ...simple, ...look, ...framedBy(look, at, simple.radius) });
      return;
    }
    const path = (some: PptxOutline[]) => {
      const data = outlinePath(some, Math.max(box.w, box.h));
      return data.length <= DECK_LIMITS.path && box.w > 0 && box.h > 0 ? { shape: "path", path: data, pathBox: [hundredth(Math.max(box.w, 0.01)), hundredth(Math.max(box.h, 0.01))] } : null;
    };
    if (outlines.length && box.w > 0 && box.h > 0) {
      const together = filled.length === stroked.length && filled.every((one, index) => one === stroked[index] && one.fill === "norm");
      const whole = path(outlines);
      if (whole) {
        if (paint && stroke && together) for (const look of looks(paint)) add({ ...path(filled)!, ...look });
        else {
          // Its parts lighter or darker than its fill (a cube's sides), each run of them as it's filled, then its line over them.
          if (paint) for (const run of runsOf(filled)) for (const look of looks(tinted(paint, run[0]!.fill), undefined)) add({ ...path(run)!, ...look });
          if (stroke && line && stroked.length) {
            for (const look of looks(undefined)) add({ ...path(stroked)!, ...look });
            this.ends(stroked, at, box, stroke, line);
          }
        }
        return;
      }
    }
    // A shape the deck can't draw: its box, so its colour and words stay.
    for (const look of looks(paint)) add({ shape: "rect", ...look });
    if (outlines.length || drawn) this.count("shapes", 1, at);
  }

  /** The marks at the ends of a line that bends: a short straight one along each, as a deck's lines carry them. */
  private ends(outlines: PptxOutline[], at: Placed, box: Box, stroke: object, line: PptxLine) {
    if (!line.start && !line.end) return;
    const steps = outlines.flatMap((one) => one.steps);
    const last = steps.at(-1);
    const first = steps[0];
    const second = steps[1];
    if (first?.kind !== "M" || !second || !last || second.kind === "Z" || last.kind === "Z" || steps.length < 2) return;
    const before = steps.at(-2)!;
    const from = second.kind === "C" ? second.by[0] : second.kind === "Q" ? second.by : second.to;
    const towards = last.kind === "C" ? last.by[1] : last.kind === "Q" ? last.by : before.kind === "Z" ? last.to : before.to;
    const tip = (point: [number, number], back: [number, number], end: DeckLineEnd | undefined) => {
      const far = Math.hypot(back[0] - point[0], back[1] - point[1]);
      if (!end || !far) return;
      const long = Math.min(far, line.width * 6) / far;
      const [part] = lineParts([[point[0] + (back[0] - point[0]) * long, point[1] + (back[1] - point[1]) * long], point], at, box);
      if (part) this.elements.push({ ...part, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "line", ...stroke, dash: undefined, end } as DeckElement);
    };
    tip(first.to, from, line.start);
    tip(last.to, towards, line.end);
  }

  /** What a picture's cut to: an ellipse, rounded corners, or any other outline. */
  private cutTo(geometry: PptxGeometry | null, drawn: XmlNode | undefined, at: Placed, box: Box): object {
    const preset = drawn?.name === "a:prstGeom" ? drawn.attrs.prst : undefined;
    if (!geometry || preset === "rect" || (geometry.outlines.length === 1 && isBox(geometry.outlines[0]!, box.w, box.h))) return {};
    if (preset === "ellipse") return { round: true };
    if (preset === "roundRect") return { radius: this.radiusOf(drawn, at) };
    const path = outlinePath(geometry.outlines.filter((one) => one.fill !== "none"), Math.max(box.w, box.h));
    return path && path.length <= DECK_LIMITS.path && box.w > 0 && box.h > 0 ? { path, pathBox: [hundredth(box.w), hundredth(box.h)] } : {};
  }

  /** How round a rounded box's corners are, where its handle says. */
  private radiusOf(drawn: XmlNode | undefined, at: Placed): number {
    const [, said] = /^val\s+(-?\d+)$/.exec(handlesOf(drawn).adj ?? "") ?? [];
    return Math.round((Math.min(at.w, at.h) * Math.max(0, Math.min(50000, Number(said ?? 16667)))) / 100000);
  }

  // Looks a shape takes from what it's after -------------------------------

  /** A placeholder's shape in the layout (by number, else by kind), then the master's (by kind). */
  private aboveOf(ph: Placeholder): Above[] {
    const { layout, master } = this.slide;
    const among = (part: PptxPart | null) => (part ? allOf(treeOf(part), "p:ph").length ? placeholdersIn(part) : [] : []);
    const inLayout = among(layout);
    const fromLayout = (ph.idx === null ? undefined : inLayout.find((one) => one.ph.idx === ph.idx)) ?? inLayout.find((one) => kindOf(one.ph.type) === kindOf(ph.type));
    const fromMaster = among(master).find((one) => kindOf(one.ph.type) === kindOf((fromLayout?.ph ?? ph).type));
    return [...(fromLayout ? [{ node: fromLayout.node, part: layout! }] : []), ...(fromMaster ? [{ node: fromMaster.node, part: master! }] : [])];
  }

  private fillFor(node: XmlNode, above: Above[], box: Box, context: PaintContext): PptxFill | undefined {
    const size = { width: box.w, height: box.h };
    // Filled with the slide's own background, wherever it is.
    if (/^(1|true)$/.test(node.attrs.useBgFill ?? "")) {
      const ground = this.ground();
      return ground?.kind === "picture" ? undefined : ground;
    }
    // What it says itself, or in its style; then what it takes after, the same way.
    for (const { node: from, part } of [{ node, part: context.part }, ...above]) {
      const own = pptxFill(childOf(from, "p:spPr"), { ...context, part }, size);
      if (own) return own;
      const ref = childOf(childOf(from, "p:style"), "a:fillRef");
      if (!ref) continue;
      const style = styleOf(ref, "fills", context);
      return pptxFill(style.node, style.context, size);
    }
    return undefined;
  }

  private lineFor(node: XmlNode, above: Above[], context: PaintContext): PptxLine | undefined {
    const nodes = [node, ...above.map((one) => one.node)];
    const styled = nodes.findIndex((one) => childOf(childOf(one, "p:style"), "a:lnRef"));
    const lines = (styled < 0 ? nodes : nodes.slice(0, styled + 1)).map((one) => childOf(childOf(one, "p:spPr"), "a:ln"));
    return pptxLine(lines, context, styled < 0 ? undefined : styleOf(childOf(childOf(nodes[styled], "p:style"), "a:lnRef"), "lines", context));
  }

  private shadowFor(node: XmlNode, above: Above[], context: PaintContext) {
    for (const from of [node, ...above.map((one) => one.node)]) {
      const said = effectsOf(childOf(from, "p:spPr"));
      if (said) return pptxShadow(said, context);
      const ref = childOf(childOf(from, "p:style"), "a:effectRef");
      if (!ref) continue;
      const style = styleOf(ref, "effects", context);
      return style.node && pptxShadow(effectsOf(style.node), style.context);
    }
    return undefined;
  }

  // Words ------------------------------------------------------------------

  private words(node: XmlNode, body: XmlNode, above: Above[], ph: Placeholder | null, box: Box, frame: Frame, geometry: PptxGeometry | null, context: PaintContext, shadow: ReturnType<typeof deckShadow>) {
    const bodies = [body, ...above.map((one) => childOf(one.node, "p:txBody"))];
    const settings = bodies.map((one) => childOf(one, "a:bodyPr"));
    const say = (name: string) => firstOf(settings, (one) => one?.attrs[name]);
    const fit = firstOf(settings, (one) => elementsOf(one).find((child) => /^a:(no|norm|sp)Aut(o|)[fF]it$/.test(child.name)));
    const master = childOf(this.slide.master?.root, "p:txStyles");
    // A placeholder's words are its master's for their kind; any others are the presentation's usual ones.
    const kind = !ph || ["dt", "ftr", "sldNum", "hdr"].includes(ph.type) ? "p:otherStyle" : kindOf(ph.type) === "title" ? "p:titleStyle" : "p:bodyStyle";
    const font = childOf(childOf(node, "p:style"), "a:fontRef");
    const color = pptxColor(font, context);
    const text: TextContext = {
      ...context,
      fonts: this.slide.fonts,
      scale: this.place.scale,
      above: [...above.map((one) => childOf(childOf(one.node, "p:txBody"), "a:lstStyle")), ...(ph ? [] : [this.slide.usual]), childOf(master, kind)],
      near: above.length,
      shape: { ...(color ? { color } : {}), ...(font && font.attrs.idx !== "none" ? { font: font.attrs.idx === "major" ? "+mj-lt" : "+mn-lt" } : {}) },
      page: this.slide.number,
      ...(fit?.name === "a:normAutofit" ? { fit: { size: shareOf(fit.attrs.fontScale) ?? 1, line: 1 - (shareOf(fit.attrs.lnSpcReduction) ?? 0) } } : {}),
      fileOf: this.fileOf,
    };
    const made = pptxWords(body, text);

    // Where its words go: in its outline's room, within its margins.
    const inset = (name: string, usual: number) => (say(name) === undefined ? usual : (Number(say(name)) || 0) / EMU_PER_POINT);
    const own = childOf(node, "p:txXfrm");
    const other = own ? boxOf([{ name: "", attrs: {}, children: [{ ...own, name: "a:xfrm" }] }], frame) : null;
    let [left, top, right, bottom] = other ? [other.x - box.x, other.y - box.y, other.x - box.x + other.w, other.y - box.y + other.h] : (geometry?.words ?? [0, 0, box.w, box.h]);
    // Mirrored with its shape.
    if (box.flipH) [left, right] = [box.w - right, box.w - left];
    if (box.flipV) [top, bottom] = [box.h - bottom, box.h - top];
    left += inset("lIns", 7.2);
    right -= inset("rIns", 7.2);
    top += inset("tIns", 3.6);
    bottom -= inset("bIns", 3.6);
    const vertical = say("vert") ?? "horz";
    const quarter = /^(vert|eaVert|wordArtVert|wordArtVertRtl|mongolianVert)$/.test(vertical) ? 90 : vertical === "vert270" ? -90 : 0;
    const [w, h] = [Math.max(0, right - left), Math.max(0, bottom - top)];
    // About its shape's middle, which it turns with.
    const turn = (box.rotate * Math.PI) / 180;
    const [dx, dy] = [(left + right - box.w) / 2, (top + bottom - box.h) / 2];
    const middle = [box.x + box.w / 2 + dx * Math.cos(turn) - dy * Math.sin(turn), box.y + box.h / 2 + dx * Math.sin(turn) + dy * Math.cos(turn)] as const;
    const [wide, high] = quarter ? [h, w] : [w, h];
    const upright = /^(1|true)$/.test(say("upright") ?? "");
    const at = this.put({ x: middle[0] - wide / 2, y: middle[1] - high / 2, w: wide, h: high, rotate: (upright ? 0 : box.rotate + (other?.rotate ?? 0)) + quarter + (Number(say("rot")) || 0) / 60000, flipH: box.flipH, flipV: box.flipV }, frame, false);
    const anchor = say("anchor") ?? "t";
    const nowrap = say("wrap") === "none";
    if (!quarter && /^(1|true)$/.test(say("anchorCtr") ?? "")) centredBlock(made.paragraphs, nowrap ? Infinity : at.w);
    this.text(made, at, { valign: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top", ...(nowrap ? { nowrap: true } : {}), ...((shadow ?? made.shadow) ? { shadow: shadow ?? made.shadow } : {}) });
  }

  private text(words: PptxWords, at: Placed, extra: TextExtra) {
    if (words.cut) this.count("text", 1, at);
    if (words.paragraphs.some((paragraph) => paragraph.runs.some((run) => run.text.trim()))) this.elements.push(textBox(words.paragraphs, at, extra));
  }

  // Pictures, videos and sounds --------------------------------------------

  private picture(node: XmlNode, frame: Frame, layer: Layer, fallback?: Box) {
    const properties = childOf(node, "p:spPr");
    const ph = placeholderOf(node);
    if (ph && !layer.own) return;
    const above = ph ? this.aboveOf(ph) : [];
    const box = boxOf([properties, ...above.map((one) => childOf(one.node, "p:spPr"))], frame) ?? fallback;
    if (!box) return;
    const at = this.put(box, frame);
    if (this.media(node, at, layer)) return;
    const context = this.context(layer.part, layer.group);
    const fill = childOf(node, "p:blipFill");
    const picture = fill && pictureFill(fill, context);
    const drawn = geometryNode(properties) ?? firstOf(above, (one) => geometryNode(childOf(one.node, "p:spPr")));
    const before = this.elements.length;
    // Its own fill shows through a picture that's see-through in places.
    const under = pptxFill(properties, context);
    const line = this.lineFor(node, above, context);
    const geometry = pptxGeometry(drawn, box.w, box.h);
    if (under && under.kind !== "none" && under.kind !== "picture") this.outline(at, box, geometry, drawn, under, undefined);
    this.outline(at, box, geometry, drawn, picture ?? { kind: "picture", ref: null, alpha: 1 }, line);
    const shadow = deckShadow(this.shadowFor(node, above, context), at.rotate ?? 0, this.place.scale);
    if (shadow && this.elements.length > before) this.elements[before]!.shadow = shadow;
  }

  /** A video or a sound (its picture is what's shown of it until it plays): whether it was one. */
  private media(node: XmlNode, at: Placed, layer: Layer): boolean {
    const about = childOf(childOf(node, "p:nvPicPr"), "p:nvPr");
    const said = elementsOf(about).find((one) => /^a:(videoFile|audioFile|wavAudioFile|quickTimeFile|audioCd)$/.test(one.name));
    if (!said) return false;
    const rel = (id: string | undefined) => (id ? layer.part.rels.get(id) : undefined);
    // Held in the package (Office 2010 on), or in the older way, only linked to there.
    const held = rel(allOf(about, "p14:media")[0]?.attrs["r:embed"]);
    const linked = rel(said.attrs["r:link"] ?? said.attrs["r:embed"]);
    const inside = [held, linked].find((one) => one && !one.outside)?.target;
    const type = inside ? pptxMediaType(inside) : null;
    const file = type ? this.fileOf(inside!) : undefined;
    // An online video (PowerPoint's Insert > Online Video): a YouTube one plays from YouTube (issue #688); others are counted.
    const online = !file && linked?.outside && said.name === "a:videoFile" ? deckYouTubeLink(linked.target) : null;
    if (type && file) this.elements.push(type.kind === "video" ? { ...at, kind: "video", file, fit: "contain", loop: false, muted: false } : { ...at, kind: "sound", file, loop: false });
    else if (online) this.elements.push({ ...at, kind: "youtube", video: online.video, ...(online.start ? { start: online.start } : {}), loop: false, muted: false });
    else this.count("media", 1, at);
    return true;
  }

  // Tables, charts, diagrams, and other programs' objects -------------------

  private frame(node: XmlNode, frame: Frame, layer: Layer) {
    const ph = placeholderOf(node);
    if (ph && !layer.own) return;
    const box = boxOf([node, ...(ph ? this.aboveOf(ph).map((one) => childOf(one.node, "p:spPr")) : [])], frame);
    const data = allOf(node, "a:graphicData")[0];
    if (!box || !data) return;
    const at = this.put(box, frame);
    const table = childOf(data, "a:tbl");
    if (table) return this.table(table, box, frame, layer);
    const chart = childOf(data, "c:chart")?.attrs["r:id"];
    if (chart || /chart/i.test(data.attrs.uri ?? "")) {
      // Drawn from its figures as the deck's own shapes and words; another kind counted.
      const part = this.slide.charts.get(layer.part.rels.get(chart ?? "")?.target ?? "");
      const read = part && readChart(part.root, this.context(part), this.slide.fonts);
      const drawn = read && chartElements(read, at, this.place.scale);
      if (!drawn || drawn.length > CHART_ELEMENTS) return this.count("charts", 1, at);
      const from = this.elements.length;
      this.outline(at, box, null, undefined, read.paper, undefined);
      for (const one of this.elements.slice(from)) if (drawn[0]!.group) one.group = drawn[0]!.group;
      this.elements.push(...drawn);
      return;
    }
    const diagram = childOf(data, "dgm:relIds");
    if (diagram) {
      const part = this.slide.diagrams.get(layer.part.rels.get(diagram.attrs["r:dm"] ?? "")?.target ?? "");
      if (part) this.walk(childOf(part.root, "p:spTree"), { ...frame, place: (x, y) => frame.place(box.x + x, box.y + y) }, { part, own: false });
      else this.count("elements", 1, at);
      return;
    }
    // Another program's object (a sheet, a formula): the picture of it that's kept beside it.
    const picture = allOf(data, "p:pic")[0];
    if (picture) return this.picture(picture, frame, layer, box);
    const kept = this.fileOf(this.slide.objects.get(allOf(data, "p:oleObj")[0]?.attrs.spid ?? "") ?? "");
    if (kept) this.elements.push({ ...at, kind: "picture", file: kept, fit: "fill" });
    else this.count("elements", 1, at);
  }

  /** A table, its cells as text boxes on their colours, framed by their lines. */
  private table(table: XmlNode, box: Box, frame: Frame, layer: Layer) {
    const context = this.context(layer.part);
    const rows = elementsOf(table).filter((one) => one.name === "a:tr");
    const said = elementsOf(childOf(table, "a:tblGrid")).map((column) => inPoints(column.attrs.w) * frame.across);
    const columns = Math.max(said.length, ...rows.map((row) => elementsOf(row).filter((one) => one.name === "a:tc").length));
    if (!rows.length || !columns) return;
    const widths = said.length === columns && said.every((width) => width > 0) ? said : Array<number>(columns).fill(box.w / columns);
    const tall = rows.map((row) => inPoints(row.attrs.h) * frame.down);
    const heights = tall.every((height) => height > 0) ? tall : Array<number>(rows.length).fill(box.h / rows.length);
    const look = pptxTable(table, this.slide.tables, rows.length, columns, context);
    const lines = new TableLines(rows.length * columns > BIG_TABLE);
    const from = this.elements.length;
    const sum = (list: number[], from: number, count: number) => list.slice(from, from + count).reduce((all, one) => all + one, 0);
    rows.forEach((row, r) => {
      elementsOf(row)
        .filter((one) => one.name === "a:tc")
        .forEach((cell, c) => {
          // Taken by a cell that goes over it.
          if (/^(1|true)$/.test(cell.attrs.hMerge ?? "") || /^(1|true)$/.test(cell.attrs.vMerge ?? "")) return;
          const [wide, high] = [Math.max(1, Number(cell.attrs.gridSpan) || 1), Math.max(1, Number(cell.attrs.rowSpan) || 1)];
          this.cell(cell, look(cell, r, c, wide, high), { ...box, x: box.x + sum(widths, 0, c), y: box.y + sum(heights, 0, r), w: sum(widths, c, wide), h: sum(heights, r, high), rotate: 0, flipH: false, flipV: false }, frame, context, lines);
        });
    });
    if (lines.all) this.elements.push(...joinedFills(this.elements.splice(from)));
    for (const { stroke, ...edge } of lines.joined()) this.elements.push({ ...edge, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "line", ...stroke });
  }

  private cell(cell: XmlNode, look: ReturnType<ReturnType<typeof pptxTable>>, box: Box, frame: Frame, context: PaintContext, lines: TableLines) {
    const at = this.put(box, frame);
    const picture = look.fill?.kind === "picture" && look.fill.ref ? this.fileOf(look.fill.ref) : undefined;
    if (picture && look.fill?.kind === "picture") this.elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "picture", file: picture, fit: "fill", ...(look.fill.crop ? { crop: look.fill.crop } : {}) });
    const paint = paintOf(look.fill);
    const strokes = (["top", "right", "bottom", "left"] as PptxSide[]).map((side) => {
      const line = look.sides[side];
      return line && { stroke: line.color.color, strokeWidth: Math.max(1, Math.round(this.units(line.width))), ...(line.dash ? { dash: line.dash } : {}) };
    });
    const framed = !lines.all && strokes.every((one) => one && one.stroke === strokes[0]!.stroke && one.strokeWidth === strokes[0]!.strokeWidth && one.dash === strokes[0]!.dash);
    if (paint || framed) for (const shape of looksOf(paint, framed ? { ...strokes[0]!, alpha: 1 } : undefined)) this.elements.push({ ...at, ...framedBy(shape, at), id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "rect", ...shape });
    if (!framed) {
      const [top, right, bottom, left] = strokes;
      if (top) lines.add(at.x, at.y, at.w, 0, top);
      if (right) lines.add(at.x + at.w, at.y, 0, at.h, right);
      if (bottom) lines.add(at.x, at.y + at.h, at.w, 0, bottom);
      if (left) lines.add(at.x, at.y, 0, at.h, left);
    }
    const tcPr = childOf(cell, "a:tcPr");
    const margin = (name: string, usual: number) => (tcPr?.attrs[name] === undefined ? usual : (Number(tcPr.attrs[name]) || 0) / EMU_PER_POINT);
    const [left, right, top, bottom] = [margin("marL", 7.2), margin("marR", 7.2), margin("marT", 3.6), margin("marB", 3.6)];
    const inside: Box = { ...box, x: box.x + left, y: box.y + top, w: Math.max(0, box.w - left - right), h: Math.max(0, box.h - top - bottom) };
    const quarter = tcPr?.attrs.vert === "vert270" ? -90 : tcPr?.attrs.vert === "vert" ? 90 : 0;
    const turned: Box = quarter ? { ...inside, x: inside.x + (inside.w - inside.h) / 2, y: inside.y + (inside.h - inside.w) / 2, w: inside.h, h: inside.w, rotate: quarter } : inside;
    const words = pptxWords(childOf(cell, "a:txBody"), { ...context, fonts: this.slide.fonts, scale: this.place.scale, above: [this.slide.usual], shape: look.words, page: this.slide.number, fileOf: this.fileOf });
    const anchor = tcPr?.attrs.anchor;
    this.text(words, this.put(turned, frame, false), { valign: anchor === "ctr" ? "middle" : anchor === "b" ? "bottom" : "top" });
  }

  // The background ---------------------------------------------------------

  /** What a slide's background is painted with: its own, its layout's or its master's. */
  private ground(): PptxFill | undefined {
    for (const part of [this.slide.part, this.slide.layout, this.slide.master]) {
      const bg = childOf(childOf(part?.root, "p:cSld"), "p:bg");
      if (!bg) continue;
      const own = childOf(bg, "p:bgPr");
      if (own) return pptxFill(own, this.context(part));
      const style = styleOf(childOf(bg, "p:bgRef"), "fills", this.context(part));
      return pptxFill(style.node, style.context) ?? (style.context.given && { kind: "solid", color: style.context.given });
    }
    return undefined;
  }

  background(): DeckSlide["background"] {
    const fill = this.ground();
    if (fill?.kind === "picture") {
      const file = fill.ref ? this.fileOf(fill.ref) : undefined;
      if (!file) this.count("pictures");
      // A see-through one shows white through it, as PowerPoint draws it.
      const opacity = fill.alpha < 1 ? Math.round(Math.max(0, fill.alpha) * 100) / 100 : undefined;
      return { color: file && opacity === undefined ? "#000000" : "#ffffff", fit: "cover", ...(file ? { file, kind: "picture" as const, ...(opacity !== undefined ? { opacity } : {}) } : {}) };
    }
    if (fill?.kind === "gradient") return { color: solidOf(fill.gradient), gradient: fill.gradient, fit: "cover" };
    return { color: fill?.kind === "solid" && fill.color.alpha > 0 ? fill.color.color : "#ffffff", fit: "cover" };
  }
}

type Stroke = Pick<Extract<DeckElement, { kind: "shape" }>, "stroke" | "strokeWidth" | "dash">;
interface TableLine {
  x: number;
  y: number;
  w: number;
  h: number;
  stroke: Stroke;
}

/** A table with more cells than this is drawn with as few elements as show the same, to keep within a slide's. */
const BIG_TABLE = 80;

/** A table's cells of one colour side by side as one box, then those one under another. */
function joinedFills(elements: DeckElement[]): DeckElement[] {
  for (const [along, across, long, wide] of [["x", "y", "w", "h"], ["y", "x", "h", "w"]] as const) {
    const last = new Map<string, DeckElement>();
    elements = elements.filter((one) => {
      if (one.kind !== "shape" || one.shape !== "rect" || !one.fill || one.gradient || one.stroke) return true;
      const row = `${one[across]} ${one[wide]}`;
      const before = last.get(row);
      if (before?.kind === "shape" && before.fill === one.fill && before.opacity === one.opacity && before[along] + before[long] === one[along]) {
        before[long] += one[long];
        return false;
      }
      last.set(row, one);
      return true;
    });
  }
  return elements;
}

/** The lines between a table's cells: one two cells share drawn once, those that follow each other as one. */
class TableLines {
  private readonly edges = new Map<string, TableLine>();
  /** `all`: every line of the table, even around a cell with the same on each side (else drawn with it). */
  constructor(readonly all: boolean) {}

  add(x: number, y: number, w: number, h: number, stroke: Stroke) {
    this.edges.set(`${x} ${y} ${w ? "across" : "down"} ${w || h}`, { x, y, w, h, stroke });
  }

  joined(): TableLine[] {
    const lines: TableLine[] = [];
    const last = new Map<string, TableLine>();
    for (const edge of [...this.edges.values()].sort((a, b) => (a.w ? 0 : 1) - (b.w ? 0 : 1) || a.x - b.x || a.y - b.y)) {
      const { stroke, strokeWidth, dash } = edge.stroke;
      const along = `${edge.w ? `across ${edge.y}` : `down ${edge.x}`} ${stroke} ${strokeWidth} ${dash}`;
      const before = last.get(along);
      if (before && (edge.w ? before.x + before.w === edge.x : before.y + before.h === edge.y)) {
        before.w += edge.w;
        before.h += edge.h;
        continue;
      }
      const line = { ...edge };
      last.set(along, line);
      lines.push(line);
    }
    return lines;
  }
}

// What a part says of its shapes ---------------------------------------------

const treeOf = (part: PptxPart) => childOf(childOf(part.root, "p:cSld"), "p:spTree");
const shown = (part: PptxPart) => !/^(0|false)$/.test(part.root.attrs.showMasterSp ?? "");

/** The first thing said of these. */
function firstOf<T, R>(from: T[], say: (one: T) => R | undefined): R | undefined {
  for (const one of from) {
    const said = say(one);
    if (said !== undefined) return said;
  }
  return undefined;
}

interface Placeholder {
  type: string;
  idx: string | null;
}
function placeholderOf(node: XmlNode): Placeholder | null {
  const about = elementsOf(node).find((one) => /^p:nv/.test(one.name));
  const ph = childOf(childOf(about, "p:nvPr"), "p:ph");
  return ph ? { type: ph.attrs.type ?? "obj", idx: ph.attrs.idx ?? null } : null;
}
/** What a placeholder takes after in its master: its title, or its body. */
const kindOf = (type: string) => (type === "ctrTitle" || type === "title" ? "title" : ["dt", "ftr", "sldNum", "hdr"].includes(type) ? type : "body");

const found = new WeakMap<PptxPart, { node: XmlNode; ph: Placeholder }[]>();
function placeholdersIn(part: PptxPart) {
  let list = found.get(part);
  if (!list) {
    list = elementsOf(treeOf(part)).flatMap((node) => {
      const ph = placeholderOf(node);
      return ph ? [{ node, ph }] : [];
    });
    found.set(part, list);
  }
  return list;
}

const geometryNode = (properties: XmlNode | undefined) => elementsOf(properties).find((one) => one.name === "a:prstGeom" || one.name === "a:custGeom");

/** A shape's box as its group stretches it, from the first of these properties to give one. */
function boxOf(properties: (XmlNode | undefined)[], frame: Frame): Box | null {
  for (const one of properties) {
    const xfrm = childOf(one, "a:xfrm") ?? childOf(one, "p:xfrm");
    const [off, ext] = [childOf(xfrm, "a:off")?.attrs, childOf(xfrm, "a:ext")?.attrs];
    if (!xfrm || !off || !ext) continue;
    const { attrs } = xfrm;
    const rotate = (Number(attrs.rot) || 0) / 60000;
    const [wide, high] = [Math.max(0, inPoints(ext.cx)), Math.max(0, inPoints(ext.cy))];
    // On its side in a group stretched one way, it's stretched the other.
    const side = Math.abs((((rotate % 180) + 180) % 180) - 90) < 45;
    const [w, h] = [wide * (side ? frame.down : frame.across), high * (side ? frame.across : frame.down)];
    return { x: (inPoints(off.x) + wide / 2) * frame.across - w / 2, y: (inPoints(off.y) + high / 2) * frame.down - h / 2, w, h, rotate, flipH: /^(1|true)$/.test(attrs.flipH ?? ""), flipV: /^(1|true)$/.test(attrs.flipV ?? "") };
  }
  return null;
}
/** A length of the file in points; one no slide could have (`1e999`) is none. */
const inPoints = (value: string | undefined) => (Math.abs(Number(value)) < 1e12 ? Number(value) / EMU_PER_POINT : 0);

/** A group's frame inside its parent's: its parts stretched into its box, mirrored, then turned, about its middle. */
function inGroup(parent: Frame, properties: XmlNode | undefined): Frame {
  const box = boxOf([properties], parent);
  if (!box) return parent;
  const xfrm = childOf(properties, "a:xfrm");
  const [off, ext] = [childOf(xfrm, "a:chOff")?.attrs, childOf(xfrm, "a:chExt")?.attrs];
  const [across, down] = [inPoints(ext?.cx) > 0 ? box.w / inPoints(ext?.cx) : parent.across, inPoints(ext?.cy) > 0 ? box.h / inPoints(ext?.cy) : parent.down];
  const [left, top] = off ? [inPoints(off.x) * across, inPoints(off.y) * down] : [box.x, box.y];
  const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
  const angle = (box.rotate * Math.PI) / 180;
  return {
    place: (x, y) => {
      const [px, py] = [box.x + x - left, box.y + y - top];
      const [dx, dy] = [box.flipH ? cx - px : px - cx, box.flipV ? cy - py : py - cy];
      return parent.place(cx + dx * Math.cos(angle) - dy * Math.sin(angle), cy + dx * Math.sin(angle) + dy * Math.cos(angle));
    },
    across,
    down,
    angle: parent.angle + box.rotate * (parent.mirrorH !== parent.mirrorV ? -1 : 1),
    mirrorH: parent.mirrorH !== box.flipH,
    mirrorV: parent.mirrorV !== box.flipV,
  };
}

// On the canvas ----------------------------------------------------------------

const hundredth = (value: number) => Math.round(value * 100) / 100;
const onCanvas = (value: number) => Math.max(-DECK_LIMITS.canvas, Math.min(DECK_LIMITS.canvas, Math.round(value)));

/** Degrees between -180 and 180; 0 for none. */
export function turned(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const once = ((degrees % 360) + 360) % 360;
  return hundredth(once > 180 ? once - 360 : once);
}

/**
 * The straight parts of a line through these points (in its box, in points)
 * as the deck's lines, mirrored and turned about its middle as it is. Each
 * part a line from one corner of its box to the other (mirrored when it rises).
 */
export function lineParts(points: [number, number][], at: Omit<Placed, "id">, box: { w: number; h: number }): Omit<Placed, "id">[] {
  const [cx, cy] = [at.x + at.w / 2, at.y + at.h / 2];
  const angle = ((at.rotate ?? 0) * Math.PI) / 180;
  const corners = points.map(([px, py]) => {
    // A box with no width or height has its points where it is.
    let x = box.w > 0 ? (px / box.w) * at.w : px;
    let y = box.h > 0 ? (py / box.h) * at.h : py;
    if (at.flip?.includes("h")) x = at.w - x;
    if (at.flip?.includes("v")) y = at.h - y;
    x += at.x - cx;
    y += at.y - cy;
    return { x: cx + x * Math.cos(angle) - y * Math.sin(angle), y: cy + x * Math.sin(angle) + y * Math.cos(angle) };
  });
  return corners.slice(1).flatMap((end, index) => {
    const start = corners[index]!;
    const w = Math.round(Math.abs(end.x - start.x));
    const h = Math.round(Math.abs(end.y - start.y));
    if (w === 0 && h === 0) return [];
    // Drawn from its start to its end: mirrored where it runs left or up.
    const flip = `${end.x < start.x - 0.5 ? "h" : ""}${end.y < start.y - 0.5 ? "v" : ""}` as "" | "h" | "v" | "hv";
    return [{ x: Math.round(Math.min(start.x, end.x)), y: Math.round(Math.min(start.y, end.y)), w, h, ...(flip ? { flip } : {}) }];
  });
}

type Shape = Extract<DeckElement, { kind: "shape" }>;
/** A fill as a shape has it, and how much of it shows. */
interface Paint extends Pick<Shape, "gradient"> {
  fill: string;
  alpha: number;
}
function paintOf(fill: PptxFill | undefined): Paint | undefined {
  if (fill?.kind === "solid" && fill.color.alpha > 0) return { fill: fill.color.color, alpha: fill.color.alpha };
  if (fill?.kind === "gradient") return { fill: solidOf(fill.gradient), gradient: fill.gradient, alpha: 1 };
  return undefined;
}

/** A shape's fill and line: one drawing, or two when they show through by different amounts (a deck's opacity is the whole element's). */
function looksOf(paint: Paint | undefined, line: (Pick<Shape, "stroke" | "strokeWidth" | "dash"> & { alpha: number }) | undefined): Partial<Shape>[] {
  const filled = paint && { fill: paint.fill, ...(paint.gradient ? { gradient: paint.gradient } : {}) };
  const { alpha = 1, ...stroke } = line ?? {};
  const through = (share: number) => (share < 1 ? { opacity: hundredth(share) } : {});
  if (filled && line && paint.alpha !== alpha) return [{ ...filled, ...through(paint.alpha) }, { ...stroke, ...through(alpha) }];
  return filled || line ? [{ ...filled, ...stroke, ...through(paint?.alpha ?? alpha) }] : [];
}

/** A box with a line around it: a deck draws the line inside, PowerPoint half on each side of the edge, so the box is that much bigger. */
function framedBy(look: Partial<Shape>, { x, y, w, h }: Placed, radius?: number): object {
  const out = look.stroke ? Math.floor((look.strokeWidth ?? 0) / 2) : 0;
  return out ? { x: onCanvas(x - out), y: onCanvas(y - out), w: Math.min(DECK_LIMITS.canvas, w + out * 2), h: Math.min(DECK_LIMITS.canvas, h + out * 2), ...(radius ? { radius: radius + out } : {}) } : {};
}

/** Outlines one after another that are filled the same way, together. */
function runsOf(outlines: PptxOutline[]): PptxOutline[][] {
  const runs: PptxOutline[][] = [];
  for (const one of outlines) {
    if (runs.at(-1)?.[0]!.fill === one.fill) runs.at(-1)!.push(one);
    else runs.push([one]);
  }
  return runs;
}

const TINTS: Record<string, number> = { lighten: 0.4, lightenLess: 0.2, darken: -0.4, darkenLess: -0.2 };
/** A fill lighter or darker, as the sides of a solid shape are. */
function tinted(paint: Paint, tint: PptxOutline["fill"]): Paint {
  const by = TINTS[tint];
  if (!by) return paint;
  const shade = (color: string) => `#${[1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).map((part) => Math.round(by > 0 ? part + (255 - part) * by : part * (1 + by)).toString(16).padStart(2, "0")).join("")}`;
  return { ...paint, fill: shade(paint.fill), ...(paint.gradient ? { gradient: { ...paint.gradient, stops: paint.gradient.stops.map((stop) => ({ ...stop, color: shade(stop.color) })) } } : {}) };
}

/**
 * Words centred in their shape as one block (`anchorCtr`), whatever their own alignment: a single line of them is
 * centred itself. Several lines, or one that wraps, keep their alignment: a block as wide as the shape.
 */
function centredBlock(paragraphs: DeckParagraph[], width: number) {
  const [only] = paragraphs;
  if (!only || paragraphs.length > 1 || only.runs.some((run) => run.text.includes("\n"))) return;
  // A letter is about half as wide as it's high.
  if (only.runs.reduce((sum, run) => sum + run.text.length * (run.size ?? 36) * 0.55, 0) <= width) only.align = "center";
}

/** Words as a text box; the box's own size, colour and font are its first words', which the runs then only repeat where they differ. */
function textBox(paragraphs: DeckParagraph[], at: Placed, extra: TextExtra): DeckElement {
  const words = paragraphs.flatMap((paragraph) => paragraph.runs).filter((run) => run.text.trim());
  const first = words[0];
  const size = first?.size ?? 36;
  const color = first?.color ?? "#000000";
  // A line stands on its box's font too, so one no words use would push its lines apart (issue #863). A font whose
  // name says a weight or a slant is the box's only when it's all the words', or the others would get it.
  const face = first?.font ? deckFont(first.font) : undefined;
  const font = first?.font && (words.every((run) => run.font === first.font) || !(face!.weight || face!.italic || face!.stretch)) ? first.font : undefined;
  const runs = paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map(({ size: own, color: tint, font: named, ...run }): DeckTextRun => ({ ...run, ...(named && named !== font ? { font: named } : {}), ...(own !== undefined && own !== size ? { size: own } : {}), ...(tint && tint !== color ? { color: tint } : {}) })) }));
  return { ...at, id: generateId(ID_PREFIXES.slideElement), kind: "text", paragraphs: runs, size, color, ...(font ? { font } : {}), valign: "top", ...extra };
}

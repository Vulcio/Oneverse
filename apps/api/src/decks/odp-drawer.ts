import { customShape, ellipseLines, fitted, outlineXml, pathLines, placed, plainShape, pointLines, through, transformOf, type OdpLine, type OdpMatrix } from "./odp-geometry.js";
import { fillXml, lineXml, plainFill, shadowXml, unevenGradient } from "./odp-look.js";
import type { OdpTarget } from "./odp-motion.js";
import { fillChange, pictureChange, type OdpPicture, type OdpPictureChange } from "./odp-pictures.js";
import { over, together, type OdpProps, type OdpScope, type OdpStyle, type OdpStyles } from "./odp-styles.js";
import { tableXml, type OdpTemplates } from "./odp-table.js";
import { heightOf, paragraphsXml, paragraphXml, readWords, runLook, runXml, scaled, shrunk, type OdpParagraph } from "./odp-text.js";
import { allOf, childOf, elementsOf, lengthOf, shareOf, type OdpNode } from "./odp-xml.js";
import { escapeXml } from "./ppt-xml.js";
import type { Part } from "./pptx-writer.js";

const EMU_PER_POINT = 12700;
const MOST_DEEP = 20;

/** What a drawer asks the presentation for. */
export interface OdpDeck {
  styles: OdpStyles;
  templates: OdpTemplates;
  size: { width: number; height: number };
  /** Layers that aren't shown. */
  hidden: Set<string>;
  picture: (href: string | undefined) => OdpPicture | null;
  /** A picture's relationship in a part, kept once however it's changed. */
  pictureFor: (part: Part, href: string, changes: (OdpPictureChange | null)[]) => string | null;
  drawnFor: (part: Part, svg: string) => string;
  mediaFor: (part: Part, href: string) => string | null;
  chartFor: (part: Part, href: string) => string | null;
}

/** A shape's box: its middle, its size, its turn (in degrees) and whether it's mirrored; in EMU. */
interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
  turn: number;
  mirrored: boolean;
}

type Box = [number, number, number, number];

/** Draws the shapes of one part (a slide, a layout). */
export class OdpDrawer {
  /** What each of the slide's shapes and paragraphs is called by its animations. */
  readonly targets = new Map<string, OdpTarget>();
  private last = 1;

  constructor(
    private readonly deck: OdpDeck,
    private readonly part: Part,
    private readonly scope: OdpScope,
    /** The colour behind it all, for words that take the one that shows. */
    private readonly behind: string,
    private readonly field: (name: string) => string,
  ) {}

  /** The same part's, for shapes kept in the other file (a master's, on a slide). */
  from(scope: OdpScope): OdpDrawer {
    const other = new OdpDrawer(this.deck, this.part, scope, this.behind, this.field);
    other.last = this.last + 100_000;
    return other;
  }

  background(props: OdpProps): string {
    const { width, height } = this.deck.size;
    return `<p:bg><p:bgPr>${this.fill(props, width, height, "none")}<a:effectLst/></p:bgPr></p:bg>`;
  }

  shapes(nodes: OdpNode[]): string {
    return nodes.map((node) => this.shape(node, 0)?.xml ?? "").join("");
  }

  private shape(node: OdpNode, depth: number): { xml: string; box: Box } | null {
    if (depth > MOST_DEEP || node.attrs["drawooo:display"] === "none" || node.attrs["drawooo:display"] === "printer" || this.deck.hidden.has(node.attrs["draw:layer"] ?? "")) return null;
    switch (node.name) {
      case "draw:g":
      case "draw:a":
        return this.group(node, depth);
      case "draw:frame":
        return this.frame(node);
      case "draw:line":
      case "draw:connector":
      case "draw:measure":
        return this.line(node);
      case "draw:custom-shape":
      case "draw:rect":
      case "draw:ellipse":
      case "draw:circle":
      case "draw:polyline":
      case "draw:polygon":
      case "draw:path":
      case "draw:regular-polygon":
      case "draw:caption":
        return this.drawn(node);
      case "dr3d:scene": {
        // A 3D one isn't drawn: said to be there, so it's counted among what's left out.
        const place = placeOf(node);
        return this.pic(node, place, null, "", "");
      }
      default:
        return null;
    }
  }

  private named(node: OdpNode, paragraphs: OdpParagraph[] = []): string {
    const shape = ++this.last;
    for (const id of [node.attrs["xml:id"], node.attrs["draw:id"]]) if (id) this.targets.set(id, { shape });
    paragraphs.forEach((paragraph, index) => paragraph.ids.forEach((id) => this.targets.set(id, { shape, paragraph: index })));
    return `<p:cNvPr id="${shape}" name="${escapeXml((node.attrs["draw:name"] ?? "").slice(0, 200))}"/>`;
  }

  private group(node: OdpNode, depth: number): { xml: string; box: Box } | null {
    const id = this.named(node);
    const parts = elementsOf(node).flatMap((one) => this.shape(one, depth + 1) ?? []);
    if (!parts.length) return null;
    const box = parts.reduce<Box>((all, { box: one }) => [Math.min(all[0], one[0]), Math.min(all[1], one[1]), Math.max(all[2], one[2]), Math.max(all[3], one[3])], [Infinity, Infinity, -Infinity, -Infinity]).map(Math.round) as Box;
    const [w, h] = [Math.max(1, box[2] - box[0]), Math.max(1, box[3] - box[1])];
    const room = (offset: string, extent: string) => `<a:${offset} x="${box[0]}" y="${box[1]}"/><a:${extent} cx="${w}" cy="${h}"/>`;
    return { xml: `<p:grpSp><p:nvGrpSpPr>${id}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${room("off", "ext")}${room("chOff", "chExt")}</a:xfrm></p:grpSpPr>${parts.map((one) => one.xml).join("")}</p:grpSp>`, box };
  }

  // Looks --------------------------------------------------------------------

  /** A shape's styles, the furthest first. */
  private chain(node: OdpNode): OdpStyle[] {
    const { attrs } = node;
    const own = attrs["presentation:style-name"] ? this.deck.styles.chain("presentation", attrs["presentation:style-name"], this.scope) : this.deck.styles.chain("graphic", attrs["draw:style-name"], this.scope);
    return [...this.deck.styles.usual("graphic"), ...own];
  }

  private fill(props: OdpProps, w: number, h: number, usual: "none" | "solid"): string {
    const see = (shareOf(props["draw:opacity"]) ?? 1) < 1 ? pictureChange({ "draw:image-opacity": props["draw:opacity"]! }) : null;
    const uneven = (props["draw:fill"] ?? usual) === "gradient" || props["draw:opacity-name"] ? unevenGradient(props, this.deck.styles, w, h, this.deck.size.width) : null;
    if (uneven) return `<a:blipFill><a:blip r:embed="${this.deck.drawnFor(this.part, uneven)}"/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`;
    return fillXml(
      props,
      this.deck.styles,
      (href) => {
        const picture = this.deck.picture(href);
        return picture && this.deck.pictureFor(this.part, href, [fillChange(props, picture, w, h, this.deck.size.width), see]);
      },
      usual,
    );
  }

  /** The words in a box, read with its styles. */
  private words(box: OdpNode, chain: OdpStyle[], props: OdpProps, textStyle: string | undefined): OdpParagraph[] {
    const { styles } = this.deck;
    const outline = chain.findIndex((one) => /-outline1$/.test(one.name));
    // All but its colour, which LibreOffice takes from the words' own style alone.
    const paragraph = styles.chain("paragraph", textStyle, this.scope).map((one) => ({ ...one, props: { ...one.props, text: Object.fromEntries(Object.entries(one.props.text ?? {}).filter(([name]) => name !== "fo:color" && name !== "loext:opacity")) } }));
    return readWords(box, styles, {
      scope: this.scope,
      // An outline has a style for each of its levels, under what the shape says itself.
      under: (level) => [...(outline >= 0 && level ? [...chain.slice(0, chain.findIndex((one) => /-outline\d$/.test(one.name))), ...styles.chain("presentation", chain[outline]!.name.replace(/1$/, String(level + 1)), this.scope), ...chain.slice(outline + 1)] : chain), ...paragraph],
      lists: chain.map((one) => one.lists ?? styles.list(one.listName, this.scope)).filter((one) => one).at(-1),
      behind: this.behind,
      field: this.field,
    });
  }

  private readonly link = (address: string) => (/^https?:\/\//i.test(address) ? this.part.rel("hyperlink", address, true) : null);

  // Shapes with words --------------------------------------------------------

  /** A shape with its words, if any. `inside`: how far in from its sides its outline keeps them. */
  private sp(node: OdpNode, place: Place, geometry: string, chain: OdpStyle[], props: OdpProps, options: { usual?: "none" | "solid"; ends?: boolean; inside?: Box | null; words?: OdpNode; fontwork?: boolean } = {}): { xml: string; box: Box } | null {
    const paragraphs = this.words(options.words ?? node, chain, props, node.attrs["draw:text-style-name"]);
    const written = paragraphs.some((one) => one.runs.some((run) => run.text.trim()));
    const kind = options.usual ?? "solid";
    let look = `${this.fill(props, place.w, place.h, kind)}${lineXml(props, this.deck.styles, !!options.ends, kind)}${shadowXml(props)}`;
    let body = "";
    let shown = paragraphs;
    if (written) {
      const text = options.fontwork ? this.fontwork(paragraphs, props, place) : this.body(paragraphs, props, place, options.inside ?? null, node.name === "draw:frame");
      body = `<p:txBody>${text.body}<a:lstStyle/>${paragraphsXml(text.paragraphs, this.link)}</p:txBody>`;
      shown = text.paragraphs;
      if (options.fontwork) look = `<a:noFill/><a:ln><a:noFill/></a:ln>${shadowXml(props)}`;
    } else if (options.fontwork) return null;
    const id = this.named(node, written ? shown : []);
    return { xml: `<p:sp><p:nvSpPr>${id}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrmXml(place)}${geometry}${look}</p:spPr>${body}</p:sp>`, box: boxOf(place) };
  }

  /** How a box holds its words: its margins, where they stand, and their size when they're shrunk to fit. */
  private body(paragraphs: OdpParagraph[], props: OdpProps, { w, h }: { w: number; h: number }, inside: Box | null, frame: boolean): { body: string; paragraphs: OdpParagraph[] } {
    const inset = (side: string) => lengthOf(props[`fo:padding-${side}`]) ?? lengthOf(props["fo:padding"]) ?? 0;
    const sides = [inset("left"), inset("top"), inset("right"), inset("bottom")].map((one, index) => Math.round(one + (inside?.[index] ?? 0)));
    const [left, top, right, bottom] = sides as Box;
    const vertical = props["draw:textarea-vertical-align"];
    const anchor = vertical === "middle" ? "ctr" : vertical === "bottom" ? "b" : "t";
    // A frame of words only takes no second line when it grows with them.
    const wraps = frame ? props["draw:auto-grow-width"] !== "true" || props["fo:wrap-option"] === "wrap" : props["fo:wrap-option"] !== "no-wrap";
    const across = props["draw:textarea-horizontal-align"];
    const [roomW, roomH] = [(w - left - right) / EMU_PER_POINT, (h - top - bottom) / EMU_PER_POINT];
    let words = paragraphs;
    // Words on one line stand where their box puts them, whatever side they'd be on in a longer one.
    if (paragraphs.length === 1 && across && across !== "justify" && (!wraps || widthOf(paragraphs) <= roomW)) words = paragraphs.map((one) => ({ ...one, align: across === "center" ? "ctr" : across === "right" ? "r" : "l" }));
    if (props["draw:fit-to-size"] === "shrink-to-fit" || (props["style:shrink-to-fit"] === "true" && !props["draw:fit-to-size"])) words = scaled(words, shrunk(words, wraps ? roomW : Infinity, roomH));
    else if (props["draw:fit-to-size"] === "true") {
      const [wide, high] = [widthOf(words), heightOf(words, Infinity)];
      words = scaled(words, Math.max(0.05, Math.min(roomW / (wide || 1), roomH / (high || 1), 40)));
    }
    const upright = /^tb/.test(props["style:writing-mode"] ?? "") ? ' vert="eaVert"' : "";
    return { body: `<a:bodyPr wrap="${wraps ? "square" : "none"}" lIns="${left}" tIns="${top}" rIns="${right}" bIns="${bottom}" anchor="${anchor}"${upright}/>`, paragraphs: words };
  }

  /** Words drawn as a shape (Fontwork): given the size that fills it, and its fill as their colour. */
  private fontwork(paragraphs: OdpParagraph[], props: OdpProps, { w, h }: Place): { body: string; paragraphs: OdpParagraph[] } {
    const scale = Math.max(0.05, Math.min(w / EMU_PER_POINT / (widthOf(paragraphs) || 1), h / EMU_PER_POINT / (heightOf(paragraphs, Infinity) || 1), 100));
    const color = plainFill(props, this.deck.styles);
    const own = scaled(paragraphs, scale).map((one) => ({ ...one, align: "ctr" as const, runs: one.runs.map((run) => ({ ...run, look: { ...run.look, ...(color ? { color } : {}) } })) }));
    return { body: '<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/>', paragraphs: own };
  }

  private drawn(node: OdpNode): { xml: string; box: Box } | null {
    if (node.attrs["presentation:placeholder"] === "true") return null;
    const chain = this.chain(node);
    const props = together(chain, "graphic");
    const place = placeOf(node);
    const { w, h } = place;
    const outline = (lines: OdpLine[], filled = lines.some((line) => line.closed)) => {
      const [only] = lines;
      // One straight line stays one: it's what may have arrows at its ends.
      if (lines.length === 1 && only!.steps.length === 1 && !only!.steps[0]!.by && !only!.closed) return this.segment(node, chain, props, turned(only!.start, place), turned(only!.steps[0]!.to, place));
      return this.sp(node, place, outlineXml([{ lines, filled, stroked: true }], w, h), chain, props, { ends: !filled });
    };
    switch (node.name) {
      case "draw:custom-shape": {
        const geometry = childOf(node, "draw:enhanced-geometry");
        const shape = geometry && customShape(geometry, w, h);
        const plain = plainShape(node);
        const drawn = plain || !shape ? presetXml(plain ?? "rect") : outlineXml(shape.outlines, w, h);
        return this.sp(node, place, drawn, chain, props, { inside: shape?.text ?? null, ends: true, fontwork: geometry?.attrs["draw:text-path"] === "true" });
      }
      case "draw:ellipse":
      case "draw:circle": {
        const kind = node.attrs["draw:kind"] ?? "full";
        const angle = (name: string) => Number.parseFloat(node.attrs[name] ?? "0") || 0;
        const inside: Box = [w * 0.146, h * 0.146, w * 0.146, h * 0.146];
        if (kind === "full") return this.sp(node, place, presetXml("ellipse"), chain, props, { inside });
        return this.sp(node, place, outlineXml([{ lines: ellipseLines(kind, angle("draw:start-angle"), angle("draw:end-angle"), w, h), filled: kind !== "arc", stroked: true }], w, h), chain, props, { inside, ends: kind === "arc" });
      }
      case "draw:path":
        return outline(fitted(pathLines(node.attrs["svg:d"] ?? ""), node.attrs["svg:viewBox"], w, h));
      case "draw:polyline":
      case "draw:polygon":
        return outline(fitted(pointLines(node.attrs["draw:points"] ?? "", node.name === "draw:polygon"), node.attrs["svg:viewBox"], w, h));
      case "draw:regular-polygon": {
        const corners = Math.max(3, Math.min(100, Number(node.attrs["draw:corners"]) || 3));
        const sharp = node.attrs["draw:concave"] === "true" ? 1 - (shareOf(node.attrs["draw:sharpness"]) ?? 0) : 1;
        const all = node.attrs["draw:concave"] === "true" ? corners * 2 : corners;
        const points = Array.from({ length: all }, (_, index) => {
          const [angle, far] = [(index / all) * 2 * Math.PI - Math.PI / 2, all !== corners && index % 2 ? sharp : 1];
          return `${(w / 2) * (1 + Math.cos(angle) * far)},${(h / 2) * (1 + Math.sin(angle) * far)}`;
        });
        return outline(pointLines(points.join(" "), true));
      }
      default:
        return this.sp(node, place, cornered(node.attrs["draw:corner-radius"], w, h), chain, props);
    }
  }

  // Lines --------------------------------------------------------------------

  private segment(node: OdpNode, chain: OdpStyle[], props: OdpProps, [x1, y1]: [number, number], [x2, y2]: [number, number]): { xml: string; box: Box } | null {
    const [w, h] = [Math.abs(x2 - x1), Math.abs(y2 - y1)];
    const flips = `${x2 < x1 ? ' flipH="1"' : ""}${y2 < y1 ? ' flipV="1"' : ""}`;
    const box: Box = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    const id = this.named(node);
    const words = this.words(node, chain, props, node.attrs["draw:text-style-name"]);
    const line = `<p:cxnSp><p:nvCxnSpPr>${id}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flips}><a:off x="${Math.round(box[0])}" y="${Math.round(box[1])}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>${presetXml("line")}${lineXml(props, this.deck.styles, true)}${shadowXml(props)}</p:spPr></p:cxnSp>`;
    if (!words.some((one) => one.runs.some((run) => run.text.trim()))) return { xml: line, box };
    // A line's own words, on its middle.
    const middle = [(x1 + x2) / 2, (y1 + y2) / 2] as const;
    return { xml: `${line}<p:sp><p:nvSpPr><p:cNvPr id="${++this.last}" name=""/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrmXml({ x: middle[0], y: middle[1], w: Math.max(w, 360000), h: Math.max(h, 360000), turn: 0, mirrored: false })}${presetXml("rect")}<a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/><a:lstStyle/>${paragraphsXml(words.map((one) => ({ ...one, align: "ctr" as const })), this.link)}</p:txBody></p:sp>`, box };
  }

  private line(node: OdpNode): { xml: string; box: Box } | null {
    const chain = this.chain(node);
    const props = together(chain, "graphic");
    const matrix = transformOf(node.attrs["draw:transform"], (value) => lengthOf(value) ?? 0);
    const at = (name: string) => lengthOf(node.attrs[`svg:${name}`]) ?? 0;
    const [from, to] = [through(matrix, [at("x1"), at("y1")]), through(matrix, [at("x2"), at("y2")])];
    const kind = node.attrs["draw:type"] ?? "standard";
    if (node.name !== "draw:connector" || kind === "line") return this.segment(node, chain, props, from, to);
    // The way it goes was kept with it, in hundredths of a millimetre from where it starts.
    const way = pathLines(node.attrs["svg:d"] ?? "");
    const start = way[0]?.start;
    if (!start) return this.segment(node, chain, props, from, to);
    const lines = placed(way, ([x, y]) => [from[0] + (x - start[0]) * 360, from[1] + (y - start[1]) * 360]);
    const points = lines.flatMap((line) => [line.start, ...line.steps.flatMap((step) => [step.to, ...(step.by ?? [])])]);
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
    const box: Box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const [w, h] = [box[2] - box[0], box[3] - box[1]];
    const [only] = lines;
    // Steps all along one line are one.
    if (lines.length === 1 && !only!.steps.some((step) => step.by) && Math.min(w, h) < 800) return this.segment(node, chain, props, only!.start, only!.steps.at(-1)!.to);
    const place = { x: (box[0] + box[2]) / 2, y: (box[1] + box[3]) / 2, w, h, turn: 0, mirrored: false };
    // Three steps square to one another is what a .pptx has a connector for, arrows and all.
    const bent = only!.steps.length === 3 && !only!.steps.some((step) => step.by) && Math.abs(only!.start[1] - only!.steps[0]!.to[1]) < 400 && Math.abs(only!.steps[1]!.to[0] - only!.steps[0]!.to[0]) < 400 && Math.abs(only!.steps[1]!.to[1] - only!.steps[2]!.to[1]) < 400 && w > 0;
    if (bent) {
      const end = only!.steps[2]!.to;
      const share = Math.round((Math.abs(only!.steps[0]!.to[0] - only!.start[0]) / Math.abs(end[0] - only!.start[0] || 1)) * 100000);
      if (share <= 100000 && Math.abs(end[0] - only!.start[0]) > w - 400) {
        const flips = `${end[0] < only!.start[0] ? ' flipH="1"' : ""}${end[1] < only!.start[1] ? ' flipV="1"' : ""}`;
        return { xml: `<p:cxnSp><p:nvCxnSpPr>${this.named(node)}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flips}><a:off x="${Math.round(box[0])}" y="${Math.round(box[1])}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm><a:prstGeom prst="bentConnector3"><a:avLst><a:gd name="adj1" fmla="val ${share}"/></a:avLst></a:prstGeom>${lineXml(props, this.deck.styles, true)}</p:spPr></p:cxnSp>`, box };
      }
    }
    return this.sp(node, place, outlineXml([{ lines: placed(lines, ([x, y]) => [x - box[0], y - box[1]]), filled: false, stroked: true }], w, h), chain, { ...props, "draw:fill": "none" }, { ends: true });
  }

  // Frames -------------------------------------------------------------------

  private frame(node: OdpNode): { xml: string; box: Box } | null {
    if (node.attrs["presentation:placeholder"] === "true") return null;
    const chain = this.chain(node);
    const props = together(chain, "graphic");
    const place = placeOf(node);
    const inside = elementsOf(node);
    const box = inside.find((one) => one.name === "draw:text-box");
    if (box) return this.sp(node, place, cornered(box.attrs["draw:corner-radius"], place.w, place.h), chain, props, { words: box });

    const image = inside.filter((one) => one.name === "draw:image").map((one) => one.attrs["xlink:href"]).find((href) => this.deck.picture(href));
    const table = inside.find((one) => one.name === "table:table");
    if (table) {
      const xml = tableXml(table, place.w, place.h, this.deck.styles, this.scope, this.deck.templates, (cell, cellChain, cellProps) => paragraphsXml(this.words(cell, [...this.deck.styles.usual("graphic"), ...cellChain], cellProps, undefined), this.link));
      return this.graphic(node, place, "http://schemas.openxmlformats.org/drawingml/2006/table", xml);
    }
    const object = inside.find((one) => one.name === "draw:object")?.attrs["xlink:href"];
    const chart = object && this.deck.chartFor(this.part, object);
    if (chart) return this.graphic(node, place, "http://schemas.openxmlformats.org/drawingml/2006/chart", `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${chart}"/>`);

    const look = `${this.fill(props, place.w, place.h, "none")}${lineXml(props, this.deck.styles, false, "none")}${shadowXml(props)}`;
    const picture = this.deck.picture(image);
    const media = inside.find((one) => one.name === "draw:plugin")?.attrs["xlink:href"];
    const rel = image ? this.deck.pictureFor(this.part, image, [media ? null : pictureChange(props)]) : null;
    if (media) {
      const file = this.deck.mediaFor(this.part, media);
      if (file) return this.pic(node, place, rel, "", look, file);
    }
    if (!inside.some((one) => /^draw:(image|object|object-ole|plugin|applet|floating-frame)$/.test(one.name))) return null;
    // Cut on each side by a length of the picture as it was made.
    const cut = /rect\(([^)]*)\)/.exec(props["fo:clip"] ?? "")?.[1]?.trim().split(/[\s,]+/).map((value) => lengthOf(value) ?? 0);
    let crop = "";
    if (cut?.length === 4 && picture?.size && cut.some((one) => one)) {
      const [w, h] = picture.size;
      const share = (value: number, whole: number) => Math.round((value / whole) * 100000);
      const [top, right, bottom, left] = [share(cut[0]!, h), share(cut[1]!, w), share(cut[2]!, h), share(cut[3]!, w)];
      if (left + right < 99000 && top + bottom < 99000) crop = `<a:srcRect l="${left}" t="${top}" r="${right}" b="${bottom}"/>`;
    }
    const mirror = props["style:mirror"] ?? "none";
    const flipped = /horizontal/.test(mirror) !== /vertical/.test(mirror);
    return this.pic(node, { ...place, mirrored: place.mirrored !== flipped, turn: place.turn + (/vertical/.test(mirror) ? 180 : 0) }, rel, crop, look);
  }

  /** A picture, or a video or sound with a picture of it. One with none that can be read is still said to be there, so it's counted among what's left out. */
  private pic(node: OdpNode, place: Place, rel: string | null, crop: string, look: string, media?: string): { xml: string; box: Box } {
    const held = media ? `<p:nvPr><a:videoFile r:link="${media}"/></p:nvPr>` : "<p:nvPr/>";
    return { xml: `<p:pic><p:nvPicPr>${this.named(node)}<p:cNvPicPr/>${held}</p:nvPicPr><p:blipFill><a:blip r:embed="${rel ?? "none"}"/>${crop}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrmXml(place)}${presetXml("rect")}${look}</p:spPr></p:pic>`, box: boxOf(place) };
  }

  private graphic(node: OdpNode, place: Place, kind: string, xml: string): { xml: string; box: Box } {
    const box = boxOf(place);
    return { xml: `<p:graphicFrame><p:nvGraphicFramePr>${this.named(node)}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${Math.round(box[0])}" y="${Math.round(box[1])}"/><a:ext cx="${Math.round(place.w)}" cy="${Math.round(place.h)}"/></p:xfrm><a:graphic><a:graphicData uri="${kind}">${xml}</a:graphicData></a:graphic></p:graphicFrame>`, box };
  }

  /** A master's place for a title or an outline: where it is, and how its words look at each level. */
  holder(node: OdpNode, type: "title" | "body" | "subTitle"): string {
    const chain = this.chain(node);
    const props = together(chain, "graphic");
    const place = placeOf(node);
    const { body } = this.body([], props, place, null, true);
    // What each level looks like, read as words typed at it would be.
    const typed = Array.from({ length: type === "title" ? 1 : 9 }, (_, level) => {
      const words: OdpNode = { name: "text:p", attrs: {}, children: ["x"] };
      const nested = Array.from({ length: type === "title" ? 0 : level + 1 }).reduce<OdpNode>((one) => ({ name: "text:list", attrs: {}, children: [{ name: "text:list-item", attrs: {}, children: [one] }] }), words);
      return this.words({ name: "draw:text-box", attrs: {}, children: [nested] }, chain, props, node.attrs["draw:text-style-name"])[0]!;
    });
    const levels = typed.map((one, level) => paragraphXml(one, `a:lvl${level + 1}pPr`, runXml(one.runs[0]?.look ?? one.end, "a:defRPr"))).join("");
    return `<p:sp><p:nvSpPr>${this.named(node)}<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="${type}"${type === "title" ? "" : ' idx="1"'}/></p:nvPr></p:nvSpPr><p:spPr>${xfrmXml(place)}${presetXml("rect")}${this.fill(props, place.w, place.h, "none")}${lineXml(props, this.deck.styles, false, "none")}</p:spPr><p:txBody>${body}<a:lstStyle>${levels}</a:lstStyle><a:p>${runXml(typed[0]!.end, "a:endParaRPr")}</a:p></p:txBody></p:sp>`;
  }

  /** The look words have in a style of the presentation family (its title's, say). */
  look(name: string) {
    return runLook([...this.deck.styles.usual("graphic"), ...this.deck.styles.chain("presentation", name, this.scope)].reduce<OdpProps>((all, one) => over(all, one.props.text), {}), this.deck.styles, { behind: this.behind });
  }
}

const presetXml = (kind: string) => `<a:prstGeom prst="${kind}"><a:avLst/></a:prstGeom>`;

/** A rectangle, its corners round or not. */
function cornered(radius: string | undefined, w: number, h: number): string {
  const round = lengthOf(radius) ?? 0;
  if (round <= 0) return presetXml("rect");
  return `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.min(50000, Math.round((round / (Math.min(w, h) || 1)) * 100000))}"/></a:avLst></a:prstGeom>`;
}

/** Where a shape is: its box as it's said, moved and turned as it says next. */
function placeOf(node: OdpNode): Place {
  const said = (name: string) => lengthOf(node.attrs[`svg:${name}`]) ?? 0;
  const around = node.name === "draw:circle" && !node.attrs["svg:width"];
  const [w, h] = around ? [said("r") * 2, said("r") * 2] : [Math.abs(said("width")), Math.abs(said("height"))];
  const matrix: OdpMatrix = transformOf(node.attrs["draw:transform"], (value) => lengthOf(value) ?? 0);
  const [x, y] = around ? [said("cx") - w / 2, said("cy") - h / 2] : [said("x"), said("y")];
  const middle = through(matrix, [x + w / 2, y + h / 2]);
  const [a, b, c, d] = matrix;
  const across = Math.hypot(a, b) || 1;
  const area = a * d - b * c;
  const mirrored = area < 0;
  return { x: middle[0], y: middle[1], w: w * across, h: (h * Math.abs(area)) / across, turn: (Math.atan2(mirrored ? -b : b, mirrored ? -a : a) * 180) / Math.PI, mirrored };
}

const boxOf = ({ x, y, w, h }: Place): Box => [x - w / 2, y - h / 2, x + w / 2, y + h / 2];

/** A point in a shape's box, where it is on the slide. */
function turned([px, py]: [number, number], { x, y, w, h, turn, mirrored }: Place): [number, number] {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  const [dx, dy] = [(px - w / 2) * (mirrored ? -1 : 1), py - h / 2];
  return [x + dx * cos - dy * sin, y + dx * sin + dy * cos];
}

function xfrmXml(place: Place): string {
  const turn = Math.round(((((place.turn % 360) + 360) % 360) * 60000) % 21600000);
  const [left, top] = boxOf(place);
  return `<a:xfrm${turn ? ` rot="${turn}"` : ""}${place.mirrored ? ' flipH="1"' : ""}><a:off x="${Math.round(left)}" y="${Math.round(top)}"/><a:ext cx="${Math.round(place.w)}" cy="${Math.round(place.h)}"/></a:xfrm>`;
}

/** About how wide the longest of the paragraphs is on one line, in points: as wide a box as takes no second line. */
function widthOf(paragraphs: OdpParagraph[]): number {
  let [least, most] = [1, 20_000];
  const one = heightOf(paragraphs, Infinity);
  for (let step = 0; step < 18; step++) {
    const middle = (least + most) / 2;
    if (heightOf(paragraphs, middle) > one + 0.01) least = middle;
    else most = middle;
  }
  return most;
}

/** Every shape on a page, those in groups too. */
export const everyShape = (nodes: OdpNode[]): OdpNode[] => nodes.flatMap((node) => [node, ...(node.name === "draw:g" || node.name === "draw:a" ? everyShape(elementsOf(node)) : [])]);
/** Whether a shape has words that change with the slide: its number, its footer. */
export const hasField = (node: OdpNode) => ["text:page-number", "presentation:footer", "presentation:date-time", "presentation:header"].some((name) => allOf(node, name).length > 0);

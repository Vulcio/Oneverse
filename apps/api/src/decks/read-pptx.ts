import { DECK_LIMITS, deckFont, deckYouTubeLink, newDeckSlide, type DeckColor, type DeckElement, type DeckGradient, type DeckLeftOut, type DeckLeftOutPlace, type DeckLineEnd, type DeckParagraph, type DeckShadow, type DeckSlide, type DeckTextRun } from "@oneverse/core";
import { generateId, ID_PREFIXES } from "@oneverse/core";
import { parse as parseHtml, type HTMLElement, type Node as HtmlNode } from "node-html-parser";
import type { Element as PptxElement, Fill, Slide as PptxSlide } from "pptxtojson/dist/index.js";
import { pptxMediaType } from "./deck-files.js";
import { chartElements, type PptxChart } from "./pptx-chart.js";
import { LINE_BREAK, markedLook, markedPictures, PARAGRAPH_MARK, type ParagraphMark } from "./pptx-lists.js";
import { SHADOW_MARK } from "./pptx-shadows.js";
import { isSignFont, signsOf } from "./symbol-fonts.js";

/**
 * A PowerPoint's slides made into a deck's (Oneverse Slides, issue #647), from
 * what pptxtojson reads: text boxes keep their words and looks (runs, lists,
 * alignment), shapes their colours, pictures their place, slides their
 * backgrounds and notes; charts are drawn from their figures as shapes and
 * words (pptx-chart.ts); videos and sounds it holds play as ours (issue #722).
 * What a deck can't hold yet (other kinds of chart, diagrams' own drawing,
 * a video or sound a browser can't play, or one only linked to) is counted,
 * not guessed at.
 *
 * Places come in points on the PowerPoint's page; they're scaled into the
 * deck's canvas and centred when the shapes differ.
 */
export interface PptxPlacement {
  /** Canvas units per PowerPoint point. */
  scale: number;
  /** Where the PowerPoint's page starts on the canvas (letterboxed when the shapes differ). */
  x: number;
  y: number;
}

/** How pptxtojson reads a file: PowerPoint's single line is 1.2 times the size, and room above and below in percent is of that line (issue #863). */
export const PPTX_READING = { imageMode: "base64", videoMode: "none", audioMode: "none", singleLineSpacingFactor: 1.2 } as const;

/** What wasn't brought in, by kind: the import's summary. */
export type PptxLeftOut = DeckLeftOut;

export function pptxPlacement(page: { width: number; height: number }, canvas: { width: number; height: number }): PptxPlacement {
  const scale = Math.min(canvas.width / page.width, canvas.height / page.height);
  return { scale, x: (canvas.width - page.width * scale) / 2, y: (canvas.height - page.height * scale) / 2 };
}

/** The pictures a slide shows (its own and its layout's), as data addresses: stored once each before the slide is made. */
export function pptxPictures(slide: PptxSlide): string[] {
  const found = new Set<string>();
  const fill = (value: Fill | null | undefined) => {
    if (value?.type === "image" && value.value.base64) found.add(value.value.base64);
  };
  const walk = (elements: PptxElement[]) => {
    for (const element of elements) {
      if (element.type === "image" && element.base64) found.add(element.base64);
      if (element.type === "math" && element.picBase64) found.add(element.picBase64);
      if (element.type === "shape" || element.type === "text") fill(element.fill);
      if (element.type === "group" || element.type === "diagram") walk(element.elements);
    }
  };
  fill(slide.fill);
  walk([...slide.layoutElements, ...slide.elements]);
  return [...found];
}

/** The pictures a slide's lists have as bullets (issue #865), by their names in the package: stored once each, before the slide is made. */
export function pptxBullets(slide: PptxSlide): string[] {
  const walk = (elements: PptxElement[]): string[] =>
    elements.flatMap((element) => {
      if (element.type === "group" || element.type === "diagram") return walk(element.elements);
      if (element.type === "table") return element.data.flat().flatMap((cell) => markedPictures(cell.text));
      return element.type === "text" || element.type === "shape" ? markedPictures(element.content) : [];
    });
  return [...new Set(walk([...slide.layoutElements, ...slide.elements]))];
}

/** The videos and sounds a slide holds (issue #722), by their names in the package: stored once each, before the slide is made. Linked ones and those a browser can't play aren't. */
export function pptxMedia(slide: PptxSlide): string[] {
  const found = new Set<string>();
  const walk = (elements: PptxElement[]) => {
    for (const element of elements) {
      if ((element.type === "video" || element.type === "audio") && embedded(element.ref) && pptxMediaType(element.ref)) found.add(element.ref);
      if (element.type === "group" || element.type === "diagram") walk(element.elements);
    }
  };
  walk(slide.elements);
  return [...found];
}

/** A video's or sound's name in the package (`ppt/media/media1.mp4`); not an address it's linked to. */
const embedded = (ref: string | undefined): ref is string => !!ref && /^ppt\//.test(ref);

/**
 * One PowerPoint slide as a deck's: `fileOf` gives the deck's file for a
 * picture's data address (stored already), or nothing when it couldn't be.
 */
/** At most this many shapes and words for one chart: a busier one is left out (counted), to keep within a slide's elements. */
const CHART_ELEMENTS = 160;

export function slideFromPptx(slide: PptxSlide, place: PptxPlacement, fileOf: (dataUrl: string) => string | undefined, source: { name: string; page: number }, leftOut: PptxLeftOut = {}, places: DeckLeftOutPlace[] = [], shapes?: Map<string, string[]>): DeckSlide {
  const spots: Omit<DeckLeftOutPlace, "slideId">[] = [];
  /** Counted, and where when it had a box (issue #683). */
  const count = (kind: keyof PptxLeftOut, by = 1, at?: { x: number; y: number; w: number; h: number }) => {
    leftOut[kind] = (leftOut[kind] ?? 0) + by;
    spots.push(at ? { kind, x: at.x, y: at.y, w: at.w, h: at.h } : { kind });
  };
  const elements: DeckElement[] = [];
  const u = (points: number) => Math.round(points * place.scale * 100) / 100;
  const canvas = (value: number) => Math.max(-DECK_LIMITS.canvas, Math.min(DECK_LIMITS.canvas, Math.round(value)));
  /** Its place on the canvas, turned and mirrored as it is; text is never mirrored (upside down is turned instead). */
  const box = (element: { left: number; top: number; width: number; height: number; rotate?: number; isFlipH?: boolean; isFlipV?: boolean }, frame: Frame, mirror = true) => {
    // In a turned or mirrored group: its middle placed by the group, its own turn and mirroring added to the group's.
    const flipH = !!element.isFlipH !== frame.mirrorH;
    const flipV = !!element.isFlipV !== frame.mirrorV;
    const own = (element.rotate ?? 0) * (frame.mirrorH !== frame.mirrorV ? -1 : 1);
    const flip = mirror ? `${flipH ? "h" : ""}${flipV ? "v" : ""}` : "";
    const turn = turned(frame.angle + own + (!mirror && flipV ? 180 : 0));
    const [cx, cy] = frame.place(element.left + element.width / 2, element.top + element.height / 2);
    return {
      id: generateId(ID_PREFIXES.slideElement),
      x: canvas(place.x + (cx - element.width / 2) * place.scale),
      y: canvas(place.y + (cy - element.height / 2) * place.scale),
      w: Math.min(DECK_LIMITS.canvas, Math.max(0, Math.round(element.width * place.scale))),
      h: Math.min(DECK_LIMITS.canvas, Math.max(0, Math.round(element.height * place.scale))),
      ...(turn ? { rotate: turn } : {}),
      ...(flip ? { flip: flip as "h" | "v" | "hv" } : {}),
    };
  };

  /** Words as a text box; `defaults` the look its runs take where they don't say (a table cell's). */
  const text = (html: string, at: ReturnType<typeof box>, extra: Partial<Extract<DeckElement, { kind: "text" }>> = {}, defaults: { color?: DeckColor; bold?: boolean } = {}) => {
    const paragraphs = paragraphsFromHtml(html, place.scale, () => count("text", 1, at)).map((paragraph) => withBullet(paragraph, fileOf)).map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map((run) => ({ ...run, color: run.color ?? defaults.color, bold: run.bold ?? defaults.bold })).map((run) => Object.fromEntries(Object.entries(run).filter(([, value]) => value !== undefined)) as DeckTextRun) }));
    if (!paragraphs.some((paragraph) => paragraph.runs.some((run) => run.text.trim()))) return;
    elements.push(textBox(paragraphs, at, extra));
  };

  const walk = (list: PptxElement[], frame: Frame, own = false) => {
    // In the order they're stacked on the slide (pptxtojson lists pictures apart from the rest).
    const stacked = list.every((element) => typeof (element as { order?: unknown }).order === "number") ? [...list].sort((a, b) => (a as { order: number }).order - (b as { order: number }).order) : list;
    for (const element of stacked) {
      const from = elements.length;
      one(element, frame, own);
      // The elements a slide's own shape became, for its animations (issue #652).
      const id = (element as { id?: unknown }).id;
      if (own && shapes && typeof id === "string" && id && elements.length > from) shapes.set(id, [...(shapes.get(id) ?? []), ...elements.slice(from).map((made) => made.id)]);
      // What pairs them with the slide before's in a Morph (issue #652): a shape's name, or any "!!" one PowerPoint forces a pair with.
      const name = nameOf(element);
      if (name) for (const made of elements.slice(from)) if (!made.morph && (made.kind === "shape" || name.startsWith("!!"))) made.morph = name.slice(0, DECK_LIMITS.name);
    }
  };

  const one = (element: PptxElement, frame: Frame, own: boolean) => {
    switch (element.type) {
      case "group":
      case "diagram":
        // A group's (and a diagram's) parts are placed in it.
        walk(element.elements, inGroup(frame, element), own);
        break;
      case "image": {
        const file = fileOf(element.base64);
        const shaped = element.geom === "ellipse" ? { round: true } : element.geom === "roundRect" ? { radius: Math.round(Math.min(element.width, element.height) * place.scale * 0.1667) } : {};
        const crop = cropOf(element.rect);
        if (file) elements.push({ ...box(element, frame), kind: "picture", file, fit: "fill", ...shaped, ...(crop ? { crop } : {}) });
        else count("pictures", 1, box(element, frame));
        break;
      }
      case "math": {
        const file = element.picBase64 ? fileOf(element.picBase64) : undefined;
        if (file) elements.push({ ...box(element, frame), kind: "picture", file, fit: "contain" });
        else if (element.text) elements.push(textBox([{ runs: [{ text: element.text }] }], box(element, frame), {}));
        else count("elements", 1, box(element, frame));
        break;
      }
      case "table":
        table(element, frame);
        break;
      case "chart": {
        // Drawn from its figures as the deck's own shapes and words (columns, bars, lines, pies); another kind counted.
        const at = box(element, frame);
        const drawn = chartElements(element as unknown as PptxChart, at);
        if (drawn && drawn.length <= CHART_ELEMENTS) elements.push(...drawn);
        else count("charts", 1, at);
        break;
      }
      case "video":
      case "audio": {
        // A video or sound it holds plays as ours (issue #722), each as it's set to in its timing (pptx-motion.ts).
        const type = embedded(element.ref) ? pptxMediaType(element.ref) : null;
        const file = type ? fileOf(element.ref) : undefined;
        if (type && file) {
          elements.push(type.kind === "video" ? { ...box(element, frame), kind: "video", file, fit: "contain", loop: false, muted: false } : { ...box(element, frame), kind: "sound", file, loop: false });
          break;
        }
        // An online video (PowerPoint's Insert > Online Video): a YouTube one plays from YouTube (issue #688); others are counted.
        const online = element.type === "video" && element.ref ? deckYouTubeLink(element.ref) : null;
        if (online) elements.push({ ...box(element, frame), kind: "youtube", video: online.video, ...(online.start ? { start: online.start } : {}), loop: false, muted: false });
        else count("media", 1, box(element, frame));
        break;
      }
      case "shape":
      case "text": {
        const at = box(element, frame);
        const words = box(element, frame, false);
        const inset = element.textInset;
        const textAt = inset ? { ...words, x: words.x + Math.round(u(inset.l)), y: words.y + Math.round(u(inset.t)), w: Math.max(0, words.w - Math.round(u(inset.l + inset.r))), h: Math.max(0, words.h - Math.round(u(inset.t + inset.b))) } : { ...words };
        const geometry = element.type === "shape" ? element.shapType : "rect";
        const gradient = gradientOf(element.fill);
        const fill = gradient ? gradientColor(gradient) : fillColor(element.fill);
        const see = gradient ? 1 : fillOpacity(element.fill);
        const picture = element.fill?.type === "image" ? fileOf(element.fill.value.base64) : undefined;
        const dash = element.borderType === "dashed" ? ("dash" as const) : element.borderType === "dotted" ? ("dot" as const) : undefined;
        const stroke: { stroke?: DeckColor; strokeWidth?: number; dash?: "dash" | "dot" } = element.borderWidth > 0 && hex(element.borderColor) ? { stroke: hex(element.borderColor)!, strokeWidth: Math.max(1, Math.round(u(element.borderWidth))), ...(dash ? { dash } : {}) } : {};
        const hasText = !!element.content && /\S/.test(htmlText(element.content));
        const valign = element.vAlign === "mid" ? "middle" : element.vAlign === "down" ? "bottom" : "top";
        const drawn = element.type === "shape" ? pathOf(element) : undefined;
        const shadow = shadowOf(element, words.rotate ?? 0, place.scale);
        const before = elements.length;
        if (picture) {
          // A shape filled with a picture: the picture stretched over its box, cut to its outline.
          const cut = geometry === "ellipse" ? { round: true } : geometry === "roundRect" ? { radius: Math.round(Math.min(at.w, at.h) * 0.1667) } : geometry !== "rect" && drawn ? drawn : {};
          // A picture made a shape before reading (pptx-prepare.ts) carries its crop in its name.
          const marked = element.type === "shape" ? /^oneverse:crop (-?\d+) (-?\d+) (-?\d+) (-?\d+)$/.exec(nameOf(element)) : null;
          const crop = marked ? cropOf({ l: Number(marked[1]) / 1000, t: Number(marked[2]) / 1000, r: Number(marked[3]) / 1000, b: Number(marked[4]) / 1000 }) : undefined;
          elements.push({ ...at, kind: "picture", file: picture, fit: "fill", ...cut, ...(crop ? { crop } : {}) });
        }
        const shape = drawn && geometry !== "rect" && geometry !== "ellipse" && shapeKind(geometry) !== "line" ? null : shapeKind(geometry);
        const solid = element.type === "shape" && element.strokeOnly ? undefined : fill;
        const ends = element.type === "shape" ? { start: lineEnd(element.headEnd), end: lineEnd(element.tailEnd) } : {};
        if (stroke.stroke && /^(bent|curved)Connector[2-5]$/.test(geometry)) {
          // An elbow connector, drawn as its straight parts.
          const parts = elbow(at, element.type === "shape" ? (element.keypoints?.adj1 ?? 1) / 2 : 0.5);
          parts.forEach((part, index) => elements.push({ ...part, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "line", ...stroke, ...(index === 0 && ends.start ? { start: ends.start } : {}), ...(index === parts.length - 1 && ends.end ? { end: ends.end } : {}) }));
        } else if (fill || stroke.stroke) {
          if (shape === "line") elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape, ...stroke, stroke: stroke.stroke ?? fill, strokeWidth: stroke.strokeWidth ?? 2, ...(ends.start ? { start: ends.start } : {}), ...(ends.end ? { end: ends.end } : {}) });
          else if (shape) for (const look of looks(fill, see, stroke, gradient)) elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape, ...look, ...(geometry === "roundRect" ? { radius: Math.round(Math.min(at.w, at.h) * 0.1667) } : {}) });
          else if (drawn) {
            // Any other shape (an arrow, a star, a rounded box, a drawn one): its outline as PowerPoint draws it.
            for (const look of looks(solid, see, stroke, solid ? gradient : undefined)) elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "path", ...drawn, ...look });
          } else {
            // A shape the deck can't draw: its box, so its colour and words stay.
            elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "rect", ...(fill ? { fill } : {}), ...(gradient ? { gradient } : {}), ...(see < 1 && !stroke.stroke ? { opacity: see } : {}), ...stroke });
            count("shapes", 1, at);
          }
        }
        // Thrown by what it's drawn as: a see-through fill under its line, once; an elbow's parts, each.
        if (shadow) for (const made of /onnector/.test(geometry) ? elements.slice(before) : elements.slice(before, before + 1)) made.shadow = shadow;
        // With nothing behind them, by its words; else those have their own.
        const wordsShadow = (elements.length === before || !(fill || picture) ? shadow : undefined) ?? wordShadow(element.content, place.scale);
        if (hasText) text(element.content, { ...textAt, id: generateId(ID_PREFIXES.slideElement) }, { valign, ...(element.wrap === false ? { nowrap: true } : {}), ...(wordsShadow ? { shadow: wordsShadow } : {}) });
        break;
      }
    }
  };

  /** A table, its cells as text boxes on their colours, framed by their lines. */
  const table = (element: Extract<PptxElement, { type: "table" }>, frame: Frame) => {
    const rows = element.data.length;
    const columns = Math.max(0, ...element.data.map((row) => row.length));
    if (!rows || !columns) return;
    const widths = element.colWidths.length === columns && element.colWidths.every((w) => w > 0) ? element.colWidths : Array<number>(columns).fill(element.width / columns);
    const heights = element.rowHeights.length === rows && element.rowHeights.every((h) => h > 0) ? element.rowHeights : Array<number>(rows).fill(element.height / rows);
    let top = element.top;
    element.data.forEach((row, r) => {
      let left = element.left;
      row.forEach((cell, c) => {
        const width = widths.slice(c, c + (cell.colSpan ?? 1)).reduce((sum, w) => sum + w, 0);
        const height = heights.slice(r, r + (cell.rowSpan ?? 1)).reduce((sum, h) => sum + h, 0);
        if (!cell.hMerge && !cell.vMerge) {
          const at = box({ left, top, width, height }, frame);
          const fill = hex(cell.fillColor);
          const sides = (["top", "right", "bottom", "left"] as const).map((side) => {
            const line = cell.borders?.[side];
            const stroke = line && line.borderWidth > 0 ? hex(line.borderColor) : undefined;
            return stroke ? { stroke, strokeWidth: Math.max(1, Math.round(u(line!.borderWidth))) } : undefined;
          });
          const framed = sides.every((side) => side && side.stroke === sides[0]!.stroke && side.strokeWidth === sides[0]!.strokeWidth);
          if (fill || framed) elements.push({ ...at, kind: "shape", shape: "rect", ...(fill ? { fill } : {}), ...(framed ? sides[0]! : {}) });
          if (!framed) {
            const edges = [
              { x: at.x, y: at.y, w: at.w, h: 0 },
              { x: at.x + at.w, y: at.y, w: 0, h: at.h },
              { x: at.x, y: at.y + at.h, w: at.w, h: 0 },
              { x: at.x, y: at.y, w: 0, h: at.h },
            ];
            sides.forEach((side, index) => {
              if (side) elements.push({ ...edges[index]!, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "line", ...side });
            });
          }
          text(cell.text, { ...at, id: generateId(ID_PREFIXES.slideElement), x: at.x + Math.round(u(5)), w: Math.max(0, at.w - Math.round(u(10))) }, { valign: cell.vAlign === "mid" ? "middle" : cell.vAlign === "down" ? "bottom" : "top" }, { color: hex(cell.fontColor), bold: cell.fontBold || undefined });
        }
        left += widths[c] ?? 0;
      });
      top += heights[r] ?? 0;
    });
  };

  walk(slide.layoutElements ?? [], SLIDE_FRAME);
  walk(slide.elements ?? [], SLIDE_FRAME, true);
  const kept = elements.slice(0, DECK_LIMITS.elements);
  if (elements.length > kept.length) count("elements", elements.length - kept.length);

  const background = slide.fill?.type === "image" ? fileOf(slide.fill.value.base64) : undefined;
  const made = newDeckSlide({
    background: { color: fillColor(slide.fill) ?? (background ? "#000000" : "#ffffff"), ...(gradientOf(slide.fill) ? { gradient: gradientOf(slide.fill) } : {}), fit: "cover", ...(background ? { file: background, kind: "picture" as const } : {}) },
    elements: kept,
    notes: htmlText(slide.note ?? "").slice(0, DECK_LIMITS.notes),
    source: { kind: "pptx", name: source.name.slice(0, 200), page: source.page },
  });
  places.push(...spots.map((spot) => ({ ...spot, slideId: made.id })));
  return made;
}

/** A paragraph whose bullet is a picture of the package's, with the deck's file for it: without one, a plain bullet. */
function withBullet(paragraph: DeckParagraph, fileOf: (ref: string) => string | undefined): DeckParagraph {
  if (!paragraph.marker?.file) return paragraph;
  const { marker: said, ...rest } = paragraph;
  const { file, ...marker } = said!;
  const kept = fileOf(file!);
  return kept ? { ...rest, marker: { ...marker, file: kept } } : Object.keys(marker).length ? { ...rest, marker } : rest;
}

function textBox(paragraphs: DeckParagraph[], at: { id: string; x: number; y: number; w: number; h: number; rotate?: number }, extra: Partial<Extract<DeckElement, { kind: "text" }>>): DeckElement {
  // The box's own size, colour and font: its first words', which the runs then only repeat where they differ.
  const words = paragraphs.flatMap((paragraph) => paragraph.runs).filter((run) => run.text.trim());
  const first = words[0];
  const size = first?.size ?? 36;
  const color = first?.color ?? "#000000";
  // A line stands on its box's font too, so one no words use would push its lines apart (issue #863). A font whose
  // name says a weight or a slant is the box's only when it's all the words', or the others would get it.
  const face = first?.font ? deckFont(first.font) : undefined;
  const font = first?.font && (words.every((run) => run.font === first.font) || !(face!.weight || face!.italic || face!.stretch)) ? first.font : undefined;
  const runs = paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map(({ size: own, color: tint, font: named, ...run }): DeckTextRun => ({ ...run, ...(named && named !== font ? { font: named } : {}), ...(own !== undefined && own !== size ? { size: own } : {}), ...(tint && tint !== color ? { color: tint } : {}) })) }));
  return { ...at, kind: "text", paragraphs: runs, size, color, ...(font ? { font } : {}), valign: "top", ...extra };
}

/** A shape's outline as SVG path data in its own box, when pptxtojson drew one a deck can hold. */
function pathOf(element: Extract<PptxElement, { type: "shape" }>): { path: string; pathBox: [number, number] } | undefined {
  const w = element.pathViewBox?.width ?? element.width;
  const h = element.pathViewBox?.height ?? element.height;
  const path = element.path ? compactPath(element.path, Math.max(w, h)) : undefined;
  if (!path || path.length > DECK_LIMITS.path || !/^[MLHVCSQTAZmlhvcsqtaz0-9.,eE+\-\s]*$/.test(path) || !(w > 0) || !(h > 0)) return undefined;
  return { path, pathBox: [Math.round(w * 100) / 100, Math.round(h * 100) / 100] };
}

/** A path written shorter: its numbers rounded to a two-thousandth of its box (finer than a screen shows), its spaces trimmed. */
export function compactPath(path: string, size: number): string {
  const decimals = Math.max(0, Math.min(6, Math.ceil(Math.log10(2000 / Math.max(size, 1e-6)))));
  return path
    .replace(/-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/gi, (number) => String(Math.round(Number(number) * 10 ** decimals) / 10 ** decimals))
    .replace(/\s+/g, " ")
    .replace(/ ?([MLHVCSQTAZ]) ?/gi, "$1")
    .trim();
}

/**
 * Where a group puts what's in it: a point in the group's own room on the
 * slide (in points), and the turn and mirroring it adds.
 */
interface Frame {
  place: (x: number, y: number) => [number, number];
  angle: number;
  mirrorH: boolean;
  mirrorV: boolean;
}
const SLIDE_FRAME: Frame = { place: (x, y) => [x, y], angle: 0, mirrorH: false, mirrorV: false };

/** A group's frame inside its parent's: its parts mirrored, then turned, about its middle. */
function inGroup(parent: Frame, group: { left: number; top: number; width: number; height: number; rotate?: number; isFlipH?: boolean; isFlipV?: boolean }): Frame {
  const cx = group.left + group.width / 2;
  const cy = group.top + group.height / 2;
  const angle = (((group.rotate ?? 0) % 360) * Math.PI) / 180;
  return {
    place: (x, y) => {
      let px = group.left + x;
      let py = group.top + y;
      if (group.isFlipH) px = 2 * cx - px;
      if (group.isFlipV) py = 2 * cy - py;
      const dx = px - cx;
      const dy = py - cy;
      return parent.place(cx + dx * Math.cos(angle) - dy * Math.sin(angle), cy + dx * Math.sin(angle) + dy * Math.cos(angle));
    },
    angle: parent.angle + (group.rotate ?? 0) * (parent.mirrorH !== parent.mirrorV ? -1 : 1),
    mirrorH: parent.mirrorH !== !!group.isFlipH,
    mirrorV: parent.mirrorV !== !!group.isFlipV,
  };
}

/** Degrees between -180 and 180; 0 for none. */
export function turned(degrees: number): number {
  if (!Number.isFinite(degrees)) return 0;
  const once = ((degrees % 360) + 360) % 360;
  return Math.round((once > 180 ? once - 360 : once) * 100) / 100;
}

type Placed = { x: number; y: number; w: number; h: number; rotate?: number; flip?: "h" | "v" | "hv" };

/**
 * An elbow connector's three straight parts, on the canvas: across to `bend`
 * (a share of its width), down, across to its end; mirrored and turned about
 * its middle as the connector is. Each part a line from one corner of its box
 * to the other (mirrored when it rises).
 */
export function elbow(at: Placed, bend: number): Placed[] {
  const middle = Math.max(0, Math.min(1, Number.isFinite(bend) ? bend : 0.5));
  const cx = at.x + at.w / 2;
  const cy = at.y + at.h / 2;
  const angle = ((at.rotate ?? 0) * Math.PI) / 180;
  const point = (px: number, py: number) => {
    let x = at.flip?.includes("h") ? at.w - px : px;
    let y = at.flip?.includes("v") ? at.h - py : py;
    x += at.x - cx;
    y += at.y - cy;
    return { x: cx + x * Math.cos(angle) - y * Math.sin(angle), y: cy + x * Math.sin(angle) + y * Math.cos(angle) };
  };
  const corners = [point(0, 0), point(at.w * middle, 0), point(at.w * middle, at.h), point(at.w, at.h)];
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

/** An element's name in the PowerPoint, without the shadow put in it. */
const nameOf = (element: PptxElement) => {
  const { name } = element as { name?: unknown };
  return typeof name === "string" ? name.replace(SHADOW_MARK, "").trim() : "";
};

/** A shadow a deck can hold: a point is `scale` of its units. */
function shadowAt(color: DeckColor, alpha: number, blur: number, x: number, y: number, scale: number): DeckShadow {
  const units = (points: number, most: number) => Math.max(-most, Math.min(most, Math.round(points * scale * 10) / 10));
  return { color, alpha: Math.round(alpha * 100) / 100, blur: units(blur, 500), x: units(x, 1000), y: units(y, 1000) };
}

/** The shadow in an element's name (pptx-shadows.ts), its way on the slide: one that turns with its shape turned as it is. */
function shadowOf(element: PptxElement, turn: number, scale: number): DeckShadow | undefined {
  const [, color, alpha, blur, x, y, turns] = SHADOW_MARK.exec(String((element as { name?: unknown }).name ?? "")) ?? [];
  if (!color) return undefined;
  const angle = turns === "1" ? (turn * Math.PI) / 180 : 0;
  const [across, down] = [Number(x) / 12700, Number(y) / 12700];
  return shadowAt(color, Number(alpha), Number(blur) / 12700, across * Math.cos(angle) - down * Math.sin(angle), across * Math.sin(angle) + down * Math.cos(angle), scale);
}

/** The shadow a box's first words have. */
function wordShadow(html: string | undefined, scale: number): DeckShadow | undefined {
  const [, x, y, blur, value] = /text-shadow:\s*(-?[\d.e-]+)pt\s+(-?[\d.e-]+)pt\s+(?:([\d.e-]+)pt)?\s*(#[0-9a-f]+|rgba?\([^)]*\))/i.exec(html ?? "") ?? [];
  const color = hex(value);
  return color && (Number(x) || Number(y) || Number(blur)) ? shadowAt(color, alphaOf(value), Number(blur ?? 0), Number(x), Number(y), scale) : undefined;
}

/** A shape's fill and line: one drawing, or a see-through fill under a solid line as two (a deck's opacity is the whole element's). */
function looks(fill: DeckColor | undefined, see: number, stroke: { stroke?: DeckColor; strokeWidth?: number; dash?: "dash" | "dot" }, gradient?: DeckGradient) {
  if (see >= 1) return [{ ...(fill ? { fill } : {}), ...(fill && gradient ? { gradient } : {}), ...stroke }];
  if (!stroke.stroke) return [{ ...(fill ? { fill, opacity: see } : {}) }];
  return [...(fill ? [{ fill, opacity: see }] : []), stroke];
}

/** The part of a picture shown, from PowerPoint's crop (in percent of each side); none when it's whole. */
export function cropOf(rect: { t?: number; b?: number; l?: number; r?: number } | undefined): { l: number; t: number; r: number; b: number } | undefined {
  if (!rect) return undefined;
  const side = (value: number | undefined) => Math.max(-1, Math.min(0.99, Math.round(((value ?? 0) / 100) * 10000) / 10000));
  const crop = { l: side(rect.l), t: side(rect.t), r: side(rect.r), b: side(rect.b) };
  // Cut away entirely, it shows nothing to place: left whole.
  if (crop.l + crop.r >= 0.99 || crop.t + crop.b >= 0.99) return undefined;
  return crop.l || crop.t || crop.r || crop.b ? crop : undefined;
}

const END_SIZES = { sm: "small", med: "medium", lg: "large" } as const;

/** An arrowhead (or other mark) at a line's end, as PowerPoint names it; none for a plain end. */
export function lineEnd(end: { type: string; width?: string; length?: string } | undefined): DeckLineEnd | undefined {
  if (!end || !["arrow", "triangle", "stealth", "diamond", "oval"].includes(end.type)) return undefined;
  return { kind: end.type as DeckLineEnd["kind"], width: END_SIZES[end.width as keyof typeof END_SIZES] ?? "medium", length: END_SIZES[end.length as keyof typeof END_SIZES] ?? "medium" };
}

/** A shape PowerPoint names, as one a deck draws; null for the rest. */
function shapeKind(geometry: string): "rect" | "ellipse" | "line" | null {
  if (["rect", "roundRect", "snip1Rect", "flowChartProcess", "flowChartAlternateProcess"].includes(geometry)) return "rect";
  if (["ellipse", "flowChartConnector"].includes(geometry)) return "ellipse";
  if (geometry === "line" || geometry.endsWith("Connector1") || geometry.startsWith("straightConnector")) return "line";
  return null;
}

/** How much a fill's colour shows (its alpha), 1 when it's solid. */
function fillOpacity(fill: Fill | null | undefined): number {
  const value = fill?.type === "color" ? fill.value : fill?.type === "gradient" ? fill.value.colors[0]?.color : undefined;
  return alphaOf(value);
}

/** A CSS colour's alpha: #rrggbbaa or rgba(); 1 for the rest. */
export function alphaOf(value: string | undefined | null): number {
  const css = value?.trim().toLowerCase() ?? "";
  const long = /^#[0-9a-f]{6}([0-9a-f]{2})$/.exec(css);
  if (long) return Math.round((parseInt(long[1]!, 16) / 255) * 100) / 100;
  const rgba = /^rgba\([^)]*[\s,/]([\d.]+)(%?)\s*\)$/.exec(css);
  if (rgba) return Math.max(0, Math.min(1, parseFloat(rgba[1]!) / (rgba[2] ? 100 : 1)));
  return 1;
}

/** A fill as one colour: a gradient's first, a pattern's foreground; none for a picture or no fill. */
function fillColor(fill: Fill | null | undefined): DeckColor | undefined {
  if (!fill) return undefined;
  if (fill.type === "color") return hex(fill.value);
  if (fill.type === "gradient") return hex(fill.value.colors[0]?.color);
  if (fill.type === "pattern") return hex(fill.value.foregroundColor);
  return undefined;
}

/** A gradient fill as the deck's: PowerPoint's angle (90 = top to bottom) as CSS's, each stop with its own transparency. */
export function gradientOf(fill: Fill | null | undefined): DeckGradient | undefined {
  if (fill?.type !== "gradient") return undefined;
  const stops = fill.value.colors
    .map((stop) => {
      const color = hex(opaque(stop.color));
      const alpha = alphaOf(stop.color);
      const at = Math.max(0, Math.min(1, (parseFloat(String(stop.pos)) || 0) / 100));
      return color ? { at: Math.round(at * 1000) / 1000, color, ...(alpha < 1 ? { alpha } : {}) } : undefined;
    })
    .filter((stop) => stop !== undefined)
    .sort((a, b) => a.at - b.at)
    .slice(0, 10);
  if (stops.length < 2) return undefined;
  const radial = fill.value.path && fill.value.path !== "line";
  const angle = ((((fill.value.rot ?? 0) + 90) % 360) + 360) % 360;
  return radial ? { kind: "radial", angle: 180, stops } : { kind: "linear", angle, stops };
}

/** The colour standing for a gradient where one colour is needed (the editor's swatch): its first stop that shows. */
function gradientColor(gradient: DeckGradient): DeckColor {
  return (gradient.stops.find((stop) => (stop.alpha ?? 1) > 0) ?? gradient.stops[0]!).color;
}

/** A CSS colour without its alpha, so a see-through stop keeps its colour. */
function opaque(value: string | undefined): string | undefined {
  const long = /^(#[0-9a-f]{6})[0-9a-f]{2}$/i.exec(value?.trim() ?? "");
  if (long) return long[1];
  return value?.replace(/^rgba\((\s*\d+[\s,]+\d+[\s,]+\d+)[\s,/]+[\d.]+%?\s*\)$/i, "rgb($1)");
}

/** A CSS colour as #rrggbb: #rgb, #rrggbb, #rrggbbaa (fully transparent: none), rgb()/rgba(). Null for anything else. */
export function hex(value: string | undefined | null): DeckColor | undefined {
  if (!value) return undefined;
  const css = value.trim().toLowerCase();
  let match = /^#([0-9a-f]{3})$/.exec(css);
  if (match) return `#${[...match[1]!].map((c) => c + c).join("")}`;
  match = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(css);
  if (match) return match[2] === "00" ? undefined : `#${match[1]}`;
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(css);
  if (rgb) {
    if (rgb[4] !== undefined && parseFloat(rgb[4]) === 0) return undefined;
    return `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}`;
  }
  return undefined;
}

/** Plain text from pptxtojson's HTML: a line per paragraph. */
export function htmlText(html: string): string {
  return paragraphsFromHtml(html, 1)
    .map((paragraph) => paragraph.runs.map((run) => run.text).join(""))
    .join("\n")
    .trim();
}

const styleOf = (element: HTMLElement): Record<string, string> =>
  Object.fromEntries(
    (element.getAttribute("style") ?? "")
      .split(";")
      .map((part) => part.split(":"))
      .filter((pair) => pair.length >= 2)
      .map(([key, ...rest]) => [key!.trim().toLowerCase(), rest.join(":").trim()]),
  );

/**
 * pptxtojson's HTML for a text box as a deck's paragraphs: each <p> or <li>
 * one, its runs from the spans' looks (bold, italic, underline, colour, size in
 * points scaled to the canvas, font, link); <br> a line break in its paragraph.
 */
export function paragraphsFromHtml(html: string, scale: number, onCut: () => void = () => undefined): DeckParagraph[] {
  const root = parseHtml(html, { blockTextElements: {} });
  const paragraphs: DeckParagraph[] = [];
  const blocks = (node: { childNodes: HtmlNode[] }, list: DeckParagraph["list"] | undefined, level: number) => {
    for (const child of node.childNodes) {
      if (!isElement(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        const type = (styleOf(child)["list-style-type"] ?? "").toLowerCase();
        blocks(child, tag === "ol" || /decimal|alpha|roman|number/.test(type) ? "number" : "bullet", list ? level + 1 : 0);
      } else if (tag === "p" || tag === "li" || tag === "div") {
        paragraphs.push(paragraph(child, tag === "li" ? list : undefined, level));
        // The points under a point are lists inside it.
        for (const under of child.childNodes) if (isElement(under) && /^[uo]l$/i.test(under.tagName)) blocks({ childNodes: [under] }, list, level);
      } else blocks(child, list, level);
    }
  };
  const paragraph = (element: HTMLElement, list: DeckParagraph["list"] | undefined, level: number): DeckParagraph => {
    // A list item's looks are on the paragraph inside it.
    const inner = element.tagName.toLowerCase() === "li" ? element.childNodes.find((child): child is HTMLElement => isElement(child) && child.tagName.toLowerCase() === "p") : undefined;
    const look = { ...styleOf(element), ...(inner ? styleOf(inner) : {}) };
    const align = look["text-align"];
    const runs: DeckTextRun[] = [];
    let mark: ParagraphMark | null = null;
    const inline = (node: HtmlNode, look: Omit<DeckTextRun, "text">) => {
      if (!isElement(node)) {
        let words = decode(node.rawText).replaceAll(LINE_BREAK, "\n");
        const before = runs[runs.length - 1];
        // The end of a line of words is as big as they are; an empty line is its own break's size.
        if (words.startsWith("\n") && before && !before.text.endsWith("\n")) {
          before.text += "\n";
          words = words.slice(1);
        }
        // What pptxtojson fills a last empty line with says no look: the words' before.
        if (words && before && !Object.keys(look).length) look = { ...before, text: undefined } as Omit<DeckTextRun, "text">;
        // What preparePptx wrote before the paragraph's words of its indents, its bullet and its tabs.
        const found = PARAGRAPH_MARK.exec(words);
        if (found) {
          mark = { settings: found[1]!, sign: look.font && isSignFont(look.font) ? (signsOf(look.font, found[2]!) ?? "•") : found[2]!, written: found[2]!, color: look.color };
          words = words.slice(found[0].length);
        }
        const signs = words && look.font ? signsOf(look.font, words) : null;
        if (words) runs.push(signs === null ? { ...look, text: words } : { ...look, font: undefined, text: signs });
        return;
      }
      const tag = node.tagName.toLowerCase();
      if (tag === "br") {
        if (runs.length) runs[runs.length - 1]!.text += "\n";
        else runs.push({ ...look, text: "\n" });
        return;
      }
      if (tag === "ul" || tag === "ol") return;
      const css = styleOf(node);
      const next = { ...look };
      if (tag === "b" || tag === "strong" || /bold|[6-9]00/.test(css["font-weight"] ?? "")) next.bold = true;
      if (tag === "i" || tag === "em" || css["font-style"] === "italic") next.italic = true;
      if (tag === "u" || /underline/.test(css["text-decoration"] ?? css["text-decoration-line"] ?? "")) next.underline = true;
      const color = hex(css.color);
      if (color) next.color = color;
      // Outlined words with no fill: marked as all but see-through by preparePptx (outlines()).
      const outline = alphaOf(css.color) === 0 ? hex(opaque(css.color)) : undefined;
      if (outline) next.outline = outline;
      const size = /^([\d.]+)pt$/.exec(css["font-size"] ?? "");
      if (size) next.size = Math.max(1, Math.min(1000, Math.round(parseFloat(size[1]!) * scale * 10) / 10));
      const font = css["font-family"]?.split(",")[0]?.replace(/["']/g, "").trim();
      if (font) next.font = font.slice(0, 80);
      const spacing = /^(-?[\d.]+)pt$/.exec(css["letter-spacing"] ?? "");
      if (spacing) next.letterSpacing = Math.max(-100, Math.min(200, Math.round(parseFloat(spacing[1]!) * scale * 10) / 10));
      if (css["vertical-align"] === "super" || css["vertical-align"] === "sub") next.script = css["vertical-align"];
      const href = tag === "a" ? node.getAttribute("href") : undefined;
      if (href && /^https?:\/\//.test(href)) next.link = href.slice(0, 500);
      for (const child of node.childNodes) inline(child, next);
    };
    for (const child of element.childNodes) inline(child, {});
    const merged = runs.reduce<DeckTextRun[]>((all, run) => {
      const last = all[all.length - 1];
      if (last && sameLook(last, run)) last.text += run.text;
      else all.push({ ...run });
      return all;
    }, []);
    const kept = merged.slice(0, DECK_LIMITS.runs).map((run) => ({ ...run, text: run.text.slice(0, DECK_LIMITS.text) }));
    if (merged.length > kept.length) onCut();
    // Times the size already (`PPTX_READING`); spacing in points is exact, whatever the words' size.
    const height = look["line-height"]?.trim() ?? "";
    const points = /^([\d.]+)pt$/.exec(height);
    const lineExact = points ? Math.max(1, Math.min(2000, Math.round(parseFloat(points[1]!) * scale * 10) / 10)) : undefined;
    const lineHeight = /^[\d.]+$/.test(height) ? parseFloat(height) : undefined;
    const room = (value: string | undefined) => {
      const found = /^([\d.]+)pt$/.exec(value?.trim() ?? "");
      const units = found ? Math.round(parseFloat(found[1]!) * scale) : 0;
      return units > 0 ? Math.min(1000, units) : undefined;
    };
    const marked = mark && markedLook(mark, scale, kept.find((run) => run.text.trim())?.size);
    const spaceBefore = room(look["margin-top"]);
    const spaceAfter = room(look["margin-bottom"]);
    return {
      runs: kept.length ? kept : [{ text: "" }],
      ...(lineHeight && Number.isFinite(lineHeight) ? { lineHeight: Math.round(Math.max(0.5, Math.min(4, lineHeight)) * 100) / 100 } : {}),
      ...(lineExact ? { lineExact } : {}),
      ...(spaceBefore ? { spaceBefore } : {}),
      ...(spaceAfter ? { spaceAfter } : {}),
      ...(align === "center" || align === "right" || align === "justify" ? { align } : {}),
      ...(marked ?? (list ? { list, ...(level ? { level: Math.min(8, level) } : {}) } : {})),
    };
  };
  blocks(root, undefined, 0);
  // Words outside any paragraph: one paragraph of them.
  if (!paragraphs.length && root.text.trim()) paragraphs.push(paragraph(root, undefined, 0));
  const kept = paragraphs.slice(0, DECK_LIMITS.paragraphs);
  if (paragraphs.length > kept.length) onCut();
  return kept;
}

const isElement = (node: HtmlNode): node is HTMLElement => node.nodeType === 1;
const sameLook = (a: DeckTextRun, b: DeckTextRun) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color && a.size === b.size && a.font === b.font && a.link === b.link && a.letterSpacing === b.letterSpacing && a.outline === b.outline && a.script === b.script;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => (code[0] === "#" ? String.fromCodePoint(code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)) : (ENTITIES[code.toLowerCase()] ?? whole)));

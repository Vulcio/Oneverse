import { DECK_LIMITS, newDeckSlide, type DeckColor, type DeckElement, type DeckParagraph, type DeckSlide, type DeckTextRun } from "@oneverse/core";
import { generateId, ID_PREFIXES } from "@oneverse/core";
import { parse as parseHtml, type HTMLElement, type Node as HtmlNode } from "node-html-parser";
import type { Element as PptxElement, Fill, Slide as PptxSlide } from "pptxtojson/dist/index.js";

/**
 * A PowerPoint's slides made into a deck's (Oneverse Slides, issue #647), from
 * what pptxtojson reads: text boxes keep their words and looks (runs, lists,
 * alignment), shapes their colours, pictures their place, slides their
 * backgrounds and notes. What a deck can't hold yet (charts, diagrams' own
 * drawing, video and sound, a table's lines) is counted, not guessed at.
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

/** What wasn't brought in, by kind: the import's summary. */
export type PptxLeftOut = Partial<Record<"charts" | "media" | "pictures" | "shapes" | "tables" | "elements" | "text", number>>;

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

/**
 * One PowerPoint slide as a deck's: `fileOf` gives the deck's file for a
 * picture's data address (stored already), or nothing when it couldn't be.
 */
export function slideFromPptx(slide: PptxSlide, place: PptxPlacement, fileOf: (dataUrl: string) => string | undefined, source: { name: string; page: number }, leftOut: PptxLeftOut = {}): DeckSlide {
  const count = (kind: keyof PptxLeftOut, by = 1) => {
    leftOut[kind] = (leftOut[kind] ?? 0) + by;
  };
  const elements: DeckElement[] = [];
  const u = (points: number) => Math.round(points * place.scale * 100) / 100;
  const box = (element: { left: number; top: number; width: number; height: number; rotate?: number }, ox: number, oy: number) => ({
    id: generateId(ID_PREFIXES.slideElement),
    x: Math.round(place.x + (ox + element.left) * place.scale),
    y: Math.round(place.y + (oy + element.top) * place.scale),
    w: Math.max(0, Math.round(element.width * place.scale)),
    h: Math.max(0, Math.round(element.height * place.scale)),
    ...(element.rotate ? { rotate: ((element.rotate % 360) + 360) % 360 > 180 ? (element.rotate % 360) - 360 : element.rotate % 360 } : {}),
  });

  const text = (html: string, at: ReturnType<typeof box>, extra: Partial<Extract<DeckElement, { kind: "text" }>> = {}) => {
    const paragraphs = paragraphsFromHtml(html, place.scale, () => count("text"));
    if (!paragraphs.some((paragraph) => paragraph.runs.some((run) => run.text.trim()))) return;
    elements.push(textBox(paragraphs, at, extra));
  };

  const walk = (list: PptxElement[], ox: number, oy: number) => {
    for (const element of list) {
      switch (element.type) {
        case "group":
        case "diagram":
          // A group's (and a diagram's) parts are placed in it.
          walk(element.elements, ox + element.left, oy + element.top);
          break;
        case "image": {
          const file = fileOf(element.base64);
          if (file) elements.push({ ...box(element, ox, oy), kind: "picture", file, fit: "fill" });
          else count("pictures");
          break;
        }
        case "math": {
          const file = element.picBase64 ? fileOf(element.picBase64) : undefined;
          if (file) elements.push({ ...box(element, ox, oy), kind: "picture", file, fit: "contain" });
          else if (element.text) elements.push(textBox([{ runs: [{ text: element.text }] }], box(element, ox, oy), {}));
          else count("elements");
          break;
        }
        case "table":
          table(element, ox, oy);
          break;
        case "chart":
          count("charts");
          break;
        case "video":
        case "audio":
          count("media");
          break;
        case "shape":
        case "text": {
          const at = box(element, ox, oy);
          const inset = element.textInset;
          const textAt = inset ? { ...at, x: at.x + Math.round(u(inset.l)), y: at.y + Math.round(u(inset.t)), w: Math.max(0, at.w - Math.round(u(inset.l + inset.r))), h: Math.max(0, at.h - Math.round(u(inset.t + inset.b))) } : at;
          const geometry = element.type === "shape" ? element.shapType : "rect";
          const fill = fillColor(element.fill);
          const picture = element.fill?.type === "image" ? fileOf(element.fill.value.base64) : undefined;
          const stroke = element.borderWidth > 0 && hex(element.borderColor) ? { stroke: hex(element.borderColor)!, strokeWidth: Math.max(1, Math.round(u(element.borderWidth))) } : {};
          const hasText = !!element.content && /\S/.test(htmlText(element.content));
          const valign = element.vAlign === "mid" ? "middle" : element.vAlign === "down" ? "bottom" : "top";
          if (picture) elements.push({ ...at, kind: "picture", file: picture, fit: "cover" });
          const shape = shapeKind(geometry);
          if (fill || stroke.stroke) {
            if (shape) elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape, ...(fill && shape !== "line" ? { fill } : {}), ...(shape === "line" ? { stroke: stroke.stroke ?? fill, strokeWidth: stroke.strokeWidth ?? 2 } : stroke), ...(geometry === "roundRect" ? { radius: Math.round(Math.min(at.w, at.h) * 0.1667) } : {}) });
            else {
              // A shape the deck can't draw yet (an arrow, a star…): its box, so its colour and words stay.
              elements.push({ ...at, id: generateId(ID_PREFIXES.slideElement), kind: "shape", shape: "rect", ...(fill ? { fill } : {}), ...stroke });
              count("shapes");
            }
          }
          if (hasText) text(element.content, { ...textAt, id: generateId(ID_PREFIXES.slideElement) }, { valign });
          break;
        }
      }
    }
  };

  /** A table, its cells as text boxes on their colours (its lines left out for now). */
  const table = (element: Extract<PptxElement, { type: "table" }>, ox: number, oy: number) => {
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
          const at = box({ left, top, width, height }, ox, oy);
          const fill = hex(cell.fillColor);
          if (fill) elements.push({ ...at, kind: "shape", shape: "rect", fill });
          text(cell.text, { ...at, id: generateId(ID_PREFIXES.slideElement), x: at.x + Math.round(u(5)), w: Math.max(0, at.w - Math.round(u(10))) }, { valign: cell.vAlign === "mid" ? "middle" : cell.vAlign === "down" ? "bottom" : "top" });
        }
        left += widths[c] ?? 0;
      });
      top += heights[r] ?? 0;
    });
    count("tables");
  };

  walk(slide.layoutElements ?? [], 0, 0);
  walk(slide.elements ?? [], 0, 0);
  const kept = elements.slice(0, DECK_LIMITS.elements);
  if (elements.length > kept.length) count("elements", elements.length - kept.length);

  const background = slide.fill?.type === "image" ? fileOf(slide.fill.value.base64) : undefined;
  return newDeckSlide({
    background: { color: fillColor(slide.fill) ?? (background ? "#000000" : "#ffffff"), fit: "cover", ...(background ? { file: background, kind: "picture" as const } : {}) },
    elements: kept,
    notes: htmlText(slide.note ?? "").slice(0, DECK_LIMITS.notes),
    source: { kind: "pptx", name: source.name.slice(0, 200), page: source.page },
  });
}

function textBox(paragraphs: DeckParagraph[], at: { id: string; x: number; y: number; w: number; h: number; rotate?: number }, extra: Partial<Extract<DeckElement, { kind: "text" }>>): DeckElement {
  // The box's own size and colour: its first words', which the runs then only repeat where they differ.
  const first = paragraphs.flatMap((paragraph) => paragraph.runs).find((run) => run.text.trim());
  const size = first?.size ?? 36;
  const color = first?.color ?? "#000000";
  const runs = paragraphs.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map(({ size: own, color: tint, ...run }): DeckTextRun => ({ ...run, ...(own !== undefined && own !== size ? { size: own } : {}), ...(tint && tint !== color ? { color: tint } : {}) })) }));
  return { ...at, kind: "text", paragraphs: runs, size, color, valign: "top", ...extra };
}

/** A shape PowerPoint names, as one a deck draws; null for the rest. */
function shapeKind(geometry: string): "rect" | "ellipse" | "line" | null {
  if (["rect", "roundRect", "snip1Rect", "flowChartProcess", "flowChartAlternateProcess"].includes(geometry)) return "rect";
  if (["ellipse", "flowChartConnector"].includes(geometry)) return "ellipse";
  if (geometry === "line" || geometry.endsWith("Connector1") || geometry.startsWith("straightConnector")) return "line";
  return null;
}

/** A fill as one colour: a gradient's first, a pattern's foreground; none for a picture or no fill. */
function fillColor(fill: Fill | null | undefined): DeckColor | undefined {
  if (!fill) return undefined;
  if (fill.type === "color") return hex(fill.value);
  if (fill.type === "gradient") return hex(fill.value.colors[0]?.color);
  if (fill.type === "pattern") return hex(fill.value.foregroundColor);
  return undefined;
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
  const blocks = (node: HtmlNode, list: DeckParagraph["list"] | undefined, level: number) => {
    for (const child of node.childNodes) {
      if (!isElement(child)) continue;
      const tag = child.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        const type = (styleOf(child)["list-style-type"] ?? "").toLowerCase();
        blocks(child, tag === "ol" || /decimal|alpha|roman|number/.test(type) ? "number" : "bullet", list ? level + 1 : 0);
      } else if (tag === "p" || tag === "li" || tag === "div") paragraphs.push(paragraph(child, tag === "li" ? list : undefined, level));
      else blocks(child, list, level);
    }
  };
  const paragraph = (element: HTMLElement, list: DeckParagraph["list"] | undefined, level: number): DeckParagraph => {
    const align = styleOf(element)["text-align"];
    const runs: DeckTextRun[] = [];
    const inline = (node: HtmlNode, look: Omit<DeckTextRun, "text">) => {
      if (!isElement(node)) {
        const words = decode(node.rawText);
        if (words) runs.push({ ...look, text: words });
        return;
      }
      const tag = node.tagName.toLowerCase();
      if (tag === "br") {
        runs.push({ ...look, text: "\n" });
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
      const size = /^([\d.]+)pt$/.exec(css["font-size"] ?? "");
      if (size) next.size = Math.max(1, Math.min(1000, Math.round(parseFloat(size[1]!) * scale * 10) / 10));
      const font = css["font-family"]?.split(",")[0]?.replace(/["']/g, "").trim();
      if (font) next.font = font.slice(0, 80);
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
    return {
      runs: kept.length ? kept : [{ text: "" }],
      ...(align === "center" || align === "right" || align === "justify" ? { align } : {}),
      ...(list ? { list, ...(level ? { level: Math.min(8, level) } : {}) } : {}),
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
const sameLook = (a: DeckTextRun, b: DeckTextRun) => a.bold === b.bold && a.italic === b.italic && a.underline === b.underline && a.color === b.color && a.size === b.size && a.font === b.font && a.link === b.link;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => (code[0] === "#" ? String.fromCodePoint(code[1]?.toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)) : (ENTITIES[code.toLowerCase()] ?? whole)));

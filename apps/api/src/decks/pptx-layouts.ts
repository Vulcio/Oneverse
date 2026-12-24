import { DeckElementSchema, DeckLayoutSchema, generateId, ID_PREFIXES, type DeckElement, type DeckLayout } from "@oneverse/core";
import { childOf, elementsOf, type XmlNode } from "./office-xml.js";
import type { PptxDeck, PptxSlide } from "./pptx-deck.js";
import type { PptxPart } from "./pptx-parts.js";
import { plainWords } from "./pptx-text.js";
import { slideFromPptx, type PptxPlacement } from "./read-pptx.js";

/** A slide layout a PowerPoint's slides use (issue #720): a slide made from it, each placeholder filled with its prompt. */
export interface PptxLayout {
  /** Its name in PowerPoint ("Title and Content"). */
  name: string;
  slide: PptxSlide;
  /** Its placeholders, by the shape id they're drawn with: words to type, or a picture to put. */
  holders: Map<string, { kind: "text" | "picture"; prompt: string }>;
}

/** The most layouts brought in from one PowerPoint. */
const MOST_LAYOUTS = 20;
/** Placeholders a slide made from the layout fills in; the date, footer and slide number are left to the layout's own. */
const FILLED = new Set(["title", "ctrTitle", "subTitle", "body", "obj", "pic", "tbl", "chart", "media", "clipArt", "dgm"]);
/** PowerPoint's own prompts for a master's placeholders, in the languages it's most used in here. */
const MASTER_PROMPT = /^(click to|cliquez pour|haga clic|klicken sie|fare clic|clique para|klik om)|\b(master|masque|patrón|patron|masters?)\b/i;
const PROMPTS: Record<string, string> = { title: "Title", ctrTitle: "Title", subTitle: "Subtitle", body: "Text", obj: "Text" };

const node = (name: string, children: XmlNode["children"] = [], attrs: XmlNode["attrs"] = {}): XmlNode => ({ name, attrs, children });

/** The layouts a PowerPoint's slides use, each ready to be drawn. */
export async function pptxLayouts(deck: PptxDeck): Promise<PptxLayout[]> {
  const parts = (await deck.layouts()).slice(0, MOST_LAYOUTS);
  return Promise.all(parts.map((part, index) => layoutSlide(deck, part, index)));
}

async function layoutSlide(deck: PptxDeck, part: PptxPart, index: number): Promise<PptxLayout> {
  const slide = childOf(part.root, "p:cSld");
  const holders: PptxLayout["holders"] = new Map();
  const shapes = elementsOf(childOf(slide, "p:spTree")).flatMap((shape) => {
    const ph = childOf(childOf(elementsOf(shape).find((one) => /^p:nv/.test(one.name)), "p:nvPr"), "p:ph");
    const type = ph?.attrs.type ?? "obj";
    if (!ph || !FILLED.has(type)) return [];
    const id = `placeholder ${holders.size + 1}`;
    const picture = type === "pic" || type === "media" || type === "clipArt";
    const own = plainWords(childOf(shape, "p:txBody")).split("\n")[0]!.trim();
    // Its own prompt when it was written for it, not PowerPoint's "Click to edit Master title style" (in any language).
    const written = own && (/^(1|true)$/.test(ph.attrs.hasCustomPrompt ?? "") || !MASTER_PROMPT.test(own)) ? own : "";
    const prompt = (picture ? "" : written || PROMPTS[type] || "Text").slice(0, 200);
    holders.set(id, { kind: picture ? "picture" : "text", prompt });
    // Placed and styled by its layout: only what it is, and words to draw (a picture's taken out again).
    const words = node("a:p", [node("a:r", [node("a:rPr"), node("a:t", [prompt || "Picture"])])]);
    return [node("p:sp", [node("p:nvSpPr", [node("p:cNvPr", [], { id }), node("p:nvPr", [ph])]), node("p:spPr"), node("p:txBody", [node("a:bodyPr"), words])])];
  });
  const root = node("p:sld", [node("p:cSld", [node("p:spTree", shapes)])]);
  return { name: slide?.attrs.name?.trim().slice(0, 120) || `Layout ${index + 1}`, slide: await deck.layoutSlide(part, root), holders };
}

/**
 * A PowerPoint's slide layout as the deck's: drawn as a slide is, its
 * placeholders then emptied to show their prompt (keeping the look of their
 * words), a picture's made a shape that holds one. Null when it can't be
 * held, or is a plain white page: the blank slide the deck already has.
 */
export function layoutFromPptx(layout: PptxLayout, place: PptxPlacement, fileOf: (ref: string) => string | undefined): DeckLayout | null {
  const shapes = new Map<string, string[]>();
  const drawn = slideFromPptx(layout.slide, place, fileOf, { name: "", page: 1 }, {}, [], shapes);
  const holders = new Map<string, { kind: "text" | "picture"; prompt: string }>();
  for (const [shapeId, holder] of layout.holders) for (const elementId of shapes.get(shapeId) ?? []) holders.set(elementId, holder);
  const pictured = new Set<object>();
  const elements = drawn.elements.flatMap((element): DeckElement[] => {
    const holder = holders.get(element.id);
    if (!holder) return [element];
    if (holder.kind === "picture") {
      // One shape holding a picture where the placeholder is (its words and fill drawn as more than one element).
      if (pictured.has(holder)) return [];
      pictured.add(holder);
      return [{ id: element.id, x: element.x, y: element.y, w: element.w, h: element.h, kind: "shape", shape: "rect", fill: "#d9d9d9", holds: "picture" } as DeckElement];
    }
    if (element.kind !== "text") return [element];
    const paragraph = element.paragraphs[0] ?? { runs: [] };
    return [{ ...element, ...(paragraph.runs[0]?.bold ? { bold: true } : {}), paragraphs: [{ ...paragraph, runs: [{ text: "" }] }], placeholder: holder.prompt }];
  });
  const { background } = drawn;
  if (!elements.length && !background.file && !background.gradient && background.color === "#ffffff") return null;
  const checked = DeckLayoutSchema.safeParse({ id: generateId(ID_PREFIXES.deckLayout), name: layout.name, background, elements: elements.map((element) => DeckElementSchema.safeParse(element).data).filter(Boolean) });
  return checked.success ? checked.data : null;
}

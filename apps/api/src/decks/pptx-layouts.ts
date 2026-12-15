import JSZip from "jszip";
import { relsOf, relTarget } from "./pptx-prepare.js";

/** A slide layout a PowerPoint's slides use (issue #720), read as a slide of its own at the end of the package. */
export interface PptxLayout {
  /** Its name in PowerPoint ("Title and Content"). */
  name: string;
  /** Which slide it is, counted from 0 among all pptxtojson reads (after the deck's own). */
  index: number;
  /** Its placeholders, by the shape id (cNvPr) they're drawn with: words to type, or a picture to put. */
  holders: Map<string, { kind: "text" | "picture"; prompt: string }>;
}

/** The theme's colours (dark, light, accents) and fonts (headings, body), as PowerPoint names them. */
export interface PptxTheme {
  colors: { name: string; color: string }[];
  fonts: { heading?: string; body?: string };
}

/** The most layouts brought in from one PowerPoint. */
const MOST_LAYOUTS = 20;
/** Shape ids given to the layouts' placeholders: far above any PowerPoint writes. */
const HOLDER_IDS = 900000;
const SLIDE_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.slide+xml";
/** Placeholders a slide made from the layout fills in; the date, footer and slide number are left to the layout's own. */
const FILLED = new Set(["title", "ctrTitle", "subTitle", "body", "obj", "pic", "tbl", "chart", "media", "clipArt", "dgm"]);
/** PowerPoint's own prompts for a master's placeholders, in the languages it's most used in here. */
const MASTER_PROMPT = /^(click to|cliquez pour|haga clic|klicken sie|fare clic|clique para|klik om)|\b(master|masque|patrón|patron|masters?)\b/i;
const PROMPTS: Record<string, string> = { title: "Title", ctrTitle: "Title", subTitle: "Subtitle", body: "Text", obj: "Text" };

/**
 * A PowerPoint with the slide layouts its slides use added as slides at its
 * end (issue #720), so pptxtojson draws them as it draws slides: each with
 * its layout's and master's own shapes and background, and a placeholder a
 * slide fills in as a shape with its prompt (a picture's too, to be told
 * apart by its id). Their slides are read as the deck's layouts, never as
 * its slides.
 */
export async function withLayoutSlides(bytes: ArrayBuffer): Promise<{ bytes: ArrayBuffer; slides: number; layouts: PptxLayout[] }> {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  let presentation = (await read("ppt/presentation.xml")) ?? "";
  let presentationRels = (await read("ppt/_rels/presentation.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const [rel] of presentationRels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(rel)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(rel)?.[1];
    if (id && target && /Type="[^"]*\/slide"/.test(rel)) targets.set(id, target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`);
  }
  const list = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(presentation)?.[1] ?? "";
  const entries = [...list.matchAll(/<p:sldId\b[^>]*>/g)].map((match) => match[0]);
  const used: string[] = [];
  for (const entry of entries) {
    const slide = targets.get(/\br:id="([^"]+)"/.exec(entry)?.[1] ?? "");
    const layout = slide ? relTarget(await read(relsOf(slide)), "slideLayout", slide) : null;
    if (layout && !used.includes(layout) && zip.file(layout)) used.push(layout);
  }
  const slides = entries.length;
  if (!used.length) return { bytes, slides, layouts: [] };

  let types = (await read("[Content_Types].xml")) ?? "";
  let nextId = Math.max(255, ...[...list.matchAll(/\bid="(\d+)"/g)].map((match) => Number(match[1]))) + 1;
  let number = Math.max(0, ...Object.keys(zip.files).map((name) => Number(/^ppt\/slides\/slide(\d+)\.xml$/.exec(name)?.[1] ?? 0))) + 1;
  const layouts: PptxLayout[] = [];
  for (const layout of used.slice(0, MOST_LAYOUTS)) {
    const xml = (await read(layout)) ?? "";
    const name = unescapeXml(/<p:cSld\b[^>]*\bname="([^"]*)"/.exec(xml)?.[1] ?? "").trim() || `Layout ${layouts.length + 1}`;
    const holders: PptxLayout["holders"] = new Map();
    const shapes: string[] = [];
    for (const [block] of xml.matchAll(/<p:(sp|pic)\b[^>]*>[\s\S]*?<\/p:\1>/g)) {
      const ph = /<p:ph\b([^>]*)\/?>/.exec(block);
      if (!ph) continue;
      const type = /\btype="([^"]+)"/.exec(ph[1]!)?.[1] ?? "obj";
      if (!FILLED.has(type)) continue;
      const id = String(HOLDER_IDS + holders.size);
      const picture = type === "pic" || type === "media" || type === "clipArt";
      const own = [...block.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((match) => unescapeXml(match[1]!)).join("").trim();
      // Its own prompt when it was written for it, not PowerPoint's "Click to edit Master title style" (in any language).
      const written = own && (/\bhasCustomPrompt="1"/.test(ph[1]!) || !MASTER_PROMPT.test(own)) ? own : "";
      const prompt = (picture ? "" : written || PROMPTS[type] || "Text").slice(0, 200);
      holders.set(id, { kind: picture ? "picture" : "text", prompt });
      // Placed and styled by its layout: only what it is, and words for pptxtojson to draw (a picture's taken out again).
      shapes.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Placeholder ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${ph[1]!.replace(/\s*\/$/, "")}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${escapeXml(prompt || "Picture")}</a:t></a:r></a:p></p:txBody></p:sp>`);
    }
    const part = `ppt/slides/slide${number}.xml`;
    zip.file(
      part,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`,
    );
    zip.file(relsOf(part), `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../${layout.replace(/^ppt\//, "")}"/></Relationships>`);
    types = types.replace("</Types>", `<Override PartName="/${part}" ContentType="${SLIDE_TYPE}"/></Types>`);
    const rel = `rIdOneverseLayout${number}`;
    presentationRels = presentationRels.replace("</Relationships>", `<Relationship Id="${rel}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${number}.xml"/></Relationships>`);
    presentation = presentation.replace("</p:sldIdLst>", `<p:sldId id="${nextId}" r:id="${rel}"/></p:sldIdLst>`);
    layouts.push({ name: name.slice(0, 120), index: slides + layouts.length, holders });
    nextId += 1;
    number += 1;
  }
  zip.file("ppt/presentation.xml", presentation);
  zip.file("ppt/_rels/presentation.xml.rels", presentationRels);
  zip.file("[Content_Types].xml", types);
  return { bytes: await zip.generateAsync({ type: "arraybuffer", compression: "STORE" }), slides, layouts };
}

const COLOR_NAMES: [string, string][] = [
  ["dk1", "Dark 1"],
  ["lt1", "Light 1"],
  ["dk2", "Dark 2"],
  ["lt2", "Light 2"],
  ["accent1", "Accent 1"],
  ["accent2", "Accent 2"],
  ["accent3", "Accent 3"],
  ["accent4", "Accent 4"],
  ["accent5", "Accent 5"],
  ["accent6", "Accent 6"],
];

/** The theme of a PowerPoint's first master (issue #720): its colours and its headings' and body's fonts. Null when it has none. */
export async function pptxTheme(bytes: ArrayBuffer): Promise<PptxTheme | null> {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  const master = Object.keys(zip.files)
    .filter((name) => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(name))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))[0];
  const theme = master ? relTarget(await read(relsOf(master)), "theme", master) : null;
  const xml = theme ? await read(theme) : null;
  if (!xml) return null;
  const scheme = /<a:clrScheme\b[^>]*>([\s\S]*?)<\/a:clrScheme>/.exec(xml)?.[1] ?? "";
  const colors: PptxTheme["colors"] = [];
  for (const [tag, name] of COLOR_NAMES) {
    const inner = new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`).exec(scheme)?.[1] ?? "";
    const hex = /<a:srgbClr\b[^>]*\bval="([0-9a-fA-F]{6})"/.exec(inner)?.[1] ?? /<a:sysClr\b[^>]*\blastClr="([0-9a-fA-F]{6})"/.exec(inner)?.[1];
    if (hex) colors.push({ name, color: `#${hex.toLowerCase()}` });
  }
  const font = (kind: string) => {
    const typeface = unescapeXml(new RegExp(`<a:${kind}\\b[^>]*>[\\s\\S]*?<a:latin\\b[^>]*\\btypeface="([^"]*)"`).exec(xml)?.[1] ?? "").trim();
    return typeface && !typeface.startsWith("+") ? typeface.slice(0, 80) : undefined;
  };
  const heading = font("majorFont");
  const body = font("minorFont");
  return { colors, fonts: { ...(heading ? { heading } : {}), ...(body ? { body } : {}) } };
}

function unescapeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name]!);
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);
}

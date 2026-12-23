import type JSZip from "jszip";
import { bulletPictures, levelStyle, markParagraphs } from "./pptx-lists.js";
import { motionOf, type PptxMotion } from "./pptx-motion.js";
import { effectList, effectsOf, shadowMark, withShadowMark, type PptxEffects } from "./pptx-shadows.js";

/**
 * A PowerPoint made ready for pptxtojson (issue #647), fixing what real decks
 * showed it misses:
 * - a placeholder that takes its place from the slide's layout takes its turn
 *   and mirroring from there too (pptxtojson takes only the place);
 * - a placeholder left empty isn't shown, as in PowerPoint's slide show (only
 *   its "Click to add text" prompt and colour, in the editor);
 * - words written in capitals by their look (`cap="all"`, the run's own or its
 *   layout placeholder's) are written in capitals;
 * - a picture cut to a shape (its own, or its layout placeholder's: a rounded
 *   frame, a drawn outline) becomes a shape filled with it, which pptxtojson
 *   draws the outline of; its crop goes in its name (`oneverse:crop l t r b`,
 *   PowerPoint's own numbers), read back by `slideFromPptx`.
 * - a shape's outline given a width but no colour (Keynote writes every
 *   text box so), with no theme style to take one from, isn't drawn, as in
 *   PowerPoint (pptxtojson draws it 1 px black): given `a:noFill`, in the
 *   masters and in shapes that inherit from nothing.
 * - an empty line keeps its height (its `a:endParaRPr`'s size), which
 *   pptxtojson takes from the box's usual words: given a no-break space.
 * - a chart's categories written on several levels are given as one
 *   (chartCategories), or pptxtojson reads none.
 * - every paragraph is marked with its indents, its bullet or numbering and its
 *   tabs (`markParagraphs`), which pptxtojson leaves out.
 * - a shape's or picture's shadow goes in its name (`shadowMark`), wherever it
 *   takes it from; a picture with one becomes a shape filled with it.
 * - a line of words centred in its shape as a block (`anchorCtr`) is centred as a
 *   paragraph (`centredBlock`), which comes to the same.
 * Everything else is left as it is. The package (`openPptx`) is changed in place.
 */
export async function preparePptx(zip: JSZip): Promise<void> {
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  const layouts = new Map<string, Placeholders>();
  const placeholdersOf = async (name: string | null): Promise<Placeholders> => {
    if (!name) return { shapes: [] };
    const known = layouts.get(name);
    if (known) return known;
    const xml = (await read(name)) ?? "";
    const master = name.includes("slideLayout") ? await placeholdersOf(relTarget(await read(relsOf(name)), "slideMaster", name)) : null;
    const styles = (kind: string) => new RegExp(`<p:${kind}Style>[\\s\\S]*?</p:${kind}Style>`).exec(xml)?.[0] ?? null;
    const found: Placeholders = { shapes: shapes(xml).flatMap((block) => placeholder(block) ?? []), master, ...(name.includes("slideMaster") ? { text: { title: styles("title"), body: styles("body"), other: styles("other") }, effects: effectsOf((await read(relTarget(await read(relsOf(name)), "theme", name) ?? "")) ?? "", xml) } : {}) };
    layouts.set(name, found);
    return found;
  };

  for (const name of Object.keys(zip.files).filter((one) => /^ppt\/(slideMasters|slideLayouts|slides)\/\w+\.xml$/.test(one))) {
    const xml = await read(name);
    if (!xml?.includes("<a:buBlip")) continue;
    const rels = await read(relsOf(name));
    zip.file(name, bulletPictures(xml, (id) => relTarget(rels, "image", name, id)));
  }

  for (const name of Object.keys(zip.files).filter((one) => /^ppt\/charts\/chart\d+\.xml$/.test(one))) {
    const xml = await read(name);
    const fixed = xml && chartCategories(xml);
    if (xml && fixed !== xml) zip.file(name, fixed!);
  }

  const usual = /<p:defaultTextStyle>[\s\S]*?<\/p:defaultTextStyle>/.exec((await read("ppt/presentation.xml")) ?? "")?.[0] ?? null;
  /** A shape's words, marked, with the styles above its own: its placeholder's in its layout and master, its master's for its kind of text, the presentation's. */
  const markedShape = (block: string, layout: Placeholders) => {
    const own = placeholder(block);
    const text = (layout.master ?? layout).text;
    const kind = !own || !["title", "ctrTitle", "subTitle", "obj", "body"].includes(own.type) ? text?.other : /title$/i.test(own.type) && own.type !== "subTitle" ? text?.title : text?.body;
    const above = [...(own ? (inherited(own, layout)?.styles ?? []) : []), kind, usual];
    return centredBlock(block).replace(/<p:txBody>[\s\S]*?<\/p:txBody>/, (body) => markParagraphs(body, above));
  };

  /** The shapes, lines and pictures of `xml` with their shadows in their names. A picture has no name pptxtojson gives: it's made a shape. */
  const shadowed = (xml: string, layout: Placeholders) => {
    const effects = (layout.master ?? layout).effects;
    if (!effects) return xml;
    return xml.replace(/<p:(sp|cxnSp|pic)\b[^>]*>[\s\S]*?<\/p:\1>/g, (block, kind: string) => {
      const own = placeholder(block);
      const mark = shadowMark(block, SP_PR.exec(block)?.[1] ?? "", own ? [inherited(own, layout)?.effects] : [], effects);
      if (!mark) return block;
      if (kind !== "pic") return withShadowMark(block, mark);
      // A video or a sound stays what it is.
      return /<a:(?:videoFile|audioFile|quickTimeFile|wavAudioFile)\b/.test(block) ? block : withShadowMark(pictureAsShape(block, geometryOf(block) ?? RECTANGLE), mark);
    });
  };

  for (const name of Object.keys(zip.files).filter((one) => /^ppt\/(slideMasters\/slideMaster|slideLayouts\/slideLayout)\d+\.xml$/.test(one))) {
    const xml = await read(name);
    if (!xml) continue;
    const above = await placeholdersOf(name);
    // The shapes it draws on its slides; its placeholders' words are only prompts.
    const fixed = shadowed(
      unpaintedLines(xml, name.includes("slideMaster")).replace(SHAPE, (block) => (placeholder(block) ? block : markedShape(block, above))),
      above,
    );
    if (fixed !== xml) zip.file(name, fixed);
  }

  for (const name of Object.keys(zip.files).filter((one) => /^ppt\/slides\/slide\d+\.xml$/.test(one))) {
    const original = await read(name);
    if (!original) continue;
    const xml = unpaintedLines(original, false);
    const layout = await placeholdersOf(relTarget(await read(relsOf(name)), "slideLayout", name));
    const changed = xml.replace(SHAPE, (block) => {
      const own = placeholder(block);
      if (!own) return block;
      if (isEmpty(block)) return "";
      const from = inherited(own, layout);
      let next = block;
      if (from?.xfrm && /\b(rot|flipH|flipV)="/.test(from.xfrm) && !/<p:spPr\b[^>]*>[\s\S]*?<a:xfrm\b/.test(block)) {
        const xfrm = from.xfrm;
        next = /<p:spPr\s*\/>/.test(next) ? next.replace(/<p:spPr\s*\/>/, `<p:spPr>${xfrm}</p:spPr>`) : next.replace(/<p:spPr(\s[^>]*)?>/, (open) => `${open}${xfrm}`);
      }
      return capitals(next, from?.caps ?? false);
    });
    const capped = emptyLines(outlines(changed.replace(SHAPE, (block) => (placeholder(block) ? block : capitals(block, false)))));
    const shaped = shadowed(capped, layout).replace(PICTURE, (block) => {
      const own = geometryOf(block);
      const ph = placeholder(block);
      const geometry = own ?? (ph ? inherited(ph, layout)?.geometry : null) ?? null;
      if (!geometry) return block;
      const preset = /<a:prstGeom\b[^>]*\bprst="(\w+)"/.exec(geometry)?.[1];
      if (preset === "rect") return block;
      // A rounded frame or an oval pptxtojson reads from the picture itself: given it where it's the layout's.
      if (preset === "ellipse" || preset === "roundRect") return own ? block : withSpPr(block, geometry);
      return pictureAsShape(block, geometry);
    });
    const marked = shaped.replace(SHAPE, (block) => markedShape(block, layout)).replace(/<a:txBody>[\s\S]*?<\/a:txBody>/g, (cell) => markParagraphs(cell, [usual]));
    if (marked !== original) zip.file(name, marked);
  }
}

interface Placeholder {
  type: string;
  idx: string | null;
  /** Its own <a:xfrm>, when it has one. */
  xfrm: string | null;
  /** Its first level's words are in capitals. */
  caps: boolean;
  /** Its own outline (<a:prstGeom> or <a:custGeom>), when it has one. */
  geometry: string | null;
  /** Its own effects (`a:effectLst`), when it says them. */
  effects: string | null;
  /** Its text's looks by level (<a:lstStyle>), then those of the one it takes after. */
  styles: string[];
}
interface Placeholders {
  shapes: Placeholder[];
  /** A master's styles for each kind of text. */
  text?: Record<"title" | "body" | "other", string | null>;
  /** A master's theme's shadows. */
  effects?: PptxEffects;
  master?: Placeholders | null;
}

const SHAPE = /<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g;
const shapes = (xml: string) => xml.match(SHAPE) ?? [];

/**
 * Outlined words with no fill (a run's `a:ln` with `a:noFill` for its fill): pptxtojson draws them in black. Their
 * fill becomes the outline's colour, all but see-through, which read-pptx takes for an outline.
 */
export function outlines(xml: string): string {
  return xml.replace(/<a:rPr\b[^>]*[^/]>[\s\S]*?<\/a:rPr>/g, (rPr) => {
    const ln = /<a:ln\b[^>]*>([\s\S]*?)<\/a:ln>/.exec(rPr);
    const fill = ln ? /<a:solidFill>([\s\S]*?)<\/a:solidFill>/.exec(ln[1]!) : null;
    if (!ln || !fill) return rPr;
    const rest = rPr.replace(ln[0], "\u0000");
    if (!/<a:noFill\s*\/>/.test(rest)) return rPr;
    const color = /\/>\s*$/.test(fill[1]!) ? fill[1]!.replace(/<a:(\w+Clr)\b([^>]*?)\s*\/>\s*$/, '<a:$1$2><a:alpha val="1"/></a:$1>') : fill[1]!.replace(/<a:(\w+Clr)\b([^>]*)>/, '<a:$1$2><a:alpha val="1"/>');
    return rest.replace(/<a:noFill\s*\/>/, `<a:solidFill>${color}</a:solidFill>`).replace("\u0000", ln[0]);
  });
}

/**
 * A shape whose words are centred in it as one block (`anchorCtr`), whatever their own alignment: a single line of
 * them is centred itself. Several lines, or one that wraps, keep their alignment: a block as wide as the shape.
 */
export function centredBlock(shape: string): string {
  const body = /<a:bodyPr\b[^>]*>/.exec(shape)?.[0] ?? "";
  if (!/\banchorCtr="(?:1|true)"/.test(body) || /\bvert="(?!horz")/.test(body)) return shape;
  const paragraphs = shape.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
  if (paragraphs.length !== 1 || /<a:br\b/.test(paragraphs[0]!)) return shape;
  if (!/\bwrap="none"/.test(body)) {
    const letters = [...paragraphs[0]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(([, words]) => unescapeText(words!)).join("").length;
    const size = Math.max(0, ...[...paragraphs[0]!.matchAll(/<a:rPr\b[^>]*\bsz="(\d+)"/g)].map(([, sz]) => Number(sz) / 100)) || 18;
    const width = Number(/<a:ext\b[^>]*\bcx="(\d+)"/.exec(shape)?.[1] ?? 0) / 12700;
    // A letter is about half as wide as it's high.
    if (letters * size * 0.55 > width - 15) return shape;
  }
  return shape.replace(/<a:p>(?:\s*<a:pPr\b([^>]*?)(\/?)>)?/, (_, look: string | undefined, end: string | undefined) => `<a:p><a:pPr${(look ?? "").replace(/\s*\balgn="\w+"/, "")} algn="ctr"${look === undefined ? "/" : end}>`);
}

/** Empty lines given a space as big as the words that would be typed there. */
export function emptyLines(xml: string): string {
  return xml.replace(/<a:p>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/g, (paragraph) =>
    /<a:(?:r|br|fld)\b/.test(paragraph) ? paragraph : paragraph.replace(/<a:endParaRPr\b([^>]*\bsz="\d+"[^>]*?)(?:\/>|>([\s\S]*?)<\/a:endParaRPr>)/, (end, look: string, inside: string | undefined) => `<a:r><a:rPr${look}>${inside ?? ""}</a:rPr><a:t>\u00a0</a:t></a:r>${end}`),
  );
}

/**
 * A shape's (or picture's) outline with a width but no paint of its own (`<a:ln w="12700"/>`) and no theme style (`p:style`) to
 * take one from isn't drawn. Placeholders are left alone outside the masters: theirs may come from their layout.
 */
export function unpaintedLines(xml: string, master: boolean): string {
  return xml.replace(/<p:(sp|pic)\b[^>]*>[\s\S]*?<\/p:\1>/g, (block) => {
    if (/<p:style\b/.test(block) || (!master && placeholder(block))) return block;
    return block.replace(/<p:spPr\b[^>]*>[\s\S]*?<\/p:spPr>/, (spPr) =>
      spPr.replace(/<a:ln\b([^>]*?)(\/>|>([\s\S]*?)<\/a:ln>)/, (ln, attrs: string, _end: string, inside: string | undefined) =>
        /<a:(noFill|solidFill|gradFill|pattFill)\b/.test(inside ?? "") ? ln : `<a:ln${attrs}><a:noFill/>${inside ?? ""}</a:ln>`,
      ),
    );
  });
}

/**
 * A chart's categories written on more than one level (`c:multiLvlStrRef`, as some tools write even one level):
 * pptxtojson reads none, so the chart has no names under its columns. Given as one level, the first (the
 * categories themselves; the next ones group them).
 */
export function chartCategories(xml: string): string {
  return xml.replace(/<c:multiLvlStrRef>([\s\S]*?)<\/c:multiLvlStrRef>/g, (whole, inside: string) => {
    const formula = /<c:f>[\s\S]*?<\/c:f>/.exec(inside)?.[0] ?? "";
    const count = /<c:ptCount\b[^>]*\/>/.exec(inside)?.[0] ?? "";
    const level = /<c:lvl>([\s\S]*?)<\/c:lvl>/.exec(inside)?.[1];
    return level === undefined ? whole : `<c:strRef>${formula}<c:strCache>${count}${level}</c:strCache></c:strRef>`;
  });
}

function placeholder(block: string): Placeholder | null {
  const ph = /<p:ph\b([^>]*)\/?>/.exec(block);
  if (!ph) return null;
  const attrs = ph[1] ?? "";
  const xfrm = /<p:spPr\b[^>]*>[\s\S]*?(<a:xfrm\b[^>]*?(?:\/>|>[\s\S]*?<\/a:xfrm>))/.exec(block)?.[1] ?? null;
  const styles = /<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(block)?.[0] ?? "";
  const level = levelStyle(styles, 0) ?? "";
  return { type: /\btype="([^"]+)"/.exec(attrs)?.[1] ?? "body", idx: /\bidx="([^"]+)"/.exec(attrs)?.[1] ?? null, xfrm, caps: /<a:defRPr\b[^>]*\bcap="all"/.test(level), geometry: geometryOf(block), effects: effectList(SP_PR.exec(block)?.[1] ?? ""), styles: styles ? [styles] : [] };
}

const PICTURE = /<p:pic\b[^>]*>[\s\S]*?<\/p:pic>/g;
const GEOMETRY = /<a:(prstGeom|custGeom)\b[^>]*?(?:\/>|>[\s\S]*?<\/a:\1>)/;
const SP_PR = /<p:spPr\b[^>]*?(?:\/>|>([\s\S]*?)<\/p:spPr>)/;

const RECTANGLE = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';

/** A shape's or picture's own outline. */
const geometryOf = (block: string) => GEOMETRY.exec(SP_PR.exec(block)?.[1] ?? "")?.[0] ?? null;

/** A picture given an outline after its place. */
function withSpPr(block: string, geometry: string): string {
  const spPr = SP_PR.exec(block);
  if (!spPr) return block.replace(/<\/p:blipFill>/, `</p:blipFill><p:spPr>${geometry}</p:spPr>`);
  const inner = spPr[1] ?? "";
  const xfrm = /<a:xfrm\b[^>]*?(?:\/>|>[\s\S]*?<\/a:xfrm>)/.exec(inner)?.[0] ?? "";
  return block.replace(spPr[0], `<p:spPr>${xfrm}${geometry}${inner.replace(xfrm, "")}</p:spPr>`);
}

/** A picture cut to an outline, as a shape filled with it: its place, outline, line and placeholder kept, its crop in its name. */
function pictureAsShape(block: string, geometry: string): string {
  const blip = /<a:blip\b[^>]*?(?:\/>|>[\s\S]*?<\/a:blip>)/.exec(block)?.[0];
  if (!blip) return block;
  const id = /<p:cNvPr\b[^>]*\bid="(\d+)"/.exec(block)?.[1] ?? "0";
  const crop = /<a:srcRect\b([^>]*)\/?>/.exec(block)?.[1] ?? "";
  const side = (name: string) => Number(new RegExp(`\\b${name}="(-?\\d+)"`).exec(crop)?.[1] ?? 0);
  const name = `oneverse:crop ${side("l")} ${side("t")} ${side("r")} ${side("b")}`;
  const nvPr = /<p:nvPr\b[^>]*?(?:\/>|>[\s\S]*?<\/p:nvPr>)/.exec(block)?.[0] ?? "<p:nvPr/>";
  const inner = SP_PR.exec(block)?.[1] ?? "";
  const xfrm = /<a:xfrm\b[^>]*?(?:\/>|>[\s\S]*?<\/a:xfrm>)/.exec(inner)?.[0] ?? "";
  const rest = inner.replace(xfrm, "").replace(GEOMETRY, "");
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/>${nvPr}</p:nvSpPr><p:spPr>${xfrm}${geometry}<a:blipFill>${blip}<a:stretch><a:fillRect/></a:stretch></a:blipFill>${rest}</p:spPr></p:sp>`;
}

/** Its layout's placeholder (by number, else by kind), else the master's (by kind). */
function inherited(own: Placeholder, layout: Placeholders): Placeholder | null {
  const kind = (type: string) => (type === "ctrTitle" ? "title" : ["subTitle", "obj", "body"].includes(type) ? "body" : type);
  const fromLayout = (own.idx ? layout.shapes.find((one) => one.idx === own.idx) : undefined) ?? layout.shapes.find((one) => kind(one.type) === kind(own.type));
  const fromMaster = layout.master?.shapes.find((one) => kind(one.type) === kind((fromLayout ?? own).type));
  if (!fromLayout) return fromMaster ?? null;
  return { ...fromLayout, xfrm: fromLayout.xfrm ?? fromMaster?.xfrm ?? null, geometry: fromLayout.geometry ?? fromMaster?.geometry ?? null, effects: fromLayout.effects ?? fromMaster?.effects ?? null, styles: [...fromLayout.styles, ...(fromMaster?.styles ?? [])] };
}

/** No words, and no picture filling it. */
const isEmpty = (block: string) => !/<a:t>[^<]*\S/.test(block) && !/<p:spPr\b[^>]*>[\s\S]*?<a:blipFill\b[\s\S]*?<\/p:spPr>/.test(block);

/** A shape's runs in capitals where their look says so (their own `cap`, else the placeholder's). */
function capitals(block: string, byDefault: boolean): string {
  if (!byDefault && !/\bcap="all"/.test(block)) return block;
  return block.replace(/<a:r>([\s\S]*?)<\/a:r>/g, (run, inner: string) => {
    const cap = /<a:rPr\b[^>]*\bcap="(\w+)"/.exec(inner)?.[1];
    if (cap ? cap !== "all" : !byDefault) return run;
    return `<a:r>${inner.replace(/<a:t>([^<]*)<\/a:t>/, (_, words: string) => `<a:t>${upper(words)}</a:t>`)}</a:r>`;
  });
}

/** Capitals, leaving the XML's entities (&amp;…) as they are. */
const upper = (words: string) => words.replace(/(&[a-zA-Z#0-9]+;)|([^&]+)/g, (_, entity: string | undefined, text: string | undefined) => entity ?? text!.toUpperCase());

export const relsOf = (name: string) => name.replace(/([^/]+)$/, "_rels/$1.rels");

/** The part a relationship of this kind points to, as a name in the package. */
export function relTarget(rels: string | null, kind: string, from: string, id?: string): string | null {
  if (!rels) return null;
  const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((match) => match[0]).find((one) => new RegExp(`Type="[^"]*/${kind}"`).test(one) && (id === undefined || /\bId="([^"]*)"/.exec(one)?.[1] === id));
  const target = rel ? /\bTarget="([^"]+)"/.exec(rel)?.[1] : undefined;
  if (!target) return null;
  const parts = from.split("/").slice(0, -1);
  for (const part of target.replace(/\\/g, "/").split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return target.startsWith("/") ? target.slice(1) : parts.join("/");
}

/** Each slide's transition and animations (issue #652), in the PowerPoint's order (as pptxtojson reads its slides). */
export async function pptxMotion(zip: JSZip): Promise<PptxMotion[]> {
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  const presentation = (await read("ppt/presentation.xml")) ?? "";
  const rels = (await read("ppt/_rels/presentation.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const [rel] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(rel)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(rel)?.[1];
    if (id && target && /Type="[^"]*\/slide"/.test(rel)) targets.set(id, target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`);
  }
  const list = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(presentation)?.[1] ?? "";
  const motions: PptxMotion[] = [];
  for (const [entry] of list.matchAll(/<p:sldId\b[^>]*>/g)) {
    const id = /\br:id="([^"]+)"/.exec(entry)?.[1];
    const name = id ? targets.get(id) : undefined;
    const xml = name ? ((await read(name)) ?? "") : "";
    motions.push(motionOf(xml));
  }
  return motions;
}

/**
 * The section each of a PowerPoint's slides is in (its Sections, issue #719),
 * by the slides' order: its name, or null for a slide in none. Empty when it
 * has none.
 */
export async function pptxSections(zip: JSZip): Promise<(string | null)[]> {
  const presentation = (await zip.file("ppt/presentation.xml")?.async("string")) ?? "";
  const sections = /<p14:sectionLst\b[^>]*>([\s\S]*?)<\/p14:sectionLst>/.exec(presentation)?.[1];
  if (!sections) return [];
  const named = new Map<string, string>();
  for (const [, attributes, inner] of sections.matchAll(/<p14:section\b([^>]*)>([\s\S]*?)<\/p14:section>/g)) {
    const name = unescapeText(/\bname="([^"]*)"/.exec(attributes!)?.[1] ?? "").trim();
    for (const [, id] of inner!.matchAll(/<p14:sldId\b[^>]*\bid="(\d+)"/g)) if (name) named.set(id!, name);
  }
  const list = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(presentation)?.[1] ?? "";
  return [...list.matchAll(/<p:sldId\b[^>]*\bid="(\d+)"/g)].map(([, id]) => named.get(id!) ?? null);
}

function unescapeText(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name]!);
}

import { deckColor, deckPassageKey, deckPassageText, deckSectionRuns, type DeckBrandView, type DeckDocument, type DeckElement, type DeckFileView, type DeckGradient, type DeckParagraph, type DeckCalendars, type DeckPassages, type DeckShadow, type DeckSlide, type DeckTextRun } from "@oneverse/core";
import { filteredPictureData } from "@oneverse/screen/lib/picture-filter";
import { deckWidgetStill } from "@oneverse/screen/lib/widget-still";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type PptxGenJS from "pptxgenjs";

/*
 * A deck written out as a PowerPoint file (issue #721), in the browser: its
 * slides' backgrounds, text, shapes, pictures, videos and sounds as PowerPoint's own,
 * so they can be changed there; its notes, sections and hidden slides kept.
 * What PowerPoint has no part for (a Quiz slide's parts, a countdown) is left
 * out and counted; transitions and animations aren't written.
 */

/** Canvas units in an inch: a 1920-wide deck is PowerPoint's 13.33 inches. */
const UNITS_PER_INCH = 144;
/** Canvas units in a point (an inch is 72 points). */
const UNITS_PER_POINT = UNITS_PER_INCH / 72;
/** Pictures PowerPoint opens as they are; any other is drawn into a PNG first. */
const KEPT_PICTURES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml"]);

export interface DeckExportInput {
  /** What a clock or a date is written in. */
  language: string;
  name: string;
  document: DeckDocument;
  files: DeckFileView[];
  brand?: DeckBrandView | null;
  passages?: DeckPassages;
  calendars?: DeckCalendars;
}

export interface DeckExportResult {
  /** Elements PowerPoint has no part for, left out. */
  leftOut: number;
}

type Point = { x: number; y: number; moveTo?: boolean } | { x: number; y: number; curve: { type: "cubic"; x1: number; y1: number; x2: number; y2: number } } | { close: true };

const inches = (units: number) => units / UNITS_PER_INCH;
const points = (units: number) => Math.round((units / UNITS_PER_POINT) * 10) / 10;
const hex = (color: string | null | undefined) => (color ? color.replace(/^#/, "").toUpperCase() : undefined);

/** A file name without what a file system refuses. */
export function deckFileName(name: string): string {
  // Control characters are among what a file name may not hold.
  // oxlint-disable-next-line no-control-regex
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || "Deck";
}

/**
 * SVG path data as PowerPoint's custom geometry: its points in inches, in a
 * box `box` wide and high stretched over `w` by `h` inches. Arcs are drawn as
 * straight lines to their ends (PowerPoint's arcs are another kind).
 */
export function pathPoints(data: string, box: [number, number], w: number, h: number): Point[] {
  const sx = w / box[0];
  const sy = h / box[1];
  const tokens = data.match(/[MLHVCSQTAZmlhvcsqtaz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? [];
  const out: Point[] = [];
  let i = 0;
  let command = "";
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  // The last curve's second handle, for S and T.
  let lastCubic: [number, number] | null = null;
  let lastQuad: [number, number] | null = null;
  const number = () => Number(tokens[i++]);
  const at = (px: number, py: number) => ({ x: px * sx, y: py * sy });
  const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    const end = at(ex, ey);
    const a = at(x1, y1);
    const b = at(x2, y2);
    out.push({ ...end, curve: { type: "cubic", x1: a.x, y1: a.y, x2: b.x, y2: b.y } });
  };
  while (i < tokens.length) {
    if (/[a-zA-Z]/.test(tokens[i]!)) command = tokens[i++]!;
    else if (!command) break;
    const relative = command === command.toLowerCase();
    const ox = relative ? x : 0;
    const oy = relative ? y : 0;
    switch (command.toUpperCase()) {
      case "M": {
        x = ox + number();
        y = oy + number();
        startX = x;
        startY = y;
        out.push({ ...at(x, y), moveTo: true });
        // More pairs after a move are lines.
        command = relative ? "l" : "L";
        lastCubic = lastQuad = null;
        break;
      }
      case "L":
        x = ox + number();
        y = oy + number();
        out.push(at(x, y));
        lastCubic = lastQuad = null;
        break;
      case "H":
        x = ox + number();
        out.push(at(x, y));
        lastCubic = lastQuad = null;
        break;
      case "V":
        y = oy + number();
        out.push(at(x, y));
        lastCubic = lastQuad = null;
        break;
      case "C": {
        const x1 = ox + number();
        const y1 = oy + number();
        const x2 = ox + number();
        const y2 = oy + number();
        x = ox + number();
        y = oy + number();
        cubic(x1, y1, x2, y2, x, y);
        lastCubic = [x2, y2];
        lastQuad = null;
        break;
      }
      case "S": {
        const x1 = lastCubic ? 2 * x - lastCubic[0] : x;
        const y1 = lastCubic ? 2 * y - lastCubic[1] : y;
        const x2 = ox + number();
        const y2 = oy + number();
        x = ox + number();
        y = oy + number();
        cubic(x1, y1, x2, y2, x, y);
        lastCubic = [x2, y2];
        lastQuad = null;
        break;
      }
      case "Q":
      case "T": {
        const smooth = command.toUpperCase() === "T";
        const qx: number = smooth ? (lastQuad ? 2 * x - lastQuad[0] : x) : ox + number();
        const qy: number = smooth ? (lastQuad ? 2 * y - lastQuad[1] : y) : oy + number();
        const ex = ox + number();
        const ey = oy + number();
        // A quadratic curve is the cubic with its handles two thirds of the way to its control point.
        cubic(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey);
        x = ex;
        y = ey;
        lastQuad = [qx, qy];
        lastCubic = null;
        break;
      }
      case "A": {
        i += 5;
        x = ox + number();
        y = oy + number();
        out.push(at(x, y));
        lastCubic = lastQuad = null;
        break;
      }
      case "Z":
        out.push({ close: true });
        x = startX;
        y = startY;
        lastCubic = lastQuad = null;
        // Z takes no numbers: what follows is a new command.
        command = "";
        break;
      default:
        i++;
    }
    if (Number.isNaN(x) || Number.isNaN(y)) return [];
  }
  return out;
}

/** A gradient's colour where PowerPoint is given one: its first stop's. */
function gradientColor(gradient: DeckGradient | undefined, brandColors: Record<string, string>): string | undefined {
  return gradient ? hex(deckColor(gradient.stops[0]?.color, brandColors)) : undefined;
}

/** A gradient as PowerPoint writes one (`a:gradFill`); its angle as CSS's, turned back to PowerPoint's (0 is rightward there). */
export function gradientXml(gradient: DeckGradient, brandColors: Record<string, string>): string {
  const stops = gradient.stops
    .map((stop) => {
      const value = hex(deckColor(stop.color, brandColors)) ?? "000000";
      const alpha = stop.alpha !== undefined && stop.alpha < 1 ? `<a:alpha val="${Math.round(stop.alpha * 100000)}"/>` : "";
      return `<a:gs pos="${Math.round(stop.at * 100000)}"><a:srgbClr val="${value}">${alpha}</a:srgbClr></a:gs>`;
    })
    .join("");
  const way =
    gradient.kind === "radial"
      ? '<a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>'
      : `<a:lin ang="${Math.round((((gradient.angle - 90) % 360) + 360) % 360) * 60000}" scaled="0"/>`;
  return `<a:gradFill rotWithShape="1"><a:gsLst>${stops}</a:gsLst>${way}</a:gradFill>`;
}

/** A shadow as PowerPoint writes one (`a:effectLst`), falling the same way however its element is turned. */
export function shadowXml(shadow: DeckShadow, brandColors: Record<string, string>): string {
  const emu = (units: number) => Math.round(inches(units) * 914400);
  const way = Math.round(((Math.atan2(shadow.y, shadow.x) * 180) / Math.PI + 360) * 60000) % 21600000;
  return `<a:effectLst><a:outerShdw blurRad="${emu(shadow.blur)}" dist="${emu(Math.hypot(shadow.x, shadow.y))}" dir="${way}" algn="ctr" rotWithShape="0"><a:srgbClr val="${hex(deckColor(shadow.color, brandColors)) ?? "000000"}"><a:alpha val="${Math.round(shadow.alpha * 100000)}"/></a:srgbClr></a:outerShdw></a:effectLst>`;
}

/** The first solid fill in `xml` from `from` (before `before`, when it comes) as `fill`. */
function replaceFill(xml: string, from: number, end: string, fill: string): string {
  const stop = xml.indexOf(end, from);
  const open = xml.indexOf("<a:solidFill>", from);
  if (open < 0 || (stop >= 0 && open > stop)) return xml;
  const close = xml.indexOf("</a:solidFill>", open) + "</a:solidFill>".length;
  return xml.slice(0, open) + fill + xml.slice(close);
}

const NUMBERING_KINDS: Record<string, string> = { "1": "arabic", a: "alphaLc", A: "alphaUc", i: "romanLc", I: "romanUc" };

/** What a paragraph says of its place, its bullet or numbering and its tabs (issue #845), as PowerPoint writes it: `a:pPr`'s attributes, and what goes in it after its spacing. */
export function paragraphXml(paragraph: DeckParagraph, size: number, brandColors: Record<string, string>, emu: (units: number) => number, pictures?: ReadonlyMap<string, string>): { attributes: string; inside: string } {
  const level = paragraph.level ?? 0;
  const room = paragraph.list && paragraph.indent === undefined ? 1.2 * size : 0;
  const attributes = `marL="${emu(paragraph.indent ?? room * (level + 1))}" indent="${emu(paragraph.firstLine ?? -room)}"${level ? ` lvl="${level}"` : ""}${paragraph.tabEvery ? ` defTabSz="${emu(paragraph.tabEvery)}"` : ""}`;
  const color = hex(deckColor(paragraph.marker?.color, brandColors));
  const numbering = paragraph.numbering ?? "1.";
  const around = numbering.startsWith("(") ? "ParenBoth" : numbering.endsWith(")") ? "ParenR" : numbering.endsWith(".") ? "Period" : "Plain";
  const kind = `${NUMBERING_KINDS[/[1aAiI]/.exec(numbering)![0]]}${around}`;
  const sign = paragraph.list === "number" ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="${kind}"${paragraph.start ? ` startAt="${paragraph.start}"` : ""}/>` : `<a:buFont typeface="Arial"/><a:buChar char="${escapeXml(paragraph.marker?.char ?? "•")}"/>`;
  const picture = paragraph.list === "bullet" && paragraph.marker?.file && pictures?.has(paragraph.marker.file) ? `<a:buBlip><a:blip r:embed="${BULLET_REL}${escapeXml(paragraph.marker.file)}"/></a:buBlip>` : null;
  const look = `${color ? `<a:buClr><a:srgbClr val="${color}"/></a:buClr>` : ""}<a:buSzPct val="${Math.round((paragraph.marker?.size ?? 1) * 100000)}"/>`;
  const tabs = paragraph.tabs?.length ? `<a:tabLst>${paragraph.tabs.map((tab) => `<a:tab pos="${emu(tab.at)}" algn="${tab.align === "right" ? "r" : tab.align === "center" ? "ctr" : "l"}"/>`).join("")}</a:tabLst>` : "";
  return { attributes, inside: `${paragraph.list ? `${look}${picture ?? sign}` : "<a:buNone/>"}${tabs}` };
}

/** A picture's relationship as a bullet, in every slide that has it. */
const BULLET_REL = "bullet-";

/** The pictures a slide's words have as bullets, put in the file: its relationships, the pictures once each, their kinds. */
function withBulletPictures(files: Record<string, Uint8Array>, slide: string, xml: string, pictures: ReadonlyMap<string, string>): void {
  const used = [...new Set([...xml.matchAll(new RegExp(`<a:buBlip><a:blip r:embed="${BULLET_REL}([^"]+)"`, "g"))].map((match) => match[1]!))];
  for (const id of used) {
    const [, extension, data] = /^data:image\/(png|jpeg|gif)[^,]*,(.*)$/s.exec(pictures.get(id) ?? "") ?? [];
    if (!extension || !data) continue;
    const name = `${BULLET_REL}${id}.${extension}`;
    files[`ppt/media/${name}`] ??= Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
    const rels = `ppt/slides/_rels/${slide}.rels`;
    files[rels] = strToU8(strFromU8(files[rels]!).replace("</Relationships>", `<Relationship Id="${BULLET_REL}${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${name}"/></Relationships>`));
    const types = strFromU8(files["[Content_Types].xml"]!);
    if (!types.includes(`Extension="${extension}"`)) files["[Content_Types].xml"] = strToU8(types.replace(/<Types\b[^>]*>/, (open) => `${open}<Default Extension="${extension}" ContentType="image/${extension}"/>`));
  }
}

const escapeXml = (text: string) => text.replace(/[&<>"]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]!);

/** The paragraphs marked in the file pptxgenjs wrote (U+E0F0, its number, U+E0F1 before its words) given their own `paragraphXml`. */
function withParagraphs(xml: string, paragraphs: ReturnType<typeof paragraphXml>[]): string {
  return xml.replace(/<a:p>(?:(?!<\/a:p>)[\s\S])*<\/a:p>/g, (written) => {
    const mark = /\ue0f0(\d+)\ue0f1/.exec(written);
    const own = mark && paragraphs[Number(mark[1])];
    if (!own) return written;
    const plain = written.replace(mark[0], "");
    const pPr = /<a:pPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:pPr>)/.exec(plain);
    const align = /\balgn="\w+"/.exec(pPr?.[1] ?? "")?.[0] ?? "";
    const spacing = (pPr?.[2]?.match(/<a:(lnSpc|spcBef|spcAft)>[\s\S]*?<\/a:\1>/g) ?? []).join("");
    const made = `<a:pPr ${align} ${own.attributes}>${spacing}${own.inside}</a:pPr>`;
    return pPr ? plain.replace(pPr[0], () => made) : plain.replace("<a:p>", () => `<a:p>${made}`);
  });
}

/**
 * What pptxgenjs can't write put into its file. Gradients, as it draws only
 * solid fills, and shadows: an element's by the name it was given
 * (`oneverse-look-N`), a slide's background by the slide. Lists' and tabs' own looks, by the mark
 * before their words.
 */
function withLooks(file: Uint8Array, elements: { fill?: string; shadow?: string }[], backgrounds: Map<number, string>, paragraphs: ReturnType<typeof paragraphXml>[], bullets: ReadonlyMap<string, string>): Uint8Array {
  if (!elements.length && !backgrounds.size && !paragraphs.length) return file;
  const files = unzipSync(file);
  for (const name of Object.keys(files)) {
    const slide = name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
    if (!slide) continue;
    let xml = strFromU8(files[name]!);
    const background = backgrounds.get(Number(slide[1]));
    if (background) {
      const at = xml.indexOf("<p:bgPr>");
      if (at >= 0) xml = replaceFill(xml, at, "</p:bgPr>", background);
    }
    for (let at = xml.indexOf('name="oneverse-look-'); at >= 0; at = xml.indexOf('name="oneverse-look-', at + 1)) {
      const look = elements[Number(/oneverse-look-(\d+)/.exec(xml.slice(at, at + 40))![1])];
      const shapeProps = xml.indexOf("<p:spPr", at);
      if (shapeProps < 0 || !look) continue;
      if (look.fill) xml = replaceFill(xml, shapeProps, "<a:ln", look.fill);
      const end = xml.indexOf("</p:spPr>", shapeProps);
      if (look.shadow && end >= 0) xml = xml.slice(0, end) + look.shadow + xml.slice(end);
    }
    xml = withParagraphs(xml, paragraphs);
    withBulletPictures(files, name.slice("ppt/slides/".length), xml, bullets);
    files[name] = strToU8(xml);
  }
  return zipSync(files);
}

async function dataOf(file: DeckFileView): Promise<string | null> {
  try {
    const response = await fetch(file.url, { credentials: "include" });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (file.kind === "picture" && !KEPT_PICTURES.has(file.mimeType)) return await pngOf(blob);
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).replace(/^data:[^;,]*/, `data:${file.mimeType}`));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** A picture PowerPoint can't open (WebP, AVIF) drawn into a PNG. */
async function pngOf(blob: Blob): Promise<string | null> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL("image/png");
}

/** Writes the deck as a .pptx and downloads it. */
export async function downloadDeckAsPptx(input: DeckExportInput): Promise<DeckExportResult> {
  const { default: Pptx } = await import("pptxgenjs");
  const { document: deck, brand, passages = {} } = input;
  const brandColors = Object.fromEntries((brand?.colors ?? []).map((color) => [color.id, color.dark]));
  const brandFont = (name: string | undefined) => {
    if (!name?.startsWith("brand:")) return name;
    const font = brand?.fonts[name.slice(6) as keyof DeckBrandView["fonts"]];
    return font && "family" in font ? font.family : (deck.theme?.fonts.body ?? undefined);
  };
  const color = (value: string | undefined) => hex(deckColor(value, brandColors));
  const files = new Map(input.files.map((file) => [file.id, file]));
  const data = new Map<string, Promise<string | null>>();
  const fileData = (id: string) => {
    const file = files.get(id);
    if (!file) return Promise.resolve(null);
    if (!data.has(id)) data.set(id, dataOf(file));
    return data.get(id)!;
  };

  const pres = new Pptx();
  pres.defineLayout({ name: "DECK", width: inches(deck.size.width), height: inches(deck.size.height) });
  pres.layout = "DECK";
  pres.title = input.name;
  if (deck.theme?.fonts.heading) pres.theme = { headFontFace: deck.theme.fonts.heading, bodyFontFace: deck.theme.fonts.body ?? deck.theme.fonts.heading };
  let leftOut = 0;
  const looks: Parameters<typeof withLooks>[1] = [];
  const paragraphLooks: ReturnType<typeof paragraphXml>[] = [];
  /** The pictures its lists have as bullets, by file. */
  const bullets = new Map<string, string>();
  for (const id of new Set(deck.slides.flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "text" ? element.paragraphs.flatMap(({ marker }) => marker?.file ?? []) : []))))) {
    const data = await fileData(id);
    if (data) bullets.set(id, data);
  }
  const backgroundGradients = new Map<number, string>();
  /** A name that has the element's gradient and shadow put in once the file is written. */
  const lookName = (element: DeckElement, gradient?: DeckGradient) => {
    if (!gradient && !element.shadow) return undefined;
    looks.push({ ...(gradient ? { fill: gradientXml(gradient, brandColors) } : {}), ...(element.shadow ? { shadow: shadowXml(element.shadow, brandColors) } : {}) });
    return `oneverse-look-${looks.length - 1}`;
  };

  // PowerPoint's sections hold runs of slides: one for each run of ours, and one for slides before the first.
  const sectionOf = new Map<string, string>();
  if (deck.sections?.length) {
    const used = new Set<string>();
    for (const run of deckSectionRuns(deck)) {
      const name = run.section?.name ?? "Default Section";
      let title = name;
      for (let n = 2; used.has(title); n++) title = `${name} (${n})`;
      used.add(title);
      for (const { slide } of run.slides) sectionOf.set(slide.id, title);
    }
  }
  const sectionsAdded = new Set<string>();
  const sectionTitle = (slide: DeckSlide): string | undefined => {
    const title = sectionOf.get(slide.id);
    if (title && !sectionsAdded.has(title)) {
      sectionsAdded.add(title);
      pres.addSection({ title });
    }
    return title;
  };

  const runsOf = (paragraphs: DeckParagraph[], element: Extract<DeckElement, { kind: "text" }>): PptxGenJS.TextProps[] =>
    paragraphs.flatMap((paragraph, index) => {
      const last = index === paragraphs.length - 1;
      const paragraphLook: PptxGenJS.TextPropsOptions = {
        align: paragraph.align,
        bullet: false,
        ...(paragraph.lineExact ? { lineSpacing: points(paragraph.lineExact) } : { lineSpacingMultiple: paragraph.lineHeight ?? element.lineHeight }),
        paraSpaceBefore: paragraph.spaceBefore && index > 0 ? points(paragraph.spaceBefore) : undefined,
        paraSpaceAfter: paragraph.spaceAfter ? points(paragraph.spaceAfter) : undefined,
      };
      const own = !!(paragraph.list || paragraph.indent || paragraph.firstLine || paragraph.tabs || paragraph.tabEvery) && paragraph.runs.some((run) => run.text);
      if (own) paragraphLooks.push(paragraphXml(paragraph, element.size, brandColors, (units) => Math.round(inches(units) * 914400), bullets));
      const runs: DeckTextRun[] = paragraph.runs.length ? paragraph.runs.map((run, at) => (own && at === 0 ? { ...run, text: `\ue0f0${paragraphLooks.length - 1}\ue0f1${run.text}` } : run)) : [{ text: "" }];
      return runs.map((run, at) => {
        const letterSpacing = run.letterSpacing ?? element.letterSpacing;
        const options: PptxGenJS.TextPropsOptions = {
          ...(at === 0 ? paragraphLook : {}),
          bold: run.bold ?? element.bold,
          italic: run.italic,
          superscript: run.script === "super" || undefined,
          subscript: run.script === "sub" || undefined,
          underline: run.underline ? { style: "sng" } : undefined,
          color: color(run.color) ?? color(element.color),
          fontSize: points(run.size ?? element.size),
          fontFace: brandFont(run.font ?? element.font),
          charSpacing: letterSpacing ? points(letterSpacing) : undefined,
          outline: run.outline ? { color: color(run.outline) ?? "000000", size: 1 } : undefined,
          // Outlined words are hollow: their fill not shown.
          transparency: run.outline ? 100 : undefined,
          hyperlink: run.link ? { url: run.link } : undefined,
          breakLine: at === runs.length - 1 && !last ? true : undefined,
        };
        return { text: run.text, options };
      });
    });

  // Overviews stay out: PowerPoint has no canvas to draw (issue #858).
  for (const [index, slide] of deck.slides.filter((one) => !one.overview).entries()) {
    const page = pres.addSlide({ sectionTitle: sectionTitle(slide) });
    if (slide.hidden) page.hidden = true;
    const background = slide.background;
    const shown = background.file && background.kind !== "video" ? files.get(background.file) : undefined;
    const filtered = shown && background.filter ? await filteredPictureData(background.filter, [...files.values()], { url: shown.url, box: { w: deck.size.width, h: deck.size.height }, fit: background.fit }) : null;
    const picture = filtered ?? (shown ? await fileData(shown.id) : null);
    page.background = picture ? { data: picture } : { color: gradientColor(background.gradient, brandColors) ?? color(background.color) ?? "000000" };
    if (!picture && background.gradient) backgroundGradients.set(index + 1, gradientXml(background.gradient, brandColors));
    if (slide.notes) page.addNotes(slide.notes);

    for (const element of slide.elements) {
      const box = {
        x: inches(element.x),
        y: inches(element.y),
        w: inches(element.w),
        h: inches(element.h),
        rotate: element.rotate || undefined,
        flipH: element.flip?.includes("h") || undefined,
        flipV: element.flip?.includes("v") || undefined,
      };
      const transparency = element.opacity !== undefined && element.opacity < 1 ? Math.round((1 - element.opacity) * 100) : undefined;
      switch (element.kind) {
        case "text": {
          const empty = element.paragraphs.every((paragraph) => paragraph.runs.every((run) => !run.text));
          if (empty && !element.fill && !element.gradient) break;
          const fill = gradientColor(element.gradient, brandColors) ?? color(element.fill);
          page.addText(runsOf(element.paragraphs, element), {
            ...box,
            margin: 0,
            valign: element.valign,
            fill: fill ? { color: fill, transparency } : undefined,
            fit: "none",
            wrap: !element.nowrap,
            fontFace: brandFont(element.font),
            objectName: lookName(element, fill ? element.gradient : undefined),
          });
          break;
        }
        case "passage": {
          const shown = deckPassageText(element, passages[deckPassageKey(element)]);
          if (!shown) {
            leftOut++;
            break;
          }
          page.addText(shown.lines.join("\n"), {
            ...box,
            margin: 0,
            align: element.align,
            valign: element.valign,
            color: color(element.color),
            fontSize: points(element.size),
            fontFace: brandFont(element.font),
            lineSpacingMultiple: element.lineHeight,
            fill: element.fill ? { color: color(element.fill) } : undefined,
            objectName: lookName(element),
          });
          break;
        }
        case "shape": {
          if (element.holds) break;
          const fill = gradientColor(element.gradient, brandColors) ?? color(element.fill);
          const line: PptxGenJS.ShapeLineProps = element.stroke
            ? {
                color: color(element.stroke),
                width: points(element.strokeWidth ?? 2),
                dashType: element.dash === "dash" ? "dash" : element.dash === "dot" ? "sysDot" : "solid",
                beginArrowType: element.start?.kind,
                endArrowType: element.end?.kind,
                transparency,
              }
            : { type: "none" };
          const look = { ...box, fill: fill ? { color: fill, transparency } : { type: "none" as const }, line, objectName: lookName(element, element.gradient) };
          if (element.shape === "path") {
            const drawn = element.path && element.pathBox ? pathPoints(element.path, element.pathBox, box.w, box.h) : [];
            if (!drawn.length) {
              leftOut++;
              break;
            }
            page.addShape("custGeom" as PptxGenJS.ShapeType, { ...look, points: drawn as PptxGenJS.ShapeProps["points"] });
          } else if (element.shape === "line") page.addShape(pres.ShapeType.line, { ...box, line, objectName: look.objectName });
          else if (element.shape === "ellipse") page.addShape(pres.ShapeType.ellipse, look);
          else if (element.radius) page.addShape(pres.ShapeType.roundRect, { ...look, rectRadius: Math.min(inches(element.radius), box.w / 2, box.h / 2) });
          else page.addShape(pres.ShapeType.rect, look);
          break;
        }
        case "picture": {
          const file = files.get(element.file);
          // PowerPoint has no such filters: the picture goes in as it looks, already fitted and cropped.
          const filtered = file && element.filter ? await filteredPictureData(element.filter, [...files.values()], { url: file.url, box: { w: element.w, h: element.h }, fit: element.fit, crop: element.crop }) : null;
          if (filtered) {
            page.addImage({ ...box, data: filtered, rounding: element.round || undefined, transparency, altText: element.credit, objectName: lookName(element) });
            break;
          }
          const picture = await fileData(element.file);
          if (!file || !picture) {
            leftOut++;
            break;
          }
          const ratio = file.width && file.height ? file.height / file.width : element.h / Math.max(element.w, 1);
          let sizing: PptxGenJS.ImageProps["sizing"];
          let size = { w: box.w, h: box.h };
          if (element.crop) {
            const { l, t, r, b } = element.crop;
            const full = { w: box.w / Math.max(1 - l - r, 0.01), h: box.h / Math.max(1 - t - b, 0.01) };
            size = full;
            sizing = { type: "crop", x: l * full.w, y: t * full.h, w: box.w, h: box.h };
          } else if (element.fit !== "fill") {
            size = { w: box.w, h: box.w * ratio };
            sizing = { type: element.fit, w: box.w, h: box.h };
          }
          page.addImage({ ...box, ...size, data: picture, sizing, rounding: element.round || undefined, transparency, altText: element.credit, objectName: lookName(element) });
          break;
        }
        case "video": {
          const file = files.get(element.file);
          const video = await fileData(element.file);
          if (!file || !video) {
            leftOut++;
            break;
          }
          page.addMedia({ ...box, type: "video", data: video, extn: file.filename.split(".").pop()?.toLowerCase() || "mp4" });
          break;
        }
        case "youtube":
          page.addMedia({ ...box, type: "online", link: `https://www.youtube.com/embed/${element.video}` });
          break;
        case "sound": {
          const file = files.get(element.file);
          const sound = await fileData(element.file);
          if (!file || !sound) {
            leftOut++;
            break;
          }
          page.addMedia({ ...box, type: "audio", data: sound, extn: file.filename.split(".").pop()?.toLowerCase() || "mp3" });
          break;
        }
        case "widget": {
          // As it is now (issue #911): PowerPoint has nothing that counts down or tells the time as a screen does.
          const still = deckWidgetStill(element, new Date(), input.language, input.calendars);
          if (!still) {
            leftOut++;
            break;
          }
          if ("picture" in still) {
            const side = Math.min(box.w, box.h);
            page.addImage({ ...box, x: box.x + (box.w - side) / 2, y: box.y + (box.h - side) / 2, w: side, h: side, data: still.picture, transparency, altText: element.options.label, objectName: lookName(element) });
            break;
          }
          const words = { color: color(element.color), fontFace: brandFont(element.font), bold: true };
          const label = element.options.label ? [{ text: element.options.label, options: { ...words, fontSize: points(element.h * 0.16), breakLine: true } }] : [];
          page.addText([...label, { text: still.text, options: { ...words, fontSize: points(still.size) } }], {
            ...box,
            margin: 0,
            align: element.align,
            valign: "middle",
            fill: element.fill ? { color: color(element.fill), transparency } : undefined,
            objectName: lookName(element),
          });
          break;
        }
        default:
          // A Quiz slide's parts and a countdown: PowerPoint has nothing like them.
          leftOut++;
      }
    }
  }

  const written = new Uint8Array((await pres.write({ outputType: "arraybuffer", compression: true })) as ArrayBuffer);
  const file = withLooks(written, looks, backgroundGradients, paragraphLooks, bullets);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([file as BlobPart], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
  link.download = `${deckFileName(input.name)}.pptx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return { leftOut };
}

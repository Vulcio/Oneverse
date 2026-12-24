import type { DeckLeftOutPlace, DeckSlide } from "@oneverse/core";
import JSZip from "jszip";
import { PptxDeck } from "./pptx-deck.js";
import { NAMESPACES, Part, themeXml, tree, writeContents } from "./pptx-writer.js";
import { slideFromPptx, type PptxLeftOut } from "./read-pptx.js";

/** A small PowerPoint for the tests: a page of 960 by 540 points, one layout, one master, a theme. */
export interface SamplePptx {
  /** What's on each slide, as its shapes' XML; or its whole `p:cSld`, with what follows it. */
  slides: string[];
  layout?: string;
  master?: string;
  /** The master's styles for its titles, its bodies and the rest (`p:titleStyle`…), and the presentation's own (`p:defaultTextStyle`). */
  styles?: string;
  usual?: string;
  /** The theme's own XML, where Office's isn't enough. */
  theme?: string;
  /** Files of the package, by name, and what the slides name them by ("rId…" are the layout's and theirs). */
  files?: Record<string, string | Uint8Array>;
  rels?: { id: string; kind: string; target: string }[];
}

const COLORS: [string, string][] = [["dk1", "102030"], ["lt1", "FFFFFF"], ["dk2", "444444"], ["lt2", "EEEEEE"], ["accent1", "FF0000"], ["accent2", "00AA00"], ["accent3", "0000FF"], ["accent4", "FFC000"], ["accent5", "5B9BD5"], ["accent6", "70AD47"], ["hlink", "0563C1"], ["folHlink", "954F72"]];
const MAP = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
export const SAMPLE_THEME = themeXml("Sample", COLORS, "Georgia", "Lato");

export async function samplePptx({ slides, layout = "", master = "", styles = "", usual = "", theme = SAMPLE_THEME, files = {}, rels = [] }: SamplePptx): Promise<JSZip> {
  const zip = new JSZip();
  const presentation = new Part("ppt/presentation.xml");
  const listed = slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="${presentation.rel("slide", `slides/slide${index + 1}.xml`)}"/>`);
  presentation.write(zip, `<p:presentation ${NAMESPACES}><p:sldIdLst>${listed.join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>${usual}</p:presentation>`);
  slides.forEach((slide, index) => {
    const part = new Part(`ppt/slides/slide${index + 1}.xml`);
    part.rel("slideLayout", "../slideLayouts/slideLayout1.xml");
    part.write(zip, `<p:sld ${NAMESPACES}>${slide.startsWith("<p:cSld") ? slide : `<p:cSld>${tree(slide)}</p:cSld>`}</p:sld>`);
    const name = `ppt/slides/_rels/slide${index + 1}.xml.rels`;
    const more = rels.map(({ id, kind, target }) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${kind}" Target="${target}"/>`).join("");
    zip.file(name, `<Relationships><Relationship Id="layout" Type="x/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${more}</Relationships>`);
  });
  const layoutPart = new Part("ppt/slideLayouts/slideLayout1.xml");
  layoutPart.rel("slideMaster", "../slideMasters/slideMaster1.xml");
  layoutPart.write(zip, `<p:sldLayout ${NAMESPACES}><p:cSld name="Title and Content">${tree(layout)}</p:cSld></p:sldLayout>`);
  const masterPart = new Part("ppt/slideMasters/slideMaster1.xml");
  masterPart.rel("theme", "../theme/theme1.xml");
  masterPart.write(zip, `<p:sldMaster ${NAMESPACES}><p:cSld>${tree(master)}</p:cSld>${MAP}<p:txStyles>${styles}</p:txStyles></p:sldMaster>`);
  zip.file("ppt/theme/theme1.xml", theme);
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  writeContents(zip, []);
  return zip;
}

/** A PowerPoint's slides as the import makes them, `scale` canvas units a point: each picture's file is its name in the package. */
export async function readSample(from: SamplePptx | JSZip, scale = 2) {
  const zip = from instanceof JSZip ? from : await samplePptx(from);
  const deck = (await PptxDeck.open(zip))!;
  const leftOut: PptxLeftOut = {};
  const places: DeckLeftOutPlace[] = [];
  const shapes = new Map<string, string[]>();
  const slides: DeckSlide[] = [];
  for (let index = 0; index < deck.names.length; index++) slides.push(slideFromPptx((await deck.slide(index))!, { scale, x: 0, y: 0 }, (ref) => (zip.file(ref) ? ref : undefined), { name: "Notices.pptx", page: index + 1 }, leftOut, places, shapes));
  return { deck, slides, leftOut, places, shapes };
}

const EMU = 12700;
/** A place in points, as a shape's (`a:`) or a table's or chart's frame's (`p:`). */
export const xfrm = (x: number, y: number, w: number, h: number, more = "", prefix = "a") => `<${prefix}:xfrm ${more}><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></${prefix}:xfrm>`;

/** A shape: its place and paint (`p:spPr`'s inside), its words (`a:p`s), its placeholder. */
export function sp({ id = 2, name = "", ph = "", box = "", body = "", words = "", style = "" }: { id?: number; name?: string; ph?: string; box?: string; body?: string; words?: string; style?: string }): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${box}</p:spPr>${style}${words ? `<p:txBody>${body || "<a:bodyPr/>"}${words}</p:txBody>` : ""}</p:sp>`;
}

/** A paragraph of one run: its words, the run's own looks, the paragraph's. */
export const line = (text: string, look = 'sz="2000"', pPr = "", inside = "") => `<a:p>${pPr}<a:r><a:rPr ${look}>${inside}</a:rPr><a:t>${text}</a:t></a:r></a:p>`;
export const preset = (kind: string, handles = "") => `<a:prstGeom prst="${kind}"><a:avLst>${handles}</a:avLst></a:prstGeom>`;
export const solid = (color: string, inside = "") => `<a:solidFill><a:srgbClr val="${color}">${inside}</a:srgbClr></a:solidFill>`;

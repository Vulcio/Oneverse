import type JSZip from "jszip";
import { escapeXml } from "./ppt-xml.js";

/**
 * What writing a .pptx's package takes, whichever file it's made from: an old PowerPoint (ppt-package.ts, issue #841) or
 * an OpenDocument presentation (odp-package.ts, issue #837).
 */

export const NAMESPACES = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

/** A part being written, with the relationships it names. */
export class Part {
  private readonly rels: string[] = [];
  constructor(readonly name: string) {}
  rel(kind: string, target: string, outside = false): string {
    const known = this.rels.findIndex((one) => one.includes(`Type="${RELS}/${kind}" Target="${escapeXml(target)}"`));
    if (known >= 0) return `rId${known + 1}`;
    this.rels.push(`<Relationship Id="rId${this.rels.length + 1}" Type="${RELS}/${kind}" Target="${escapeXml(target)}"${outside ? ' TargetMode="External"' : ""}/>`);
    return `rId${this.rels.length}`;
  }
  write(zip: JSZip, xml: string) {
    zip.file(this.name, XML + xml);
    if (this.rels.length) zip.file(this.name.replace(/([^/]+)$/, "_rels/$1.rels"), `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.rels.join("")}</Relationships>`);
  }
}

/** What the package's parts are, and which one to start from: written once all of them are. */
export function writeContents(zip: JSZip, overrides: string[]) {
  zip.file("_rels/.rels", `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELS}/officeDocument" Target="ppt/presentation.xml"/></Relationships>`);
  const kinds = { rels: "application/vnd.openxmlformats-package.relationships+xml", xml: "application/xml", png: "image/png", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", tiff: "image/tiff", bmp: "image/bmp", emf: "image/x-emf", wmf: "image/x-wmf", pict: "image/x-pict", mp4: "video/mp4", webm: "video/webm", fntdata: "application/x-fontdata" };
  zip.file(
    "[Content_Types].xml",
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${Object.entries(kinds)
      .map(([extension, type]) => `<Default Extension="${extension}" ContentType="${type}"/>`)
      .join("")}${overrides.join("")}</Types>`,
  );
}

/** A slide's shapes. */
export const tree = (shapes: string) => `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree>`;

/** A slide's notes, a paragraph for each of these. */
export const notesXml = (paragraphs: string[]) => `<p:notes ${NAMESPACES}><p:cSld>${tree(`<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>${paragraphs.map((words) => `<a:p>${words ? `<a:r><a:t>${escapeXml(words)}</a:t></a:r>` : ""}</a:p>`).join("")}</p:txBody></p:sp>`)}</p:cSld></p:notes>`;

/** A theme: its colours by name (RRGGBB), its headings' and its words' fonts. */
export function themeXml(name: string, colors: [string, string][], heading: string, body: string): string {
  const face = (tag: string, font: string) => `<a:${tag}><a:latin typeface="${escapeXml(font)}"/><a:ea typeface=""/><a:cs typeface=""/></a:${tag}>`;
  const three = (xml: string) => xml.repeat(3);
  return `<a:theme ${NAMESPACES} name="${escapeXml(name)}"><a:themeElements><a:clrScheme name="PowerPoint">${colors.map(([tag, color]) => `<a:${tag}><a:srgbClr val="${color}"/></a:${tag}>`).join("")}</a:clrScheme><a:fontScheme name="PowerPoint">${face("majorFont", heading)}${face("minorFont", body)}</a:fontScheme><a:fmtScheme name="PowerPoint"><a:fillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:fillStyleLst><a:lnStyleLst>${three('<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>')}</a:lnStyleLst><a:effectStyleLst>${three("<a:effectStyle><a:effectLst/></a:effectStyle>")}</a:effectStyleLst><a:bgFillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
}

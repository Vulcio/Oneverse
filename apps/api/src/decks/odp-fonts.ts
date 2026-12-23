import type JSZip from "jszip";
import { allOf, childOf, elementsOf, type OdpNode } from "./odp-xml.js";
import type { Part } from "./pptx-writer.js";
import { escapeXml } from "./ppt-xml.js";

const FACES = ["regular", "bold", "italic", "boldItalic"] as const;
const isFont = (data: Buffer) => data.length > 12 && [0x00010000, 0x74727565, 0x4f54544f].includes(data.readUInt32BE(0));

/** A font's own word on who may embed it (its OS/2 table's fsType) and how heavy it is; nothing said is anyone, and regular. */
function rightsOf(font: Buffer): { fsType: number; weight: number } {
  const tables = font.readUInt16BE(4);
  for (let index = 0; index < tables && 28 + index * 16 <= font.length; index++) {
    const at = 12 + index * 16;
    if (font.toString("latin1", at, at + 4) !== "OS/2") continue;
    const start = font.readUInt32BE(at + 8);
    if (start + 10 <= font.length) return { weight: font.readUInt16BE(start + 4), fsType: font.readUInt16BE(start + 8) };
  }
  return { fsType: 0, weight: 400 };
}

/** A font as a .pptx carries it: in an Embedded OpenType (2.1), with its maker's embedding rights. */
function embedded(font: Buffer, italic: boolean): Buffer {
  const { fsType, weight } = rightsOf(font);
  const head = Buffer.alloc(100);
  head.writeUInt32LE(head.length + font.length, 0);
  head.writeUInt32LE(font.length, 4);
  head.writeUInt32LE(0x00020001, 8);
  head[27] = italic ? 1 : 0;
  head.writeUInt32LE(weight, 28);
  head.writeUInt16LE(fsType, 32);
  head.writeUInt16LE(0x504c, 34);
  return Buffer.concat([head, font]);
}

/** The fonts a presentation carries, written as a .pptx's: gives the list its presentation names them in. */
export async function fontsXml(from: JSZip, roots: (OdpNode | undefined)[], into: JSZip, presentation: Part): Promise<string> {
  const families = new Map<string, string[]>();
  const taken = new Set<string>();
  for (const face of roots.flatMap((root) => elementsOf(childOf(root, "office:font-face-decls")))) {
    const family = (face.attrs["svg:font-family"] ?? "").split(",")[0]!.replace(/["']/g, "").trim();
    for (const { attrs } of allOf(face, "svg:font-face-uri")) {
      const [bold, italic] = [/bold|[6-9]00/.test(attrs["loext:font-weight"] ?? ""), /italic|oblique/.test(attrs["loext:font-style"] ?? "")];
      const kind = FACES[(bold ? 1 : 0) + (italic ? 2 : 0)]!;
      if (!family || taken.has(`${family} ${kind}`)) continue;
      const data = await from.file((attrs["xlink:href"] ?? "").replace(/^\.\//, ""))?.async("nodebuffer");
      if (!data || !isFont(data)) continue;
      taken.add(`${family} ${kind}`);
      const name = `fonts/font${taken.size}.fntdata`;
      into.file(`ppt/${name}`, embedded(data, italic));
      families.set(family, [...(families.get(family) ?? []), `<p:${kind} r:id="${presentation.rel("font", name)}"/>`]);
    }
  }
  if (!families.size) return "";
  return `<p:embeddedFontLst>${[...families].map(([family, faces]) => `<p:embeddedFont><p:font typeface="${escapeXml(family)}"/>${faces.join("")}</p:embeddedFont>`).join("")}</p:embeddedFontLst>`;
}

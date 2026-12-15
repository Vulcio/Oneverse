import JSZip from "jszip";

/** One face of a font a PowerPoint carries (`ppt/fonts/*.fntdata`), as its text names it. */
export interface PptxFontFile {
  /** The family as the deck's text names it (`p:font typeface`): "Raleway", "Ubuntu Light". */
  family: string;
  /** Which of the family's four faces PowerPoint keeps it as. */
  face: "regular" | "bold" | "italic" | "boldItalic";
  data: Uint8Array;
}

/** A face made ready for a browser: an sfnt font (TrueType or OpenType), and what it is. */
export interface EmbeddedFont {
  font: Uint8Array;
  mimeType: "font/ttf" | "font/otf";
  weight: number;
  italic: boolean;
}

/** Why a face can't be used: its maker doesn't allow it, it's packed in a way we can't open, or it isn't a font. */
export type EmbeddedFontProblem = "restricted" | "compressed" | "unreadable";

/** Unpacks MicroType Express (the font data of an EOT whose flags say compressed) into an sfnt font. */
export type MtxUnpack = (data: Uint8Array) => Uint8Array;

const FACES = ["regular", "bold", "italic", "boldItalic"] as const;

/**
 * The fonts a PowerPoint carries (its "Embed fonts in the file"): each face
 * its presentation lists, with the family its text names, read from the
 * part its relationship points to. Nothing when it carries none.
 */
export async function pptxFonts(bytes: ArrayBuffer): Promise<PptxFontFile[]> {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? null;
  const presentation = (await read("ppt/presentation.xml")) ?? "";
  const list = /<p:embeddedFontLst\b[^>]*>([\s\S]*?)<\/p:embeddedFontLst>/.exec(presentation)?.[1];
  if (!list) return [];
  const rels = (await read("ppt/_rels/presentation.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const [rel] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(rel)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(rel)?.[1];
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`);
  }
  const found: PptxFontFile[] = [];
  for (const [, entry] of list.matchAll(/<p:embeddedFont\b[^>]*>([\s\S]*?)<\/p:embeddedFont>/g)) {
    const family = unescapeXml(/<p:font\b[^>]*\btypeface="([^"]*)"/.exec(entry!)?.[1] ?? "").trim();
    if (!family) continue;
    for (const face of FACES) {
      const id = new RegExp(`<p:${face}\\b[^>]*\\br:id="([^"]+)"`).exec(entry!)?.[1];
      const name = id ? targets.get(id) : undefined;
      const data = name ? await zip.file(name)?.async("uint8array") : undefined;
      if (data?.length) found.push({ family: family.slice(0, 80), face, data });
    }
  }
  return found;
}

/** TTEMBED_TTCOMPRESSED: the font data is MicroType Express. */
const COMPRESSED = 0x4;
/** TTEMBED_XORENCRYPTDATA: each byte of the font data XORed with 0x50. */
const XORED = 0x10000000;
/** The EOT versions there are (1.0, 2.1, 2.2). */
const VERSIONS = new Set([0x00010000, 0x00020001, 0x00020002]);

/**
 * A face as a browser takes it, from the Embedded OpenType PowerPoint keeps
 * it in: its font data (always the container's last part) taken out, XOR
 * undone, MicroType Express unpacked by `unpack` when there is one. Its
 * weight and slant from the container, the face it's kept as filling in.
 *
 * Its maker's embedding rights (the font's fsType, copied into the
 * container) are kept to: a font only installable on the maker's terms
 * ("restricted licence") or embeddable only as pictures ("bitmap only") is
 * left out, as PowerPoint itself only shows it as pictures or not at all.
 */
export function fontFromEot(file: PptxFontFile, unpack: MtxUnpack | null): EmbeddedFont | EmbeddedFontProblem {
  const data = file.data;
  if (data.length < 82) return "unreadable";
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const size = view.getUint32(0, true);
  const fontSize = view.getUint32(4, true);
  const version = view.getUint32(8, true);
  const flags = view.getUint32(12, true);
  if (!VERSIONS.has(version) || view.getUint16(34, true) !== 0x504c || size > data.length || fontSize === 0 || fontSize > size - 82) return "unreadable";
  const fsType = view.getUint16(32, true);
  // Restricted licence embedding (0x0002) or bitmap embedding only (0x0200).
  if ((fsType & 0x000f) === 0x0002 || fsType & 0x0200) return "restricted";
  let font: Uint8Array = data.slice(size - fontSize, size);
  if (flags & XORED) font = font.map((byte) => byte ^ 0x50);
  if (flags & COMPRESSED) {
    if (!unpack) return "compressed";
    try {
      font = unpack(font);
    } catch {
      return "unreadable";
    }
  }
  const signature = font.length >= 12 ? new DataView(font.buffer, font.byteOffset, 4).getUint32(0) : 0;
  // TrueType (1.0 or "true") or OpenType with CFF outlines ("OTTO").
  if (signature !== 0x00010000 && signature !== 0x74727565 && signature !== 0x4f54544f) return "unreadable";
  const said = view.getUint32(28, true);
  const bold = file.face === "bold" || file.face === "boldItalic";
  const weight = said >= 1 && said <= 1000 ? (bold && said <= 400 ? 700 : said) : bold ? 700 : 400;
  const italic = data[27] !== 0 || file.face === "italic" || file.face === "boldItalic";
  return { font, mimeType: signature === 0x4f54544f ? "font/otf" : "font/ttf", weight, italic };
}

function unescapeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name]!);
}

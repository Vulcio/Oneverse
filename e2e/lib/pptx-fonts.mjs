// Fonts embedded in a PowerPoint as PowerPoint does (File > Options > Save > Embed fonts in the file): each face an
// Embedded OpenType in ppt/fonts, listed in the presentation with the family its text names (issue #718).
import { strFromU8, strToU8 } from "fflate";

/** A font in an Embedded OpenType (2.1), uncompressed: scrambled with XOR when asked, with its maker's embedding rights. */
export function eot(font, { fsType = 0, weight = 400, italic = false, xor = false } = {}) {
  const head = Buffer.alloc(100);
  const data = xor ? Buffer.from(font.map((byte) => byte ^ 0x50)) : Buffer.from(font);
  head.writeUInt32LE(head.length + data.length, 0);
  head.writeUInt32LE(data.length, 4);
  head.writeUInt32LE(0x00020001, 8);
  head.writeUInt32LE(xor ? 0x10000000 : 0, 12);
  head[27] = italic ? 1 : 0;
  head.writeUInt32LE(weight, 28);
  head.writeUInt16LE(fsType, 32);
  head.writeUInt16LE(0x504c, 34);
  return Buffer.concat([head, data]);
}

/** A PowerPoint's unzipped parts (fflate's) given the fonts: `[{ family, data }]`, each its family's regular face. */
export function embedFonts(files, fonts) {
  const rels = fonts.map((_, index) => `<Relationship Id="rIdFont${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font${index + 1}.fntdata"/>`).join("");
  fonts.forEach((font, index) => (files[`ppt/fonts/font${index + 1}.fntdata`] = font.data));
  files["ppt/_rels/presentation.xml.rels"] = strToU8(strFromU8(files["ppt/_rels/presentation.xml.rels"]).replace("</Relationships>", `${rels}</Relationships>`));
  files["[Content_Types].xml"] = strToU8(strFromU8(files["[Content_Types].xml"]).replace("<Default ", '<Default Extension="fntdata" ContentType="application/x-fontdata"/><Default '));
  const list = fonts.map((font, index) => `<p:embeddedFont><p:font typeface="${font.family}"/><p:regular r:id="rIdFont${index + 1}"/></p:embeddedFont>`).join("");
  files["ppt/presentation.xml"] = strToU8(strFromU8(files["ppt/presentation.xml"]).replace(/(<p:notesSz\b[^>]*\/>)/, `$1<p:embeddedFontLst>${list}</p:embeddedFontLst>`));
  return files;
}

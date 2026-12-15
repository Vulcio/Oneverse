import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";
import { fontFromEot, pptxFonts, type PptxFontFile } from "./pptx-fonts.js";

/** A stand-in for a TrueType font: its signature, then anything. */
const TRUETYPE = Uint8Array.from([0, 1, 0, 0, 0, 4, 0, 0x80, 0, 3, 0, 0x20, 1, 2, 3, 4]);

/** An Embedded OpenType (2.1) as PowerPoint writes one, its names left empty. */
function eot(font: Uint8Array, { flags = 0, fsType = 0, weight = 400, italic = false } = {}): Uint8Array {
  const head = new Uint8Array(100);
  const view = new DataView(head.buffer);
  const data = flags & 0x10000000 ? font.map((byte) => byte ^ 0x50) : font;
  view.setUint32(0, head.length + data.length, true);
  view.setUint32(4, data.length, true);
  view.setUint32(8, 0x00020001, true);
  view.setUint32(12, flags, true);
  head[27] = italic ? 1 : 0;
  view.setUint32(28, weight, true);
  view.setUint16(32, fsType, true);
  view.setUint16(34, 0x504c, true);
  const whole = new Uint8Array(head.length + data.length);
  whole.set(head);
  whole.set(data, head.length);
  return whole;
}

const file = (data: Uint8Array, face: PptxFontFile["face"] = "regular"): PptxFontFile => ({ family: "Brand Sans", face, data });

describe("a PowerPoint's embedded fonts", () => {
  it("takes the font out of its Embedded OpenType, with its weight and slant", () => {
    const read = fontFromEot(file(eot(TRUETYPE, { weight: 300, italic: true })), null);
    expect(read).toEqual({ font: TRUETYPE, mimeType: "font/ttf", weight: 300, italic: true });
  });

  it("undoes the XOR PowerPoint may scramble it with", () => {
    const read = fontFromEot(file(eot(TRUETYPE, { flags: 0x10000000 })), null);
    expect(typeof read === "object" && [...read.font]).toEqual([...TRUETYPE]);
  });

  it("says an OpenType font with CFF outlines is one", () => {
    const otto = Uint8Array.from([0x4f, 0x54, 0x54, 0x4f, ...TRUETYPE.slice(4)]);
    expect(fontFromEot(file(eot(otto)), null)).toMatchObject({ mimeType: "font/otf" });
  });

  it("is bold when kept as the bold face, whatever weight it says", () => {
    expect(fontFromEot(file(eot(TRUETYPE, { weight: 400 }), "boldItalic"), null)).toMatchObject({ weight: 700, italic: true });
    expect(fontFromEot(file(eot(TRUETYPE, { weight: 900 }), "bold"), null)).toMatchObject({ weight: 900, italic: false });
  });

  it("unpacks MicroType Express with what it's given, and says when it has nothing to unpack it with", () => {
    const packed = eot(Uint8Array.from([3, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9, 9]), { flags: 0x4 });
    expect(fontFromEot(file(packed), null)).toBe("compressed");
    expect(fontFromEot(file(packed), () => TRUETYPE)).toMatchObject({ font: TRUETYPE });
    expect(
      fontFromEot(file(packed), () => {
        throw new Error("corrupt");
      }),
    ).toBe("unreadable");
  });

  it("keeps to its maker's embedding rights", () => {
    expect(fontFromEot(file(eot(TRUETYPE, { fsType: 0x0002 })), null)).toBe("restricted");
    expect(fontFromEot(file(eot(TRUETYPE, { fsType: 0x0200 })), null)).toBe("restricted");
    // Preview & print and editable embedding are shown.
    expect(fontFromEot(file(eot(TRUETYPE, { fsType: 0x0004 })), null)).toMatchObject({ weight: 400 });
    expect(fontFromEot(file(eot(TRUETYPE, { fsType: 0x0008 })), null)).toMatchObject({ weight: 400 });
  });

  it("refuses what isn't a font", () => {
    expect(fontFromEot(file(Uint8Array.from([1, 2, 3])), null)).toBe("unreadable");
    expect(fontFromEot(file(eot(Uint8Array.from([0x3c, 0x73, 0x76, 0x67, 1, 2, 3, 4, 5, 6, 7, 8]))), null)).toBe("unreadable");
    const wrongMagic = eot(TRUETYPE);
    wrongMagic[34] = 0;
    expect(fontFromEot(file(wrongMagic), null)).toBe("unreadable");
  });

  it("reads which fonts a PowerPoint carries, by the family its text names", async () => {
    const zip = new JSZip();
    zip.file(
      "ppt/presentation.xml",
      `<p:presentation xmlns:p="p" xmlns:r="r"><p:embeddedFontLst><p:embeddedFont><p:font typeface="Brand &amp; Co" pitchFamily="2"/><p:regular r:id="rId8"/><p:bold r:id="rId9"/></p:embeddedFont><p:embeddedFont><p:font typeface="Missing"/><p:regular r:id="rId99"/></p:embeddedFont></p:embeddedFontLst></p:presentation>`,
    );
    zip.file(
      "ppt/_rels/presentation.xml.rels",
      `<Relationships><Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.fntdata"/><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font2.fntdata"/></Relationships>`,
    );
    zip.file("ppt/fonts/font1.fntdata", eot(TRUETYPE));
    zip.file("ppt/fonts/font2.fntdata", eot(TRUETYPE, { weight: 700 }));
    const found = await pptxFonts(await zip.generateAsync({ type: "arraybuffer" }));
    expect(found.map((one) => [one.family, one.face, one.data.length])).toEqual([
      ["Brand & Co", "regular", 116],
      ["Brand & Co", "bold", 116],
    ]);
  });
});

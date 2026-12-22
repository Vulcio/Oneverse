import JSZip from "jszip";
import { describe, expect, it } from "vite-plus/test";
import { openPptx, PptxTooBig } from "./pptx-package.js";

const packed = async (parts: Record<string, string | Uint8Array>) => {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(parts)) zip.file(name, data);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
};
const limits = { bytes: 3_000_000, xml: 1_000_000, parts: 4 };

describe("a PowerPoint's package, opened (issue #778)", () => {
  it("reads its parts, their names with slashes", async () => {
    const zip = await openPptx(await packed({ "ppt\\slides\\slide1.xml": "<p:sld/>", "ppt/media/a.bin": new Uint8Array([1, 2]) }), limits);
    expect(await zip.file("ppt/slides/slide1.xml")!.async("string")).toBe("<p:sld/>");
    expect(await zip.file("ppt/media/a.bin")!.async("uint8array")).toHaveLength(2);
  });

  it("stops at one that unpacks to too much, however small the file", async () => {
    const bomb = await packed({ "ppt/media/a.bin": new Uint8Array(2_000_000), "ppt/media/b.bin": new Uint8Array(2_000_000) });
    expect(bomb.length).toBeLessThan(20_000);
    await expect(openPptx(bomb, limits)).rejects.toThrow(PptxTooBig);
    await expect(openPptx(await packed({ "ppt/slides/slide1.xml": " ".repeat(1_200_000) }), limits)).rejects.toThrow(PptxTooBig);
    await expect(openPptx(await packed(Object.fromEntries(["a", "b", "c", "d", "e"].map((name) => [name, ""]))), limits)).rejects.toThrow("too many parts");
  });
});

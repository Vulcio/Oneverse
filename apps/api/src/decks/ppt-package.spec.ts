import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { parse } from "pptxtojson/dist/index.js";
import { describe, expect, it } from "vite-plus/test";
import { isOldOffice, PptUnreadable } from "./ppt-container.js";
import { pptxFromPpt } from "./ppt-package.js";
import { preparePptx } from "./pptx-prepare.js";
import { slideFromPptx } from "./read-pptx.js";

/** Two slides made for these tests (no one's document), saved as PowerPoint 97-2003 does. */
const notices = () => gunzipSync(readFileSync(new URL("../../../../e2e/fixtures/decks/notices.ppt.gz", import.meta.url)));

/** An old Office file holding empty streams of these names: enough to say what kind it is. */
function container(names: string[]): Buffer {
  const file = Buffer.alloc(512 * 4, 0xff);
  file.fill(0, 0, 76);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(file);
  file.writeUInt16LE(3, 26);
  file.writeUInt16LE(9, 30);
  file.writeUInt16LE(6, 32);
  file.writeUInt32LE(1, 44); // one sector of table
  file.writeUInt32LE(1, 48); // the directory's
  file.writeUInt32LE(4096, 56);
  file.writeUInt32LE(0xfffffffe, 60);
  file.writeUInt32LE(0xfffffffe, 68);
  file.writeUInt32LE(0, 76);
  file.writeUInt32LE(0xfffffffd, 512);
  file.writeUInt32LE(0xfffffffe, 516);
  file.fill(0, 1024, 1536);
  ["Root Entry", ...names].forEach((name, index) => {
    const at = 1024 + index * 128;
    file.write(name, at, "utf16le");
    file.writeUInt16LE((name.length + 1) * 2, at + 64);
    file[at + 66] = index ? 2 : 5;
    file.writeInt32LE(-1, at + 68);
    file.writeInt32LE(index && index < names.length ? index + 1 : -1, at + 72);
    file.writeInt32LE(index || !names.length ? -1 : 1, at + 76);
    file.writeUInt32LE(0xfffffffe, at + 116);
  });
  return file;
}

const slidesOf = async (file: Buffer) => {
  const zip = await pptxFromPpt(file);
  await preparePptx(zip);
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  const { slides } = await parse(bytes, { imageMode: "base64", videoMode: "none", audioMode: "none" });
  return { zip, slides: slides.map((slide) => slideFromPptx(slide, { scale: 2, x: 0, y: 0 }, (url) => url.slice(0, 20), { name: "Notices", page: 1 })) };
};

describe("an old PowerPoint (.ppt, issue #841)", () => {
  it("is known by its first bytes", () => {
    expect(isOldOffice(notices())).toBe(true);
    expect(isOldOffice(Buffer.from("PK\u0003\u0004 a new one"))).toBe(false);
  });

  it("comes in as a new one's package: its words and their looks, points under points, background, notes and transition", async () => {
    const { zip, slides } = await slidesOf(notices());
    expect(slides).toHaveLength(2);
    const [welcome] = slides;
    expect(welcome!.background.color).toBe("#1f3a5f");
    expect(welcome!.notes).toBe("Greet the visitors");
    const [title, list] = welcome!.elements.filter((element) => element.kind === "text");
    expect(title).toMatchObject({ x: 158, w: 1124, size: 88, color: "#ffffff" });
    expect(title!.paragraphs[0]).toMatchObject({ align: "center", runs: [{ text: "Welcome home", bold: true, font: "Georgia" }] });
    expect(list!.paragraphs.map(({ list: kind, level, runs }) => [kind, level ?? 0, runs[0]!.text, runs[0]!.size ?? list!.size])).toEqual([
      ["bullet", 0, "First point", 56],
      ["bullet", 1, "Under it", 36],
      ["bullet", 0, "Second point", 56],
    ]);
    expect(await zip.file("ppt/slides/slide1.xml")!.async("string")).toContain('<p:push dir="u"/>');
  });

  it("…its shapes, its pictures (a WMF drawing among them), and a tick that isn't an ü", async () => {
    const { zip, slides } = await slidesOf(notices());
    const [, second] = slides;
    expect(second!.elements.find((element) => element.kind === "shape")).toMatchObject({ fill: "#ff0000", x: 864, y: 144, w: 432, h: 288 });
    expect(second!.elements.filter((element) => element.kind === "picture").map((element) => [element.x, element.y, element.w, element.h])).toEqual([
      [144, 144, 576, 288],
      [144, 504, 288, 288],
    ]);
    expect(Object.keys(zip.files).filter((name) => /media\/./.test(name))).toEqual(["ppt/media/image1.png", "ppt/media/image2.wmf"]);
    const words = second!.elements.find((element) => element.kind === "text")!;
    expect(words.paragraphs[0]!.runs.map((run) => run.text).join("")).toBe("✓ Coffee is served");
    expect(words.paragraphs[0]!.runs[0]!.font).not.toBe("Wingdings");
  });

  it("has a white background where its slide says no colour", async () => {
    const file = Buffer.from(notices());
    const color = file.indexOf(Buffer.from([0x81, 0x01, 0x1f, 0x3a, 0x5f, 0x00]));
    file.writeUInt16LE(0x01be, color); // a setting we don't read
    // Green as its scheme's background colour, which PowerPoint leaves out of it.
    const scheme = Buffer.from([0x10, 0x00, 0xf0, 0x07, 0x20, 0x00, 0x00, 0x00]);
    for (let at = file.indexOf(scheme); at >= 0; at = file.indexOf(scheme, at + 8)) file.writeUInt32LE(0x00ff00, at + 8);
    const { slides } = await slidesOf(file);
    expect(slides[0]!.background.color).toBe("#ffffff");
  });

  it("passes over a master's own style for text boxes, as PowerPoint does", async () => {
    const file = Buffer.from(notices());
    // The last such style is the master's (the first is the document's): underlined, where the box says nothing of it.
    const style = file.lastIndexOf(Buffer.from([0x40, 0x00, 0xa3, 0x0f]));
    file.writeUInt16LE(4, style + 52);
    const { slides } = await slidesOf(file);
    const words = slides[1]!.elements.find((element) => element.kind === "text")!;
    expect(words.paragraphs[0]!.runs.some((run) => run.underline)).toBe(false);
  });

  it("says why one can't be read", async () => {
    await expect(pptxFromPpt(container(["WordDocument"]))).rejects.toThrow("This isn't a PowerPoint file");
    await expect(pptxFromPpt(container(["EncryptedPackage"]))).rejects.toThrow("protected by a password");
    await expect(pptxFromPpt(container(["PP40"]))).rejects.toThrow("from before 1997");
    await expect(pptxFromPpt(container(["PowerPoint Document", "PersistentStorage"]))).rejects.toThrow(/damaged|no slides/);
  });

  it("never does more than refuse a damaged one", async () => {
    const whole = notices();
    for (const size of [600, 5000, 40_000, whole.length >> 1]) await pptxFromPpt(whole.subarray(0, size)).catch((error: unknown) => expect(error).toBeInstanceOf(PptUnreadable));
    // Bytes changed here and there (the same ones each time).
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647);
    for (let turn = 0; turn < 40; turn++) {
      const file = Buffer.from(whole);
      for (let change = 0; change < 30; change++) file[512 + (next() % (file.length - 512))] = next() & 0xff;
      await pptxFromPpt(file).catch((error: unknown) => expect(error).toBeInstanceOf(PptUnreadable));
    }
  });
});

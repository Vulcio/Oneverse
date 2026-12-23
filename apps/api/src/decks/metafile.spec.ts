import sharp from "sharp";
import { describe, expect, it } from "vite-plus/test";
import { bitmapPicture } from "./bitmap.js";
import { metafilePicture } from "./metafile.js";
import { backdrop } from "./ppt-backdrop.js";
import { signsOf } from "./symbol-fonts.js";

const record = (type: number, ...words: number[]) => {
  const made = Buffer.alloc(6 + words.length * 2);
  made.writeUInt32LE(3 + words.length, 0);
  made.writeUInt16LE(type, 4);
  words.forEach((word, index) => made.writeUInt16LE(word & 0xffff, 6 + index * 2));
  return made;
};
/** A Windows drawing 1000 by 500 units, 500 to an inch. */
function wmf(...records: Buffer[]): Buffer {
  const place = Buffer.alloc(22);
  place.writeUInt32LE(0x9ac6cdd7, 0);
  place.writeInt16LE(1000, 10);
  place.writeInt16LE(500, 12);
  place.writeUInt16LE(500, 14);
  const head = Buffer.alloc(18);
  head.writeUInt16LE(1, 0);
  head.writeUInt16LE(9, 2);
  head.writeUInt16LE(0x300, 4);
  return Buffer.concat([place, head, record(0x20b, 0, 0), record(0x20c, 500, 1000), ...records, record(0)]);
}
const brush = (red: number, green: number, blue: number) => [record(0x2fc, 0, red | (green << 8), blue, 0), record(0x12d, 0)];
const at = async (png: Buffer, x: number, y: number) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const from = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4;
  return [...data.subarray(from, from + 4)];
};

describe("Windows' old drawings (WMF, EMF), as pictures", () => {
  it("draws its shapes in their colours, nothing where nothing's drawn", async () => {
    // A blue rectangle over its left half: bottom, right, top, left.
    const drawn = await metafilePicture(wmf(...brush(0, 0, 255), record(0x41b, 500, 500, 0, 0)));
    expect(drawn!.width / drawn!.height).toBeCloseTo(2, 1);
    expect(await at(drawn!.png, 0.25, 0.5)).toEqual([0, 0, 255, 255]);
    expect((await at(drawn!.png, 0.75, 0.5))[3]).toBe(0);
  });

  it("isn't fooled by another file, or a cut one", async () => {
    expect(await metafilePicture(Buffer.from("not a drawing"))).toBeNull();
    const whole = wmf(...brush(255, 0, 0), record(0x41b, 500, 1000, 0, 0));
    for (let size = 0; size < whole.length; size += 7) await expect(metafilePicture(whole.subarray(0, size))).resolves.not.toThrow;
  });

  it("fills a slide as its background, on the colour under it", async () => {
    const made = await backdrop(wmf(...brush(0, 0, 255), record(0x41b, 500, 500, 0, 0)), "ffee00", 4 / 3);
    const { width, height } = await sharp(made).metadata();
    expect(width! / height!).toBeCloseTo(4 / 3, 1);
    expect(await at(made, 0.75, 0.5)).toEqual([255, 238, 0, 255]);
  });
});

describe("bitmaps and fonts of signs", () => {
  it("reads a bitmap (BMP), its rows from the bottom", async () => {
    const file = Buffer.alloc(54 + 16);
    file.write("BM");
    file.writeUInt32LE(54, 10);
    file.writeUInt32LE(40, 14);
    file.writeInt32LE(2, 18);
    file.writeInt32LE(2, 22);
    file.writeUInt16LE(1, 26);
    file.writeUInt16LE(24, 28);
    file.set([0, 0, 255], 54); // red (written blue first), bottom left
    const drawn = await bitmapPicture(file);
    expect([drawn!.width, drawn!.height]).toEqual([2, 2]);
    expect(await at(drawn!.png, 0.1, 0.9)).toEqual([255, 0, 0, 255]);
    expect(await bitmapPicture(Buffer.from("BM"))).toBeNull();
  });

  it("says what Symbol's and Wingdings' letters show", () => {
    expect(signsOf("Symbol", "abg")).toBe("αβγ");
    expect(signsOf("Wingdings", "\uf0fc \uf0e0")).toBe("✓ →");
    expect(signsOf("Arial", "ü")).toBeNull();
  });
});

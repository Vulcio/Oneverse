import sharp from "sharp";

/** The most pixels a picture is worked on at: well over a screen's. */
export const MOST_PIXELS = 40_000_000;

/** A bitmap (BMP) as its pixels, red, green, blue and alpha; null for the ways of packing one that aren't read here. */
export function bitmapPixels(file: Buffer): { data: Buffer; width: number; height: number } | null {
  if (file.length < 54 || file.toString("latin1", 0, 2) !== "BM") return null;
  const start = file.readUInt32LE(10);
  const head = file.readUInt32LE(14);
  const width = file.readInt32LE(18);
  const tall = file.readInt32LE(22);
  const height = Math.abs(tall);
  const depth = file.readUInt16LE(28);
  const packing = file.readUInt32LE(30);
  if (head < 40 || width <= 0 || height === 0 || width * height > MOST_PIXELS || ![1, 4, 8, 16, 24, 32].includes(depth)) return null;
  // Plain, or (for 16 and 32 bits) with masks saying where each colour is.
  if (packing !== 0 && !(packing === 3 && depth >= 16)) return null;
  const colors = 14 + head;
  const row = Math.ceil((width * depth) / 32) * 4;
  const data = Buffer.alloc(width * height * 4, 255);
  for (let y = 0; y < height; y++) {
    const from = start + (tall > 0 ? height - 1 - y : y) * row;
    if (from + row > file.length) continue;
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      let at: number;
      if (depth <= 8) {
        const index = (file[from + Math.floor((x * depth) / 8)]! >> (8 - depth - ((x * depth) % 8))) & ((1 << depth) - 1);
        at = colors + index * 4;
      } else if (depth === 16) {
        const value = file.readUInt16LE(from + x * 2);
        // Five bits each, unless its mask for green says six.
        const six = packing === 3 && colors + 8 <= file.length && file.readUInt32LE(54 + 4) === 0x7e0;
        data[to] = ((value >> (six ? 11 : 10)) & 31) * 8.226;
        data[to + 1] = six ? ((value >> 5) & 63) * 4.048 : ((value >> 5) & 31) * 8.226;
        data[to + 2] = (value & 31) * 8.226;
        continue;
      } else at = from + (x * depth) / 8;
      if (at + 3 > file.length) continue;
      data[to] = file[at + 2]!;
      data[to + 1] = file[at + 1]!;
      data[to + 2] = file[at]!;
    }
  }
  return { data, width, height };
}

/** A picture with one of its colours (RRGGBB) seen through, as a PNG. */
export async function seenThrough(picture: Buffer, color: string): Promise<Buffer> {
  const pixels = async () => {
    const { data, info } = await sharp(picture, { limitInputPixels: MOST_PIXELS }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  };
  const { data, width, height } = bitmapPixels(picture) ?? (await pixels());
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16));
  for (let at = 0; at < data.length; at += 4) if (data[at] === red && data[at + 1] === green && data[at + 2] === blue) data[at + 3] = 0;
  return sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

/** A bitmap as a PNG; null when it isn't one, or can't be read. */
export async function bitmapPicture(file: Buffer): Promise<{ png: Buffer; width: number; height: number } | null> {
  const bitmap = bitmapPixels(file);
  if (!bitmap) return null;
  const { data, width, height } = bitmap;
  return { png: await sharp(data, { raw: { width, height, channels: 4 } }).png().toBuffer(), width, height };
}

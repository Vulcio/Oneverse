import sharp from "sharp";
import { bitmapPicture, MOST_PIXELS } from "./bitmap.js";
import { metafilePicture } from "./metafile.js";

/** How far a picture's shape may be from the slide's before it's stretched to it: a deck's background fills the slide without stretching. */
const NEAR = 0.02;

/** A picture as a slide's whole background: stretched to the slide's shape (`ratio`, its width to its height) as PowerPoint does, on the colour (RRGGBB) under what's seen through. */
export async function backdrop(picture: Buffer, color: string, ratio: number): Promise<Buffer> {
  const drawn = (await metafilePicture(picture)) ?? (await bitmapPicture(picture));
  const data = drawn?.png ?? picture;
  const { width, height, hasAlpha, format } = await sharp(data, { limitInputPixels: MOST_PIXELS }).metadata();
  if (!width || !height) return picture;
  const stretched = Math.abs(width / height / ratio - 1) > NEAR;
  if (!stretched && !hasAlpha) return data;
  const made = sharp(data, { limitInputPixels: MOST_PIXELS }).resize(stretched ? { width, height: Math.max(1, Math.round(width / ratio)), fit: "fill" } : {}).flatten({ background: `#${color}` });
  return format === "jpeg" ? made.jpeg({ quality: 92 }).toBuffer() : made.png().toBuffer();
}

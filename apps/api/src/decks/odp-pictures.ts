import type JSZip from "jszip";
import sharp from "sharp";
import { bitmapPicture, MOST_PIXELS } from "./bitmap.js";
import { metafilePicture } from "./metafile.js";
import type { OdpProps } from "./odp-styles.js";
import { lengthOf, shareOf } from "./odp-xml.js";

/** One of the presentation's pictures: what it is by its first bytes, and its size when it's known. */
export interface OdpPicture {
  data: Buffer;
  extension: string;
  /** In pixels, and in EMU as it was made to be shown. */
  pixels?: [number, number];
  size?: [number, number];
}

const EMU_PER_INCH = 914400;

/** What a picture is; null for one that isn't read (StarView's own metafiles among them). */
function kindOf(data: Buffer): string | null {
  const start = data.toString("latin1", 0, 12);
  if (start.startsWith("\x89PNG")) return "png";
  if (start.startsWith("\xff\xd8")) return "jpeg";
  if (start.startsWith("GIF8")) return "gif";
  if (start.startsWith("RIFF") && start.endsWith("WEBP")) return "webp";
  if (start.startsWith("BM")) return "bmp";
  if (start.startsWith("II*\0") || start.startsWith("MM\0*")) return "tiff";
  if (start.startsWith("\xd7\xcd\xc6\x9a") || start.startsWith("\x01\0\x09\0")) return "wmf";
  if (start.startsWith("\x01\0\0\0") && data.toString("latin1", 40, 44) === " EMF") return "emf";
  if (/<svg[\s>]/.test(data.toString("utf8", 0, 4096))) return "svg";
  return null;
}

/** A picture in the package, by the address its drawing gives. A drawn one (SVG) is made one screens show. */
export async function readPicture(zip: JSZip, href: string): Promise<OdpPicture | null> {
  const name = href.replace(/^\.\//, "");
  let data = await zip.file(name)?.async("nodebuffer");
  if (!data) return null;
  let extension = kindOf(data);
  if (!extension) return null;
  if (extension === "svg") {
    try {
      const { width = 0 } = await sharp(data, { limitInputPixels: MOST_PIXELS }).metadata();
      // As sharp as a slide's width needs, whatever size it was drawn at.
      const density = Math.max(72, Math.min(1200, (72 * 1600) / (width || 1600)));
      const { data: png, info } = await sharp(data, { density, limitInputPixels: MOST_PIXELS }).png().toBuffer({ resolveWithObject: true });
      return { data: png, extension: "png", pixels: [info.width, info.height], size: [Math.round((info.width / density) * EMU_PER_INCH), Math.round((info.height / density) * EMU_PER_INCH)] };
    } catch {
      return null;
    }
  }
  try {
    const drawn = extension === "bmp" ? await bitmapPicture(data) : ["wmf", "emf"].includes(extension) ? await metafilePicture(data) : null;
    if (drawn) [data, extension] = [drawn.png, "png"];
    const { width, height, density } = await sharp(data, { limitInputPixels: MOST_PIXELS }).metadata();
    if (!width || !height) return { data, extension };
    // LibreOffice shows one that doesn't say at 96 pixels to an inch.
    const each = EMU_PER_INCH / (density && density > 10 ? density : 96);
    return { data, extension, pixels: [width, height], size: [Math.round(width * each), Math.round(height * each)] };
  } catch {
    return { data, extension };
  }
}

/** A change made to a picture before it's kept: a name of its own, and the work. */
export interface OdpPictureChange {
  key: string;
  make: (picture: Buffer) => Promise<Buffer>;
}

/** What a picture's style does to it that a .pptx's reader wouldn't: grey, lighter, stronger, see-through; null for nothing. */
export function pictureChange(props: OdpProps): OdpPictureChange | null {
  const share = (name: string) => shareOf(props[name]) ?? 0;
  const mode = props["draw:color-mode"] ?? "standard";
  // A watermark is lighter by half and weaker by as much, as LibreOffice has it.
  const [light, strong] = mode === "watermark" ? [0.5, -0.7] : [share("draw:luminance"), share("draw:contrast")];
  const opacity = shareOf(props["draw:image-opacity"]) ?? 1;
  const [grey, mono] = [mode === "greyscale", mode === "mono"];
  if (!grey && !mono && !light && !strong && opacity >= 1) return null;
  return {
    key: `${mode}${Math.round(light * 100)}_${Math.round(strong * 100)}_${Math.round(opacity * 100)}`,
    make: async (picture) => {
      let image = sharp(picture, { limitInputPixels: MOST_PIXELS }).ensureAlpha();
      if (grey) image = image.grayscale();
      if (mono) image = image.grayscale().threshold(128);
      if (light || strong) {
        const slope = strong >= 0 ? 128 / (128 - 127 * Math.min(0.99, strong)) : (128 + 127 * strong) / 128;
        const shift = 128 - slope * 128 + light * 255;
        image = image.toColourspace("srgb").linear([slope, slope, slope, 1], [shift, shift, shift, 0]);
      }
      if (opacity < 1) image = image.toColourspace("srgb").linear([1, 1, 1, Math.max(0, opacity)], [0, 0, 0, 0]);
      return image.png().toBuffer();
    },
  };
}

const PLACES: Record<string, [number, number]> = { "top-left": [0, 0], top: [0.5, 0], "top-right": [1, 0], left: [0, 0.5], center: [0.5, 0.5], right: [1, 0.5], "bottom-left": [0, 1], bottom: [0.5, 1], "bottom-right": [1, 1] };
/** As wide as a filled shape's picture is made, in pixels: a slide's on a screen. */
const MOST_WIDE = 1920;

/** A picture filling a box (in EMU) as its style says, tiled or put at one of its places, as one the box's shape; null when it's only stretched over it. `slide`: the slide's width. */
export function fillChange(props: OdpProps, picture: OdpPicture, w: number, h: number, slide: number): OdpPictureChange | null {
  const repeat = props["style:repeat"] ?? "repeat";
  if (repeat === "stretch" || w <= 0 || h <= 0) return null;
  const side = (name: string, whole: number, own: number) => {
    const said = props[name];
    const share = shareOf(said);
    return share ? share * whole : lengthOf(said) || own;
  };
  const [ownW, ownH] = picture.size ?? [w, h];
  const [tileW, tileH] = [side("draw:fill-image-width", w, ownW), side("draw:fill-image-height", h, ownH)];
  const [across, down] = PLACES[props["draw:fill-image-ref-point"] ?? ""] ?? (repeat === "repeat" ? PLACES["top-left"]! : PLACES.center!);
  const scale = Math.max(0.05, Math.min(1, w / slide)) * (MOST_WIDE / w);
  const [boxW, boxH] = [w, h].map((one) => Math.max(1, Math.min(4 * MOST_WIDE, Math.round(one * scale)))) as [number, number];
  const [eachW, eachH] = [tileW, tileH].map((one) => Math.max(1, Math.round(one * scale))) as [number, number];
  if (eachW > 6 * MOST_WIDE || eachH > 6 * MOST_WIDE) return null;
  return {
    key: `${repeat}${props["draw:fill-image-ref-point"] ?? ""}${boxW}x${boxH}_${eachW}x${eachH}`,
    make: async (data) => {
      const tile = await sharp(data, { limitInputPixels: MOST_PIXELS }).resize({ width: eachW, height: eachH, fit: "fill" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const [startX, startY] = [Math.round((boxW - eachW) * across), Math.round((boxH - eachH) * down)];
      const made = Buffer.alloc(boxW * boxH * 4);
      const once = repeat === "no-repeat";
      for (let y = 0; y < boxH; y++) {
        const ty = y - startY;
        if (once && (ty < 0 || ty >= eachH)) continue;
        const row = (((ty % eachH) + eachH) % eachH) * eachW;
        for (let x = 0; x < boxW; x++) {
          const tx = x - startX;
          if (once && (tx < 0 || tx >= eachW)) continue;
          tile.data.copy(made, (y * boxW + x) * 4, (row + (((tx % eachW) + eachW) % eachW)) * 4, (row + (((tx % eachW) + eachW) % eachW)) * 4 + 4);
        }
      }
      return sharp(made, { raw: { width: boxW, height: boxH, channels: 4 } }).png().toBuffer();
    },
  };
}

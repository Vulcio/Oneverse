import sharp from "sharp";
import { describe, expect, it } from "vite-plus/test";
import { fitPicture } from "./media-limits.service.js";
import { jpegWithoutPlace, saysWhere } from "./photo-location.js";

const NONE = { maxSide: 0, maxPictureMb: 20 };
const placed = (width: number, height: number, orientation = 1) =>
  sharp({ create: { width, height, channels: 3, background: "#c04040" } })
    .withMetadata({ orientation, exif: { IFD0: { Copyright: "Someone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "48/1 51/1 30/1" } } });

describe("where a photo was taken", () => {
  it("is taken out of a JPEG without encoding it again", async () => {
    const jpeg = await placed(64, 40).jpeg().toBuffer();
    expect(saysWhere(await sharp(jpeg).metadata())).toBe(true);
    const { bytes, width, height } = await fitPicture(jpeg, NONE);
    expect(saysWhere(await sharp(bytes!).metadata())).toBe(false);
    expect([width, height]).toEqual([64, 40]);
    expect((await sharp(bytes!).raw().toBuffer()).equals(await sharp(jpeg).raw().toBuffer())).toBe(true);
  });

  it("goes, and how it's turned stays", async () => {
    const jpeg = await placed(64, 40, 6).jpeg({ progressive: true }).toBuffer();
    const kept = jpegWithoutPlace(jpeg)!;
    const meta = await sharp(kept).metadata();
    expect(meta.orientation).toBe(6);
    expect([meta.autoOrient.width, meta.autoOrient.height]).toEqual([40, 64]);
    expect(saysWhere(meta)).toBe(false);
  });

  it("goes with a second picture after its end", async () => {
    const jpeg = await placed(64, 40).jpeg().toBuffer();
    const kept = jpegWithoutPlace(Buffer.concat([jpeg, jpeg]))!;
    expect(kept.equals(jpegWithoutPlace(jpeg)!)).toBe(true);
  });

  it("goes from a WebP and a PNG too", async () => {
    for (const file of [await placed(20, 20).webp().toBuffer(), await placed(20, 20).png().toBuffer()]) {
      const { bytes } = await fitPicture(file, NONE);
      expect(saysWhere(await sharp(bytes!).metadata())).toBe(false);
    }
  });

  it("leaves a file that doesn't say as it is", async () => {
    const jpeg = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#fff" } }).withExif({ IFD0: { Copyright: "Someone" } }).jpeg().toBuffer();
    expect((await fitPicture(jpeg, NONE)).bytes).toBeNull();
    expect(jpegWithoutPlace(Buffer.from("not a picture"))).toBeNull();
    expect(jpegWithoutPlace(jpeg.subarray(0, 40))).toBeNull();
  });
});

describe("a picture as it's kept", () => {
  it("is made smaller, the way up it's seen, in its own format", async () => {
    const { bytes, width, height } = await fitPicture(await placed(400, 200, 6).jpeg().toBuffer(), { maxSide: 100, maxPictureMb: 20 });
    expect([width, height]).toEqual([50, 100]);
    const meta = await sharp(bytes!).metadata();
    expect([meta.format, meta.width, meta.height, meta.orientation, meta.exif]).toEqual(["jpeg", 50, 100, undefined, undefined]);
  });

  it("keeps its transparency", async () => {
    const png = await sharp({ create: { width: 300, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const meta = await sharp((await fitPicture(png, { maxSide: 100, maxPictureMb: 20 })).bytes!).metadata();
    expect([meta.format, meta.hasAlpha, meta.width]).toEqual(["png", true, 100]);
  });

  it("isn't changed when it moves", async () => {
    const frame = (color: string) => sharp({ create: { width: 200, height: 100, channels: 3, background: color } }).png().toBuffer();
    const gif = await sharp([await frame("#ff0000"), await frame("#0000ff")], { join: { animated: true } }).gif().toBuffer();
    expect((await sharp(gif).metadata()).pages).toBe(2);
    expect((await fitPicture(gif, { maxSide: 100, maxPictureMb: 20 })).bytes).toBeNull();
  });

  it("is refused when it's still too heavy, or can't be read", async () => {
    const noise = await sharp({ create: { width: 900, height: 900, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 80 } } }).png().toBuffer();
    await expect(fitPicture(noise, { maxSide: 0, maxPictureMb: 0.1 })).rejects.toMatchObject({ status: 413 });
    await expect(fitPicture(Buffer.from("not a picture"), NONE)).rejects.toMatchObject({ status: 400 });
  });
});

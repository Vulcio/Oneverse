/**
 * Where a photo was taken, taken out of its file (issue #910): a phone
 * writes it in its EXIF, and a photo kept in Media is seen by a whole team or
 * organisation. A JPEG isn't encoded again: what holds the place is left
 * out, how it's turned stays, and its picture is as it was to the byte.
 */

const GPS_TAG = 0x8825;
const ORIENTATION_TAG = 0x0112;

/** The first folder of tags of an EXIF block (from its TIFF header): each tag, with its value when it's a short number. */
function firstTags(tiff: Buffer): Map<number, number> {
  const tags = new Map<number, number>();
  const little = tiff.toString("latin1", 0, 2) === "II";
  const u16 = (at: number) => (at + 2 > tiff.length ? 0 : little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
  const u32 = (at: number) => (at + 4 > tiff.length ? 0 : little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
  const start = u32(4);
  for (let i = 0; i < u16(start); i++) tags.set(u16(start + 2 + i * 12), u16(start + 2 + i * 12 + 8));
  return tags;
}

/** Whether EXIF or XMP, as sharp gives them, says where a picture was taken. */
export function saysWhere({ exif, xmp }: { exif?: Buffer; xmp?: Buffer }): boolean {
  const tiff = exif?.toString("latin1", 0, 6) === "Exif\0\0" ? exif.subarray(6) : exif;
  return (!!tiff && firstTags(tiff).has(GPS_TAG)) || !!xmp?.toString("utf8").includes("GPSL");
}

/** An EXIF segment that says only how the picture is turned. */
function turnedOnly(orientation: number): Buffer {
  const segment = Buffer.alloc(36);
  segment.writeUInt16BE(0xffe1, 0);
  segment.writeUInt16BE(34, 2);
  segment.write("Exif\0\0MM\0*", 4, "latin1");
  segment.writeUInt32BE(8, 14);
  segment.writeUInt16BE(1, 18);
  segment.writeUInt16BE(ORIENTATION_TAG, 20);
  segment.writeUInt16BE(3, 22);
  segment.writeUInt32BE(1, 24);
  segment.writeUInt16BE(orientation, 28);
  return segment;
}

/**
 * A JPEG without its EXIF, XMP and IPTC, nor what's after its end (a phone's
 * second picture, or the film of a live photo, with a place of their own);
 * null when it isn't one that can be read.
 */
export function jpegWithoutPlace(jpeg: Buffer): Buffer | null {
  if (jpeg.length < 4 || jpeg.readUInt16BE(0) !== 0xffd8) return null;
  const kept: Buffer[] = [jpeg.subarray(0, 2)];
  let orientation = 1;
  let at = 2;
  while (at + 4 <= jpeg.length) {
    if (jpeg[at] !== 0xff) return null;
    const marker = jpeg[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9) break;
    const end = at + 2 + jpeg.readUInt16BE(at + 2);
    if (end > jpeg.length || end < at + 4) return null;
    const starts = (text: string) => jpeg.toString("latin1", at + 4, at + 4 + text.length) === text;
    if (marker === 0xe1 && starts("Exif\0\0")) orientation = firstTags(jpeg.subarray(at + 10, end)).get(ORIENTATION_TAG) ?? orientation;
    // EXIF and XMP (APP1), IPTC (APP13), and the list of the pictures after its end (APP2's MPF).
    if (marker !== 0xe1 && marker !== 0xed && !(marker === 0xe2 && starts("MPF\0"))) kept.push(jpeg.subarray(at, end));
    at = end;
    if (marker !== 0xda) continue;
    // The picture itself, up to the next marker: in it, 0xff is always followed by 0 or a restart.
    const from = at;
    while (at + 1 < jpeg.length && !(jpeg[at] === 0xff && jpeg[at + 1] !== 0 && !(jpeg[at + 1]! >= 0xd0 && jpeg[at + 1]! <= 0xd7))) at += 1;
    kept.push(jpeg.subarray(from, at));
  }
  if (jpeg[at] !== 0xff || jpeg[at + 1] !== 0xd9) return null;
  if (orientation > 1 && orientation <= 8) {
    // After the JFIF header when it has one, which comes first.
    const jfif = kept[1]?.[1] === 0xe0 ? 2 : 1;
    kept.splice(jfif, 0, turnedOnly(orientation));
  }
  return Buffer.concat([...kept, jpeg.subarray(at, at + 2)]);
}

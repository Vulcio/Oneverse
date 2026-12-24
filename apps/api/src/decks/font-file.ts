import { brotliDecompressSync, inflateSync } from "node:zlib";

/**
 * A font file read just enough to keep it in a deck (issue #882): what it
 * is, by its first bytes, and whether its maker lets it be embedded (the
 * fsType of its OS/2 table). A browser checks the rest before it draws with
 * it. A web font (.woff, .woff2) is kept packed, as every browser reads it.
 */

export type FontFileType = "font/ttf" | "font/otf" | "font/woff" | "font/woff2";

/** The most a web font's tables unpack to, to read one of them. */
const UNPACKED_MAX = 64 * 1024 * 1024;

/** Whether a font's maker keeps it from being embedded: restricted licence (0x0002), or as pictures only (0x0200). */
export const fontForbids = (fsType: number) => (fsType & 0x000f) === 0x0002 || (fsType & 0x0200) !== 0;

export function fontFileType(data: Buffer): FontFileType | "restricted" | "unreadable" {
  try {
    const kind = data.readUInt32BE(0);
    const type = kind === 0x774f4632 ? "font/woff2" : kind === 0x774f4646 ? "font/woff" : isFont(kind) ? (kind === 0x4f54544f ? "font/otf" : "font/ttf") : null;
    if (!type) return "unreadable";
    const os2 = type === "font/woff2" ? os2OfWoff2(data) : type === "font/woff" ? os2OfWoff(data) : os2Of(data);
    // Without the table (some old Mac fonts), nothing says it may be.
    if (!os2 || os2.length < 10) return "unreadable";
    return fontForbids(os2.readUInt16BE(8)) ? "restricted" : type;
  } catch {
    return "unreadable";
  }
}

/** TrueType (1.0 or "true") or OpenType with CFF outlines ("OTTO"): one font, not a collection. */
const isFont = (kind: number) => kind === 0x00010000 || kind === 0x74727565 || kind === 0x4f54544f;

function os2Of(data: Buffer): Buffer | null {
  for (let i = 0, at = 12; i < data.readUInt16BE(4); i += 1, at += 16) {
    if (data.toString("latin1", at, at + 4) !== "OS/2") continue;
    const from = data.readUInt32BE(at + 8);
    return data.subarray(from, from + data.readUInt32BE(at + 12));
  }
  return null;
}

function os2OfWoff(data: Buffer): Buffer | null {
  if (!isFont(data.readUInt32BE(4))) return null;
  for (let i = 0, at = 44; i < data.readUInt16BE(12); i += 1, at += 20) {
    if (data.toString("latin1", at, at + 4) !== "OS/2") continue;
    const from = data.readUInt32BE(at + 4);
    const packed = data.readUInt32BE(at + 8);
    const table = data.subarray(from, from + packed);
    return packed < data.readUInt32BE(at + 12) ? inflateSync(table, { maxOutputLength: UNPACKED_MAX }) : table;
  }
  return null;
}

/** WOFF2 names its commonest tables by number: these are OS/2, and the two (glyf, loca) it packs its own way. */
const OS2 = 6;
const GLYF = 10;
const LOCA = 11;

/** Every table of a WOFF2 is packed as one: each one's length says where OS/2 starts in it. */
function os2OfWoff2(data: Buffer): Buffer | null {
  if (!isFont(data.readUInt32BE(4))) return null;
  let at = 48;
  const length = () => {
    let value = 0;
    for (let i = 0; i < 5; i += 1) {
      const byte = data.readUInt8(at++);
      value = value * 128 + (byte & 0x7f);
      if (!(byte & 0x80)) return value;
    }
    throw new Error("a length too long");
  };
  let from = 0;
  let found: [number, number] | null = null;
  for (let i = 0; i < data.readUInt16BE(12); i += 1) {
    const flags = data.readUInt8(at++);
    const tag = flags & 0x3f;
    const own = tag === 0x3f ? data.toString("latin1", at, (at += 4)) : null;
    const how = flags >> 6;
    const whole = length();
    const packed = (tag === GLYF || tag === LOCA ? how !== 3 : how !== 0) ? length() : whole;
    if (tag === OS2 || own === "OS/2") found = [from, packed];
    from += packed;
  }
  if (!found) return null;
  const tables = brotliDecompressSync(data.subarray(at, at + data.readUInt32BE(20)), { maxOutputLength: UNPACKED_MAX });
  return tables.subarray(found[0], found[0] + found[1]);
}

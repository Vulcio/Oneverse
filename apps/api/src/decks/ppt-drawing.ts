import { inflateSync } from "node:zlib";
import { RT, type PptFile, type PptRecord } from "./ppt-records.js";

/** A box in the units of what holds it: the slide's (576 to an inch), or its group's own. */
export interface PptBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What a shape says about itself, by the number of each property (MS-ODRAW): a number, and the data of the longer ones. */
export type PptOptions = Map<number, { value: number; data?: Buffer }>;

/** A shape as a drawing holds it: not yet what it looks like, which its master and the document may say. */
export interface PptShape {
  id: number;
  /** Which of the ready-made shapes it is (0, one drawn by hand). */
  type: number;
  flags: number;
  options: PptOptions;
  box: PptBox | null;
  /** Its words' records. */
  text: PptRecord[] | null;
  /** What PowerPoint adds to it: its placeholder, its animation. */
  extra: PptRecord[];
  /** What's in it when it's a group, placed in `inside`. */
  children?: PptShape[];
  inside?: PptBox;
}

export const SHAPE_FLAGS = { group: 0x1, deleted: 0x8, flipH: 0x40, flipV: 0x80, background: 0x400 } as const;

/** The properties read here. The last of each run of 64 holds its yes-or-no ones, a bit each. */
export const OPT = {
  rotation: 0x04,
  textLeft: 0x81,
  textTop: 0x82,
  textRight: 0x83,
  textBottom: 0x84,
  wrap: 0x85,
  anchor: 0x87,
  textFlow: 0x88,
  wordArtText: 0xc0,
  wordArtAlign: 0xc2,
  wordArtFont: 0xc5,
  wordArtFlags: 0xff,
  cropTop: 0x100,
  cropBottom: 0x101,
  cropLeft: 0x102,
  cropRight: 0x103,
  picture: 0x104,
  /** The colour of a picture that's seen through. */
  clearColor: 0x107,
  geoLeft: 0x140,
  geoTop: 0x141,
  geoRight: 0x142,
  geoBottom: 0x143,
  vertices: 0x145,
  segments: 0x146,
  adjust: 0x147,
  fillType: 0x180,
  fillColor: 0x181,
  fillOpacity: 0x182,
  fillBackColor: 0x183,
  fillBackOpacity: 0x184,
  fillPicture: 0x186,
  fillAngle: 0x18b,
  fillFocus: 0x18c,
  fillStops: 0x197,
  fillFlags: 0x1bf,
  lineColor: 0x1c0,
  lineOpacity: 0x1c1,
  lineWidth: 0x1cb,
  lineDash: 0x1ce,
  lineStart: 0x1d0,
  lineEnd: 0x1d1,
  lineStartWidth: 0x1d2,
  lineStartLength: 0x1d3,
  lineEndWidth: 0x1d4,
  lineEndLength: 0x1d5,
  lineFlags: 0x1ff,
  shadowType: 0x200,
  shadowColor: 0x201,
  shadowOpacity: 0x204,
  shadowAcross: 0x205,
  shadowDown: 0x206,
  shadowBlur: 0x21c,
  shadowFlags: 0x23f,
  masterShape: 0x301,
  name: 0x380,
  shapeFlags: 0x3bf,
} as const;

const DEEPEST = 40;

/** The shapes of a slide, master or notes page, in the order they're stacked, and its background's (which only fills). */
export function readDrawing(file: PptFile, page: PptRecord): { shapes: PptShape[]; background: PptShape | null } {
  const drawing = file.child(file.child(page, RT.drawing), RT.drawingContainer);
  const parts = file.children(drawing);
  const background = parts.filter((one) => one.type === RT.shapeContainer).map((one) => readShape(file, one));
  const root = parts.find((one) => one.type === RT.group);
  const shapes = root ? readGroup(file, root, 0) : null;
  return { shapes: shapes?.children ?? [], background: background.find((one) => one.flags & SHAPE_FLAGS.background) ?? background[0] ?? null };
}

/** A group: its first shape is the group itself, the rest what's in it. */
function readGroup(file: PptFile, record: PptRecord, depth: number): PptShape | null {
  const [own, ...rest] = file.children(record);
  if (own?.type !== RT.shapeContainer) return null;
  const group = readShape(file, own);
  group.children = depth >= DEEPEST ? [] : rest.flatMap((one) => (one.type === RT.shapeContainer ? [readShape(file, one)] : one.type === RT.group ? (readGroup(file, one, depth + 1) ?? []) : [])).filter((shape) => !(shape.flags & SHAPE_FLAGS.deleted));
  return group;
}

function readShape(file: PptFile, record: PptRecord): PptShape {
  const shape: PptShape = { id: 0, type: 0, flags: 0, options: new Map(), box: null, text: null, extra: [] };
  for (const part of file.children(record)) {
    const { data } = part;
    switch (part.type) {
      case RT.shape:
        if (data.length < 8) break;
        shape.type = part.instance;
        shape.id = data.readUInt32LE(0);
        shape.flags = data.readUInt32LE(4);
        break;
      case RT.options:
      case RT.moreOptions:
      case RT.evenMoreOptions:
        for (const [id, option] of readOptions(part)) shape.options.set(id, id % 64 === 63 ? bothSaid(shape.options.get(id), option) : option);
        break;
      case RT.groupRect:
        if (data.length >= 16) shape.inside = { left: data.readInt32LE(0), top: data.readInt32LE(4), right: data.readInt32LE(8), bottom: data.readInt32LE(12) };
        break;
      case RT.childAnchor:
        if (data.length >= 16) shape.box = { left: data.readInt32LE(0), top: data.readInt32LE(4), right: data.readInt32LE(8), bottom: data.readInt32LE(12) };
        break;
      case RT.clientAnchor:
        if (data.length >= 16) shape.box = { top: data.readInt32LE(0), left: data.readInt32LE(4), right: data.readInt32LE(8), bottom: data.readInt32LE(12) };
        else if (data.length >= 8) shape.box = { top: data.readInt16LE(0), left: data.readInt16LE(2), right: data.readInt16LE(4), bottom: data.readInt16LE(6) };
        break;
      case RT.clientTextbox:
        shape.text = file.records(data);
        break;
      case RT.clientData:
        shape.extra = file.records(data);
        break;
    }
  }
  return shape;
}

/** Yes-or-no properties said in two places: each bit where it's said (16 places up), the later one's first. */
function bothSaid(before: { value: number } | undefined, after: { value: number }): { value: number } {
  if (!before) return after;
  const said = after.value >>> 16;
  return { value: ((((before.value >>> 16) | said) << 16) | (before.value & 0xffff & ~said) | (after.value & said)) >>> 0 };
}

/** A shape's properties: six bytes each, then the data of the longer ones in the same order. */
export function readOptions({ instance, data }: PptRecord): PptOptions {
  const options: PptOptions = new Map();
  const count = Math.min(instance, Math.floor(data.length / 6));
  let at = count * 6;
  for (let index = 0; index < count; index++) {
    const id = data.readUInt16LE(index * 6);
    const value = data.readUInt32LE(index * 6 + 2);
    if (!(id & 0x8000)) {
      options.set(id & 0x3fff, { value });
      continue;
    }
    let length = value;
    // A list's size is sometimes given without its own head of six bytes.
    if (LISTS.has(id & 0x3fff) && at + 6 <= data.length && listSize(data.subarray(at)) === length + 6) length += 6;
    options.set(id & 0x3fff, { value, data: data.subarray(at, at + length) });
    at += length;
  }
  return options;
}

const LISTS = new Set<number>([OPT.vertices, OPT.segments, OPT.fillStops]);
const itemSize = (data: Buffer) => (data.readUInt16LE(4) === 0xfff0 ? 4 : data.readUInt16LE(4));
const listSize = (data: Buffer) => 6 + data.readUInt16LE(0) * itemSize(data);

/** The items of a property that's a list. */
export function listOf(data: Buffer | undefined): Buffer[] {
  if (!data || data.length < 6) return [];
  const size = itemSize(data);
  const items: Buffer[] = [];
  for (let at = 6; size > 0 && at + size <= data.length && items.length < data.readUInt16LE(0); at += size) items.push(data.subarray(at, at + size));
  return items;
}

/** A picture as the file keeps it: its bytes and the kind of file they are. */
export interface PptPicture {
  data: Buffer;
  extension: "png" | "jpeg" | "tiff" | "emf" | "wmf" | "bmp" | "pict";
}

/** The most one drawing (WMF, EMF) may unpack to. */
const MOST_METAFILE = 50 * 1024 * 1024;

/** The pictures a document keeps once each, by the number its shapes name them by (from 1). Read as they're asked for. */
export function pptPictures(file: PptFile): (number: number) => PptPicture | null {
  const store = file.child(file.child(file.child(file.document, RT.drawingGroup), RT.drawings), RT.blips);
  const entries = file.children(store && { ...store, container: true });
  const read = new Map<number, PptPicture | null>();
  return (number) => {
    const known = read.get(number);
    if (known !== undefined) return known;
    const entry = entries[number - 1];
    let picture: PptPicture | null = null;
    if (entry?.type === RT.blipEntry && entry.data.length >= 36) {
      const place = entry.data.readUInt32LE(28);
      // In the pictures' stream; or, seldom, in the entry itself.
      const kept = entry.data.length > 44 ? entry.data.subarray(36 + entry.data[33]!) : place < file.pictures.length ? file.pictures.subarray(place) : null;
      if (kept && kept.length >= 8 && entry.data.readUInt32LE(24) > 0) picture = readPicture(kept);
    } else if (entry) picture = null;
    read.set(number, picture);
    return picture;
  };
}

/** The pictures a document's lists have as bullets (`BlipCollection9`), by the number a paragraph's look names them by, among its newer parts. */
export function pptBulletPictures(file: PptFile, newer: PptRecord[]): Map<number, PptPicture> {
  const found = new Map<number, PptPicture>();
  for (const { instance, data } of newer.filter((one) => one.type === RT.bulletPictures).flatMap((one) => file.children(one))) {
    // Its kind twice (Windows', Mac's) before the picture itself.
    const picture = data.length > 10 ? readPicture(data.subarray(2)) : null;
    if (picture) found.set(instance, picture);
  }
  return found;
}

function readPicture(bytes: Buffer): PptPicture | null {
  const instance = bytes.readUInt16LE(0) >> 4;
  const type = bytes.readUInt16LE(2);
  const data = bytes.subarray(8, 8 + bytes.readUInt32LE(4));
  // Its fingerprint first (16 bytes), and a second one for some.
  const head = [0x3d5, 0x217, 0x543, 0x46b, 0x6e3, 0x6e1, 0x7a9, 0x6e5].includes(instance) ? 32 : 16;
  switch (type) {
    case 0xf01a:
    case 0xf01b:
      return readMetafile(data.subarray(head), type === 0xf01a ? "emf" : "wmf");
    case 0xf01d:
    case 0xf02a:
      return { data: data.subarray(head + 1), extension: "jpeg" };
    case 0xf01e:
      return { data: data.subarray(head + 1), extension: "png" };
    case 0xf01f:
      return withBitmapHeader(data.subarray(head + 1));
    case 0xf029:
      return { data: data.subarray(head + 1), extension: "tiff" };
    case 0xf01c:
      // The old Mac's: nothing here draws it, so it's counted with what was left out.
      return { data: data.subarray(head), extension: "pict" };
    default:
      return null;
  }
}

/** A drawing (WMF, EMF), usually packed; a WMF gets back the header that says its size, which the file keeps apart. */
function readMetafile(data: Buffer, extension: "emf" | "wmf"): PptPicture | null {
  if (data.length < 34) return null;
  const packed = data.subarray(34, 34 + data.readUInt32LE(28));
  let drawing: Buffer;
  try {
    drawing = data[32] === 0 ? inflateSync(packed, { maxOutputLength: MOST_METAFILE }) : packed;
  } catch {
    return null;
  }
  if (extension === "emf" || (drawing.length >= 4 && drawing.readUInt32LE(0) === 0x9ac6cdd7)) return { data: drawing, extension };
  const header = Buffer.alloc(22);
  header.writeUInt32LE(0x9ac6cdd7, 0);
  // Its box in its own units, and its size in EMU: where the box is past what the header can say, its size at 1,440 to an inch.
  let box = [4, 8, 12, 16].map((at) => data.readInt32LE(at)) as [number, number, number, number];
  const [width, height] = [data.readInt32LE(20) / 635, data.readInt32LE(24) / 635];
  let inch = width > 0 ? ((box[2] - box[0]) * 1440) / width : 96;
  const fits = box.every((side) => Math.abs(side) <= 32767) && box[2] !== box[0] && box[3] !== box[1];
  if (width > 0 && height > 0 && (!fits || Math.abs(((box[2] - box[0]) * height) / ((box[3] - box[1]) * width) - 1) > 0.2)) {
    const small = Math.min(1, 32767 / Math.max(width, height));
    box = [0, 0, Math.max(1, Math.round(width * small)), Math.max(1, Math.round(height * small))];
    inch = 1440 * small;
  }
  box.forEach((side, index) => header.writeInt16LE(Math.max(-32768, Math.min(32767, side)), 6 + index * 2));
  header.writeUInt16LE(Math.max(1, Math.min(65535, Math.round(Math.abs(inch)))), 14);
  let sum = 0;
  for (let at = 0; at < 20; at += 2) sum ^= header.readUInt16LE(at);
  header.writeUInt16LE(sum, 20);
  return { data: Buffer.concat([header, drawing]), extension };
}

/** A bitmap kept without its file header: given one. */
function withBitmapHeader(data: Buffer): PptPicture | null {
  if (data.length < 40) return null;
  const size = data.readUInt32LE(0);
  const depth = data.readUInt16LE(14);
  const colors = data.readUInt32LE(32) || (depth <= 8 ? 2 ** depth : 0);
  const masks = size === 40 && data.readUInt32LE(16) === 3 ? 12 : 0;
  const header = Buffer.alloc(14);
  header.write("BM", 0, "latin1");
  header.writeUInt32LE(14 + data.length, 2);
  header.writeUInt32LE(Math.min(0xffffffff, 14 + size + masks + colors * 4), 10);
  return { data: Buffer.concat([header, data]), extension: "bmp" };
}

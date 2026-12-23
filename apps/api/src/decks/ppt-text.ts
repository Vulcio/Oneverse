import { RT, type PptFile, type PptRecord } from "./ppt-records.js";

/** How a paragraph looks, each part only where it's said. Lengths in the file's units (576 to an inch). */
export interface PptParagraphLook {
  bullet?: boolean;
  bulletChar?: number;
  bulletFont?: number;
  bulletColor?: number;
  bulletSize?: number;
  /** Whether the bullet's font, colour and size are its own, not its words'. */
  ownBulletFont?: boolean;
  ownBulletColor?: boolean;
  ownBulletSize?: boolean;
  align?: number;
  /** Over 0 a percentage, under 0 a length. */
  lineSpacing?: number;
  before?: number;
  after?: number;
  /** Where its words and its bullet (or first line) start. */
  left?: number;
  indent?: number;
  rightToLeft?: boolean;
  /** Where its tabs stop, and how far apart after those. */
  tabs?: PptTab[];
  tabEvery?: number;
  /** Numbered rather than bulleted: PowerPoint's numbering, and the number it starts from. */
  numbered?: { scheme: number; start: number };
  /** The picture drawn as its bullet, by its number among the document's own for that; null when it says there's none. */
  bulletPicture?: number | null;
}

/** A place a tab stops, and what's there: 0 its words' start, 1 their middle, 2 their end, 3 their decimal point. */
interface PptTab {
  at: number;
  kind: number;
}

/** How a run of words looks, each part only where it's said. */
export interface PptRunLook {
  bold?: boolean;
  shadow?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  font?: number;
  eastAsianFont?: number;
  symbolFont?: number;
  size?: number;
  color?: number;
  /** Raised (over 0) or lowered, in percent. */
  position?: number;
  /** Which of the text's newer looks (its numbering) its paragraph has. */
  extra?: number;
}

interface Look {
  paragraph: PptParagraphLook;
  run: PptRunLook;
}

export interface PptRun {
  text: string;
  look: PptRunLook;
  link?: number;
}
export interface PptParagraph {
  level: number;
  look: PptParagraphLook;
  runs: PptRun[];
  /** The look of its end, for a paragraph with no words. */
  end: PptRunLook;
}

/** What a field in a text shows: the characters it stands for in the file are a "*". */
export type PptField = "number" | "date" | "footer" | "header";

/** The kinds of text a master has styles for. */
export const TEXT = { title: 0, body: 1, notes: 2, other: 4, centredBody: 5, centredTitle: 6, halfBody: 7, quarterBody: 8 } as const;
const LEVELS = 5;

/** Reads numbers one after the other; past the end, zeros. */
class Reader {
  at = 0;
  constructor(readonly data: Buffer) {}
  get done() {
    return this.at >= this.data.length;
  }
  skip(bytes: number) {
    this.at += bytes;
  }
  u16() {
    const value = this.at + 2 <= this.data.length ? this.data.readUInt16LE(this.at) : 0;
    this.at += 2;
    return value;
  }
  i16() {
    return (this.u16() << 16) >> 16;
  }
  u32() {
    const value = this.at + 4 <= this.data.length ? this.data.readUInt32LE(this.at) : 0;
    this.at += 4;
    return value;
  }
}

const tabStops = (from: Reader): PptTab[] => Array.from({ length: Math.min(from.u16(), 1000) }, () => ({ at: from.i16(), kind: from.u16() }));

/** A paragraph's look: a mask of what's said, then each of those, in this order. */
function paragraphLook(from: Reader): PptParagraphLook {
  const mask = from.u32();
  const look: PptParagraphLook = {};
  if (mask & 0xf) {
    const flags = from.u16();
    if (mask & 1) look.bullet = !!(flags & 1);
    if (mask & 2) look.ownBulletFont = !!(flags & 2);
    if (mask & 4) look.ownBulletColor = !!(flags & 4);
    if (mask & 8) look.ownBulletSize = !!(flags & 8);
  }
  if (mask & 0x80) look.bulletChar = from.u16();
  if (mask & 0x10) look.bulletFont = from.u16();
  if (mask & 0x40) look.bulletSize = from.i16();
  if (mask & 0x20) look.bulletColor = from.u32();
  if (mask & 0x800) look.align = from.u16();
  if (mask & 0x1000) look.lineSpacing = from.i16();
  if (mask & 0x2000) look.before = from.i16();
  if (mask & 0x4000) look.after = from.i16();
  if (mask & 0x100) look.left = from.i16();
  if (mask & 0x400) look.indent = from.i16();
  if (mask & 0x8000) look.tabEvery = from.u16();
  if (mask & 0x100000) look.tabs = tabStops(from);
  if (mask & 0x10000) from.u16();
  if (mask & 0xe0000) from.u16();
  if (mask & 0x200000) look.rightToLeft = from.u16() === 1;
  return look;
}

/** A run's look, the same way. */
function runLook(from: Reader): PptRunLook {
  const mask = from.u32();
  const look: PptRunLook = {};
  if (mask & 0xffff) {
    const flags = from.u16();
    if (mask & 1) look.bold = !!(flags & 1);
    if (mask & 2) look.italic = !!(flags & 2);
    if (mask & 4) look.underline = !!(flags & 4);
    if (mask & 0x10) look.shadow = !!(flags & 0x10);
    if (mask & 0x100) look.strike = !!(flags & 0x100);
    if (mask & 0x3c00) look.extra = (flags >> 10) & 0xf;
  }
  if (mask & 0x10000) look.font = from.u16();
  if (mask & 0x200000) look.eastAsianFont = from.u16();
  if (mask & 0x400000) from.u16();
  if (mask & 0x800000) look.symbolFont = from.u16();
  if (mask & 0x20000) look.size = from.u16();
  if (mask & 0x40000) look.color = from.u32();
  if (mask & 0x80000) look.position = from.i16();
  return look;
}

/** The styles of each kind of text, by level: a master's, over the document's own. */
export type PptStyles = Map<number, Look[]>;

const blank = (): Look[] => Array.from({ length: LEVELS }, () => ({ paragraph: {}, run: {} }));

/** Styles as they're written: each level says only what differs from the one above it, and a centred or narrower text's from the title's or body's. */
export function pptStyles(records: PptRecord[], base?: PptStyles): PptStyles {
  const styles: PptStyles = new Map(base);
  for (const { instance, data } of records.filter((one) => one.type === RT.masterStyle).sort((a, b) => a.instance - b.instance)) {
    const from = new Reader(data);
    const parent = instance === TEXT.centredTitle ? styles.get(TEXT.title) : instance >= TEXT.centredBody ? styles.get(TEXT.body) : base?.get(TEXT.other);
    const levels = (parent ?? blank()).map((level) => ({ ...level }));
    const count = Math.min(LEVELS, from.u16());
    for (let index = 0; index < count; index++) {
      if (instance >= TEXT.centredBody) from.u16();
      const above = parent && instance >= TEXT.centredBody ? levels[index]! : levels[Math.max(0, index - 1)]!;
      levels[index] = { paragraph: { ...above.paragraph, ...paragraphLook(from) }, run: { ...above.run, ...runLook(from) } };
    }
    styles.set(instance, levels);
  }
  return styles;
}

/** The document's own styles: what every text starts from. */
export function pptDefaults(environment: PptRecord[]): PptStyles {
  const look: Look = { paragraph: {}, run: { size: 18 } };
  for (const { type, data } of environment) {
    if (type === RT.paragraphDefaults) Object.assign(look.paragraph, paragraphLook(new Reader(data)));
    if (type === RT.characterDefaults) Object.assign(look.run, runLook(new Reader(data)));
  }
  return pptStyles(environment, new Map([[TEXT.other, Array.from({ length: LEVELS }, () => look)]]));
}

export function styleOf(styles: PptStyles, type: number): Look[] {
  return styles.get(type) ?? styles.get(type === TEXT.centredTitle ? TEXT.title : type >= TEXT.centredBody ? TEXT.body : TEXT.other) ?? styles.get(TEXT.other) ?? blank();
}

type NewerLook = Pick<PptParagraphLook, "numbered" | "bulletPicture">;

/** What PowerPoint 2000 added to a paragraph's look (and, passed over, to its words'): its numbering, and the picture its bullet is. */
function newerLook(from: Reader): NewerLook {
  const paragraph = from.u32();
  const picture = paragraph & 0x800000 ? from.u16() : undefined;
  const on = paragraph & 0x2000000 ? from.u16() === 1 : false;
  const scheme = paragraph & 0x1000000 ? { scheme: from.u16(), start: from.u16() } : null;
  const run = from.u32();
  if (run & 0x100000) from.u32();
  return {
    ...(on ? { numbered: { scheme: scheme?.scheme ?? 3, start: scheme?.start || 1 } } : {}),
    ...(picture === undefined ? {} : { bulletPicture: picture === 0xffff ? null : picture }),
  };
}

/** The numbering and picture bullets of a text, from its newer looks (`StyleTextProp9Atom`): by the number its paragraph's first run gives. */
export function newerLooks(data: Buffer): NewerLook[] {
  const from = new Reader(data);
  const found: NewerLook[] = [];
  while (!from.done && found.length < 1000) {
    found.push(newerLook(from));
    const special = from.u32();
    if (special & 1) from.u16();
    if (special & 2) from.u16();
    if (special & 4) from.u16();
    if (special & 0x20) from.u32();
    if (special & 0x40) from.u16();
    if (special & 0x200) from.skip(4 + from.u32() * 4);
  }
  return found;
}

/** A master's styles with the numbering and picture bullets it gives their levels (`TextMasterStyle9Atom`s among `newer`). */
export function withNewerStyles(styles: PptStyles, newer: PptRecord[]): PptStyles {
  const next: PptStyles = new Map(styles);
  for (const { instance, data } of newer.filter((one) => one.type === RT.masterStyle9)) {
    const from = new Reader(data);
    const levels = styleOf(next, instance).map((level) => ({ ...level }));
    const count = Math.min(LEVELS, from.u16());
    for (let index = 0; index < count; index++) {
      if (instance >= TEXT.centredBody) from.u16();
      levels[index] = { ...levels[index]!, paragraph: { ...levels[index]!.paragraph, ...newerLook(from) } };
    }
    next.set(instance, levels);
  }
  return next;
}

/** A text's records, cut from a run of them: from its header to the next text's. */
export function textsOf(records: PptRecord[]): PptRecord[][] {
  const texts: PptRecord[][] = [];
  for (const record of records) {
    if (record.type === RT.textHeader) texts.push([record]);
    else texts.at(-1)?.push(record);
  }
  return texts;
}

/**
 * A text, from its records: its paragraphs and runs with every look worked
 * out (its own, over its ruler's, over its level's in the master's styles).
 * `field` gives what its fields show.
 */
export function readText(file: PptFile, records: PptRecord[], styles: PptStyles, field: (kind: PptField) => string, newer: NewerLook[] = []): { type: number; paragraphs: PptParagraph[] } {
  const header = records.find((one) => one.type === RT.textHeader);
  const type = header && header.data.length >= 4 ? header.data.readUInt32LE(0) : TEXT.other;
  const levels = withRuler(
    styleOf(styles, type),
    records.find((one) => one.type === RT.ruler),
  );
  const chars = records.find((one) => one.type === RT.textChars);
  const bytes = records.find((one) => one.type === RT.textBytes);
  const text = chars ? chars.data.toString("utf16le") : bytes ? bytes.data.toString("latin1") : "";
  if (!text) return { type, paragraphs: [] };

  const looks = readLooks(records.find((one) => one.type === RT.textStyle)?.data, text.length);
  const fields = new Map<number, string>();
  for (const { type: kind, data } of records) {
    const shows = kind === RT.slideNumberMark ? "number" : kind === RT.footerMark ? "footer" : kind === RT.headerMark ? "header" : [RT.dateMark, RT.genericDateMark, RT.rtfDateMark].includes(kind as never) ? "date" : null;
    if (shows && data.length >= 4) fields.set(data.readUInt32LE(0), field(shows));
  }
  const links = linksOf(file, records);

  const paragraphs: PptParagraph[] = [];
  let start = 0;
  for (const words of text.split("\r")) {
    const own = lookAt(looks.paragraphs, start);
    const level = Math.min(LEVELS - 1, own?.level ?? 0);
    const base = levels[level]!;
    const runs: PptRun[] = [];
    for (let at = start; at < start + words.length; ) {
      const run = lookAt(looks.runs, at);
      const link = links.find((one) => one.start <= at && at < one.end);
      const marks = [run?.end, link?.end, ...links.map((one) => one.start), ...fields.keys(), fields.has(at) ? at + 1 : undefined].filter((mark): mark is number => mark !== undefined && mark > at);
      const end = Math.min(start + words.length, ...marks);
      runs.push({ text: fields.get(at) ?? text.slice(at, end), look: { ...base.run, ...run?.look }, ...(link ? { link: link.id } : {}) });
      at = end;
    }
    const end = lookAt(looks.runs, start + words.length);
    const look = { ...base.paragraph, ...own?.look };
    const extra = newer[lookAt(looks.runs, start)?.look.extra ?? 0];
    paragraphs.push({ level, look: { ...look, ...extra }, runs, end: { ...base.run, ...(end ?? lookAt(looks.runs, start))?.look } });
    start += words.length + 1;
  }
  return { type, paragraphs };
}

interface Stretch<T> {
  start: number;
  end: number;
  look: T;
  level?: number;
}

/** The look at a character; the last one's past the end. */
function lookAt<T>(looks: Stretch<T>[], at: number): Stretch<T> | undefined {
  return looks.find((one) => one.start <= at && at < one.end) ?? (looks.length && at >= looks.at(-1)!.end ? looks.at(-1) : undefined);
}

/** A text's own looks: its paragraphs', then its runs', each for so many characters (one more than the text has, for its end). */
function readLooks(data: Buffer | undefined, length: number): { paragraphs: Stretch<PptParagraphLook>[]; runs: Stretch<PptRunLook>[] } {
  const paragraphs: Stretch<PptParagraphLook>[] = [];
  const runs: Stretch<PptRunLook>[] = [];
  if (!data) return { paragraphs, runs };
  const from = new Reader(data);
  for (let start = 0; start <= length && !from.done; ) {
    const end = start + Math.max(1, from.u32());
    const level = from.u16();
    paragraphs.push({ start, end, level, look: paragraphLook(from) });
    start = end;
  }
  for (let start = 0; start <= length && !from.done; ) {
    const end = start + Math.max(1, from.u32());
    runs.push({ start, end, look: runLook(from) });
    start = end;
  }
  return { paragraphs, runs };
}

/** A text's own ruler over its levels' places. */
function withRuler(levels: Look[], ruler: PptRecord | undefined): Look[] {
  if (!ruler) return levels;
  const from = new Reader(ruler.data);
  const mask = from.u32();
  if (mask & 2) from.u16();
  const tabEvery = mask & 1 ? { tabEvery: from.u16() } : {};
  const tabs = mask & 4 ? { tabs: tabStops(from) } : {};
  return levels.map((level, index) => {
    const left = mask & (0x8 << index) ? { left: from.i16() } : {};
    const indent = mask & (0x100 << index) ? { indent: from.i16() } : {};
    return { ...level, paragraph: { ...level.paragraph, ...tabEvery, ...tabs, ...left, ...indent } };
  });
}

/** Where a text's links are: each says what it does, then which characters do it. */
function linksOf(file: PptFile, records: PptRecord[]): { start: number; end: number; id: number }[] {
  const links: { start: number; end: number; id: number }[] = [];
  records.forEach((record, index) => {
    if (record.type !== RT.interactive || record.instance !== 0) return;
    const atom = file.child(record, RT.interactiveAtom);
    const range = records[index + 1];
    if (!atom || atom.data.length < 9 || range?.type !== RT.interactiveRange || range.data.length < 8) return;
    // 4 is "goes to a hyperlink".
    if (atom.data[8] === 4) links.push({ start: range.data.readUInt32LE(0), end: range.data.readUInt32LE(4), id: atom.data.readUInt32LE(4) });
  });
  return links;
}

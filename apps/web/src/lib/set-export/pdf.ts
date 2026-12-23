import { chordRows, setExportFileId, type Attachment, type RenderedChart, type RenderedPass, type SetExportSource, type SetItemPassage, type SetlistItemText } from "@oneverse/core";
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from "@pdfme/pdf-lib";
import * as fontkit from "fontkit";
import sansBoldUrl from "@expo-google-fonts/ibm-plex-sans/700Bold/IBMPlexSans_700Bold.ttf?url";
import sansRegularUrl from "@expo-google-fonts/ibm-plex-sans/400Regular/IBMPlexSans_400Regular.ttf?url";
import sansSemiBoldUrl from "@expo-google-fonts/ibm-plex-sans/600SemiBold/IBMPlexSans_600SemiBold.ttf?url";
import monoBoldUrl from "@expo-google-fonts/jetbrains-mono/700Bold/JetBrainsMono_700Bold.ttf?url";
import monoRegularUrl from "@expo-google-fonts/jetbrains-mono/400Regular/JetBrainsMono_400Regular.ttf?url";

/**
 * A set as a PDF (issue #34), made on the device: a page with its running
 * order, then each item from what it prints - a song's chart in the set's
 * key, its words, its own PDF and picture files copied in as they are - a
 * text, a passage. The same file is downloaded, shared or printed. Fonts are
 * IBM Plex Sans and JetBrains Mono (OFL), embedded with only the letters
 * used.
 */

export type PaperSize = "a4" | "letter";

const PAPER: Record<PaperSize, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] };
const MARGIN = 42;
const FOOTER = 26;
const INK = rgb(0.094, 0.094, 0.106);
const MUTED = rgb(0.32, 0.32, 0.36);
const RULE = rgb(0.83, 0.83, 0.85);
const CHORD = rgb(0.11, 0.3, 0.85);

/** One item as the PDF shows it; the words around it come in `words`. */
export interface PdfItem {
  /** Its place in the set, from 1. */
  number: number;
  title: string;
  /** Under the title: its artists, a passage's Bible, "Text". */
  credits: string | null;
  /** In the running order: the key it's played in, and its tempo and time ("80 · 3/4"). */
  key: string | null;
  tempo: string | null;
  /** What it prints, in order: nothing leaves it out of the pages (it stays in the running order). */
  sources: SetExportSource[];
  /** A song's chart as the set plays it. */
  chart: RenderedChart | null;
  /** A pass's name in the reader's language. */
  passName: (pass: RenderedPass) => string | null;
  text: SetlistItemText | null;
  passage: SetItemPassage | null;
  files: Attachment[];
  load: ((file: Attachment) => Promise<Blob>) | null;
}

/** The PDF's words, in the reader's language. */
export interface PdfWords {
  setTitle: string;
  /** Under the set's title: its team or owner, its date. */
  setSubtitle: string;
  number: string;
  item: string;
  key: string;
  tempo: string;
  page: string;
  capo: (capo: number) => string;
  playedIn: (key: string) => string;
  /** A file written in another key than the one the set plays. */
  writtenIn: (key: string) => string;
  /** A file that couldn't be read: its name. */
  unreadable: (name: string) => string;
  madeWith: string;
  pageOf: (page: number, pages: number) => string;
}

export interface PdfOptions {
  paper: PaperSize;
  runningOrder: boolean;
  /** The running order's lines: an item by its number, a segment's heading by its name (issue #887). */
  order: (number | string)[];
  newPage: boolean;
}

interface Fonts {
  regular: PDFFont;
  semibold: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
  monoBold: PDFFont;
}

let fontBytes: Promise<ArrayBuffer[]> | null = null;
function loadFonts(): Promise<ArrayBuffer[]> {
  fontBytes ??= Promise.all([sansRegularUrl, sansSemiBoldUrl, sansBoldUrl, monoRegularUrl, monoBoldUrl].map((url) => fetch(url).then((response) => response.arrayBuffer()))).catch((error: unknown) => {
    fontBytes = null;
    throw error;
  });
  return fontBytes;
}

/** A run of text in one font: what a line is made of. */
interface Run {
  text: string;
  font: PDFFont;
  size: number;
  color?: RGB;
  /** Raised (a verse number), in points. */
  rise?: number;
}

/** Runs laid out as lines no wider than `width`, broken between words. */
function wrapRuns(runs: Run[], width: number): Run[][] {
  const lines: Run[][] = [];
  let line: Run[] = [];
  let lineWidth = 0;
  const push = () => {
    lines.push(line);
    line = [];
    lineWidth = 0;
  };
  for (const run of runs) {
    for (const piece of run.text.split(/(\n)/)) {
      if (piece === "\n") {
        push();
        continue;
      }
      for (const token of piece.match(/\s+|\S+/g) ?? []) {
        const space = /^\s+$/.test(token);
        if (space && line.length === 0) continue;
        const tokenWidth = run.font.widthOfTextAtSize(token, run.size);
        if (!space && lineWidth + tokenWidth > width && line.length > 0) {
          // The spaces before a break aren't drawn.
          const last = line.at(-1)!;
          last.text = last.text.trimEnd();
          push();
        }
        const last = line.at(-1);
        if (last && last.font === run.font && last.size === run.size && last.color === run.color && last.rise === run.rise) last.text += token;
        else line.push({ ...run, text: token });
        lineWidth += tokenWidth;
      }
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

/** Music's flat and sharp signs, which the fonts lack, as chords are written in letters. */
const SIGNS: Record<string, string> = { "\u266d": "b", "\u266f": "#", "\u{1d12b}": "bb", "\u{1d12a}": "##" };

/** Characters the fonts can't draw become "?", rather than failing the whole PDF. */
const characterSets = new WeakMap<PDFFont, Set<number>>();
function drawable(font: PDFFont, text: string): string {
  let supported = characterSets.get(font);
  if (!supported) {
    supported = new Set(font.getCharacterSet());
    characterSets.set(font, supported);
  }
  let out = "";
  for (const character of text) out += supported.has(character.codePointAt(0)!) || character === " " ? character : (SIGNS[character] ?? "?");
  return out;
}

class Writer {
  doc: PDFDocument;
  fonts: Fonts;
  size: [number, number];
  page!: PDFPage;
  y = 0;
  constructor(doc: PDFDocument, fonts: Fonts, size: [number, number]) {
    this.doc = doc;
    this.fonts = fonts;
    this.size = size;
  }
  get width() {
    return this.size[0] - MARGIN * 2;
  }
  get top() {
    return this.size[1] - MARGIN;
  }
  get bottom() {
    return MARGIN + FOOTER;
  }
  newPage() {
    this.page = this.doc.addPage(this.size);
    this.y = this.top;
    return this.page;
  }
  /** Room for `height` more on this page, or a new one. */
  ensure(height: number) {
    if (this.y - height < this.bottom) this.newPage();
  }
  text(text: string, x: number, y: number, font: PDFFont, size: number, color: RGB = INK) {
    if (!text) return;
    this.page.drawText(drawable(font, text), { x, y, font, size, color });
  }
  /** A paragraph of runs, wrapped, from the cursor down; it breaks across pages. */
  paragraph(runs: Run[], { x = MARGIN, width = this.width, leading = 1.45 }: { x?: number; width?: number; leading?: number } = {}) {
    for (const line of wrapRuns(runs, width)) {
      const size = Math.max(...line.map((run) => run.size));
      this.ensure(size * leading);
      this.y -= size * leading;
      let at = x;
      for (const run of line) {
        this.text(run.text, at, this.y + (run.rise ?? 0), run.font, run.size, run.color ?? INK);
        at += run.font.widthOfTextAtSize(drawable(run.font, run.text), run.size);
      }
    }
  }
  rule(y: number, thickness = 0.75, color: RGB = RULE) {
    this.page.drawLine({ start: { x: MARGIN, y }, end: { x: this.size[0] - MARGIN, y }, thickness, color });
  }
}

/** The PDF's bytes. */
export async function buildSetPdf(items: PdfItem[], words: PdfWords, options: PdfOptions): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  // pdf-lib also reads the font tables fontkit has but leaves out of its types.
  doc.registerFontkit(fontkit as unknown as Parameters<typeof doc.registerFontkit>[0]);
  doc.setTitle(words.setTitle);
  doc.setCreator("Songverse");
  const [regular, semibold, bold, mono, monoBold] = await loadFonts();
  const embed = (bytes: ArrayBuffer) => doc.embedFont(bytes, { subset: true });
  const fonts: Fonts = { regular: await embed(regular!), semibold: await embed(semibold!), bold: await embed(bold!), mono: await embed(mono!), monoBold: await embed(monoBold!) };
  const w = new Writer(doc, fonts, PAPER[options.paper]);

  // Where each item starts, for the running order's Page column.
  const startPage = new Map<number, number>();
  let first = true;
  for (const item of items) {
    if (item.sources.length === 0) continue;
    if (first || options.newPage || w.y - w.bottom < (w.top - w.bottom) / 3) w.newPage();
    else w.y -= 22;
    first = false;
    startPage.set(item.number, doc.getPageCount());
    for (const [index, source] of item.sources.entries()) {
      if (index > 0 && w.y < w.top) w.y -= 16;
      await drawSource(w, item, source, words);
    }
  }
  const before = options.runningOrder ? drawRunningOrder(w, items, options.order, words, startPage) : 0;
  if (before === 0 && doc.getPageCount() === 0) w.newPage();
  drawFooters(w, words);
  return doc.save();
}

/** The running order, on pages put before the rest; how many. */
function drawRunningOrder(w: Writer, items: PdfItem[], order: (number | string)[], words: PdfWords, startPage: Map<number, number>): number {
  const { fonts } = w;
  const rowHeight = 30;
  const head = 96;
  const rows = order.flatMap((one): (PdfItem | string)[] => (typeof one === "string" ? [one] : items.filter((item) => item.number === one)));
  // Cut into pages first: each item's page number counts them. A heading isn't left at the foot of one.
  const byPage: (PdfItem | string)[][] = [[]];
  let room = w.top - w.bottom - head;
  rows.forEach((row, index) => {
    const needed = typeof row === "string" && index < rows.length - 1 ? rowHeight * 2 : rowHeight;
    if (room < needed && byPage.at(-1)!.length > 0) {
      byPage.push([]);
      room = w.top - w.bottom - 24;
    }
    byPage.at(-1)!.push(row);
    room -= rowHeight;
  });
  const pages = byPage.length;
  const columns = { number: MARGIN, item: MARGIN + 24, key: w.size[0] - MARGIN - 150, tempo: w.size[0] - MARGIN - 106, page: w.size[0] - MARGIN };
  for (let p = 0; p < pages; p++) {
    w.page = w.doc.insertPage(p, w.size);
    w.y = w.top;
    if (p === 0) {
      w.paragraph([{ text: words.setTitle, font: fonts.bold, size: 22 }], { leading: 1.2 });
      if (words.setSubtitle) w.paragraph([{ text: words.setSubtitle, font: fonts.regular, size: 11, color: MUTED }], { leading: 1.6 });
      w.y -= 10;
      w.rule(w.y, 1.5, INK);
      w.y -= 22;
    }
    const header = w.y;
    w.text(words.number, columns.number, header, fonts.semibold, 8, MUTED);
    w.text(words.item.toUpperCase(), columns.item, header, fonts.semibold, 8, MUTED);
    w.text(words.key.toUpperCase(), columns.key, header, fonts.semibold, 8, MUTED);
    w.text(words.tempo.toUpperCase(), columns.tempo, header, fonts.semibold, 8, MUTED);
    const pageLabel = words.page.toUpperCase();
    w.text(pageLabel, columns.page - fonts.semibold.widthOfTextAtSize(pageLabel, 8), header, fonts.semibold, 8, MUTED);
    w.y = header - 7;
    w.rule(w.y, 0.75, rgb(0.63, 0.63, 0.67));
    for (const item of byPage[p]!) {
      const top = w.y;
      if (typeof item === "string") {
        w.text(fit(item, fonts.bold, 11, columns.page - columns.number), columns.number, top - 20, fonts.bold, 11);
        w.y = top - rowHeight;
        w.rule(w.y);
        continue;
      }
      const titleWidth = columns.key - columns.item - 10;
      w.text(String(item.number), columns.number, top - 13, fonts.regular, 10, MUTED);
      w.text(fit(item.title, fonts.semibold, 11, titleWidth), columns.item, top - 13, fonts.semibold, 11);
      if (item.credits) w.text(fit(item.credits, fonts.regular, 8.5, titleWidth), columns.item, top - 24, fonts.regular, 8.5, MUTED);
      if (item.key) w.text(item.key, columns.key, top - 13, fonts.regular, 10);
      if (item.tempo) w.text(item.tempo, columns.tempo, top - 13, fonts.regular, 10);
      const start = startPage.get(item.number);
      if (start) {
        const label = String(start + pages);
        w.text(label, columns.page - fonts.regular.widthOfTextAtSize(label, 10), top - 13, fonts.regular, 10);
      }
      w.y = top - rowHeight;
      w.rule(w.y);
    }
  }
  return pages;
}

/** Text cut to `width`, with an ellipsis. */
function fit(text: string, font: PDFFont, size: number, width: number): string {
  const safe = drawable(font, text);
  if (font.widthOfTextAtSize(safe, size) <= width) return safe;
  let cut = safe;
  while (cut.length > 1 && font.widthOfTextAtSize(cut + "…", size) > width) cut = cut.slice(0, -1);
  return cut.trimEnd() + "…";
}

function drawFooters(w: Writer, words: PdfWords) {
  const pages = w.doc.getPages();
  for (const [index, page] of pages.entries()) {
    const y = MARGIN - 4;
    page.drawLine({ start: { x: MARGIN, y: y + 14 }, end: { x: page.getWidth() - MARGIN, y: y + 14 }, thickness: 0.5, color: RULE });
    const left = fit(words.setTitle, w.fonts.regular, 8, page.getWidth() / 2);
    page.drawText(left, { x: MARGIN, y, font: w.fonts.regular, size: 8, color: MUTED });
    const right = `${words.madeWith} · ${words.pageOf(index + 1, pages.length)}`;
    page.drawText(right, { x: page.getWidth() - MARGIN - w.fonts.regular.widthOfTextAtSize(right, 8), y, font: w.fonts.regular, size: 8, color: MUTED });
  }
}

/** An item's heading: its place and the set, its title, its credits, and the key and tempo it's played in. */
function drawHeading(w: Writer, item: PdfItem, words: PdfWords, aside: string[] = [], note: string | null = null) {
  const { fonts } = w;
  w.ensure(70);
  w.y -= 10;
  w.text(fit(`${item.number} · ${words.setTitle}`, fonts.semibold, 8.5, w.width), MARGIN, w.y, fonts.semibold, 8.5, MUTED);
  // The badges on the right, beside the title.
  const badges = aside.filter(Boolean);
  const badgeWidth = badges.reduce((sum, badge) => sum + fonts.semibold.widthOfTextAtSize(badge, 9) + 14, 0);
  w.y -= 22;
  w.text(fit(item.title, fonts.bold, 19, w.width - badgeWidth - 8), MARGIN, w.y, fonts.bold, 19);
  let x = w.size[0] - MARGIN - badgeWidth + 4;
  for (const [index, badge] of badges.entries()) {
    const width = fonts.semibold.widthOfTextAtSize(badge, 9) + 10;
    w.page.drawRectangle({ x, y: w.y - 4, width, height: 16, borderColor: index === 0 ? INK : rgb(0.63, 0.63, 0.67), borderWidth: index === 0 ? 1 : 0.75 });
    w.text(badge, x + 5, w.y + 0.5, index === 0 ? fonts.semibold : fonts.regular, 9);
    x += width + 4;
  }
  if (item.credits) w.paragraph([{ text: item.credits, font: fonts.regular, size: 9.5, color: MUTED }], { leading: 1.5 });
  if (note) w.paragraph([{ text: note, font: fonts.regular, size: 9, color: MUTED }], { leading: 1.5 });
  w.y -= 8;
  w.rule(w.y, 1.25, INK);
  w.y -= 6;
}

async function drawSource(w: Writer, item: PdfItem, source: SetExportSource, words: PdfWords) {
  const fileId = setExportFileId(source);
  if (fileId) {
    const file = item.files.find((one) => one.id === fileId);
    if (file) await drawFile(w, item, file, words);
    return;
  }
  if (source === "chart" && item.chart) return drawChart(w, item, item.chart, words);
  if (source === "words" && item.chart) return drawWords(w, item, item.chart, words);
  if (source === "text" && item.text) return drawText(w, item, item.text, words);
  if (source === "passage" && item.passage) return drawPassage(w, item, item.passage, words);
}

function chartBadges(item: PdfItem, chart: RenderedChart, words: PdfWords): string[] {
  return [chart.key ? `${words.key} ${chart.key}` : "", chart.tempo ? `${Math.round(chart.tempo)} BPM` : "", chart.timeSignature ? `${chart.timeSignature.numerator}/${chart.timeSignature.denominator}` : "", chart.capo ? words.capo(chart.capo) : ""];
}

/** A block of a chart: a pass's name and its lines, kept together where it fits. */
interface Block {
  title: string | null;
  note: string | null;
  rows: { chords: string; words: string; note: string | null }[];
}

function chartBlocks(chart: RenderedChart, item: PdfItem): Block[] {
  return chart.passes.map((pass) => ({
    title: [item.passName(pass), pass.keyChange ? `→ ${pass.keyChange}` : null].filter(Boolean).join(" ") || null,
    note: pass.note,
    rows: pass.lines.map((line) =>
      line.kind === "note"
        ? { chords: "", words: "", note: line.text }
        : { ...chordRows({ text: line.text, chords: line.chords.map((chord) => ({ at: chord.at, label: chord.label })) }), note: line.note },
    ),
  }));
}

const CHART_SIZE = 9.5;
const ROW = CHART_SIZE * 1.3;

function blockHeight(block: Block): number {
  let height = 18 + (block.note ? 12 : 0);
  for (const row of block.rows) height += (row.chords ? ROW : 0) + (row.words ? ROW : 0) + (row.note ? 11 : 0) + 2;
  return height + 8;
}

/** The song's chart: chords over its words, in two columns when its lines fit in half the page. */
function drawChart(w: Writer, item: PdfItem, chart: RenderedChart, words: PdfWords) {
  drawHeading(w, item, words, chartBadges(item, chart, words));
  const { fonts } = w;
  const blocks = chartBlocks(chart, item);
  const charWidth = fonts.mono.widthOfTextAtSize("M", CHART_SIZE);
  const widest = Math.max(1, ...blocks.flatMap((block) => block.rows.map((row) => Math.max(row.chords.length, row.words.length)))) * charWidth;
  const gap = 22;
  const half = (w.width - gap) / 2;
  const twoColumns = widest <= half;
  const columnWidth = twoColumns ? half : w.width;
  let column = 0;
  let columnTop = w.y;
  const x = () => MARGIN + column * (half + gap);
  const nextColumn = () => {
    if (twoColumns && column === 0) {
      column = 1;
      w.y = columnTop;
    } else {
      column = 0;
      w.newPage();
      columnTop = w.y;
    }
  };
  for (const block of blocks) {
    const height = blockHeight(block);
    // A block goes whole into the next column when it fits there, else it's split line by line.
    if (w.y - height < w.bottom && height <= columnTop - w.bottom) nextColumn();
    w.y -= 6;
    if (block.title) {
      if (w.y - 14 < w.bottom) nextColumn();
      w.y -= 11;
      w.text(fit(block.title.toUpperCase(), fonts.bold, 8.5, columnWidth), x(), w.y, fonts.bold, 8.5);
      w.y -= 4;
    }
    if (block.note) {
      w.y -= 10;
      w.text(fit(block.note, fonts.regular, 8.5, columnWidth), x(), w.y, fonts.regular, 8.5, MUTED);
    }
    for (const row of block.rows) {
      const rowHeight = (row.chords ? ROW : 0) + (row.words ? ROW : 0) + (row.note ? 11 : 0) + 2;
      if (w.y - rowHeight < w.bottom) nextColumn();
      if (row.note) {
        w.y -= 11;
        w.text(fit(row.note, fonts.regular, 8.5, columnWidth), x(), w.y + 1, fonts.regular, 8.5, MUTED);
      }
      if (row.chords) {
        w.y -= ROW;
        w.text(row.chords, x(), w.y, fonts.monoBold, CHART_SIZE, CHORD);
      }
      if (row.words) {
        w.y -= ROW;
        w.text(row.words, x(), w.y, fonts.mono, CHART_SIZE);
      }
      w.y -= 2;
    }
    w.y -= 8;
  }
}

/** The song's words only, larger: each pass in order, a section sung again as its name and first line. */
function drawWords(w: Writer, item: PdfItem, chart: RenderedChart, words: PdfWords) {
  drawHeading(w, item, words);
  const { fonts } = w;
  const shown = new Set<string>();
  for (const pass of chart.passes) {
    const lines = pass.lines.filter((line) => line.kind !== "note" && line.text.trim());
    if (lines.length === 0) continue;
    const again = shown.has(pass.section.id) && !pass.changed;
    shown.add(pass.section.id);
    const name = item.passName(pass);
    w.ensure(again ? 40 : Math.min(120, 30 + lines.length * 18));
    w.y -= 8;
    if (name) w.paragraph([{ text: name, font: fonts.semibold, size: 9, color: MUTED }], { leading: 1.6 });
    if (again) {
      w.paragraph([{ text: `${lines[0]!.text.trim()} …`, font: fonts.regular, size: 12.5, color: MUTED }], { leading: 1.45 });
      continue;
    }
    for (const line of lines) w.paragraph([{ text: line.text.trim(), font: fonts.regular, size: 12.5 }], { leading: 1.45 });
  }
}

/** A text item: its title, then its paragraphs. */
function drawText(w: Writer, item: PdfItem, text: SetlistItemText, words: PdfWords) {
  drawHeading(w, item, words);
  for (const paragraph of text.body.split(/\n\s*\n/)) {
    if (!paragraph.trim()) continue;
    w.y -= 6;
    w.paragraph([{ text: paragraph.trim(), font: w.fonts.regular, size: 12 }], { leading: 1.5 });
  }
}

/** A passage: its verses as running text, each with its number raised, then its Bible's copyright. */
function drawPassage(w: Writer, item: PdfItem, passage: SetItemPassage, words: PdfWords) {
  drawHeading(w, item, words);
  const { fonts } = w;
  for (const chapter of passage.chapters) {
    const runs: Run[] = [];
    for (const verse of chapter.verses) {
      const number = verse.endNumber && verse.endNumber !== verse.number ? `${verse.number}-${verse.endNumber}` : String(verse.number);
      runs.push({ text: `${number} `, font: fonts.semibold, size: 7.5, color: MUTED, rise: 4 }, { text: `${stripMarkdown(verse.text)} `, font: fonts.regular, size: 12 });
    }
    w.y -= 6;
    w.paragraph(runs, { leading: 1.55 });
  }
  if (passage.bible?.copyright) {
    w.y -= 8;
    w.paragraph([{ text: passage.bible.copyright, font: fonts.regular, size: 8, color: MUTED }], { leading: 1.5 });
  }
}

/** json-bible's markdown marks (italics, words of Jesus) aren't drawn. */
function stripMarkdown(text: string): string {
  return text.replace(/[*_]+/g, "");
}

/** A song's own file: each page of a PDF, or the picture, under a line saying whose it is and the key the set plays it in. */
async function drawFile(w: Writer, item: PdfItem, file: Attachment, words: PdfWords) {
  const { fonts } = w;
  // The key it's written in when that isn't the one the set plays (issue #34): a part to transpose at sight, or to print again.
  const writtenKey = file.writtenKey?.trim() || null;
  const playedKey = item.chart?.key ?? null;
  const keys = [writtenKey && writtenKey !== playedKey ? words.writtenIn(writtenKey) : null, playedKey ? words.playedIn(playedKey) : null].filter(Boolean).join(" · ");
  const band = (page: number, pages: number) => {
    if (w.y < w.top) w.newPage();
    const label = fit([`${item.number} · ${item.title}`, file.instrument?.trim() || null].filter(Boolean).join(" · "), fonts.semibold, 9.5, w.width / 2);
    const name = pages > 1 ? `${file.filename} (${page}/${pages})` : file.filename;
    const keysWidth = keys ? fonts.regular.widthOfTextAtSize(keys, 9.5) : 0;
    w.text(label, MARGIN, w.y - 10, fonts.semibold, 9.5);
    const after = MARGIN + fonts.semibold.widthOfTextAtSize(label, 9.5);
    const room = w.width - (after - MARGIN) - keysWidth - 16;
    if (room > 40) w.text(fit(` · ${name}`, fonts.regular, 9.5, room), after, w.y - 10, fonts.regular, 9.5, MUTED);
    if (keys) w.text(keys, w.size[0] - MARGIN - keysWidth, w.y - 10, fonts.regular, 9.5, MUTED);
    w.y -= 16;
    w.rule(w.y);
    w.y -= 8;
  };
  const area = () => ({ width: w.width, height: w.y - w.bottom });
  const place = (width: number, height: number) => {
    const room = area();
    const scale = Math.min(room.width / width, room.height / height);
    return { x: MARGIN + (room.width - width * scale) / 2, y: w.y - height * scale, width: width * scale, height: height * scale };
  };
  try {
    if (!item.load) throw new Error("no loader");
    const bytes = new Uint8Array(await (await item.load(file)).arrayBuffer());
    if (file.type === "PDF") {
      const source = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const count = source.getPageCount();
      const embedded = await w.doc.embedPdf(bytes, source.getPageIndices());
      for (const [index, page] of embedded.entries()) {
        band(index + 1, count);
        w.page.drawPage(page, place(page.width, page.height));
      }
      return;
    }
    const image = /png/i.test(file.mimeType) ? await w.doc.embedPng(bytes) : await w.doc.embedJpg(bytes);
    band(1, 1);
    w.page.drawImage(image, place(image.width, image.height));
  } catch {
    // A file that can't be read (offline and not kept, damaged, locked) says so, rather than failing the whole PDF.
    w.ensure(30);
    w.paragraph([{ text: words.unreadable(file.filename), font: fonts.regular, size: 10, color: MUTED }]);
  }
}

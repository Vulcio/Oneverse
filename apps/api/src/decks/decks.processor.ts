import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";
import { DECK_DEFAULT_SIZE, DECK_LIMITS, DeckElementSchema, DeckLayoutSchema, DeckSlideSchema, generateId, ID_PREFIXES, type DeckElement, type DeckEmbeddedFont, type DeckLayout, type DeckSection, type DeckTheme, newDeckSlide, readDeckDocument, type DeckImporting, type DeckLeftOutPlace, type DeckSlide } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { UnrecoverableError, type Job } from "bullmq";
import { parse as parsePptx } from "pptxtojson/dist/index.js";
import type JSZip from "jszip";
import sharp from "sharp";
import { DECKS_QUEUE, JOB_WORKER_OPTIONS } from "../jobs/jobs.constants.js";
import { decompressMtx } from "mtx-decompressor";
import { fontFromEot, pptxFonts, type MtxUnpack } from "./pptx-fonts.js";
import { bitmapPicture } from "./bitmap.js";
import { metafilePicture } from "./metafile.js";
import { isOldOffice, PptUnreadable } from "./ppt-container.js";
import { pptxFromPpt } from "./ppt-package.js";
import { pptxTheme, withLayoutSlides, type PptxLayout } from "./pptx-layouts.js";
import { withMotion } from "./pptx-motion.js";
import { openPptx, PptxTooBig } from "./pptx-package.js";
import { pptxMotion, pptxSections, preparePptx } from "./pptx-prepare.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { DECK_FILE_LIMITS, DECK_PDF_PAGES, PPT_TYPE, PPTX_TYPE, pptxMediaType } from "./deck-files.js";
import { importingWhere, isImporting, lockDeck, recordSlidesMade, saveDeckDocument, type DeckImportJob } from "./deck-history.js";
import { pptxMedia, pptxPictures, pptxPlacement, slideFromPptx, type PptxLeftOut } from "./read-pptx.js";
import { renderPdfPages } from "./render-pdf.js";
import { keepUploads } from "../storage/keep-uploads.js";

/** What an import made so far: its pictures and fonts (removed again if it fails), its slides, its fonts' faces, and the page shape an empty deck takes. */
interface Made {
  files: { id: string; storageKey: string }[];
  slides: DeckSlide[];
  fonts: DeckEmbeddedFont[];
  /** Sections its slides are in (a PowerPoint's, issue #719). */
  sections: DeckSection[];
  /** Its design (a PowerPoint's, issue #720): the slide layouts its slides use, and its theme. */
  layouts: DeckLayout[];
  theme: DeckTheme | null;
  page: { width: number; height: number } | null;
}
type Keep = (data: Buffer, mimeType: string, filename: string, width: number | null, height: number | null, kind?: "picture" | "video" | "sound" | "font") => Promise<string>;
type Progress = (done: number, pages: number) => Promise<void>;

/** Picture formats a screen shows as they are. */
const SHOWN_AS_IS: Record<string, string> = { jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp" };

/**
 * A PDF or a PowerPoint made into slides (Oneverse Slides, issues #646 and
 * #647), added at the end of the deck in one save. A PDF's pages are drawn as
 * pictures; a PowerPoint's slides come in editable. Signs nothing: the Worker
 * runs without BETTER_AUTH_SECRET.
 */
@Processor(DECKS_QUEUE, { ...JOB_WORKER_OPTIONS, lockDuration: 300_000 })
export class DecksProcessor extends WorkerHost {
  private readonly logger = new Logger(DecksProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {
    super();
  }

  /** What it stores is kept from the clean-up until the job is over (issue #794). */
  process(job: Job<DeckImportJob>): Promise<{ slides: number }> {
    return keepUploads(() => this.handle(job));
  }

  private async handle(job: Job<DeckImportJob>): Promise<{ slides: number }> {
    const { deckId, fileId, userId, name } = job.data;
    const source = await this.prisma.client.deckFile.findFirst({ where: { id: fileId, deckId }, select: { storageKey: true, mimeType: true } });
    if (!source) return { slides: 0 };
    // Taken up again after its Worker stopped (issue #778): done already, given up on, or begun and left halfway.
    const { importing } = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { importing: true } });
    if (!isImporting(importing, fileId)) return { slides: 0 };
    if (job.data.kept?.length) await this.discard(job.data.kept);
    const pptx = source.mimeType === PPTX_TYPE || source.mimeType === PPT_TYPE;
    const state = (patch: Partial<DeckImporting>) => this.setImporting(deckId, { fileId, name, state: "working", done: 0, pages: 0, ...patch });
    const made: Made = { files: [], slides: [], fonts: [], sections: [], layouts: [], theme: null, page: null };
    try {
      const deck = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true } });
      const current = readDeckDocument(deck.document);
      const room = DECK_LIMITS.slides - current.slides.length;
      if (room <= 0) throw new UnrecoverableError(`A deck holds ${DECK_LIMITS.slides} slides at most`);
      await state({});
      const bytes = new Uint8Array(await this.storage.get(source.storageKey));
      const progress = async (done: number, pages: number) => {
        await state({ done, pages });
        await job.updateProgress({ page: done, pages });
      };
      const keep: Keep = async (data, mimeType, filename, width, height, kind = "picture") => {
        const stored = await this.storage.put(data, mimeType);
        const file = await this.prisma.client.deckFile.create({
          data: { deckId, kind, storageKey: stored.hash, mimeType, filename: filename.slice(0, 200), sizeBytes: stored.sizeBytes, width, height, uploadedByUserId: userId },
          select: { id: true },
        });
        made.files.push({ id: file.id, storageKey: stored.hash });
        await job.updateData({ ...job.data, kept: made.files });
        return file.id;
      };
      const { leftOut, places } = pptx ? await this.fromPptx(bytes, name, current.slides.length === 0 ? null : current.size, room, made, keep, progress) : (await this.fromPdf(bytes, name, room, made, keep, progress), { leftOut: {}, places: [] });
      await this.prisma.client.$transaction(async (tx) => {
        // Someone may have saved meanwhile: the slides go at the end of what's saved now, which nobody changes until they're in.
        await lockDeck(tx, deckId);
        const row = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true, importing: true } });
        if (!isImporting(row.importing, fileId)) throw new UnrecoverableError("Another file is being imported since");
        const now = readDeckDocument(row.document);
        const size = now.slides.length === 0 && made.page ? made.page : now.size;
        const slides = [...now.slides, ...made.slides].slice(0, DECK_LIMITS.slides);
        // Its fonts beside the deck's: a face the deck has already keeps the one it has.
        const faceKey = (face: DeckEmbeddedFont) => `${face.family.toLowerCase()}|${face.weight}|${face.italic}`;
        const had = new Set((now.fonts ?? []).map(faceKey));
        const fonts = [...(now.fonts ?? []), ...made.fonts.filter((face) => !had.has(faceKey(face)))].slice(0, DECK_LIMITS.fonts);
        const sections = [...(now.sections ?? []), ...made.sections.filter((section) => slides.some((slide) => slide.section === section.id))];
        // Its design beside the deck's: the layouts after the deck's own, the theme only where it has none.
        const layouts = [...(now.layouts ?? []), ...made.layouts].slice(0, DECK_LIMITS.layouts);
        const theme = now.theme ?? made.theme;
        await saveDeckDocument(tx, deckId, { ...now, size, slides, ...(fonts.length ? { fonts } : {}), ...(sections.length ? { sections } : {}), ...(layouts.length ? { layouts } : {}), ...(theme ? { theme } : {}) }, userId);
        // Done: how many slides came in, and what didn't, until someone closes it or imports again.
        const done: DeckImporting = { fileId, name, state: "done", done: made.slides.length, pages: made.slides.length, ...(Object.keys(leftOut).length ? { leftOut } : {}), ...(places.length ? { leftOutAt: places } : {}) };
        await tx.deck.update({ where: { id: deckId }, data: { importing: done as unknown as Prisma.InputJsonValue } });
        await recordSlidesMade(tx, deckId, { revision: now.revision + 1, ...(done.leftOut && { leftOut: done.leftOut }) });
      });
      return { slides: made.slides.length };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Couldn't make slides from ${name}: ${message}`);
      // The pictures kept so far aren't: the deck is as it was.
      await this.discard(made.files);
      await this.setImporting(deckId, { fileId, name, state: "failed", done: 0, pages: 0, error: error instanceof UnrecoverableError ? message : pptx ? "This PowerPoint couldn't be read" : "This PDF couldn't be read" }).catch(() => undefined);
      await recordSlidesMade(this.prisma.client, deckId, { failed: true }).catch(() => undefined);
      // Read once: the same file won't read better a second time.
      throw new UnrecoverableError(message);
    }
  }

  private async discard(files: { id: string; storageKey: string }[]) {
    if (files.length === 0) return;
    await this.prisma.client.deckFile.deleteMany({ where: { id: { in: files.map((one) => one.id) } } });
    await this.storage.deleteUnreferenced(files.map((one) => one.storageKey));
  }

  /** Each page drawn as a picture, and a slide showing it whole with the words it holds. */
  private async fromPdf(bytes: Uint8Array, name: string, room: number, made: Made, keep: Keep, progress: Progress) {
    await renderPdfPages(bytes, Math.min(room, DECK_PDF_PAGES), async (page) => {
      const file = await keep(page.jpeg, "image/jpeg", `${name.replace(/\.pdf$/i, "")} ${page.page}.jpg`, page.width, page.height);
      made.slides.push(newDeckSlide({ background: { color: "#000000", file, kind: "picture", fit: "contain" }, words: page.words, source: { kind: "pdf", name, page: page.page } }));
      // An empty deck takes the pages' shape.
      made.page ??= { width: DECK_DEFAULT_SIZE.width, height: Math.round((DECK_DEFAULT_SIZE.width * page.height) / page.width) };
      await progress(page.page, page.pages);
    });
  }

  /**
   * A PowerPoint's slides as editable ones (issue #647): its text, shapes,
   * pictures, backgrounds and notes, placed on the deck's canvas - an empty
   * deck takes the PowerPoint's shape. Each picture kept once, as the deck's.
   */
  private async fromPptx(bytes: Uint8Array, name: string, canvas: { width: number; height: number } | null, room: number, made: Made, keep: Keep, progress: Progress) {
    // Unpacked once, for all that reads it (issue #778). An old one (.ppt) is written as a new one's package first (issue #841).
    const zip = await (isOldOffice(Buffer.from(bytes.subarray(0, 8))) ? pptxFromPpt(bytes) : openPptx(bytes)).catch((error: unknown) => {
      throw error instanceof PptxTooBig || error instanceof PptUnreadable ? new UnrecoverableError(error.message) : error;
    });
    await preparePptx(zip);
    made.theme = await pptxTheme(zip).catch(() => null);
    const motion = await pptxMotion(zip).catch(() => []);
    // Its sections as the deck's (issue #719): a run of slides under one name is one section.
    const sectionNames = await pptxSections(zip).catch(() => []);
    // Its slide layouts read as slides after its own (issue #720), to become the deck's layouts.
    const design = await withLayoutSlides(zip).catch(() => ({ slides: Number.MAX_SAFE_INTEGER, layouts: [] as PptxLayout[] }));
    const read = await parsePptx(await zip.generateAsync({ type: "arraybuffer", compression: "STORE" }), { imageMode: "base64", videoMode: "none", audioMode: "none" });
    const sectionOf = (index: number): string | undefined => {
      const name = sectionNames[index]?.slice(0, DECK_LIMITS.name);
      if (!name) return undefined;
      const last = made.sections[made.sections.length - 1];
      if (last && index > 0 && sectionNames[index - 1]?.slice(0, DECK_LIMITS.name) === name) return last.id;
      const section = { id: generateId(ID_PREFIXES.deckSection), name };
      made.sections.push(section);
      return section.id;
    };
    const page = read.size;
    if (!page?.width || !page.height) throw new UnrecoverableError("This PowerPoint has no slide size");
    made.page = canvas ? null : { width: DECK_DEFAULT_SIZE.width, height: Math.max(16, Math.round((DECK_DEFAULT_SIZE.width * page.height) / page.width)) };
    const place = pptxPlacement(page, canvas ?? made.page!);
    const size = { width: page.width * place.scale, height: page.height * place.scale };
    const pictures = new Map<string, string | null>();
    const slides = read.slides.slice(0, Math.min(room, design.slides));
    const leftOut: PptxLeftOut = {};
    const places: DeckLeftOutPlace[] = [];
    for (const [index, slide] of slides.entries()) {
      for (const url of pptxPictures(slide)) {
        if (!pictures.has(url)) pictures.set(url, await this.keepPicture(url, `${name.replace(/\.(pptx|ppsx|potx|ppt|pps|pot)$/i, "")} ${index + 1}`, keep));
      }
      // Its videos and sounds (issue #722), read from the package as they're needed.
      for (const ref of pptxMedia(slide)) {
        if (!pictures.has(ref)) pictures.set(ref, await this.keepMedia(zip, ref, keep));
      }
      const shapes = new Map<string, string[]>();
      const read = slideFromPptx(slide, place, (url) => pictures.get(url) ?? undefined, { name, page: index + 1 }, leftOut, places, shapes);
      // Its transition and animations (issue #652), on the elements its shapes became; the effects we have nothing close to counted.
      const moved = withMotion(read, motion[index], shapes, size);
      const section = sectionOf(index);
      const one = checkedSlide(section ? { ...moved.slide, section } : moved.slide, leftOut);
      made.slides.push(one);
      if (moved.left) {
        leftOut.animations = (leftOut.animations ?? 0) + moved.left;
        places.push({ kind: "animations", slideId: one.id });
      }
      await progress(index + 1, slides.length);
    }
    for (const layout of design.layouts) {
      const slide = read.slides[layout.index];
      if (!slide) continue;
      for (const url of pptxPictures(slide)) {
        if (!pictures.has(url)) pictures.set(url, await this.keepPicture(url, `${name.replace(/\.(pptx|ppsx|potx|ppt|pps|pot)$/i, "")} ${layout.name}`, keep));
      }
      const one = layoutFromPptx(layout, slide, place, (url) => pictures.get(url) ?? undefined, name);
      // A plain white page with nothing on it is the blank slide the deck already has.
      if (one && (one.elements.length || one.background.file || one.background.gradient || one.background.color !== "#ffffff")) made.layouts.push(one);
    }
    await this.keepFonts(zip, name, made, keep, leftOut);
    if (Object.keys(leftOut).length) this.logger.log(`${name}: left out ${JSON.stringify(leftOut)}`);
    return { leftOut, places: places.slice(0, LEFT_OUT_PLACES) };
  }

  /**
   * The fonts a PowerPoint carries, as the deck's (its text then drawn with
   * them, before any stand-in): each face kept once, as a TrueType or
   * OpenType file. A face its maker doesn't allow, or that can't be read, is
   * left out and counted; its text keeps its stand-in.
   */
  private async keepFonts(zip: JSZip, name: string, made: Made, keep: Keep, leftOut: PptxLeftOut) {
    const files = await pptxFonts(zip).catch(() => []);
    const seen = new Set<string>();
    for (const file of files) {
      const read = fontFromEot(file, this.unpack);
      if (typeof read === "string") {
        leftOut.fonts = (leftOut.fonts ?? 0) + 1;
        if (read !== "compressed") this.logger.log(`${name}: font ${file.family} (${file.face}) left out: ${read}`);
        continue;
      }
      const key = `${file.family.toLowerCase()}|${read.weight}|${read.italic}`;
      if (seen.has(key) || made.fonts.length >= DECK_LIMITS.fonts || read.font.length > DECK_FILE_LIMITS.font) continue;
      seen.add(key);
      const extension = read.mimeType === "font/otf" ? "otf" : "ttf";
      const id = await keep(Buffer.from(read.font), read.mimeType, `${file.family} ${read.weight}${read.italic ? " italic" : ""}.${extension}`, null, null, "font");
      made.fonts.push({ family: file.family, weight: read.weight, italic: read.italic, file: id });
    }
  }

  /** What unpacks MicroType Express, PowerPoint's way of packing the fonts it embeds (its XOR already undone), capped as a deck's font is. */
  private readonly unpack: MtxUnpack = (data) => decompressMtx(data, { compressed: true, encrypted: false, maxOutputBytes: DECK_FILE_LIMITS.font });

  /** A PowerPoint's video or sound, by its name in the package, as the deck's (issue #722); null when it's missing or too big. */
  private async keepMedia(zip: JSZip, ref: string, keep: Keep): Promise<string | null> {
    const type = pptxMediaType(ref);
    const entry = zip.file(ref);
    if (!type || !entry) return null;
    const data = Buffer.from(await entry.async("uint8array"));
    if (data.length === 0 || data.length > DECK_FILE_LIMITS[type.kind]) return null;
    return keep(data, type.mimeType, ref.split("/").pop()!, null, null, type.kind);
  }

  /** A PowerPoint's picture as the deck's: as it is when screens show it as such, else drawn as a PNG (Windows' old drawings, WMF and EMF, among them); null when it can't be read. */
  private async keepPicture(dataUrl: string, filename: string, keep: Keep): Promise<string | null> {
    const match = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
    if (!match?.[2]) return null;
    const data = Buffer.from(match[3]!, "base64");
    if (data.length === 0 || data.length > DECK_FILE_LIMITS.picture) return null;
    try {
      const drawn = (await metafilePicture(data)) ?? (await bitmapPicture(data));
      if (drawn) return await keep(drawn.png, "image/png", `${filename}.png`, drawn.width, drawn.height);
      const meta = await sharp(data, { animated: true }).metadata();
      const type = meta.format ? SHOWN_AS_IS[meta.format] : undefined;
      const width = meta.width ?? 0;
      const height = meta.pageHeight ?? meta.height ?? 0;
      if (type) return await keep(data, type, `${filename}.${meta.format}`, width, height);
      const png = await sharp(data).png().toBuffer({ resolveWithObject: true });
      return await keep(png.data, "image/png", `${filename}.png`, png.info.width, png.info.height);
    } catch {
      return null;
    }
  }

  /** How far the import got, unless the deck has moved on to another one (or gave up on it). */
  private async setImporting(deckId: string, importing: DeckImporting) {
    await this.prisma.client.deck.updateMany({ where: importingWhere(deckId, importing.fileId), data: { importing: importing as unknown as Prisma.InputJsonValue } });
  }
}

/** How many places of what was left out a deck's import keeps (issue #683). */
const LEFT_OUT_PLACES = 200;

/**
 * A PowerPoint's slide layout as the deck's (issue #720): drawn as a slide
 * is, its placeholders then emptied to show their prompt (keeping the look
 * of their words), a picture's made a shape that holds one. Null when it
 * can't be held.
 */
function layoutFromPptx(layout: PptxLayout, slide: Parameters<typeof slideFromPptx>[0], place: ReturnType<typeof pptxPlacement>, fileOf: (url: string) => string | undefined, name: string): DeckLayout | null {
  const shapes = new Map<string, string[]>();
  const drawn = slideFromPptx(slide, place, fileOf, { name, page: layout.index + 1 }, {}, [], shapes);
  const holders = new Map<string, { kind: "text" | "picture"; prompt: string }>();
  for (const [shapeId, holder] of layout.holders) for (const elementId of shapes.get(shapeId) ?? []) holders.set(elementId, holder);
  const pictured = new Set<string>();
  const elements = drawn.elements.flatMap((element): DeckElement[] => {
    const holder = holders.get(element.id);
    if (!holder) return [element];
    if (holder.kind === "picture") {
      // One shape holding a picture where the placeholder is (its words and fill drawn as more than one element).
      const shapeIds = [...holders].filter(([, one]) => one === holder).map(([id]) => id);
      if (shapeIds.some((id) => pictured.has(id))) return [];
      pictured.add(element.id);
      return [{ id: element.id, x: element.x, y: element.y, w: element.w, h: element.h, kind: "shape", shape: "rect", fill: "#d9d9d9", holds: "picture" } as DeckElement];
    }
    if (element.kind !== "text") return [element];
    const run = element.paragraphs[0]?.runs[0];
    const paragraph = element.paragraphs[0] ?? { runs: [] };
    return [
      {
        ...element,
        ...(run?.font ? { font: run.font } : {}),
        ...(run?.size ? { size: run.size } : {}),
        ...(run?.color ? { color: run.color } : {}),
        ...(run?.bold ? { bold: true } : {}),
        paragraphs: [{ ...paragraph, runs: [{ text: "" }] }],
        placeholder: holder.prompt,
      },
    ];
  });
  const checked = DeckLayoutSchema.safeParse({ id: generateId(ID_PREFIXES.deckLayout), name: layout.name, background: drawn.background, elements: elements.map((element) => DeckElementSchema.safeParse(element).data).filter(Boolean) });
  return checked.success ? checked.data : null;
}

/** A slide made from a PowerPoint as a deck holds it: a part it can't hold is left out (and counted), never the whole import. */
function checkedSlide(slide: DeckSlide, leftOut: PptxLeftOut): DeckSlide {
  const checked = DeckSlideSchema.safeParse(slide);
  if (checked.success) return checked.data;
  const wrongIn = (part: string) => new Set(checked.error.issues.filter((issue) => issue.path[0] === part && typeof issue.path[1] === "number").map((issue) => issue.path[1] as number));
  const wrong = wrongIn("elements");
  const moves = wrongIn("animations");
  leftOut.elements = (leftOut.elements ?? 0) + wrong.size;
  if (moves.size) leftOut.animations = (leftOut.animations ?? 0) + moves.size;
  const animations = slide.animations?.filter((_, index) => !moves.has(index));
  const kept = DeckSlideSchema.safeParse({ ...slide, elements: slide.elements.filter((_, index) => !wrong.has(index)), animations: animations?.length ? animations : undefined });
  return kept.success ? kept.data : { ...newDeckSlide({ source: slide.source, notes: slide.notes }), id: slide.id };
}

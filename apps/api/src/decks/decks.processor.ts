import { Processor, WorkerHost } from "@nestjs/bullmq";
import { HttpException, Logger } from "@nestjs/common";
import { appendDeck, deckKeepCalendars, deckFontsWith, deckQuizIds, deckWithoutBrand, renameDeckFiles, type DeckDocument, DECK_DEFAULT_SIZE, DECK_LIMITS, DeckSlideSchema, generateId, ID_PREFIXES, type DeckEmbeddedFont, type DeckLayout, type DeckSection, type DeckTheme, newDeckSlide, readDeckDocument, type DeckImporting, type DeckLeftOutPlace, type DeckSlide } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { UnrecoverableError, type Job } from "bullmq";
import type JSZip from "jszip";
import sharp from "sharp";
import { DECKS_QUEUE, JOB_WORKER_OPTIONS } from "../jobs/jobs.constants.js";
import { decompressMtx } from "mtx-decompressor";
import { fontFromEot, pptxFonts, type MtxUnpack } from "./pptx-fonts.js";
import { bitmapPicture } from "./bitmap.js";
import { metafilePicture } from "./metafile.js";
import { pptxFromOdp } from "./odp-package.js";
import { isOldOffice, PptUnreadable } from "./ppt-container.js";
import { pptxFromPpt } from "./ppt-package.js";
import { PptxDeck, type PptxSlide } from "./pptx-deck.js";
import { layoutFromPptx, pptxLayouts } from "./pptx-layouts.js";
import { motionOf, withMotion } from "./pptx-motion.js";
import { openPptx, PptxTooBig } from "./pptx-package.js";
import { slidesDeckUrl } from "./deck-page.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { ArchiveQuiz } from "../archives/archive-format.js";
import { DeckCalendarsService } from "./deck-calendars.service.js";
import { importQuiz, type QuizOwner, quizzesOfDeck } from "../archives/archive-import.js";
import { pointQuizSlides } from "../archives/archive-import-rules.js";
import { workFolder } from "../archives/archive-zip.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { DECK_FILE_LIMITS, DECK_PDF_PAGES, IMPORT_TYPES, ODP_TYPE, PPT_TYPE, PPTX_TYPE, pptxMediaType } from "./deck-files.js";
import { type BroughtFile, DeckPackageUnreadable, readDeckPackage } from "./deck-package.js";
import { announceSetChanged } from "../setlists/set-announce.js";
import { importingWhere, isImporting, lockDeck, recordSlidesMade, saveDeckDocument, takeItsPlace, type DeckImportJob } from "./deck-history.js";
import { pptxFiles, pptxPlacement, slideFromPptx, type PptxLeftOut } from "./read-pptx.js";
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
  /** A deck's own file (issue #848): the whole of it, added as it is. */
  added: { document: DeckDocument; quizzes: ArchiveQuiz[]; present: ReadonlyMap<string, number> } | null;
  /** What was stored on the way: whatever nothing came to use goes at the end. */
  loose: string[];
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
    private readonly quota: StorageQuotaService,
    private readonly access: AccessPolicyService,
    private readonly calendars: DeckCalendarsService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  /** What it stores is kept from the clean-up until the job is over (issue #794). */
  process(job: Job<DeckImportJob>): Promise<{ slides: number }> {
    return keepUploads(() => this.handle(job));
  }

  private async handle(job: Job<DeckImportJob>): Promise<{ slides: number }> {
    const { deckId, fileId, userId, name } = job.data;
    const source = await this.prisma.client.deckFile.findFirst({ where: { id: fileId, deckId }, select: { storageKey: true, mimeType: true, sizeBytes: true } });
    if (!source) return { slides: 0 };
    // Taken up again after its Worker stopped (issue #778): done already, given up on, or begun and left halfway.
    const { importing } = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { importing: true } });
    if (!isImporting(importing, fileId)) return { slides: 0 };
    if (job.data.kept?.length) await this.discard(job.data.kept);
    const pptx = source.mimeType === PPTX_TYPE || source.mimeType === PPT_TYPE || source.mimeType === ODP_TYPE;
    const state = (patch: Partial<DeckImporting>) => this.setImporting(deckId, { fileId, name, state: "working", done: 0, pages: 0, ...patch });
    const made: Made = { files: [], slides: [], fonts: [], sections: [], layouts: [], theme: null, page: null, added: null, loose: [] };
    try {
      const deck = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true, brandId: true, ownerTeamId: true } });
      const current = readDeckDocument(deck.document);
      const room = DECK_LIMITS.slides - current.slides.length;
      if (room <= 0) throw new UnrecoverableError(`A presentation holds ${DECK_LIMITS.slides} slides at most`);
      await state({});
      const progress = async (done: number, pages: number) => {
        await state({ done, pages });
        await job.updateProgress({ page: done, pages });
      };
      const keep: Keep = async (data, mimeType, filename, width, height, kind = "picture") => {
        const stored = await this.storage.put(data, mimeType);
        return keepStored({ kind, storageKey: stored.hash, mimeType, filename: filename.slice(0, 200), sizeBytes: stored.sizeBytes, width, height });
      };
      const keepStored = async (data: Omit<BroughtFile, "id">) => {
        const file = await this.prisma.client.deckFile.create({ data: { deckId, ...data, uploadedByUserId: userId }, select: { id: true } });
        made.files.push({ id: file.id, storageKey: data.storageKey });
        await job.updateData({ ...job.data, kept: made.files });
        return file.id;
      };
      const oneverse = source.mimeType === IMPORT_TYPES.oneverse;
      const bytes = oneverse ? new Uint8Array() : new Uint8Array(await this.storage.get(source.storageKey));
      const { leftOut, places } = oneverse ? { leftOut: await this.fromPackage(source, { ...deck, userId, room }, made, keepStored, progress), places: [] } : pptx ? await this.fromPptx(bytes, source.mimeType, name, current.slides.length === 0 ? null : current.size, room, made, keep, progress) : (await this.fromPdf(bytes, name, room, made, keep, progress), { leftOut: {}, places: [] });
      const replaced = await this.prisma.client.$transaction(async (tx) => {
        // Someone may have saved meanwhile: the slides go at the end of what's saved now, which nobody changes until they're in.
        await lockDeck(tx, deckId);
        const row = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true, importing: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
        if (!isImporting(row.importing, fileId)) throw new UnrecoverableError("Another file is being imported since");
        const now = readDeckDocument(row.document);
        const added = made.added && (await this.withQuizzes(tx, made.added, row, userId, leftOut));
        const size = now.slides.length === 0 && made.page ? made.page : now.size;
        const slides = [...now.slides, ...made.slides].slice(0, DECK_LIMITS.slides);
        // Its fonts beside the deck's: a face the deck has already keeps the one it has.
        const fonts = deckFontsWith(now.fonts ?? [], made.fonts);
        const sections = [...(now.sections ?? []), ...made.sections.filter((section) => slides.some((slide) => slide.section === section.id))];
        // Its design beside the deck's: the layouts after the deck's own, the theme only where it has none.
        const layouts = [...(now.layouts ?? []), ...made.layouts].slice(0, DECK_LIMITS.layouts);
        const theme = now.theme ?? made.theme;
        await saveDeckDocument(tx, deckId, added ? appendDeck(now, added) : { ...now, size, slides, ...(fonts.length ? { fonts } : {}), ...(sections.length ? { sections } : {}), ...(layouts.length ? { layouts } : {}), ...(theme ? { theme } : {}) }, userId, { as: "import" });
        const count = added ? Math.min(added.slides.length, DECK_LIMITS.slides - now.slides.length) : made.slides.length;
        // A deck's own file is all in the deck now: kept, it would count twice.
        if (oneverse) {
          await tx.deckFile.delete({ where: { id: fileId } });
          made.loose.push(source.storageKey);
        }
        // Done: how many slides came in, and what didn't, until someone closes it or imports again.
        const done: DeckImporting = { fileId, name, state: "done", done: count, pages: count, ...(Object.keys(leftOut).length ? { leftOut } : {}), ...(places.length ? { leftOutAt: places } : {}) };
        await tx.deck.update({ where: { id: deckId }, data: { importing: done as unknown as Prisma.InputJsonValue } });
        await recordSlidesMade(tx, deckId, { revision: now.revision + 1, ...(done.leftOut && { leftOut: done.leftOut }) });
        return takeItsPlace(tx, deckId);
      });
      made.loose.push(...replaced.storageKeys);
      await Promise.all(replaced.setlistIds.map(announceSetChanged));
      await this.over(job.data);
      return { slides: made.added?.document.slides.length ?? made.slides.length };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Couldn't make slides from ${name}: ${message}`);
      // The pictures kept so far aren't: the deck is as it was.
      await this.discard(made.files);
      const why = error instanceof UnrecoverableError || error instanceof HttpException ? message : source.mimeType === IMPORT_TYPES.oneverse ? "This Oneverse presentation couldn't be read" : source.mimeType === ODP_TYPE ? "This presentation couldn't be read" : pptx ? "This PowerPoint couldn't be read" : "This PDF couldn't be read";
      await this.setImporting(deckId, { fileId, name, state: "failed", done: 0, pages: 0, error: why }).catch(() => undefined);
      await this.over(job.data, why);
      await recordSlidesMade(this.prisma.client, deckId, { failed: true }).catch(() => undefined);
      // Read once: the same file won't read better a second time.
      throw new UnrecoverableError(message);
    } finally {
      await this.storage.deleteUnreferenced(made.loose).catch((error: unknown) => this.logger.warn(`Clean-up after ${name}: ${String(error)}`));
    }
  }

  /** Whoever imported it is told (issue #1098). */
  private async over({ deckId, userId, name }: DeckImportJob, error?: string) {
    await this.notifications.taskOver(userId, { kind: "SLIDES", subject: name, failed: error !== undefined, note: error, url: await slidesDeckUrl(deckId), app: "slides" });
  }

  private async discard(files: { id: string; storageKey: string }[]) {
    if (files.length === 0) return;
    await this.prisma.client.deckFile.deleteMany({ where: { id: { in: files.map((one) => one.id) } } });
    await this.storage.deleteUnreferenced(files.map((one) => one.storageKey));
  }

  /**
   * A deck's own file (issue #848): its document whole, with its files as
   * this deck's, and its brand's colours and fonts written in unless this
   * deck has that brand. Never held in memory: it may carry videos.
   */
  private async fromPackage(source: { storageKey: string; sizeBytes: number }, into: { brandId: string | null; ownerTeamId: string | null; userId: string; room: number }, made: Made, keep: (file: Omit<BroughtFile, "id">) => Promise<string>, progress: Progress): Promise<PptxLeftOut> {
    const folder = await workFolder();
    const stored: string[] = [];
    try {
      const read = await readDeckPackage(this.storage, source, folder.path, stored).catch((error: unknown) => {
        throw error instanceof DeckPackageUnreadable ? new UnrecoverableError(error.message) : error;
      });
      const quizFiles = read.quizzes.flatMap((quiz) => quiz.files.map((file) => read.present.get(file.sha256) ?? 0));
      // The file itself goes once it's in.
      await this.quota.assertCanStoreOn(into.userId, into, Math.max(0, [...read.files.map((file) => file.sizeBytes), ...quizFiles].reduce((sum, bytes) => sum + bytes, 0) - source.sizeBytes));
      const ids = new Map<string, string>();
      const slides = read.document.slides.length;
      for (const { id, ...file } of read.files) {
        ids.set(id, await keep(file));
        await progress(Math.round((slides * ids.size) / read.files.length), slides);
      }
      // Its calendars (issue #650) stay only where the importer sees whose they are.
      const { isGlobalAdmin } = await this.prisma.client.user.findUniqueOrThrow({ where: { id: into.userId }, select: { isGlobalAdmin: true } });
      const document = deckKeepCalendars(renameDeckFiles(read.document, (id) => ids.get(id)), await this.calendars.seen({ id: into.userId, isGlobalAdmin }));
      const { brand } = read.deck;
      made.added = { document: brand && brand.id !== into.brandId ? deckWithoutBrand(document, brand) : document, quizzes: read.quizzes, present: read.present };
      const over = document.slides.length - into.room;
      return { ...read.leftOut, ...(over > 0 && { slides: over }) };
    } finally {
      await folder.cleanUp();
      made.loose.push(...stored);
    }
  }

  /** The deck's file's document with its Quiz slides showing quizzes here: those the file held, made its owner's, or ones they can see. A slide whose quiz is neither goes, counted. */
  private async withQuizzes(tx: Prisma.TransactionClient, added: NonNullable<Made["added"]>, deck: { ownerScope: string; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null }, userId: string, leftOut: PptxLeftOut): Promise<DeckDocument> {
    const wanted = deckQuizIds(added.document);
    if (wanted.length === 0) return added.document;
    const owner = { ownerScope: deck.ownerScope, ownerUserId: deck.ownerUserId, ownerTeamId: deck.ownerTeamId, ownerOrganizationId: deck.ownerOrganizationId } as QuizOwner;
    const held = new Map<string, string>();
    for (const quiz of added.quizzes) {
      if (!wanted.includes(quiz.id)) continue;
      const made = await importQuiz(tx, quiz, owner, userId, added.present, () => (leftOut.media = (leftOut.media ?? 0) + 1));
      if (made) held.set(quiz.id, made.id);
    }
    const document = pointQuizSlides(added.document, await quizzesOfDeck(tx, this.access, userId, held, wanted));
    const gone = added.document.slides.length - document.slides.length;
    if (gone > 0) leftOut.quizzes = (leftOut.quizzes ?? 0) + gone;
    return document;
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
   * An OpenDocument presentation's come in the same way.
   */
  private async fromPptx(bytes: Uint8Array, mimeType: string, name: string, canvas: { width: number; height: number } | null, room: number, made: Made, keep: Keep, progress: Progress) {
    // Unpacked once, for all that reads it (issue #778). An old one (.ppt) is written as a new one's package first (issue #841), and so is an OpenDocument one (issue #837).
    const open = async () => (mimeType === ODP_TYPE ? pptxFromOdp(await openPptx(bytes, undefined, "presentation")) : isOldOffice(Buffer.from(bytes.subarray(0, 8))) ? pptxFromPpt(bytes) : openPptx(bytes));
    const zip = await open().catch((error: unknown) => {
      throw error instanceof PptxTooBig || error instanceof PptUnreadable ? new UnrecoverableError(error.message) : error;
    });
    const deck = await PptxDeck.open(zip);
    if (!deck) throw new UnrecoverableError("This isn't a PowerPoint presentation");
    made.theme = await deck.theme();
    // Its sections as the deck's (issue #719): a run of slides under one name is one section.
    const sectionOf = (index: number): string | undefined => {
      const name = deck.sections[index]?.slice(0, DECK_LIMITS.name);
      if (!name) return undefined;
      const last = made.sections[made.sections.length - 1];
      if (last && index > 0 && deck.sections[index - 1]?.slice(0, DECK_LIMITS.name) === name) return last.id;
      const section = { id: generateId(ID_PREFIXES.deckSection), name };
      made.sections.push(section);
      return section.id;
    };
    const page = deck.size;
    if (!(page.width > 0) || !(page.height > 0)) throw new UnrecoverableError("This PowerPoint has no slide size");
    made.page = canvas ? null : { width: DECK_DEFAULT_SIZE.width, height: Math.max(16, Math.round((DECK_DEFAULT_SIZE.width * page.height) / page.width)) };
    const place = pptxPlacement(page, canvas ?? made.page!);
    const size = { width: page.width * place.scale, height: page.height * place.scale };
    // Its pictures, videos and sounds (issue #722), each read from the package and kept once, when a slide first shows it.
    const files = new Map<string, string | null>();
    const title = name.replace(/\.(pptx|ppsx|potx|ppt|pps|pot|odp|otp)$/i, "");
    const keepFiles = async (slide: PptxSlide, called: string) => {
      for (const ref of pptxFiles(slide)) if (!files.has(ref)) files.set(ref, await this.keepPart(zip, ref, `${title} ${called}`, keep));
    };
    const fileOf = (ref: string) => files.get(ref) ?? undefined;
    const leftOut: PptxLeftOut = {};
    const places: DeckLeftOutPlace[] = [];
    const count = Math.min(room, deck.names.length);
    for (let index = 0; index < count; index++) {
      const slide = await deck.slide(index);
      if (slide) {
        await keepFiles(slide, String(index + 1));
        const shapes = new Map<string, string[]>();
        const read = slideFromPptx(slide, place, fileOf, { name, page: index + 1 }, leftOut, places, shapes);
        // Its transition and animations (issue #652), on the elements its shapes became; the effects we have nothing close to counted.
        const moved = withMotion(read, motionOf(slide.part.root), shapes, size);
        const section = sectionOf(index);
        const one = checkedSlide(section ? { ...moved.slide, section } : moved.slide, leftOut);
        made.slides.push(one);
        if (moved.left) {
          leftOut.animations = (leftOut.animations ?? 0) + moved.left;
          places.push({ kind: "animations", slideId: one.id });
        }
      }
      await progress(index + 1, count);
    }
    // The slide layouts its slides use, as the deck's (issue #720).
    for (const layout of await pptxLayouts(deck).catch(() => [])) {
      await keepFiles(layout.slide, layout.name);
      const one = layoutFromPptx(layout, place, fileOf);
      if (one) made.layouts.push(one);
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

  /** A file of a PowerPoint's package (a picture, a video, a sound) as the deck's; null when it's missing, too big or can't be read. */
  private async keepPart(zip: JSZip, ref: string, filename: string, keep: Keep): Promise<string | null> {
    const bytes = await zip.file(ref)?.async("uint8array");
    if (!bytes?.length) return null;
    const data = Buffer.from(bytes);
    const type = pptxMediaType(ref);
    if (!type) return this.keepPicture(data, filename, keep);
    return data.length > DECK_FILE_LIMITS[type.kind] ? null : keep(data, type.mimeType, ref.split("/").pop()!, null, null, type.kind);
  }

  /** A PowerPoint's picture as the deck's: as it is when screens show it as such, else drawn as a PNG (Windows' old drawings, WMF and EMF, among them); null when it can't be read. */
  private async keepPicture(data: Buffer, filename: string, keep: Keep): Promise<string | null> {
    if (data.length > DECK_FILE_LIMITS.picture) return null;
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

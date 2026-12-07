import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";
import { DECK_DEFAULT_SIZE, DECK_LIMITS, newDeckSlide, readDeckDocument, type DeckImporting, type DeckSlide } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { UnrecoverableError, type Job } from "bullmq";
import { DECKS_QUEUE, JOB_WORKER_OPTIONS } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { DECK_PDF_PAGES } from "./deck-files.js";
import { saveDeckDocument, type DeckImportJob } from "./deck-history.js";
import { renderPdfPages } from "./render-pdf.js";

/**
 * A PDF made into slides (Oneverse Slides, issue #646): each page drawn as
 * a picture, kept as the deck's file, and a slide showing it whole with the
 * words it holds - added at the end of the deck in one save. An empty deck
 * takes the pages' shape. Signs nothing: the Worker runs without
 * BETTER_AUTH_SECRET.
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

  async process(job: Job<DeckImportJob>): Promise<{ slides: number }> {
    const { deckId, fileId, userId, name } = job.data;
    const source = await this.prisma.client.deckFile.findFirst({ where: { id: fileId, deckId }, select: { storageKey: true } });
    if (!source) return { slides: 0 };
    const state = (patch: Partial<DeckImporting>) => this.setImporting(deckId, { fileId, name, state: "working", done: 0, pages: 0, ...patch });
    const made: { file: string; storageKey: string; slide: DeckSlide; width: number; height: number }[] = [];
    try {
      const deck = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true } });
      const room = DECK_LIMITS.slides - readDeckDocument(deck.document).slides.length;
      if (room <= 0) throw new UnrecoverableError(`A deck holds ${DECK_LIMITS.slides} slides at most`);
      await state({});
      const bytes = new Uint8Array(await this.storage.get(source.storageKey));
      await renderPdfPages(bytes, Math.min(room, DECK_PDF_PAGES), async (page) => {
        const stored = await this.storage.put(page.jpeg, "image/jpeg");
        const file = await this.prisma.client.deckFile.create({
          data: { deckId, kind: "picture", storageKey: stored.hash, mimeType: "image/jpeg", filename: `${name.replace(/\.pdf$/i, "")} ${page.page}.jpg`.slice(0, 200), sizeBytes: stored.sizeBytes, width: page.width, height: page.height, uploadedByUserId: userId },
          select: { id: true },
        });
        const slide = newDeckSlide({ background: { color: "#000000", file: file.id, kind: "picture", fit: "contain" }, words: page.words, source: { kind: "pdf", name, page: page.page } });
        made.push({ file: file.id, storageKey: stored.hash, slide, width: page.width, height: page.height });
        await state({ done: page.page, pages: page.pages });
        await job.updateProgress({ page: page.page, pages: page.pages });
      });
      await this.prisma.client.$transaction(async (tx) => {
        // Someone may have saved meanwhile: the slides go at the end of what's saved now.
        const row = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true } });
        const current = readDeckDocument(row.document);
        const first = made[0];
        const size = current.slides.length === 0 && first ? { width: DECK_DEFAULT_SIZE.width, height: Math.round((DECK_DEFAULT_SIZE.width * first.height) / first.width) } : current.size;
        const slides = [...current.slides, ...made.map((one) => one.slide)].slice(0, DECK_LIMITS.slides);
        await saveDeckDocument(tx, deckId, { ...current, size, slides }, userId);
        await tx.deck.update({ where: { id: deckId }, data: { importing: null as unknown as Prisma.InputJsonValue } });
      });
      return { slides: made.length };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Couldn't make slides from ${name}: ${message}`);
      // The pages drawn so far aren't kept: the deck is as it was.
      if (made.length > 0) {
        await this.prisma.client.deckFile.deleteMany({ where: { id: { in: made.map((one) => one.file) } } });
        await this.storage.deleteUnreferenced(made.map((one) => one.storageKey));
      }
      await this.setImporting(deckId, { fileId, name, state: "failed", done: 0, pages: 0, error: error instanceof UnrecoverableError ? message : "This PDF couldn't be read" }).catch(() => undefined);
      // Read once: the same file won't read better a second time.
      throw new UnrecoverableError(message);
    }
  }

  private async setImporting(deckId: string, importing: DeckImporting) {
    await this.prisma.client.deck.update({ where: { id: deckId }, data: { importing: importing as unknown as Prisma.InputJsonValue } });
  }
}

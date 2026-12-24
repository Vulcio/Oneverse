import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { deckFileIds, deckQuizIds, publicDeckDocument, readDeckDocument, type DeckLink, type DeckLinkRequest, type PublicDeck } from "@oneverse/core";
import type { Request, Response } from "express";
import { randomBytes } from "node:crypto";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { sendFile } from "../files/send-file.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { QuizzesService } from "../quizzes/quizzes.service.js";
import { BiblesService } from "../scriptures/bibles.service.js";
import { StorageService } from "../storage/storage.service.js";
import { DECK_BRAND_SELECT, presentDeckBrand } from "./deck-brand.js";
import { DECK_FILE_SELECT, DECK_SHOWN_KINDS, linkWorks, presentDeckFiles, publicDeckFileUrl } from "./deck-files.js";
import { DeckCalendarsService } from "./deck-calendars.service.js";
import { DecksService } from "./decks.service.js";

const LINK_SELECT = { token: true, expiresAt: true, createdAt: true } as const;

const present = (link: { token: string; expiresAt: Date | null; createdAt: Date }): DeckLink => ({ token: link.token, expiresAt: link.expiresAt?.toISOString() ?? null, createdAt: link.createdAt.toISOString() });

/**
 * A deck's public link (issue #905): anyone who has it views the slides
 * without an account, as they are now. Made and turned off by who manages the
 * deck; checked again at every request, its files' too, so it stops at once.
 */
@Injectable()
export class DeckLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly decks: DecksService,
    private readonly bibles: BiblesService,
    private readonly quizzes: QuizzesService,
    private readonly storage: StorageService,
    private readonly calendars: DeckCalendarsService,
  ) {}

  async get(user: AuthenticatedUser, deckId: string): Promise<{ link: DeckLink | null }> {
    await this.decks.owned(user, deckId);
    const link = await this.prisma.client.deckLink.findUnique({ where: { deckId }, select: LINK_SELECT });
    return { link: link && present(link) };
  }

  /** Turned on, with a new address; or, already on, the same address with another last day. */
  async save(user: AuthenticatedUser, deckId: string, data: DeckLinkRequest): Promise<{ link: DeckLink }> {
    await this.decks.owned(user, deckId);
    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    if (!linkWorks({ expiresAt })) throw new BadRequestException(["expiresAt must be in the future"]);
    return { link: present(await this.prisma.client.deckLink.upsert({ where: { deckId }, create: { deckId, token: randomBytes(24).toString("base64url"), expiresAt }, update: { expiresAt }, select: LINK_SELECT })) };
  }

  /** Turned off for good: its address never opens the deck again. */
  async remove(user: AuthenticatedUser, deckId: string): Promise<void> {
    await this.decks.owned(user, deckId);
    await this.prisma.client.deckLink.deleteMany({ where: { deckId } });
  }

  /** What anyone with the link sees. A passage only where its Bible may be shown on screens. */
  async open(token: string): Promise<PublicDeck> {
    const deckId = await this.deckOf(token);
    const deck = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { name: true, document: true, brand: DECK_BRAND_SELECT, files: { where: { kind: { in: DECK_SHOWN_KINDS } }, select: DECK_FILE_SELECT } } });
    const document = publicDeckDocument(readDeckDocument(deck.document));
    const shown = new Set(deckFileIds(document));
    const files = presentDeckFiles(deck.files.filter((file) => shown.has(file.id))).map((file) => ({ ...file, filename: "", url: publicDeckFileUrl(token, file.id) }));
    return { name: deck.name, document, files, brand: presentDeckBrand(deck.brand), passages: await this.bibles.deckPassages(document, "screen"), calendars: await this.calendars.read(document), quizzes: await this.quizzes.inSet(deckQuizIds(document)) };
  }

  async sendFile(token: string, fileId: string, req: Request, res: Response): Promise<void> {
    const deckId = await this.deckOf(token);
    const file = await this.prisma.client.deckFile.findFirst({ where: { id: fileId, deckId, kind: { in: DECK_SHOWN_KINDS } }, select: { storageKey: true, mimeType: true, sizeBytes: true } });
    if (!file) throw new NotFoundException("File not found");
    await sendFile(this.storage, { ...file, filename: "file" }, req, res, "inline", { cleanSvg: file.mimeType === "image/svg+xml" });
  }

  private async deckOf(token: string): Promise<string> {
    const link = await this.prisma.client.deckLink.findUnique({ where: { token }, select: { deckId: true, expiresAt: true } });
    if (!link || !linkWorks(link)) throw new NotFoundException("This link no longer works");
    return link.deckId;
  }
}

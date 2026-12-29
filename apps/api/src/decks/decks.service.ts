import { InjectQueue } from "@nestjs/bullmq";
import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { deckCalendarRefs, deckCaptionFileIds, deckChanges, type DeckBrandView, BRAND_LOGO_KINDS, DECK_LIMITS, generateId, ID_PREFIXES, newDeckSlide, DeckSlideSchema, type DeckSlide, deckDocumentProblem, deckFileIds, deckFilterFileIds, deckQuizIds, emptyDeckDocument, readDeckDocument, readPictureFilter, renameDeckFiles, type CreateDeckRequest, type DeckDetail, type DeckSave, type DeckSaveDetail, type DeckDocument, type SetItemPassage, type SetlistItemPassageRef, type DeckFreePictureAdded, type FreePictureProvider, type DeckImporting, type DecksQuery, type DuplicateDeckRequest, type MoveDeckRequest, type UpdateDeckRequest } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import type { Queue } from "bullmq";
import type { Request, Response } from "express";
import { PassThrough } from "node:stream";
import { buffer } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { BrandsService } from "../brands/brands.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { sendFile } from "../files/send-file.js";
import { fetchProviderImage, ProviderImageError } from "../images/provider-image.js";
import { isJobGoing } from "../jobs/job-going.js";
import { DECKS_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { MediaLimitsService } from "../storage/media-limits.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { readUpload, type UploadedDiskFile, uploadHead } from "../common/uploads.js";
import { StorageService } from "../storage/storage.service.js";
import { DECK_FILE_LIMITS, DECK_FILE_SELECT, DECK_SHOWN_KINDS, deckDownloadUrl, deckFileType, IMPORT_TYPES, importKind, isValidDeckFileSignature, linkWorks, pictureSize, presentDeckFiles } from "./deck-files.js";
import { deckPackageName, writeDeckPackage } from "./deck-package.js";
import { isValidAddress } from "../common/utils/signed-address.js";
import { DeckCalendarsService } from "./deck-calendars.service.js";
import { DECK_BRAND_SELECT, presentDeckBrand } from "./deck-brand.js";
import { announceSetChanged } from "../setlists/set-announce.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { importingWhere, isImporting, lockDeck, isUntouched, recordSlidesMade, savedBy, saveDeckDocument, takeItsPlace, type SlidesMade, type DeckImportJob } from "./deck-history.js";
import { fontFileType } from "./font-file.js";
import { FreePicturesService } from "./free-pictures.service.js";
import { readHtmlDeck } from "./read-html.js";
import { BiblesService } from "../scriptures/bibles.service.js";
import { MediaService } from "../media/media.service.js";
import { QuizzesService } from "../quizzes/quizzes.service.js";

/** A file in storage a deck's slides are made from. */
type StoredSource = { storageKey: string; mimeType: string; filename: string; sizeBytes: number };

const DECK_SELECT = {
  id: true,
  name: true,
  document: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  importing: true,
  brandId: true,
  brand: DECK_BRAND_SELECT,
  archivedAt: true,
  setMedia: true,
  createdAt: true,
  updatedAt: true,
  ownerUser: { select: { displayName: true } },
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
  _count: { select: { shares: true } },
  files: { select: DECK_FILE_SELECT, orderBy: { createdAt: "asc" } },
} as const satisfies Prisma.DeckSelect;
/** The deck as it is now, among its saves. */
const NOW = "now";
/** An import's job, named after the file it reads. */
const importJobId = (fileId: string) => `import-${fileId}`;
type DeckRow = Prisma.DeckGetPayload<{ select: typeof DECK_SELECT }>;

/** How a deck reaches someone it isn't otherwise theirs to see, by name (issue #921): `own` when it's with them, rather than a team or an organisation of theirs. */
type DeckShared = { canEdit: boolean; own: boolean };
const SHARE_SELECT = { deckId: true, canEdit: true, userId: true } as const;

/** A deck in a list: everything but its document, of which only deckCards() is read. */
const SUMMARY_SELECT = {
  id: true,
  name: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  importing: true,
  brand: DECK_BRAND_SELECT,
  archivedAt: true,
  updatedAt: true,
  link: { select: { expiresAt: true } },
  ownerUser: { select: { displayName: true } },
  _count: { select: { shares: true } },
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
} as const satisfies Prisma.DeckSelect;
type DeckSummaryRow = Prisma.DeckGetPayload<{ select: typeof SUMMARY_SELECT }>;
type DeckCard = { size: DeckDocument["size"]; slides: number; first: DeckSlide | null; files: Parameters<typeof presentDeckFiles>[0] };


/**
 * Decks of slides (Oneverse Slides, issue #646): made, changed and kept in
 * their history here, their pictures and videos stored with them, and a PDF
 * made into slides by the Worker (DecksProcessor). Who sees and changes one
 * is AccessPolicyService's (decksVisibleTo, canSeeDeck, canEdit), and one's
 * own shared in a team's set (issue #898) is changed by who changes the set.
 * One shared by name (issue #921) is seen, and changed when it's to edit, by
 * who it's shared with - here alone: not in a set, in Media or among quizzes.
 */
@Injectable()
export class DecksService {
  private readonly logger = new Logger(DecksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly limits: MediaLimitsService,
    private readonly brands: BrandsService,
    private readonly freePictures: FreePicturesService,
    private readonly bibles: BiblesService,
    private readonly quizzes: QuizzesService,
    private readonly sets: SetlistAccessService,
    private readonly calendars: DeckCalendarsService,
    private readonly media: MediaService,
    @InjectQueue(DECKS_QUEUE) private readonly queue: Queue<DeckImportJob>,
  ) {}

  /** The decks they see, newest change first: their own, their teams', their organisations' and those shared with them by name (or only one owner's); the archived ones only when asked for, on their own. */
  async list(user: AuthenticatedUser, query: DecksQuery) {
    const [visible, sharesTo] = await Promise.all([this.access.decksVisibleTo(user), this.access.deckSharesTo(user)]);
    // Put away is its owner's doing: one shared with them just isn't there meanwhile.
    const open: Prisma.DeckWhereInput = query.archived ? visible : { OR: [visible, { shares: { some: sharesTo } }] };
    const only: Prisma.DeckWhereInput = query.mine ? { ownerScope: "USER", ownerUserId: user.id } : query.teamId ? { ownerTeamId: query.teamId } : query.organizationId ? { ownerOrganizationId: query.organizationId } : {};
    const decks = await this.prisma.client.deck.findMany({ where: { AND: [open, only, { setMedia: { equals: Prisma.DbNull } }, { archivedAt: query.archived ? { not: null } : null }] }, select: SUMMARY_SELECT, orderBy: { updatedAt: "desc" }, take: 500 });
    const ids = decks.map((deck) => deck.id);
    const [canManage, cards, shares, seen] = await Promise.all([
      this.access.editChecker(user),
      this.cards(ids),
      this.prisma.client.deckShare.findMany({ where: { deckId: { in: ids }, ...sharesTo }, select: SHARE_SELECT }),
      this.prisma.client.deck.findMany({ where: { AND: [visible, { id: { in: ids } }] }, select: { id: true } }),
    ]);
    const theirs = new Set(seen.map((deck) => deck.id));
    return decks.map((deck) => {
      const shared = asShared(shares.filter((share) => share.deckId === deck.id));
      return summary(deck, cards.get(deck.id)!, { viewerId: user.id, canEdit: canManage(deck) || !!shared?.canEdit, canManage: canManage(deck), shared: theirs.has(deck.id) ? null : shared });
    });
  }

  /**
   * What each deck's card shows of its document: its size, how many slides
   * and the first one shown, with the files on it. Taken out by the database,
   * so a list of long decks doesn't read every slide of each. An overview
   * needs the others to be drawn (issue #858), so the slide after it is taken.
   */
  private async cards(deckIds: string[]): Promise<Map<string, DeckCard>> {
    const rows = await this.prisma.client.$queryRaw<{ id: string; size: DeckDocument["size"]; slides: number; first: unknown }[]>`
      SELECT id, document->'size' AS size, jsonb_array_length(document->'slides') AS slides,
        (SELECT slide FROM jsonb_array_elements(document->'slides') WITH ORDINALITY AS s(slide, n) WHERE slide->'hidden' IS DISTINCT FROM 'true'::jsonb ORDER BY slide->'overview' IS NOT DISTINCT FROM 'true'::jsonb, n LIMIT 1) AS first
      FROM "Deck" WHERE id = ANY(${deckIds})`;
    const cards = rows.map((row) => ({ ...row, first: row.first ? DeckSlideSchema.parse(row.first) : null }));
    const shown = new Map(cards.map((card) => [card.id, card.first ? deckFileIds({ slides: [card.first] }) : []]));
    const files = await this.prisma.client.deckFile.findMany({ where: { id: { in: [...shown.values()].flat() }, kind: { in: DECK_SHOWN_KINDS } }, select: { ...DECK_FILE_SELECT, deckId: true } });
    return new Map(cards.map(({ id, size, slides, first }) => [id, { size, slides, first, files: files.filter((file) => file.deckId === id && shown.get(id)!.includes(file.id)) }]));
  }

  /** A deck as it's opened, with its Bible passages' verses (issue #648) and its Quiz slides' quizzes (issue #649) as its reader may see them. */
  async get(user: AuthenticatedUser, deckId: string): Promise<DeckDetail> {
    const detail = await this.saved(user, deckId);
    return { ...detail, ...(await this.shownWith(user, detail.document, detail.sharedWithYou)) };
  }

  /** What its slides show from elsewhere: its passages' verses, its calendars' events, its quizzes. */
  private async shownWith(user: AuthenticatedUser, document: DeckDocument, shared: boolean | undefined) {
    const quizIds = deckQuizIds(document);
    // Shared with them by name (issue #921), its quizzes are too, as a set shows them: whoever put one there could see it.
    const quizzes = () => (shared ? this.quizzes.inSet(quizIds) : this.quizzes.forDeck(user, quizIds));
    return { passages: await this.bibles.deckPassages(document, "read"), calendars: await this.calendars.read(document), ...(quizIds.length > 0 && { quizzes: await quizzes() }) };
  }

  /** A deck as a save answers it: without its passages' verses, which the editor has already. */
  private async saved(user: AuthenticatedUser, deckId: string): Promise<DeckDetail> {
    let deck = await this.visible(user, deckId);
    // Its import ended since: read again, with the slides it brought in.
    if (isImporting(deck.importing) && !isImporting(await this.importingNow(deckId, deck.importing))) deck = await this.visible(user, deckId);
    const [canManage, theirs, shared] = await Promise.all([this.access.canEdit(user, deck), this.access.canSeeDeck(user, deck), this.sharedWith(user, deckId)]);
    return present(deck, { viewerId: user.id, canEdit: canManage || (await this.changes(user, deck, shared)), canManage, shared: theirs ? null : shared });
  }

  /**
   * A passage to put in the deck (issue #648): its reference as its Bible
   * names it, and its verses for the editor to cut into slides - read, never
   * kept.
   */
  async passage(user: AuthenticatedUser, deckId: string, ref: SetlistItemPassageRef): Promise<SetItemPassage> {
    await this.changeable(user, deckId);
    const kept = await this.bibles.keptReference(ref);
    const passage = await this.bibles.itemPassage(kept, "read");
    if (!passage) throw new NotFoundException("This passage can't be read");
    return passage;
  }

  async create(user: AuthenticatedUser, data: CreateDeckRequest) {
    const owner = await this.ownerFor(user, data);
    const document = data.document ? checked({ ...(data.document as DeckDocument), revision: 0 }) : emptyDeckDocument();
    if (data.document && deckFileIds(document).length > 0) throw new BadRequestException(["document refers to files: add them to the deck once it's made"]);
    if (data.document) {
      await this.assertSeenQuizzes(user, null, document);
      await this.assertSeenCalendars(user, null, document);
    }
    const brandId = data.brandId ? await this.usableBrand(user, data.brandId) : await this.defaultBrand(owner);
    const deck = await this.prisma.client.deck.create({ data: { name: data.name, document: document as unknown as Prisma.InputJsonValue, ...owner, brandId, ...savedBy(user.id) }, select: DECK_SELECT });
    return present(deck, { viewerId: user.id, canEdit: true, canManage: true, shared: null });
  }

  /**
   * Its name, or its slides: a document edited from an older revision than
   * the one saved is refused (DECK_CHANGED), so two people editing at once
   * don't undo each other's work; the one saved before is kept in its history.
   */
  async update(user: AuthenticatedUser, deckId: string, data: UpdateDeckRequest) {
    if (data.archived === undefined) await this.changeable(user, deckId);
    else await this.owned(user, deckId);
    if (data.document) {
      // Parsed by the request's schema already: only what it can't say is checked here.
      const document = checked(data.document as DeckDocument);
      await this.assertOwnFiles(deckId, document);
      await this.assertSeenQuizzes(user, deckId, document);
      await this.assertSeenCalendars(user, deckId, document);
      await this.prisma.client.$transaction(async (tx) => {
        const saved = await saveDeckDocument(tx, deckId, document, user.id, { name: data.name ?? undefined });
        if (!saved) throw new ConflictException({ code: "DECK_CHANGED", message: "Someone saved this presentation since you opened it: open it again to see their changes" });
      });
    } else if (data.name) {
      await this.prisma.client.deck.update({ where: { id: deckId }, data: { name: data.name } });
    }
    if (data.archived !== undefined) {
      // Not a change of what's in it: when it was last changed stays.
      const { updatedAt, archivedAt } = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { updatedAt: true, archivedAt: true } });
      if (data.archived !== !!archivedAt) await this.prisma.client.deck.update({ where: { id: deckId }, data: { archivedAt: data.archived ? new Date() : null, updatedAt } });
    }
    if (data.brandId !== undefined) {
      const brandId = data.brandId === null ? null : await this.usableBrand(user, data.brandId);
      await this.prisma.client.deck.update({ where: { id: deckId }, data: { brandId } });
    }
    return this.saved(user, deckId);
  }

  /**
   * A Quiz slide shows only a quiz its saver can see (issue #709): a set shows
   * its deck's quizzes to everyone it's shown to, as it does its slides, so a
   * quiz can't be put there by someone who couldn't open it. The ones it
   * already showed stay, whoever saves.
   */
  private async assertSeenQuizzes(user: AuthenticatedUser, deckId: string | null, document: DeckDocument): Promise<void> {
    const stored = deckId ? await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { document: true } }) : null;
    const before = new Set(stored ? deckQuizIds(readDeckDocument(stored.document)) : []);
    const added = deckQuizIds(document).filter((id) => !before.has(id));
    if (added.length === 0) return;
    // One that doesn't exist shows nothing (its slide says so); one that does must be the saver's to open.
    const existing = await this.prisma.client.quiz.findMany({ where: { id: { in: added } }, select: { id: true } });
    if (existing.length === 0) return;
    const seen = await this.quizzes.forDeck(user, existing.map((quiz) => quiz.id));
    if (existing.some((quiz) => !seen[quiz.id])) throw new NotFoundException("Quiz not found");
  }

  /** A calendar (issue #650) is put on a slide by someone who sees whose it is; the ones there stay, whoever saves. */
  private async assertSeenCalendars(user: AuthenticatedUser, deckId: string | null, document: DeckDocument): Promise<void> {
    const wanted = deckCalendarRefs(document);
    if (wanted.length === 0) return;
    const stored = deckId ? await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { document: true } }) : null;
    const before = new Set(stored ? deckCalendarRefs(readDeckDocument(stored.document)).map((ref) => ref.key) : []);
    const added = wanted.filter((ref) => !before.has(ref.key));
    if (added.length === 0) return;
    const seen = await this.calendars.seen(user);
    if (added.some((ref) => !seen(ref.calendar))) throw new NotFoundException("Calendar not found");
  }

  /**
   * A copy (issue #867), with its files (stored once: the same bytes) but not
   * its history: its owner's when they may change it, else their own. Its
   * brand stays, and its Quiz slides show the same quizzes.
   */
  async duplicate(user: AuthenticatedUser, deckId: string, { name }: DuplicateDeckRequest) {
    const deck = await this.visible(user, deckId);
    const mine = await this.access.canEdit(user, deck);
    const owner = mine ? { ownerScope: deck.ownerScope, ownerUserId: deck.ownerUserId, ownerTeamId: deck.ownerTeamId, ownerOrganizationId: deck.ownerOrganizationId } : await this.ownerFor(user, {});
    const document = readDeckDocument(deck.document);
    const files = await this.prisma.client.deckFile.findMany({ where: { deckId, id: { in: deckFileIds(document) } }, select: { id: true, kind: true, storageKey: true, mimeType: true, filename: true, sizeBytes: true, width: true, height: true } });
    await this.assertCanStore(user, { ownerTeamId: owner.ownerTeamId ?? null }, files.reduce((sum, file) => sum + file.sizeBytes, 0));
    const made = await this.prisma.client.$transaction(async (tx) => {
      const { id } = await tx.deck.create({ data: { name, document: {}, ...owner, brandId: deck.brandId, ...savedBy(user.id) }, select: { id: true } });
      const ids = new Map<string, string>();
      for (const { id: fileId, ...file } of files) ids.set(fileId, (await tx.deckFile.create({ data: { ...file, deckId: id, uploadedByUserId: user.id }, select: { id: true } })).id);
      return tx.deck.update({ where: { id }, data: { document: { ...renameDeckFiles(document, (one) => ids.get(one)), revision: 0 } as unknown as Prisma.InputJsonValue }, select: DECK_SELECT });
    });
    return present(made, { viewerId: user.id, canEdit: true, canManage: true, shared: null });
  }

  /** Another owner (issue #867): a team or an organisation they run, or themselves. Its files count there from now on. */
  async move(user: AuthenticatedUser, deckId: string, to: MoveDeckRequest) {
    const deck = await this.owned(user, deckId);
    const owner = await this.ownerFor(user, to);
    if (owner.ownerTeamId !== deck.ownerTeamId) await this.assertCanStore(user, { ownerTeamId: owner.ownerTeamId ?? null }, deck.files.reduce((sum, file) => sum + file.sizeBytes, 0));
    // Shared with its new owner: it's theirs now (issue #921).
    const moot = owner.ownerTeamId ? { teamId: owner.ownerTeamId } : owner.ownerOrganizationId ? { organizationId: owner.ownerOrganizationId } : { userId: user.id };
    await this.prisma.client.$transaction([this.prisma.client.deckShare.deleteMany({ where: { deckId, ...moot } }), this.prisma.client.deck.update({ where: { id: deckId }, data: { ...owner, updatedAt: deck.updatedAt } })]);
    return this.saved(user, deckId);
  }

  async remove(user: AuthenticatedUser, deckId: string): Promise<void> {
    await this.owned(user, deckId);
    const files = await this.prisma.client.deckFile.findMany({ where: { deckId }, select: { storageKey: true } });
    // Its history and files cascade, and the sets' items showing it.
    await this.prisma.client.deck.delete({ where: { id: deckId } });
    await this.storage.deleteUnreferenced(files.map((file) => file.storageKey));
  }

  /** Where they download the deck as a file of its own (issue #848), to keep or to open on another server. */
  async downloadLink(user: AuthenticatedUser, deckId: string): Promise<{ url: string }> {
    await this.visible(user, deckId);
    return { url: deckDownloadUrl(deckId, user.id) };
  }

  /** The deck as a file of its own, written to the response as it's made; to whom the address was given, if they still see it. */
  async sendPackage(deckId: string, userId: string | undefined, expires: string | undefined, signature: string | undefined, res: Response): Promise<void> {
    if (!userId || !isValidAddress("deck-download", `${deckId}.${userId}`, expires, signature)) throw new ForbiddenException("This address has expired");
    const viewer = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { id: true, isGlobalAdmin: true } });
    const deck = viewer && (await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: DECK_SELECT }));
    if (!deck || !(await this.sees(viewer, deck))) throw new NotFoundException("Presentation not found");
    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(deckPackageName(deck.name))}`,
      "Cache-Control": "private, no-store",
      // Sent as it's written, from its start: nor is it compressed again (main.ts).
      "Accept-Ranges": "none",
      "X-Content-Type-Options": "nosniff",
    });
    // Given up halfway, or cut short here: pipeline() ends both, so the browser is told it isn't whole.
    const out = new PassThrough();
    const [, written] = await Promise.allSettled([pipeline(out, res), writeDeckPackage({ prisma: this.prisma, storage: this.storage, access: this.access }, deck, presentDeckBrand(deck.brand), viewer, out).catch((error: unknown) => {
      out.destroy(error instanceof Error ? error : new Error(String(error)));
      throw error;
    })]);
    if (written.status === "rejected") this.logger.warn(`Deck ${deckId} wasn't downloaded whole: ${written.reason instanceof Error ? written.reason.message : String(written.reason)}`);
  }

  /** Its saves, newest first, the deck as it is now ahead of them: when, by whom, how many slides (counted by the database: a long deck's saves aren't all read). */
  async history(user: AuthenticatedUser, deckId: string): Promise<DeckSave[]> {
    await this.visible(user, deckId);
    const saves = await this.prisma.client.$queryRaw<(Omit<DeckSave, "savedAt" | "savedBy" | "current"> & { savedAt: Date; userId: string | null; displayName: string | null })[]>`
      SELECT s.id, s.revision, s.name, s.slides, s."savedAt", s."viaApp", s."savedAs", u.id AS "userId", u."displayName" FROM (
        SELECT ${NOW} AS id, (document->>'revision')::int AS revision, name, jsonb_array_length(document->'slides') AS slides, "savedAt", "savedViaApp" AS "viaApp", "savedAs", "savedByUserId" AS "userId" FROM "Deck" WHERE id = ${deckId}
        UNION ALL
        SELECT id, revision, name, jsonb_array_length(document->'slides'), "savedAt", "viaApp", "savedAs", "userId" FROM "DeckRevision" WHERE "deckId" = ${deckId}
      ) s LEFT JOIN "User" u ON u.id = s."userId" ORDER BY s.revision DESC`;
    return saves.map(({ userId, displayName, savedAt, ...save }) => ({ ...save, current: save.id === NOW, savedAt: savedAt.toISOString(), savedBy: userId ? { id: userId, displayName: displayName ?? "" } : null }));
  }

  /** One of them opened: its slides as they were - without the files removed since - and what it changed from the one kept before it. */
  async save(user: AuthenticatedUser, deckId: string, revisionId: string): Promise<DeckSaveDetail> {
    const save = (await this.history(user, deckId)).find((one) => one.id === revisionId);
    if (!save) throw new NotFoundException("This save isn't in the presentation's history");
    const [deck, kept] = await Promise.all([
      this.get(user, deckId),
      this.prisma.client.deckRevision.findMany({ where: { deckId, revision: { lte: save.revision } }, select: { id: true, document: true }, orderBy: { revision: "desc" }, take: 2 }),
    ]);
    const own = save.current ? deck.document : readDeckDocument(kept[0]!.document);
    const before = kept.find((one) => one.id !== revisionId);
    const document = withoutMissingFiles(own, new Set(deck.files.map((file) => file.id)));
    const changes = before ? deckChanges(readDeckDocument(before.document), own) : null;
    return { ...save, document, files: deck.files, brand: deck.brand, changes, ...(await this.shownWith(user, document, deck.sharedWithYou)) };
  }

  /** A save from its history brought back, as a new save (the current one kept in the history too). Files since removed are left out. */
  async restore(user: AuthenticatedUser, deckId: string, revisionId: string) {
    await this.changeable(user, deckId);
    const revision = await this.prisma.client.deckRevision.findFirst({ where: { id: revisionId, deckId }, select: { name: true, document: true } });
    if (!revision) throw new NotFoundException("This save isn't in the presentation's history");
    const files = new Set((await this.prisma.client.deckFile.findMany({ where: { deckId }, select: { id: true } })).map((file) => file.id));
    const old = withoutMissingFiles(readDeckDocument(revision.document), files);
    await this.prisma.client.$transaction(async (tx) => {
      // On top of what's saved now, even a moment ago: that's in the history too.
      await lockDeck(tx, deckId);
      const now = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true } });
      await saveDeckDocument(tx, deckId, { ...old, revision: readDeckDocument(now.document).revision }, user.id, { name: revision.name, as: "restore" });
    });
    return this.get(user, deckId);
  }

  /** Refused when they can't change the deck, or its files have no room for `bytes` more: asked before a file is read. */
  async assertCanAddFile(user: AuthenticatedUser, deckId: string, bytes: number): Promise<void> {
    await this.assertCanStore(user, await this.changeable(user, deckId), bytes);
  }

  /** A picture, a video or a sound for its slides; the document then refers to it by id. Counts against the deck's team's pool, else the uploader's. */
  async addFile(user: AuthenticatedUser, deckId: string, kind: "picture" | "video" | "sound" | "shader" | "font" | "html", file: UploadedDiskFile) {
    const deck = await this.changeable(user, deckId);
    if (kind === "shader") return this.addFilter(user, deck, deckId, file);
    if (kind === "font") return this.addFont(user, deck, deckId, file);
    if (kind === "html") return this.addHtml(user, deck, deckId, file);
    const type = deckFileType(kind, file.mimetype);
    if (!type) throw new BadRequestException(kind === "picture" ? "A picture is a JPEG, PNG, WebP, AVIF or GIF file" : kind === "sound" ? "A sound is an MP3, AAC, WAV, Ogg or FLAC file" : "A video is an MP4 or WebM file");
    if (file.size > type.limit) throw new PayloadTooLargeException(`This file is over ${Math.round(type.limit / 1024 / 1024)} MB`);
    // As its team or organisation keeps them (issue #910).
    const { file: kept, width, height } = await this.limits.fit(deck, kind, file);
    await this.assertCanStore(user, deck, kept.size);
    const stored = await this.storage.putUpload(kept, type.mimeType);
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind, storageKey: stored.hash, mimeType: type.mimeType, filename: file.originalname.slice(0, 200), sizeBytes: stored.sizeBytes, width, height, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return presentDeckFiles([created])[0]!;
  }

  /** A font its text is drawn with (issue #882: an HTML presentation's own), if its maker lets it be. */
  private async addFont(user: AuthenticatedUser, deck: Pick<DeckRow, "ownerTeamId">, deckId: string, file: UploadedDiskFile) {
    if (file.size > DECK_FILE_LIMITS.font) throw new PayloadTooLargeException(`A font is up to ${DECK_FILE_LIMITS.font / 1024 / 1024} MB`);
    const mimeType = fontFileType(await readUpload(file));
    if (mimeType === "restricted") throw new BadRequestException("This font's maker doesn't allow it to be kept in a presentation");
    if (mimeType === "unreadable") throw new BadRequestException("A font is a TrueType, OpenType, WOFF or WOFF2 file");
    await this.assertCanStore(user, deck, file.size);
    const stored = await this.storage.putUpload(file, mimeType);
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "font", storageKey: stored.hash, mimeType, filename: file.originalname.slice(0, 200), sizeBytes: stored.sizeBytes, width: null, height: null, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return presentDeckFiles([created])[0]!;
  }

  /** An HTML piece for a box on one of its slides (issue #832), kept as it is: it only ever runs walled off. */
  private async addHtml(user: AuthenticatedUser, deck: Pick<DeckRow, "ownerTeamId">, deckId: string, file: UploadedDiskFile) {
    if (importKind(await uploadHead(file, 4096), file.originalname) !== "html") throw new BadRequestException("An HTML piece is an .html file");
    if (file.size > DECK_FILE_LIMITS.html) throw new PayloadTooLargeException(`This file is over ${DECK_FILE_LIMITS.html / 1024 / 1024} MB`);
    await this.assertCanStore(user, deck, file.size);
    const stored = await this.storage.putUpload(file, "text/html");
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "html", storageKey: stored.hash, mimeType: "text/html", filename: file.originalname.slice(0, 200), sizeBytes: stored.sizeBytes, width: null, height: null, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return presentDeckFiles([created])[0]!;
  }

  /** A filter for its pictures and videos (issue #327): an ISF shader with a picture to change, kept as plain text. */
  private async addFilter(user: AuthenticatedUser, deck: Pick<DeckRow, "ownerTeamId">, deckId: string, file: UploadedDiskFile) {
    if (file.size > DECK_FILE_LIMITS.shader) throw new PayloadTooLargeException(`A filter is up to ${DECK_FILE_LIMITS.shader / 1024} KB`);
    const shader = readPictureFilter((await readUpload(file)).toString("utf8"));
    if ("error" in shader) throw new BadRequestException(shader.error);
    await this.assertCanStore(user, deck, file.size);
    const stored = await this.storage.putUpload(file, "text/plain");
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "shader", storageKey: stored.hash, mimeType: "text/plain", filename: file.originalname.slice(0, 200), sizeBytes: stored.sizeBytes, width: null, height: null, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return presentDeckFiles([created])[0]!;
  }

  /**
   * One of its brand's logos as one of its pictures (issue #648): the same
   * stored file (content-addressed), counted like an upload. A logo that's a
   * video or an animation isn't a picture, and is refused.
   */
  async addBrandLogo(user: AuthenticatedUser, deckId: string, assetId: string) {
    const deck = await this.changeable(user, deckId);
    const asset = deck.brandId ? await this.prisma.client.brandAsset.findFirst({ where: { id: assetId, brandId: deck.brandId, kind: { in: [...BRAND_LOGO_KINDS] } }, select: { storageKey: true, mimeType: true, filename: true, sizeBytes: true } }) : null;
    if (!asset) throw new NotFoundException("This isn't one of the presentation's brand's logos");
    // An SVG logo was cleaned when it was added to the brand, and is sent as a picture the same way.
    const svg = asset.mimeType === "image/svg+xml";
    const type = svg ? { mimeType: asset.mimeType } : deckFileType("picture", asset.mimeType);
    if (!type) throw new BadRequestException("Only a logo that's a picture can go on a slide");
    await this.assertCanStore(user, deck, asset.sizeBytes);
    const size = await pictureSize(await this.storage.get(asset.storageKey)).catch(() => null);
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "picture", storageKey: asset.storageKey, mimeType: type.mimeType, filename: asset.filename, sizeBytes: asset.sizeBytes, width: size?.width ?? null, height: size?.height ?? null, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return presentDeckFiles([created])[0]!;
  }

  /**
   * A free picture a search found (issue #648), downloaded by the server
   * (asked of the provider again by its number, never from an address a
   * client sent) and kept with the deck, with the credit to show with it.
   */
  async addFreePicture(user: AuthenticatedUser, deckId: string, provider: FreePictureProvider, id: string): Promise<DeckFreePictureAdded> {
    const deck = await this.changeable(user, deckId);
    const picture = await this.freePictures.find(provider, id);
    let bytes: Buffer;
    try {
      bytes = await fetchProviderImage(picture.imageUrl);
    } catch (err) {
      throw new BadGatewayException(err instanceof ProviderImageError ? err.message : "The picture couldn't be downloaded");
    }
    const { default: sharp } = await import("sharp");
    const format = await sharp(bytes)
      .metadata()
      .then((meta) => meta.format)
      .catch(() => undefined);
    const type = format ? deckFileType("picture", `image/${format === "heif" ? "avif" : format}`) : null;
    if (!type) throw new BadGatewayException("The provider sent something that isn't a picture");
    await this.assertCanStore(user, deck, bytes.length);
    const size = await pictureSize(bytes);
    const stored = await this.storage.put(bytes, type.mimeType);
    const extension = type.mimeType.split("/")[1];
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "picture", storageKey: stored.hash, mimeType: type.mimeType, filename: `${provider}-${id}.${extension}`, sizeBytes: stored.sizeBytes, width: size?.width ?? null, height: size?.height ?? null, uploadedByUserId: user.id },
      select: DECK_FILE_SELECT,
    });
    return { file: presentDeckFiles([created])[0]!, credit: this.freePictures.credit(picture) };
  }

  /** Something of Media (issue #910) to show on its slides: a file of its own on the same stored object, so what's done in Media afterwards doesn't change it. */
  async addFromMedia(user: AuthenticatedUser, deckId: string, mediaId: string) {
    const deck = await this.changeable(user, deckId);
    const file = await this.media.asFile(user, deck, mediaId);
    // Picked again: the one it has.
    const there = await this.prisma.client.deckFile.findFirst({ where: { deckId, kind: file.kind, storageKey: file.storageKey }, select: DECK_FILE_SELECT });
    return presentDeckFiles([there ?? (await this.prisma.client.deckFile.create({ data: { deckId, ...file }, select: DECK_FILE_SELECT }))])[0]!;
  }

  /** Refused while a slide shows it: take it off the slides first. */
  async removeFile(user: AuthenticatedUser, deckId: string, fileId: string): Promise<void> {
    const deck = await this.changeable(user, deckId);
    const file = await this.prisma.client.deckFile.findFirst({ where: { id: fileId, deckId }, select: { storageKey: true } });
    if (!file) throw new NotFoundException("File not found");
    if (deckFileIds(readDeckDocument(deck.document)).includes(fileId)) throw new ConflictException("A slide still shows this file: take it off the slide first");
    await this.prisma.client.deckFile.delete({ where: { id: fileId } });
    await this.storage.deleteUnreferenced([file.storageKey]);
  }

  async sendFile(fileId: string, expires: string | undefined, signature: string | undefined, req: Request, res: Response): Promise<void> {
    const file = await this.prisma.client.deckFile.findUnique({ where: { id: fileId }, select: { storageKey: true, mimeType: true, filename: true, sizeBytes: true } });
    if (!file || !isValidDeckFileSignature(fileId, file.storageKey, expires, signature)) throw new ForbiddenException("This address has expired");
    // Only a brand's logo can be an SVG here, cleaned when the brand took it (issue #648).
    await sendFile(this.storage, file, req, res, "inline", { cleanSvg: file.mimeType === "image/svg+xml" });
  }

  /** An import's summary (or failure) closed; one still being made goes on. */
  async closeImport(user: AuthenticatedUser, deckId: string): Promise<void> {
    const deck = await this.changeable(user, deckId);
    const importing = await this.importingNow(deckId, deck.importing);
    if (!importing || isImporting(importing)) return;
    await this.prisma.client.deck.update({ where: { id: deckId }, data: { importing: Prisma.DbNull } });
  }

  /**
   * A file made into slides (issue #646) at the end of the deck, by the
   * Worker: a PDF's pages as pictures, a PowerPoint's slides (issue #647) and
   * a deck's own file (issue #848) as they are. One at a time per deck; the
   * deck says how far it got (`importing`).
   */
  async importFile(user: AuthenticatedUser, deckId: string, file: UploadedDiskFile) {
    const deck = await this.changeable(user, deckId);
    // Another presentation is saved as one of them first.
    const kind = importKind(await uploadHead(file, 4096), file.originalname);
    if (!kind) throw new BadRequestException("Slides are made from a Oneverse presentation (.oneverse), a PDF, a PowerPoint (.pptx, .ppt), an OpenDocument presentation (.odp) or an HTML presentation (.html): save the presentation as one first");
    if (file.size > DECK_FILE_LIMITS[kind]) throw new PayloadTooLargeException(`This file is over ${DECK_FILE_LIMITS[kind] / 1024 / 1024} MB`);
    if (isImporting(await this.importingNow(deckId, deck.importing))) throw new ConflictException("This presentation is already making slides from a file: wait for it to finish");
    await this.assertCanStore(user, deck, file.size);
    if (kind === "html") {
      const html = (await readUpload(file)).toString("utf8");
      const stored = await this.storage.putUpload(file, "text/html");
      await this.importHtml(user, deckId, { storageKey: stored.hash, mimeType: "text/html", filename: file.originalname, sizeBytes: stored.sizeBytes }, html);
      return this.get(user, deckId);
    }
    const mimeType = IMPORT_TYPES[kind];
    const stored = await this.storage.putUpload(file, mimeType);
    await this.startImport(user, deckId, { storageKey: stored.hash, mimeType, filename: file.originalname, sizeBytes: stored.sizeBytes });
    return this.get(user, deckId);
  }

  /**
   * A new deck of the team's from a PDF, a PowerPoint or an HTML
   * presentation stored already (issue #829: a speaker's), its slides made as an import's. `claim` is told
   * the deck before they are: false when another was made meanwhile, and this
   * one goes.
   */
  async createFromStored(user: AuthenticatedUser, teamId: string, file: StoredSource, claim: (deckId: string) => Promise<boolean>): Promise<string | null> {
    const kind = file.sizeBytes > 0 && importKind(await buffer(await this.storage.stream(file.storageKey, { start: 0, end: Math.min(file.sizeBytes, 4096) - 1 })), file.filename);
    if (!kind) throw new BadRequestException("This file isn't a PDF, a PowerPoint or an HTML presentation that opens");
    if (file.sizeBytes > DECK_FILE_LIMITS[kind]) throw new PayloadTooLargeException(`This file is over ${DECK_FILE_LIMITS[kind] / 1024 / 1024} MB`);
    await this.assertCanStore(user, { ownerTeamId: teamId }, file.sizeBytes);
    const deck = await this.create(user, { name: file.filename.replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 200) || file.filename.slice(0, 200), teamId });
    try {
      if (await claim(deck.id)) {
        if (kind === "html") await this.importHtml(user, deck.id, { ...file, mimeType: "text/html" }, (await this.storage.get(file.storageKey)).toString("utf8"));
        else await this.startImport(user, deck.id, { ...file, mimeType: IMPORT_TYPES[kind] });
        return deck.id;
      }
    } catch (error) {
      await this.remove(user, deck.id);
      throw error;
    }
    await this.remove(user, deck.id);
    return null;
  }

  private async startImport(user: AuthenticatedUser, deckId: string, file: StoredSource): Promise<void> {
    const name = file.filename.slice(0, 200);
    const source = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "source", storageKey: file.storageKey, mimeType: file.mimeType, filename: name, sizeBytes: file.sizeBytes, uploadedByUserId: user.id },
      select: { id: true },
    });
    const state: DeckImporting = { fileId: source.id, name, state: "waiting", done: 0, pages: 0 };
    await this.prisma.client.deck.update({ where: { id: deckId }, data: { importing: state as unknown as Prisma.InputJsonValue } });
    await this.queue.add("import", { deckId, fileId: source.id, userId: user.id, name }, { jobId: importJobId(source.id), removeOnComplete: 50, removeOnFail: 50 });
  }

  /**
   * The deck's import as it really is (issue #778): one that says it's going
   * but whose job is gone - its Worker stopped, twice - has failed, and the
   * deck can import again.
   */
  private async importingNow(deckId: string, stored: Prisma.JsonValue): Promise<DeckImporting | null> {
    const importing = stored as unknown as DeckImporting | null;
    if (!importing || !isImporting(importing)) return importing;
    const { fileId, name } = importing;
    const source = await this.prisma.client.deckFile.findUnique({ where: { id: fileId }, select: { createdAt: true } });
    if (source && (await isJobGoing(this.queue, importJobId(fileId), source.createdAt, (data) => data.fileId === fileId))) return importing;
    const kept = (await this.queue.getJob(importJobId(fileId)))?.data.kept ?? [];
    const failed: DeckImporting = { fileId, name, state: "failed", done: 0, pages: 0, error: "It stopped before it finished. Import it again" };
    const { count } = await this.prisma.client.deck.updateMany({ where: importingWhere(deckId, fileId), data: { importing: failed as unknown as Prisma.InputJsonValue } });
    if (count === 0) return (await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { importing: true } })).importing as unknown as DeckImporting | null;
    await recordSlidesMade(this.prisma.client, deckId, { failed: true });
    // What it had made so far, on no slide.
    if (kept.length > 0) {
      await this.prisma.client.deckFile.deleteMany({ where: { id: { in: kept.map((one) => one.id) } } });
      await this.storage.deleteUnreferenced(kept.map((one) => one.storageKey));
    }
    return failed;
  }

  /**
   * An HTML presentation (issue #768) as one slide at the end of the deck,
   * filling it: kept whole as the deck's file, shown as it is, its pages
   * that slide's steps. Read at once: there's nothing to draw.
   */
  private async importHtml(user: AuthenticatedUser, deckId: string, file: StoredSource, html: string): Promise<void> {
    const outline = readHtmlDeck(html);
    const name = file.filename.slice(0, 200);
    const created = await this.prisma.client.deckFile.create({
      data: { deckId, kind: "html", storageKey: file.storageKey, mimeType: file.mimeType, filename: name, sizeBytes: file.sizeBytes, uploadedByUserId: user.id },
      select: { id: true },
    });
    const replaced = await this.prisma.client.$transaction(async (tx) => {
      await lockDeck(tx, deckId);
      const deck = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true } });
      const document = readDeckDocument(deck.document);
      const { width, height } = document.size;
      const slide = newDeckSlide({
        name: (outline.title ?? name.replace(/\.html?$/i, "")).slice(0, DECK_LIMITS.name) || null,
        background: { color: "#ffffff", fit: "cover" },
        elements: [{ id: generateId(ID_PREFIXES.slideElement), kind: "html", x: 0, y: 0, w: width, h: height, file: created.id, pages: outline.titles.length, titles: outline.titles }],
        words: outline.titles.join("\n").slice(0, DECK_LIMITS.text),
        source: { kind: "html", name },
      });
      const saved = await saveDeckDocument(tx, deckId, { ...document, slides: [...document.slides, slide].slice(0, DECK_LIMITS.slides) }, user.id, { as: "import" });
      if (!saved) return null;
      await recordSlidesMade(tx, deckId, { revision: document.revision + 1, ...(outline.outside && { leftOut: { outside: outline.outside } }) });
      return takeItsPlace(tx, deckId);
    });
    if (!replaced) throw new ConflictException("The presentation changed while the file came in: try again");
    const state: DeckImporting = { fileId: created.id, name, state: "done", done: 1, pages: 1, ...(outline.outside && { leftOut: { outside: outline.outside } }) };
    await this.prisma.client.deck.update({ where: { id: deckId }, data: { importing: state as unknown as Prisma.InputJsonValue } });
    await this.storage.deleteUnreferenced(replaced.storageKeys);
    await Promise.all(replaced.setlistIds.map(announceSetChanged));
  }

  /**
   * How the deck made from a speaker's file came out (issue #835): being
   * made, ready, or failed - also when its import stopped halfway (importingNow()).
   */
  async slidesState(deckId: string, made: SlidesMade | null): Promise<"making" | "ready" | "failed"> {
    if (made) return "failed" in made ? "failed" : "ready";
    const { importing } = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { importing: true } });
    return isImporting(await this.importingNow(deckId, importing)) ? "making" : "failed";
  }

  /** A deck as it was at one revision, with its files: now, or from its history. Null once that's no longer kept. */
  async atRevision(deckId: string, revision: number) {
    const deck = await this.prisma.client.deck.findUniqueOrThrow({ where: { id: deckId }, select: { document: true, files: DECK_SELECT.files } });
    const now = readDeckDocument(deck.document);
    const kept = now.revision === revision ? null : await this.prisma.client.deckRevision.findFirst({ where: { deckId, revision }, select: { document: true } });
    if (now.revision !== revision && !kept) return null;
    const document = kept ? readDeckDocument(kept.document) : now;
    const shown = new Set(deckFileIds(document));
    return { document, files: presentDeckFiles(deck.files.filter((file) => shown.has(file.id))) };
  }

  /** Deletes a deck nobody has worked on since the revision its slides came in with, and no set shows (issue #835): its speaker took the file back. */
  async removeUntouched(deckId: string, revision: number): Promise<void> {
    const keys = await this.prisma.client.$transaction(async (tx) => {
      await lockDeck(tx, deckId);
      const deck = await tx.deck.findUnique({ where: { id: deckId }, select: { document: true, files: { select: { storageKey: true } }, _count: { select: { setlistItems: true } } } });
      if (!deck || deck._count.setlistItems > 0 || !isUntouched(deck.document, revision)) return [];
      await tx.deck.delete({ where: { id: deckId } });
      return deck.files.map((file) => file.storageKey);
    });
    await this.storage.deleteUnreferenced(keys);
  }

  /** A deck in a set (issue #646): what a set item shows, for someone who can see it. Null when they can't. */
  async forSet(viewer: Viewer, deckId: string): Promise<{ id: string; name: string; document: DeckDocument } | null> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { id: true, name: true, document: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } });
    if (!deck || !(await this.access.canSeeDeck(viewer, deck))) return null;
    return { id: deck.id, name: deck.name, document: readDeckDocument(deck.document) };
  }

  private async ownerFor(user: AuthenticatedUser, data: Pick<CreateDeckRequest, "teamId" | "organizationId">): Promise<Pick<Prisma.DeckUncheckedCreateInput, "ownerScope" | "ownerUserId" | "ownerTeamId" | "ownerOrganizationId">> {
    if (data.teamId && data.organizationId) throw new BadRequestException(["Give teamId or organizationId, not both"]);
    if (data.teamId) {
      if (!(await this.access.canEdit(user, { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: data.teamId }))) throw new ForbiddenException("Only the team's admins make presentations for it");
      return { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: data.teamId, ownerOrganizationId: null };
    }
    if (data.organizationId) {
      if (!(await this.access.canEdit(user, { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: data.organizationId }))) throw new ForbiddenException("Only the organisation's admins make presentations for it");
      return { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: data.organizationId };
    }
    return { ownerScope: "USER", ownerUserId: user.id, ownerTeamId: null, ownerOrganizationId: null };
  }

  /**
   * A brand someone may give a deck (issue #648): one they can use - their
   * teams' and organisations' - as Brand kits lists them.
   */
  private async usableBrand(user: AuthenticatedUser, brandId: string): Promise<string> {
    await this.brands.get(user, brandId);
    return brandId;
  }

  /** The brand kit a team's or an organisation's slides use by default (issue #709: a quiz item in its set), as the screens draw it. */
  async brandOf(owner: { ownerTeamId: string | null; ownerOrganizationId: string | null }): Promise<DeckBrandView | null> {
    const id = await this.defaultBrand(owner);
    return id ? presentDeckBrand(await this.prisma.client.brand.findUnique({ where: { id }, ...DECK_BRAND_SELECT })) : null;
  }

  /** A new deck's brand: its team's default, else the team's organisation's; an organisation's default; none for one's own. */
  private async defaultBrand(owner: Pick<Prisma.DeckUncheckedCreateInput, "ownerTeamId" | "ownerOrganizationId">): Promise<string | null> {
    const organizationId = owner.ownerOrganizationId ?? (owner.ownerTeamId ? (await this.prisma.client.team.findUnique({ where: { id: owner.ownerTeamId }, select: { organizationId: true } }))?.organizationId : null);
    const owners: Prisma.BrandWhereInput[] = [...(owner.ownerTeamId ? [{ ownerTeamId: owner.ownerTeamId }] : []), ...(organizationId ? [{ ownerOrganizationId: organizationId }] : [])];
    for (const where of owners) {
      const brand = await this.prisma.client.brand.findFirst({ where, select: { id: true }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
      if (brand) return brand.id;
    }
    return null;
  }

  private async visible(user: AuthenticatedUser, deckId: string): Promise<DeckRow> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: DECK_SELECT });
    if (!deck || !(await this.sees(user, deck))) throw new NotFoundException("Presentation not found");
    return deck;
  }

  private async sees(user: Viewer, deck: DeckRow): Promise<boolean> {
    // A set's own photos or video (issue #906) aren't a presentation: seen and changed through their set.
    if (deck.setMedia) return false;
    return (await this.access.canSeeDeck(user, deck)) || !!(await this.sharedWith(user, deck.id)) || (await this.sets.editsSharedDeck(user, deck));
  }

  /** How it's shared with them by name (issue #921): to edit, when one of the shares that reach them says so. */
  private async sharedWith(user: Viewer, deckId: string): Promise<DeckShared | null> {
    return asShared(await this.prisma.client.deckShare.findMany({ where: { deckId, ...(await this.access.deckSharesTo(user)) }, select: SHARE_SELECT }));
  }

  /** Changes it without it being theirs: shared with them to edit, or in a set they change (issue #898). */
  private async changes(user: Viewer, deck: DeckRow, shared: DeckShared | null): Promise<boolean> {
    return !!shared?.canEdit || (await this.sets.editsSharedDeck(user, deck));
  }

  /** Its slides, name and files: whoever owns or runs it, and who it's shared with to change. */
  private async changeable(user: AuthenticatedUser, deckId: string): Promise<DeckRow> {
    const deck = await this.visible(user, deckId);
    if (!(await this.changes(user, deck, await this.sharedWith(user, deckId)))) await this.access.assertCanEdit(user, deck, "presentation");
    return deck;
  }

  /** Deleting it, putting it away or giving it away: never by who it's only shared with. */
  async owned(user: AuthenticatedUser, deckId: string): Promise<DeckRow> {
    const deck = await this.visible(user, deckId);
    await this.access.assertCanEdit(user, deck, "presentation");
    return deck;
  }

  private async assertCanStore(user: AuthenticatedUser, deck: Pick<DeckRow, "ownerTeamId">, bytes: number) {
    await this.quota.assertCanStoreOn(user.id, deck, bytes);
  }

  /** A document refers only to the deck's own files, each where its kind goes: a font in its fonts, an HTML presentation (issue #768) in its own element, a shader (issue #327) as a filter, the others on slides. */
  private async assertOwnFiles(deckId: string, document: DeckDocument) {
    const ids = deckFileIds(document);
    if (ids.length === 0) return;
    const fonts = new Set((document.fonts ?? []).map((face) => face.file));
    const html = new Set([...document.slides, ...(document.layouts ?? [])].flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "html" ? [element.file] : []))));
    const filters = deckFilterFileIds(document);
    const captions = deckCaptionFileIds(document);
    const found = await this.prisma.client.deckFile.findMany({ where: { deckId, id: { in: ids }, kind: { in: DECK_SHOWN_KINDS } }, select: { id: true, kind: true } });
    if (found.length !== ids.length || found.some((file) => (file.kind === "font") !== fonts.has(file.id) || (file.kind === "html") !== html.has(file.id) || (file.kind === "shader") !== filters.has(file.id) || (file.kind === "captions") !== captions.has(file.id)))
      throw new BadRequestException(["document refers to a file that isn't one of this deck's pictures, videos, sounds, fonts, HTML presentations, filters or subtitles"]);
  }
}

/** A document's own problem (an id twice), as a request's. */
function checked(document: DeckDocument): DeckDocument {
  const problem = deckDocumentProblem(document);
  if (problem) throw new BadRequestException([`document ${problem}`]);
  return document;
}

/** A document without the files it named that are gone: a background keeps its colour, an element showing one goes, a filter's comes off. */
function withoutMissingFiles(document: DeckDocument, files: Set<string>): DeckDocument {
  return renameDeckFiles(document, (id) => (files.has(id) ? id : null));
}

function asShared(shares: { canEdit: boolean; userId: string | null }[]): DeckShared | null {
  return shares.length === 0 ? null : { canEdit: shares.some((share) => share.canEdit), own: shares.some((share) => share.userId !== null) };
}

/** What a deck is to who reads it. */
interface DeckRights {
  viewerId: string;
  canEdit: boolean;
  /** Deletes it, gives it away, shares it. */
  canManage: boolean;
  /** Theirs to see only because it's shared with them by name (issue #921). */
  shared: DeckShared | null;
}

function owner(deck: Pick<DeckSummaryRow, "ownerScope" | "ownerUserId" | "ownerTeamId" | "ownerOrganizationId" | "ownerUser" | "ownerTeam" | "ownerOrganization" | "_count">, { viewerId, canEdit, canManage, shared }: DeckRights) {
  return {
    ownerScope: deck.ownerScope as "USER" | "TEAM" | "ORGANIZATION",
    ownerUserId: deck.ownerUserId,
    ownerTeamId: deck.ownerTeamId,
    ownerOrganizationId: deck.ownerOrganizationId,
    ownerName: deck.ownerTeam?.name ?? deck.ownerOrganization?.name ?? (deck.ownerUserId === viewerId ? null : (deck.ownerUser?.displayName ?? null)),
    canEdit,
    canManage,
    sharedWithYou: !!shared,
    canLeave: !!shared?.own,
    // Who manages it is told it's shared.
    isShared: canManage && deck._count.shares > 0,
  };
}

function summary(deck: DeckSummaryRow, card: DeckCard, rights: DeckRights) {
  return {
    id: deck.id,
    name: deck.name,
    ...owner(deck, rights),
    size: card.size,
    slides: card.slides,
    // Its first slide shown, for a deck's card: drawn by the client like any slide, with the files it shows.
    firstSlide: card.first,
    firstSlideFiles: presentDeckFiles(card.files),
    brand: presentDeckBrand(deck.brand),
    importing: (deck.importing as DeckImporting | null) ?? null,
    archivedAt: deck.archivedAt?.toISOString() ?? null,
    hasLink: !!deck.link && linkWorks(deck.link),
    updatedAt: deck.updatedAt.toISOString(),
  };
}

function present(deck: DeckRow, rights: DeckRights) {
  return {
    id: deck.id,
    name: deck.name,
    ...owner(deck, rights),
    document: readDeckDocument(deck.document),
    files: presentDeckFiles(deck.files),
    brand: presentDeckBrand(deck.brand),
    importing: (deck.importing as DeckImporting | null) ?? null,
    archivedAt: deck.archivedAt?.toISOString() ?? null,
    createdAt: deck.createdAt.toISOString(),
    updatedAt: deck.updatedAt.toISOString(),
  };
}

import { BadRequestException, ConflictException, Injectable, PayloadTooLargeException } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import { arrangeSetPhotos, deckFileIds, readDeckDocument, readSetMedia, SET_PHOTOS_MAX, setMediaDocument, setMediaWithFile, type ChangeSetMedia, type DeckDocument, type SetMedia } from "@oneverse/core";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { readUpload, type UploadedDiskFile } from "../common/uploads.js";
import { deckFileType, pictureSize } from "../decks/deck-files.js";
import { lockDeck } from "../decks/deck-history.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import type { SetRow } from "./setlist-access.service.js";

type Tx = Prisma.TransactionClient;
const json = (value: DeckDocument | SetMedia) => value as unknown as Prisma.InputJsonValue;

/** Whose a set's own photos and videos are: whoever the set is. */
export const setMediaOwner = (set: Pick<SetRow, "ownerUserId" | "ownerTeamId">) =>
  set.ownerTeamId ? ({ ownerScope: "TEAM", ownerTeamId: set.ownerTeamId, ownerUserId: null } as const) : ({ ownerScope: "USER", ownerTeamId: null, ownerUserId: set.ownerUserId } as const);

/**
 * A set's own photos and videos (issue #906): an item's deck that isn't a
 * presentation (`Deck.setMedia`), made, changed and removed with the item.
 * Who may is the caller's to say (SetlistsService), as for the item. It has
 * no history: a photo taken out is gone, and its file with it.
 */
@Injectable()
export class SetMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly policy: AccessPolicyService,
  ) {}

  /** A new item's deck, without its files yet; a YouTube video is there already. */
  async create(tx: Tx, set: SetRow, { name, shown }: { name: string; shown: SetMedia }): Promise<string> {
    return (await tx.deck.create({ data: { name, document: json(setMediaDocument(null, shown)), setMedia: json(shown), ...setMediaOwner(set) }, select: { id: true } })).id;
  }

  /** Its name, how it's shown, its photos' order, photos taken out. */
  async change(deckId: string | null, { name, shown, order, removed }: ChangeSetMedia): Promise<void> {
    await this.save(deckId, async (_tx, document, media) => {
      if (shown && shown.kind !== media.kind) throw new BadRequestException("Photos stay photos, and a video a video");
      const next = shown ?? media;
      return { name, media: next, document: setMediaDocument(arrangeSetPhotos(document, { order, removed }), next) };
    });
  }

  async assertRoom(user: AuthenticatedUser, set: SetRow, bytes: number): Promise<void> {
    await this.quota.assertCanStoreOn(user.id, set, bytes);
  }

  /** A photo, last; or the video, in the place of the one there was. */
  async addFile(user: AuthenticatedUser, set: SetRow, deckId: string, file: UploadedDiskFile): Promise<void> {
    const media = readSetMedia((await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { setMedia: true } }))?.setMedia);
    if (!media) throw notMedia();
    const photos = media.kind === "photos";
    // An iPhone's .mov is the same box format as an MP4, and plays as one where its codec does.
    const type = deckFileType(photos ? "picture" : "video", file.mimetype === "video/quicktime" || file.mimetype === "video/x-m4v" ? "video/mp4" : file.mimetype);
    if (!type) throw new BadRequestException(photos ? "A photo is a JPEG, PNG, WebP, AVIF or GIF file" : "A video is an MP4, MOV or WebM file");
    if (file.size > type.limit) throw new PayloadTooLargeException(`This file is over ${Math.round(type.limit / 1024 / 1024)} MB`);
    await this.assertRoom(user, set, file.size);
    const size = photos ? await pictureSize(await readUpload(file)) : null;
    const stored = await this.storage.putUpload(file, type.mimeType);
    const filename = file.originalname.slice(0, 200);
    await this.save(deckId, async (tx, document, now) => {
      if (photos && document.slides.length >= SET_PHOTOS_MAX) throw new ConflictException(`An item holds up to ${SET_PHOTOS_MAX} photos`);
      const { id } = await tx.deckFile.create({
        data: { deckId, kind: photos ? "picture" : "video", storageKey: stored.hash, mimeType: type.mimeType, filename, sizeBytes: stored.sizeBytes, width: size?.width ?? null, height: size?.height ?? null, uploadedByUserId: user.id },
        select: { id: true },
      });
      // A file put in place of a YouTube video: it's the file from now on.
      const shown = now.kind === "video" ? { ...now, youtube: undefined } : now;
      return { media: shown, document: setMediaWithFile(document, shown, { id, filename }) };
    });
  }

  /** Those of `deckIds` that were a set's own and that no item shows any more: gone, with their files. */
  async drop(deckIds: string[]): Promise<void> {
    if (deckIds.length === 0) return;
    const gone = await this.prisma.client.deck.findMany({ where: { id: { in: deckIds }, setMedia: { not: Prisma.DbNull }, setlistItems: { none: {} } }, select: { id: true, files: { select: { storageKey: true } } } });
    if (gone.length === 0) return;
    await this.prisma.client.deck.deleteMany({ where: { id: { in: gone.map((deck) => deck.id) } } });
    await this.storage.deleteUnreferenced(gone.flatMap((deck) => deck.files.map((file) => file.storageKey)));
  }

  /**
   * It becomes a presentation like any other, listed in Oneverse Slides: the
   * set's team's when they may change its presentations, else their own,
   * shared with who changes the set (issue #898).
   */
  async becomePresentation(user: AuthenticatedUser, set: SetRow, itemId: string, deckId: string): Promise<void> {
    const teams = !!set.ownerTeamId && (await this.policy.canEdit(user, { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: set.ownerTeamId }));
    const owner = teams ? setMediaOwner(set) : setMediaOwner({ ownerUserId: user.id, ownerTeamId: null });
    await this.prisma.client.$transaction(async (tx) => {
      await tx.deck.update({ where: { id: deckId }, data: { setMedia: Prisma.DbNull, ...owner } });
      await tx.setlistItem.update({ where: { id: itemId }, data: { sharedByUserId: set.ownerTeamId && !teams ? user.id : null } });
    });
  }

  /** Changes a deck of a set's own while its row is held, then lets go of the files it no longer shows. */
  private async save(deckId: string | null, edit: (tx: Tx, document: DeckDocument, media: SetMedia) => Promise<{ name?: string; media: SetMedia; document: DeckDocument }>): Promise<void> {
    if (!deckId) throw notMedia();
    const released = await this.prisma.client.$transaction(async (tx) => {
      await lockDeck(tx, deckId);
      const deck = await tx.deck.findUnique({ where: { id: deckId }, select: { document: true, setMedia: true } });
      const media = readSetMedia(deck?.setMedia);
      if (!deck || !media) throw notMedia();
      const before = readDeckDocument(deck.document);
      const next = await edit(tx, before, media);
      await tx.deck.update({ where: { id: deckId }, data: { ...(next.name && { name: next.name }), setMedia: json(next.media), document: json({ ...next.document, revision: before.revision + 1 }) } });
      const unused = { deckId, id: { notIn: deckFileIds(next.document) } };
      const files = await tx.deckFile.findMany({ where: unused, select: { storageKey: true } });
      await tx.deckFile.deleteMany({ where: unused });
      return files.map((file) => file.storageKey);
    });
    await this.storage.deleteUnreferenced(released);
  }
}

const notMedia = () => new BadRequestException("Only photos or a video of the set's own are changed here");

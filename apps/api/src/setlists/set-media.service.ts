import { BadRequestException, ConflictException, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import { arrangeSetMedia, CAPTIONS_MAX_BYTES, decodeSongFile, deckFileIds, readCaptions, setVideoTracks, trackLanguageCode, VIDEO_AUDIO_MAX, VIDEO_CAPTIONS_MAX, withVideoTracks, writeCaptions, readDeckDocument, readSetMedia, SET_MEDIA_FILES, SET_PHOTOS_MAX, SET_TRACKS_MAX, setMediaDocument, setMediaOf, setMediaWithFile, type AddSetMediaFromMediaRequest, type ChangeSetMedia, type DeckDocument, type MediaCollectionChanges, type SetMedia, type SetMediaUpload, type VideoTracks } from "@oneverse/core";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { readUpload, type UploadedDiskFile } from "../common/uploads.js";
import { CAPTIONS_TYPE, MEDIA_TAKES, mediaFileType } from "../decks/deck-files.js";
import { lockDeck } from "../decks/deck-history.js";
import { collectionChanges, withCollectionOrder, type CollectionDiff, type FileSlide } from "../media/collection-changes.js";
import { MediaCollectionsService } from "../media/media-collections.service.js";
import { presentMedia, readMediaUse, type MediaRow } from "../media/media-files.js";
import { MediaService } from "../media/media.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { MediaLimitsService } from "../storage/media-limits.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import type { SetRow } from "./setlist-access.service.js";

type Tx = Prisma.TransactionClient;
const json = (value: DeckDocument | SetMedia) => value as unknown as Prisma.InputJsonValue;

/** Whose a set's own photos, videos and audio are: whoever the set is. */
export const setMediaOwner = (set: Pick<SetRow, "ownerUserId" | "ownerTeamId"> & { ownerOrganizationId?: string | null }) =>
  set.ownerOrganizationId
    ? ({ ownerScope: "ORGANIZATION", ownerOrganizationId: set.ownerOrganizationId, ownerTeamId: null, ownerUserId: null } as const)
    : set.ownerTeamId
      ? ({ ownerScope: "TEAM", ownerTeamId: set.ownerTeamId, ownerUserId: null, ownerOrganizationId: null } as const)
      : ({ ownerScope: "USER", ownerTeamId: null, ownerUserId: set.ownerUserId, ownerOrganizationId: null } as const);

/**
 * A set's own photos, videos and audio (issues #906, #909): an item's deck that isn't a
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
    private readonly limits: MediaLimitsService,
    private readonly media: MediaService,
    private readonly collections: MediaCollectionsService,
  ) {}

  /** A new item's deck, without its files yet; a YouTube video is there already. */
  async create(tx: Tx, set: SetRow, { name, shown }: { name: string; shown: SetMedia }): Promise<string> {
    return (await tx.deck.create({ data: { name, document: json(setMediaDocument(null, shown)), setMedia: json(shown), ...setMediaOwner(set) }, select: { id: true } })).id;
  }

  /** Its name, how it's shown or played, its photos' or tracks' order, those taken out; the languages and subtitles its video keeps. */
  async change(deckId: string | null, { name, shown, order, removed, tracks }: ChangeSetMedia): Promise<void> {
    await this.save(deckId, async (_tx, document, media) => {
      if (shown && shown.kind !== media.kind) throw new BadRequestException("Photos stay photos, a video a video, and audio audio");
      const next = shown ?? media;
      return { name, media: next, document: tracks ? keptTracks(document, tracks) : arrangeSetMedia(document, { order, removed }) };
    });
  }

  async assertRoom(user: AuthenticatedUser, set: SetRow, bytes: number): Promise<void> {
    await this.quota.assertCanStoreOn(user.id, set, bytes);
  }

  /** A photo or a track, last; or the video, in the place of the one there was. `seconds`: a track's length, `language`: a video's own sound's, as its sender's browser read them. */
  async addFile(user: AuthenticatedUser, set: SetRow, deckId: string, file: UploadedDiskFile, { seconds, language }: SetMediaUpload = {}): Promise<void> {
    const media = readSetMedia((await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { setMedia: true } }))?.setMedia);
    if (!media) throw notMedia();
    const kind = SET_MEDIA_FILES[media.kind];
    const type = mediaFileType(kind, file.mimetype);
    if (!type) throw new BadRequestException(MEDIA_TAKES[kind]);
    if (file.size > type.limit) throw new PayloadTooLargeException(`This file is over ${Math.round(type.limit / 1024 / 1024)} MB`);
    // As the set's organisation keeps them (issue #910).
    const { file: kept, width, height } = await this.limits.fit(set, kind, file);
    await this.assertRoom(user, set, kept.size);
    const stored = await this.storage.putUpload(kept, type.mimeType);
    const filename = file.originalname.slice(0, 200);
    await this.save(deckId, async (tx, document, now) => {
      assertFits(now, document.slides.length + 1);
      const { id } = await tx.deckFile.create({
        data: { deckId, kind, storageKey: stored.hash, mimeType: type.mimeType, filename, sizeBytes: stored.sizeBytes, width, height, uploadedByUserId: user.id },
        select: { id: true },
      });
      // A file put in place of a YouTube video: it's the file from now on.
      const shown = now.kind === "video" ? { ...now, youtube: undefined } : now;
      return { media: shown, document: setMediaWithFile(document, shown, { id, filename, seconds, language: trackLanguageCode(language) ?? undefined }) };
    });
  }

  /** Another language its video is heard in, or subtitles for it (issue #996): a file of its own beside the video's. */
  async addTrack(user: AuthenticatedUser, set: SetRow, deckId: string, file: UploadedDiskFile, { track, language, name, original }: SetMediaUpload): Promise<void> {
    const code = trackLanguageCode(language);
    if (!code) throw new BadRequestException(["language must be a language's code, like fr or pt-BR"]);
    const kept = track === "captions" ? await this.keepCaptions(user, set, file) : await this.keepSound(user, set, file);
    await this.save(deckId, async (tx, document, media) => {
      const now = setVideoTracks(document);
      if (!now) throw new BadRequestException("Languages and subtitles go with a video's file: add it first");
      const [audio, captions] = [now.audio ?? [], now.captions ?? []];
      if (track === "captions" ? captions.length >= VIDEO_CAPTIONS_MAX : audio.length >= VIDEO_AUDIO_MAX) throw new ConflictException(track === "captions" ? `A video has up to ${VIDEO_CAPTIONS_MAX} subtitles` : `A video is heard in up to ${VIDEO_AUDIO_MAX} other languages`);
      const { id } = await tx.deckFile.create({ data: { deckId, ...kept, filename: file.originalname.slice(0, 200), uploadedByUserId: user.id }, select: { id: true } });
      const added = { file: id, language: code, ...(name && { name }) };
      if (track === "captions") return { media, document: withVideoTracks(document, { ...now, captions: [...captions, added] }) };
      // One original at most: the last said to be.
      const others = original ? audio.map(({ file, language, name }) => ({ file, language, ...(name && { name }) })) : audio;
      return { media, document: withVideoTracks(document, { ...now, audio: [...others, { ...added, ...(original && { original: true as const }) }] }) };
    });
  }

  private async keepSound(user: AuthenticatedUser, set: SetRow, file: UploadedDiskFile) {
    const type = mediaFileType("sound", file.mimetype);
    if (!type) throw new BadRequestException(MEDIA_TAKES.sound);
    if (file.size > type.limit) throw new PayloadTooLargeException(`This file is over ${Math.round(type.limit / 1024 / 1024)} MB`);
    await this.assertRoom(user, set, file.size);
    const stored = await this.storage.putUpload(file, type.mimeType);
    return { kind: "sound", storageKey: stored.hash, mimeType: type.mimeType, sizeBytes: stored.sizeBytes };
  }

  /** Kept as WebVTT in UTF-8, whatever it came as. */
  private async keepCaptions(user: AuthenticatedUser, set: SetRow, file: UploadedDiskFile) {
    if (file.size > CAPTIONS_MAX_BYTES) throw new PayloadTooLargeException(`Subtitles are up to ${CAPTIONS_MAX_BYTES / 1024 / 1024} MB`);
    const cues = readCaptions(decodeSongFile(await readUpload(file)) ?? "");
    if (cues.length === 0) throw new BadRequestException("There are no subtitles in this file: it's an SRT or a VTT file");
    const written = Buffer.from(writeCaptions(cues), "utf8");
    await this.assertRoom(user, set, written.length);
    const stored = await this.storage.put(written, CAPTIONS_TYPE);
    return { kind: "captions", storageKey: stored.hash, mimeType: CAPTIONS_TYPE, sizeBytes: written.length };
  }

  /**
   * Some of Media (issue #910) in the item: photos or tracks last, in this
   * order, or the video in the place of the one there was. Each is shown as
   * it usually is, and has a file of its own on the same stored object, so
   * what's done in Media afterwards doesn't change the set.
   */
  async addFromMedia(user: AuthenticatedUser, set: SetRow, deckId: string, { mediaIds, collectionId }: AddSetMediaFromMediaRequest): Promise<void> {
    const collection = collectionId ? await this.collections.toUse(user, collectionId) : null;
    const rows = !collection ? await this.media.toUse(user, mediaIds ?? []) : mediaIds ? collection.rows.filter((row) => mediaIds.includes(row.id)) : collection.rows;
    if (rows.length === 0) throw new BadRequestException(mediaIds ? "This isn't in the collection any more" : "There's nothing in this collection yet");
    await this.assertRoom(user, set, this.media.newBytes(user, set, rows));
    await this.save(deckId, async (tx, before, media) => {
      if (!collection) return this.withMedia(tx, user, deckId, before, media, rows);
      if (before.slides.length > 0) throw new ConflictException("A collection goes in an item of its own");
      // Its videos are items by themselves, and don't follow it: only where it's used is known.
      if ((media.kind === "video") !== !!mediaIds) throw new BadRequestException(mediaIds ? "Photos and sounds are taken all at once" : "Say which of the collection's videos: an item holds one");
      const taken = media.kind === "video" ? rows : partOf(rows, media.kind);
      if (taken.length === 0) throw new BadRequestException(`There are no ${media.kind === "photos" ? "photos" : "sounds"} in this collection yet`);
      await tx.deck.update({ where: { id: deckId }, data: { mediaCollectionId: collection.id, mediaCollectionHad: media.kind === "video" ? [] : keysOf(taken) } });
      return this.withMedia(tx, user, deckId, before, media, taken);
    });
  }

  /** What changed in the collection the item was made from, since it took it; null when nothing did, or they don't see it. */
  async collectionChanges(user: AuthenticatedUser, deckId: string): Promise<MediaCollectionChanges | null> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { document: true, setMedia: true, mediaCollectionId: true, mediaCollectionHad: true, files: { select: { id: true, storageKey: true } } } });
    const collection = deck?.mediaCollectionId ? await this.collections.seen(user, deck.mediaCollectionId) : null;
    const kind = readSetMedia(deck?.setMedia)?.kind;
    if (!deck || !collection || !kind || kind === "video") return null;
    const rows = partOf(collection.rows, kind);
    const { added, removed, reordered } = collectionChanges(deck.mediaCollectionHad, keysOf(rows), fileSlides(readDeckDocument(deck.document), deck.files));
    if (!added.length && !removed.length && !reordered) return null;
    return { id: collection.id, name: collection.name, added: rows.filter((row) => added.includes(row.storageKey!)).map((row) => presentMedia(row, false)), removed, reordered };
  }

  /**
   * What changed in its collection taken into the item - what's new put where
   * it is there, what was taken out gone, the rest with the crops, parts and
   * names it has here - or left, and not said again until it changes again.
   */
  async followCollection(user: AuthenticatedUser, set: SetRow, deckId: string, take: boolean): Promise<void> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { mediaCollectionId: true, setMedia: true } });
    const kind = readSetMedia(deck?.setMedia)?.kind;
    const collection = deck?.mediaCollectionId ? await this.collections.seen(user, deck.mediaCollectionId) : null;
    if (!collection || !kind || kind === "video") throw new NotFoundException("The collection isn't in Media any more");
    const rows = partOf(collection.rows, kind);
    const now = keysOf(rows);
    if (!take) {
      await this.prisma.client.deck.update({ where: { id: deckId }, data: { mediaCollectionHad: now } });
      return;
    }
    await this.assertRoom(user, set, this.media.newBytes(user, set, rows));
    await this.save(deckId, async (tx, before, media) => {
      const { mediaCollectionHad: had, files } = await tx.deck.findUniqueOrThrow({ where: { id: deckId }, select: { mediaCollectionHad: true, files: { select: { id: true, storageKey: true } } } });
      const diff: CollectionDiff = collectionChanges(had, now, fileSlides(before, files));
      const left = arrangeSetMedia(before, { removed: diff.removed });
      const added = rows.filter((row) => diff.added.includes(row.storageKey!));
      const { document, media: shown } = await this.withMedia(tx, user, deckId, left, media, added);
      const all = await tx.deckFile.findMany({ where: { deckId }, select: { id: true, storageKey: true } });
      await tx.deck.update({ where: { id: deckId }, data: { mediaCollectionHad: now } });
      return { media: shown, document: arrangeSetMedia(document, { order: withCollectionOrder(fileSlides(document, all), now, diff) }) };
    });
  }

  /** The item with some of Media put last, each shown as it usually is. */
  private async withMedia(tx: Tx, user: AuthenticatedUser, deckId: string, before: DeckDocument, media: SetMedia, rows: readonly MediaRow[]): Promise<{ document: DeckDocument; media: SetMedia }> {
    let [document, shown] = [before, media];
    const takes = SET_MEDIA_FILES[media.kind];
    if (rows.some((row) => row.kind !== takes && !(row.kind === "youtube" && takes === "video"))) throw new BadRequestException(`Only a ${takes} goes in this item`);
    if (media.kind === "video" && rows.length > 1) throw new BadRequestException("An item holds one video");
    assertFits(media, document.slides.length + rows.length);
    for (const row of rows) {
      const use = readMediaUse(row.use) ?? {};
      if (shown.kind === "video") {
        shown = { ...shown, start: use.start, end: use.end, youtube: row.youtubeId ?? undefined, duration: row.youtubeId ? undefined : (row.seconds ?? undefined) };
        if (row.youtubeId) {
          document = setMediaDocument(document, shown);
          continue;
        }
      }
      const { id } = await tx.deckFile.create({
        data: { deckId, kind: row.kind, storageKey: row.storageKey!, mimeType: row.mimeType!, filename: row.filename!, sizeBytes: row.sizeBytes, width: row.width, height: row.height, uploadedByUserId: user.id },
        select: { id: true },
      });
      document = setMediaWithFile(document, shown, { id, filename: row.filename!, seconds: row.seconds });
      const slide = document.slides.at(-1)!;
      if (shown.kind === "photos" && (use.crop || use.focus)) shown = { ...shown, photos: { ...shown.photos, [slide.id]: { ...(use.crop && { crop: use.crop }), ...(use.focus && { focus: use.focus }) } } };
      if (shown.kind === "audio") shown = { ...shown, tracks: { ...shown.tracks, [slide.id]: { name: row.name, ...(use.start && { start: use.start }), ...(use.end && { end: use.end }), ...(row.seconds && { duration: row.seconds }) } } };
    }
    return { media: shown, document };
  }

  /** What the item shows, kept in the set's team's Media, or its owner's: how many weren't there. */
  async keep(user: AuthenticatedUser, set: SetRow, deckId: string, slides?: readonly string[] | null): Promise<number> {
    return this.media.keepFromSet(user, set, deckId, slides);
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
      await tx.deck.update({ where: { id: deckId }, data: { setMedia: Prisma.DbNull, mediaCollectionId: null, mediaCollectionHad: [], ...owner } });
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
      const made = await edit(tx, before, media);
      const pictures = await tx.deckFile.findMany({ where: { deckId, kind: "picture", width: { not: null }, height: { not: null } }, select: { id: true, width: true, height: true } });
      const shown = setMediaOf(made.media, made.document);
      const next = { ...made, media: shown, document: setMediaDocument(made.document, shown, new Map(pictures.map(({ id, width, height }) => [id, { width: width!, height: height! }]))) };
      await tx.deck.update({ where: { id: deckId }, data: { ...(next.name && { name: next.name }), setMedia: json(next.media), document: json({ ...next.document, revision: before.revision + 1 }) } });
      const unused = { deckId, id: { notIn: deckFileIds(next.document) } };
      const files = await tx.deckFile.findMany({ where: unused, select: { storageKey: true } });
      await tx.deckFile.deleteMany({ where: unused });
      return files.map((file) => file.storageKey);
    });
    await this.storage.deleteUnreferenced(released);
  }
}

/** The languages and subtitles of `document`'s video that `kept` names, as it now says them: only those it has already. */
function keptTracks(document: DeckDocument, kept: VideoTracks): DeckDocument {
  const now = setVideoTracks(document);
  if (!now) return document;
  const has = (list: { file: string }[] | undefined) => new Set(list?.map((one) => one.file));
  const [audio, captions] = [has(now.audio), has(now.captions)];
  return withVideoTracks(document, { language: kept.language, audio: kept.audio?.filter((one) => audio.has(one.file)), captions: kept.captions?.filter((one) => captions.has(one.file)) });
}

function assertFits({ kind }: SetMedia, count: number): void {
  if (kind === "photos" && count > SET_PHOTOS_MAX) throw new ConflictException(`An item holds up to ${SET_PHOTOS_MAX} photos`);
  if (kind === "audio" && count > SET_TRACKS_MAX) throw new ConflictException(`An item holds up to ${SET_TRACKS_MAX} tracks`);
}

/** What a gallery or a playlist takes of a collection. */
const partOf = (rows: readonly MediaRow[], kind: "photos" | "audio") => rows.filter((row) => row.kind === SET_MEDIA_FILES[kind]);

/** The stored files of photos or sounds, in their order. */
const keysOf = (rows: readonly MediaRow[]) => rows.map((row) => row.storageKey!);

/** The stored file each slide shows or plays. */
function fileSlides(document: DeckDocument, files: readonly { id: string; storageKey: string }[]): FileSlide[] {
  const keys = new Map(files.map((file) => [file.id, file.storageKey]));
  return document.slides.map((slide) => ({ id: slide.id, key: slide.elements.flatMap((element) => ("file" in element && element.file ? (keys.get(element.file) ?? []) : []))[0] ?? null }));
}

const notMedia = () => new BadRequestException("Only photos, a video or audio of the set's own are changed here");

import { InjectQueue } from "@nestjs/bullmq";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { MEDIA_PAGE, readDeckDocument, readSetMedia, type AddYouTubeMediaRequest, type MediaDetail, type MediaItem, type MediaLibrary, type MediaLimits, type MediaList, type MediaOwnerQuery, type MediaQuery, type MediaSort, type MediaUse, type MediaUses, type UpdateMediaRequest } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import type { Queue } from "bullmq";
import type { Request, Response } from "express";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { MEDIA_TAKES, mediaFileType } from "../decks/deck-files.js";
import { sendFile } from "../files/send-file.js";
import { MEDIA_QUEUE } from "../jobs/jobs.constants.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { SetlistAccessService } from "../setlists/setlist-access.service.js";
import { fitPicture, MediaLimitsService } from "../storage/media-limits.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import { destroyMedia, isValidMediaSignature, MEDIA_SELECT, presentMedia, type MediaRow } from "./media-files.js";
import { previewsSoon } from "./media.processor.js";

export type MediaOwnerRow = Pick<Prisma.MediaFileUncheckedCreateInput, "ownerUserId" | "ownerTeamId" | "ownerOrganizationId"> & { ownerScope: "USER" | "TEAM" | "ORGANIZATION"; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null };
type FileKind = "picture" | "video" | "sound";

const ORDER = {
  newest: [{ createdAt: "desc" }, { id: "desc" }],
  oldest: [{ createdAt: "asc" }, { id: "asc" }],
  name: [{ name: "asc" }, { id: "asc" }],
  largest: [{ sizeBytes: "desc" }, { id: "desc" }],
} satisfies Record<MediaSort, Prisma.MediaFileOrderByWithRelationInput[]>;

const nameOf = (filename: string) => filename.replace(/\.[a-z0-9]+$/i, "").trim().slice(0, 120) || filename.slice(0, 120) || "?";
const asJson = (use: MediaUse | null | undefined) => (use && Object.keys(use).length > 0 ? (use as Prisma.InputJsonValue) : Prisma.DbNull);

/**
 * Media (issue #910): pictures, videos and sounds a person, a team or an
 * organisation keeps, to use again. Seen by whoever is in its owner, added
 * to by the owner's admins - and, for a team's, by who changes its sets, from
 * them (`keepFromSet`) - and changed or deleted by those admins and whoever
 * added it. A use of it, in a set, has its own file on the same stored
 * object: what's done here never changes a set.
 */
@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly limits: MediaLimitsService,
    private readonly policy: AccessPolicyService,
    private readonly sets: SetlistAccessService,
    @InjectQueue(MEDIA_QUEUE) private readonly queue: Queue,
  ) {}

  async libraries(user: AuthenticatedUser): Promise<MediaLibrary[]> {
    const [teams, organizations] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id }, select: { role: true, team: { select: { id: true, name: true } } }, orderBy: { team: { name: "asc" } } }),
      this.prisma.client.organizationMembership.findMany({ where: { userId: user.id }, select: { role: true, organization: { select: { id: true, name: true } } }, orderBy: { organization: { name: "asc" } } }),
    ]);
    return [
      { scope: "USER", id: null, name: null, canAdd: true },
      ...teams.map(({ role, team }) => ({ scope: "TEAM" as const, id: team.id, name: team.name, canAdd: role === "ADMIN" })),
      ...organizations.map(({ role, organization }) => ({ scope: "ORGANIZATION" as const, id: organization.id, name: organization.name, canAdd: role === "ADMIN" })),
    ];
  }

  async limitsOf(user: AuthenticatedUser, asked: MediaOwnerQuery): Promise<MediaLimits> {
    const owner = this.owner(user, asked);
    await this.assertSees(user, owner);
    return this.limits.of(owner);
  }

  async list(user: AuthenticatedUser, query: MediaQuery): Promise<MediaList> {
    const where: Prisma.MediaFileWhereInput[] = [await this.visibleTo(user)];
    if (!query.all) {
      const owner = this.owner(user, query);
      await this.assertSees(user, owner);
      where.push(owner);
    }
    if (query.kind) where.push({ kind: query.kind === "video" ? { in: ["video", "youtube"] } : query.kind });
    if (query.files) where.push({ kind: { not: "youtube" } });
    if (query.q) where.push({ name: { contains: query.q, mode: "insensitive" } });
    if (query.bin) {
      const changes = await this.changer(user);
      where.push({ deletedAt: { not: null }, OR: [{ uploadedByUserId: user.id }, { deletedByUserId: user.id }, changes.where] });
    } else where.push({ deletedAt: null });
    if (query.unused) where.push({ id: { notIn: await this.usedAmong(user, { AND: where }) } });
    const page = query.page === undefined || query.page === null ? 1 : Number(query.page);
    const [total, rows, changes] = await Promise.all([
      this.prisma.client.mediaFile.count({ where: { AND: where } }),
      this.prisma.client.mediaFile.findMany({ where: { AND: where }, select: MEDIA_SELECT, orderBy: query.bin ? [{ deletedAt: "desc" }, { id: "asc" }] : ORDER[query.sort ?? "newest"], skip: (page - 1) * MEDIA_PAGE, take: MEDIA_PAGE }),
      this.changer(user),
    ]);
    return { items: rows.map((row) => presentMedia(row, changes.may(row))), total, page, pageSize: MEDIA_PAGE };
  }

  async get(user: AuthenticatedUser, mediaId: string): Promise<MediaDetail> {
    const row = await this.visible(user, mediaId);
    const changes = await this.changer(user);
    return { ...presentMedia(row, changes.may(row)), uses: await this.uses(user, row) };
  }

  /** Refused when they can't add to it, or there's no room: asked before the file is read. */
  async assertCanAdd(user: AuthenticatedUser, asked: MediaOwnerQuery, bytes: number): Promise<void> {
    const owner = this.owner(user, asked);
    if (!(await this.policy.canEdit(user, owner))) throw new ForbiddenException(owner.ownerScope === "TEAM" ? "Only the team's admins add to its Media; what's in its sets is kept from them" : "Only the organisation's admins add to its Media");
    await this.quota.assertCanStoreOn(user.id, owner, bytes);
  }

  async add(user: AuthenticatedUser, asked: MediaOwnerQuery, upload: UploadedDiskFile, seconds?: number): Promise<MediaItem> {
    await this.assertCanAdd(user, asked, 0);
    const owner = this.owner(user, asked);
    const kind = (["picture", "video", "sound"] as const).find((one) => mediaFileType(one, upload.mimetype));
    if (!kind) throw new BadRequestException(Object.values(MEDIA_TAKES));
    const type = mediaFileType(kind, upload.mimetype)!;
    if (upload.size > type.limit) throw new PayloadTooLargeException(`This file is over ${Math.round(type.limit / 1024 / 1024)} MB`);
    const { file, width, height } = await this.limits.fit(owner, kind, upload);
    const there = await this.same(owner, { storageKey: file.sha256 });
    if (there) return this.bringBack(user, there);
    await this.quota.assertCanStoreOn(user.id, owner, file.size);
    const stored = await this.storage.putUpload(file, type.mimeType);
    const filename = file.originalname.slice(0, 200);
    const made = await this.prisma.client.mediaFile.create({
      data: { ...owner, kind, name: nameOf(filename), storageKey: stored.hash, mimeType: type.mimeType, filename, sizeBytes: stored.sizeBytes, width, height, seconds: kind === "picture" ? null : seconds || null, uploadedByUserId: user.id },
      select: MEDIA_SELECT,
    });
    await previewsSoon(this.queue);
    return presentMedia(made, true);
  }

  async addYouTube(user: AuthenticatedUser, { youtube, name, ...asked }: AddYouTubeMediaRequest): Promise<MediaItem> {
    await this.assertCanAdd(user, asked, 0);
    const owner = this.owner(user, asked);
    const there = await this.same(owner, { youtubeId: youtube });
    if (there) return this.bringBack(user, there);
    return presentMedia(await this.prisma.client.mediaFile.create({ data: { ...owner, kind: "youtube", name, youtubeId: youtube, uploadedByUserId: user.id, previewedAt: new Date() }, select: MEDIA_SELECT }), true);
  }

  async update(user: AuthenticatedUser, mediaId: string, { name, use }: UpdateMediaRequest): Promise<MediaItem> {
    const row = await this.changeable(user, mediaId);
    if (row.deletedAt) throw new ConflictException("Bring it back from the bin first");
    if (use && row.kind !== "picture" && (use.crop || use.focus)) throw new BadRequestException("Only a picture has a crop and a point of interest");
    if (use && row.kind === "picture" && (use.start !== undefined || use.end !== undefined)) throw new BadRequestException("Only a video or a sound starts and stops");
    return presentMedia(await this.prisma.client.mediaFile.update({ where: { id: mediaId }, data: { ...(name && { name }), ...(use !== undefined && { use: asJson(use) }) }, select: MEDIA_SELECT }), true);
  }

  /** Into the bin, for MEDIA_BIN_DAYS. */
  async remove(user: AuthenticatedUser, mediaId: string): Promise<void> {
    await this.changeable(user, mediaId);
    await this.prisma.client.mediaFile.updateMany({ where: { id: mediaId, deletedAt: null }, data: { deletedAt: new Date(), deletedByUserId: user.id } });
  }

  /** Out of the bin: by who may change it, or who deleted it. */
  async restore(user: AuthenticatedUser, mediaId: string): Promise<MediaItem> {
    const row = await this.visible(user, mediaId);
    const changes = await this.changer(user);
    if (!row.deletedAt) return presentMedia(row, changes.may(row));
    if (row.deletedByUserId !== user.id && !changes.may(row)) throw NOT_THEIRS();
    return presentMedia(await this.prisma.client.mediaFile.update({ where: { id: mediaId }, data: { deletedAt: null, deletedByUserId: null }, select: MEDIA_SELECT }), changes.may(row));
  }

  async removeForGood(user: AuthenticatedUser, mediaId: string): Promise<void> {
    const row = await this.changeable(user, mediaId);
    if (!row.deletedAt) throw new ConflictException("Put it in the bin first");
    await destroyMedia(this.prisma, this.storage, [row]);
  }

  async sendFile(mediaId: string, key: string | undefined, expires: string | undefined, signature: string | undefined, req: Request, res: Response): Promise<void> {
    const row = await this.prisma.client.mediaFile.findUnique({ where: { id: mediaId }, select: { storageKey: true, previewStorageKey: true, mimeType: true, filename: true, sizeBytes: true } });
    if (!row || !key || !isValidMediaSignature(mediaId, key, expires, signature)) throw new ForbiddenException("This address has expired");
    if (key === row.previewStorageKey) return sendFile(this.storage, { storageKey: key, mimeType: "image/webp", filename: "preview.webp", sizeBytes: null }, req, res, "inline");
    if (key !== row.storageKey) throw new ForbiddenException("This address has expired");
    return sendFile(this.storage, { storageKey: key, mimeType: row.mimeType!, filename: row.filename!, sizeBytes: row.sizeBytes }, req, res, "inline");
  }

  /** How much more `owner`'s storage would hold with these: what it keeps in Media already counts there. */
  newBytes(user: AuthenticatedUser, { ownerTeamId }: { ownerTeamId: string | null }, rows: readonly MediaRow[]): number {
    return rows.filter((row) => (ownerTeamId ? row.ownerTeamId !== ownerTeamId : row.ownerTeamId || row.uploadedByUserId !== user.id)).reduce((bytes, row) => bytes + row.sizeBytes, 0);
  }

  /** One of Media as a file of a presentation or a quiz, on the same stored object, when there's room for it. */
  async asFile(user: AuthenticatedUser, owner: { ownerTeamId: string | null }, mediaId: string) {
    const [row] = await this.toUse(user, [mediaId]);
    if (!row?.storageKey) throw new BadRequestException("A YouTube video has no file: it's shown by its link");
    await this.quota.assertCanStoreOn(user.id, owner, this.newBytes(user, owner, [row]));
    return { kind: row.kind as FileKind, storageKey: row.storageKey, mimeType: row.mimeType!, filename: row.filename!, sizeBytes: row.sizeBytes, width: row.width, height: row.height, uploadedByUserId: user.id };
  }

  /** Some of Media to put in a set's item, in the order asked: what they see, not in the bin. */
  async toUse(user: AuthenticatedUser, mediaIds: readonly string[]): Promise<MediaRow[]> {
    const rows = await this.prisma.client.mediaFile.findMany({ where: { AND: [await this.visibleTo(user), { id: { in: [...mediaIds] }, deletedAt: null }] }, select: MEDIA_SELECT });
    const found = new Map(rows.map((row) => [row.id, row]));
    return mediaIds.map((id) => {
      const row = found.get(id);
      if (!row) throw new NotFoundException("This isn't in Media any more");
      return row;
    });
  }

  /**
   * What a set's own item shows, kept in its team's Media or its owner's (the
   * caller says who may: whoever changes the item), with how it's shown there
   * as how it's usually shown. What's there already stays as it is, and comes
   * out of the bin. How many it added or brought back.
   */
  async keepFromSet(user: AuthenticatedUser, set: { ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null }, deckId: string, slides?: readonly string[] | null): Promise<number> {
    const deck = await this.prisma.client.deck.findUnique({ where: { id: deckId }, select: { name: true, document: true, setMedia: true, files: true } });
    const media = readSetMedia(deck?.setMedia);
    if (!deck || !media) throw new BadRequestException("Only photos, a video or audio of the set's own are kept in Media");
    const owner: MediaOwnerRow = set.ownerOrganizationId
      ? { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: set.ownerOrganizationId }
      : set.ownerTeamId
        ? { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: set.ownerTeamId, ownerOrganizationId: null }
        : { ownerScope: "USER", ownerUserId: set.ownerUserId, ownerTeamId: null, ownerOrganizationId: null };
    if (media.kind === "video" && media.youtube) return this.keep(owner, { youtubeId: media.youtube }, { kind: "youtube", name: deck.name, use: partOf(media), uploadedByUserId: user.id, previewedAt: new Date() });
    const files = new Map(deck.files.map((file) => [file.id, file]));
    let kept = 0;
    for (const slide of readDeckDocument(deck.document).slides) {
      if (slides && !slides.includes(slide.id)) continue;
      const element = slide.elements.find((one) => one.kind === "picture" || one.kind === "video" || one.kind === "sound");
      const file = element && "file" in element ? files.get(element.file) : undefined;
      if (!file) continue;
      const kind = file.kind as FileKind;
      const track = media.kind === "audio" ? media.tracks?.[slide.id] : undefined;
      const use = media.kind === "photos" ? media.photos?.[slide.id] : partOf(media.kind === "video" ? media : (track ?? {}));
      const { storageKey, sizeBytes } = kind === "picture" ? await this.withoutPlace(file) : file;
      kept += await this.keep(owner, { storageKey }, {
        kind,
        name: media.kind === "video" ? deck.name : (track?.name ?? slide.name?.slice(0, 120) ?? nameOf(file.filename)),
        use,
        mimeType: file.mimeType,
        filename: file.filename,
        sizeBytes,
        width: file.width,
        height: file.height,
        seconds: (media.kind === "video" ? media.duration : track?.duration) ?? null,
        uploadedByUserId: file.uploadedByUserId ?? user.id,
      });
    }
    if (kept) await previewsSoon(this.queue);
    return kept;
  }

  /** A photo added to a set before places were taken out of them (issue #910): the set's file and Media's are the one without. */
  private async withoutPlace(file: { id: string; storageKey: string; mimeType: string; sizeBytes: number }): Promise<{ storageKey: string; sizeBytes: number }> {
    const { bytes } = await fitPicture(await this.storage.get(file.storageKey), { maxSide: 0, maxPictureMb: Infinity });
    if (!bytes) return file;
    const stored = await this.storage.put(bytes, file.mimeType);
    await this.prisma.client.deckFile.update({ where: { id: file.id }, data: { storageKey: stored.hash, sizeBytes: stored.sizeBytes } });
    await this.storage.deleteUnreferenced([file.storageKey]);
    return { storageKey: stored.hash, sizeBytes: stored.sizeBytes };
  }

  private async keep(owner: MediaOwnerRow, what: { storageKey: string } | { youtubeId: string }, { use, ...data }: Omit<Prisma.MediaFileUncheckedCreateInput, keyof MediaOwnerRow | "use" | "storageKey" | "youtubeId"> & { use?: MediaUse }): Promise<number> {
    const there = await this.same(owner, what);
    if (there && !there.deletedAt) return 0;
    if (there) await this.prisma.client.mediaFile.update({ where: { id: there.id }, data: { deletedAt: null, deletedByUserId: null } });
    else await this.prisma.client.mediaFile.create({ data: { ...owner, ...what, ...data, use: asJson(use) } });
    return 1;
  }

  /** The same file (or YouTube video) its owner has already, in the bin or not: Media holds it once. */
  private same(owner: MediaOwnerRow, what: { storageKey: string } | { youtubeId: string }): Promise<MediaRow | null> {
    return this.prisma.client.mediaFile.findFirst({ where: { ...owner, ...what }, select: MEDIA_SELECT, orderBy: [{ deletedAt: { sort: "desc", nulls: "first" } }] });
  }

  private async bringBack(user: AuthenticatedUser, row: MediaRow): Promise<MediaItem> {
    const changes = await this.changer(user);
    if (!row.deletedAt) return presentMedia(row, changes.may(row));
    return presentMedia(await this.prisma.client.mediaFile.update({ where: { id: row.id }, data: { deletedAt: null, deletedByUserId: null }, select: MEDIA_SELECT }), changes.may(row));
  }

  owner(user: AuthenticatedUser, { teamId, organizationId }: MediaOwnerQuery): MediaOwnerRow {
    if (teamId && organizationId) throw new BadRequestException(["Give teamId or organizationId, not both"]);
    if (teamId) return { ownerScope: "TEAM", ownerUserId: null, ownerTeamId: teamId, ownerOrganizationId: null };
    if (organizationId) return { ownerScope: "ORGANIZATION", ownerUserId: null, ownerTeamId: null, ownerOrganizationId: organizationId };
    return { ownerScope: "USER", ownerUserId: user.id, ownerTeamId: null, ownerOrganizationId: null };
  }

  /** Seen as presentations are: one's own, one's teams', one's organisations'. */
  private async visibleTo(user: AuthenticatedUser): Promise<Prisma.MediaFileWhereInput> {
    return (await this.policy.decksVisibleTo(user)) as Prisma.MediaFileWhereInput;
  }

  async assertSees(user: AuthenticatedUser, owner: MediaOwnerRow): Promise<void> {
    if (!(await this.policy.canSeeDeck(user, owner))) throw new NotFoundException(owner.ownerTeamId ? "Team not found" : "Organisation not found");
  }

  private async visible(user: AuthenticatedUser, mediaId: string): Promise<MediaRow> {
    const row = await this.prisma.client.mediaFile.findUnique({ where: { id: mediaId }, select: MEDIA_SELECT });
    if (!row || !(await this.policy.canSeeDeck(user, row))) throw new NotFoundException("This isn't in Media any more");
    // What's in the bin is only for who can bring it back.
    if (row.deletedAt && row.deletedByUserId !== user.id && !(await this.changer(user)).may(row)) throw new NotFoundException("This isn't in Media any more");
    return row;
  }

  private async changeable(user: AuthenticatedUser, mediaId: string): Promise<MediaRow> {
    const row = await this.visible(user, mediaId);
    if (!(await this.changer(user)).may(row)) throw NOT_THEIRS();
    return row;
  }

  /** What they change, among what they see: what they added, and all of an owner's whose admin they are. */
  private async changer(user: AuthenticatedUser): Promise<{ may: (row: MediaRow) => boolean; where: Prisma.MediaFileWhereInput }> {
    const [edits, libraries] = await Promise.all([this.policy.editChecker(user), this.libraries(user)]);
    const runs = libraries.filter((one) => one.canAdd);
    const of = (scope: MediaLibrary["scope"]) => runs.flatMap((one) => (one.scope === scope && one.id ? [one.id] : []));
    return {
      may: (row) => row.uploadedByUserId === user.id || edits(row),
      where: { OR: [{ ownerUserId: user.id }, { ownerTeamId: { in: of("TEAM") } }, { ownerOrganizationId: { in: of("ORGANIZATION") } }] },
    };
  }

  /** The presentations and sets looked at for what shows a file: those they see, and those of their organisations' teams, so what an organisation's team uses isn't said to be unused. */
  private async lookedAt(user: AuthenticatedUser): Promise<{ deck: Prisma.DeckWhereInput; quiz: Prisma.QuizWhereInput }> {
    const [seen, organizations] = await Promise.all([this.policy.decksVisibleTo(user), this.policy.organizationRoles(user.id)]);
    const teams = { ownerTeam: { organizationId: { in: [...organizations.keys()] } } };
    return { deck: { OR: [seen, teams] }, quiz: { OR: [seen as Prisma.QuizWhereInput, teams] } };
  }

  /** Those of `where` something shows. */
  private async usedAmong(user: AuthenticatedUser, where: Prisma.MediaFileWhereInput): Promise<string[]> {
    const [rows, looked] = await Promise.all([this.prisma.client.mediaFile.findMany({ where, select: { id: true, storageKey: true, youtubeId: true } }), this.lookedAt(user)]);
    const keys = rows.flatMap((row) => row.storageKey ?? []);
    const videos = rows.flatMap((row) => row.youtubeId ?? []);
    const [decks, quizzes, events, played] = await Promise.all([
      this.prisma.client.deckFile.findMany({ where: { storageKey: { in: keys }, deck: looked.deck }, select: { storageKey: true }, distinct: ["storageKey"] }),
      this.prisma.client.quizFile.findMany({ where: { storageKey: { in: keys }, quiz: looked.quiz }, select: { storageKey: true }, distinct: ["storageKey"] }),
      this.picturing(user, keys),
      this.showingYouTube(looked.deck, videos),
    ]);
    const used = new Set([...decks, ...quizzes, ...events].map((file) => file.storageKey));
    const watched = new Set(played.map((one) => one.video));
    return rows.filter((row) => (row.storageKey ? used.has(row.storageKey) : watched.has(row.youtubeId!))).map((row) => row.id);
  }

  /** The events, one date's own among them, and the types of event with these as their picture (issue #947): those of their teams and organisations. */
  private async picturing(user: AuthenticatedUser, keys: string[]): Promise<{ id: string; name: string; storageKey: string }[]> {
    if (keys.length === 0) return [];
    const db = this.prisma.client;
    const pictureStorageKey = { in: keys };
    const organization: Prisma.OrganizationWhereInput = user.isGlobalAdmin ? {} : { memberships: { some: { userId: user.id } } };
    const team: Prisma.TeamWhereInput = user.isGlobalAdmin ? {} : { OR: [{ memberships: { some: { userId: user.id } } }, { organization: { memberships: { some: { userId: user.id, role: "ADMIN" } } } }] };
    const [events, planned, dates, types] = await Promise.all([
      db.teamEvent.findMany({ where: { pictureStorageKey, team }, select: { id: true, title: true, pictureStorageKey: true } }),
      db.organizationEvent.findMany({ where: { pictureStorageKey, organization }, select: { id: true, title: true, pictureStorageKey: true } }),
      db.teamEventDate.findMany({ where: { pictureStorageKey, event: { team } }, select: { title: true, pictureStorageKey: true, event: { select: { id: true, title: true, organizationEventId: true } } } }),
      db.teamEventType.findMany({ where: { pictureStorageKey, OR: [{ team }, { organization }] }, select: { id: true, name: true, pictureStorageKey: true } }),
    ]);
    const all = [
      ...events.map((row) => ({ id: row.id, name: row.title, storageKey: row.pictureStorageKey! })),
      ...planned.map((row) => ({ id: row.id, name: row.title, storageKey: row.pictureStorageKey! })),
      // An organisation's event is on several groups' dates: once.
      ...dates.map((row) => ({ id: row.event.organizationEventId ?? row.event.id, name: row.title || row.event.title, storageKey: row.pictureStorageKey! })),
      ...types.map((row) => ({ id: row.id, name: row.name, storageKey: row.pictureStorageKey! })),
    ];
    return [...new Map(all.map((one) => [`${one.id} ${one.storageKey}`, one])).values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The presentations with these YouTube videos on their slides, a set's own among them. */
  private async showingYouTube(where: Prisma.DeckWhereInput, videos: string[]): Promise<{ deckId: string; video: string }[]> {
    if (videos.length === 0) return [];
    const decks = await this.prisma.client.deck.findMany({ where, select: { id: true } });
    return this.prisma.client.$queryRaw<{ deckId: string; video: string }[]>`
      SELECT DISTINCT deck.id AS "deckId", element->>'video' AS video
      FROM "Deck" deck, jsonb_path_query(deck.document, '$.slides[*].elements[*] ? (@.kind == "youtube")') AS element
      WHERE deck.id = ANY(${decks.map((deck) => deck.id)}) AND element->>'video' = ANY(${videos})`;
  }

  /** Where it's shown: the sets it's in themselves, or by a presentation or a quiz, and those presentations and quizzes. */
  private async uses(user: AuthenticatedUser, row: MediaRow): Promise<MediaUses> {
    const looked = await this.lookedAt(user);
    const shows = row.storageKey ? { files: { some: { storageKey: row.storageKey } } } : null;
    const watched = row.youtubeId ? (await this.showingYouTube(looked.deck, [row.youtubeId])).map((one) => one.deckId) : [];
    const owned = { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } as const;
    const [decks, quizzes] = await Promise.all([
      this.prisma.client.deck.findMany({ where: { AND: [looked.deck, shows ?? { id: { in: watched } }] }, select: { id: true, name: true, setMedia: true, ...owned }, orderBy: { name: "asc" } }),
      shows ? this.prisma.client.quiz.findMany({ where: { AND: [looked.quiz, shows] }, select: { id: true, name: true, ...owned }, orderBy: { name: "asc" } }) : [],
    ]);
    const [events, seenDecks, seenQuizzes] = await Promise.all([
      this.picturing(user, row.storageKey ? [row.storageKey] : []),
      Promise.all(decks.map(async (deck) => !deck.setMedia && (await this.policy.canSeeDeck(user, deck)))),
      Promise.all(quizzes.map((quiz) => this.policy.canSeeQuiz(user, quiz))),
    ]);
    return {
      ...(await this.setsWith(user, { OR: [{ deckId: { in: decks.map((deck) => deck.id) } }, { quizId: { in: quizzes.map((quiz) => quiz.id) } }] })),
      decks: decks.filter((_deck, index) => seenDecks[index]).map(({ id, name }) => ({ id, name })),
      quizzes: quizzes.filter((_quiz, index) => seenQuizzes[index]).map(({ id, name }) => ({ id, name })),
      events: events.map(({ id, name }) => ({ id, name })),
    };
  }

  /** The sets with such an item: those they can open, and how many more there are. */
  async setsWith(user: AuthenticatedUser, item: Prisma.SetlistItemWhereInput): Promise<Pick<MediaUses, "sets" | "others">> {
    const sets = await this.prisma.client.setlist.findMany({
      where: { items: { some: item } },
      select: { id: true, name: true, eventDate: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, ownerTeam: { select: { organizationId: true } } },
    });
    const access = await this.sets.accessAll(user, sets);
    const today = new Date().toISOString().slice(0, 10);
    const dated = sets.map((set) => {
      const eventDate = set.eventDate?.toISOString().slice(0, 10) ?? null;
      return { set, seen: !!access.get(set.id)?.canView, shown: { id: set.id, name: set.name, eventDate, upcoming: !!eventDate && eventDate >= today } };
    });
    // What's still to come first, soonest first; then what's past, latest first; then what has no date.
    const seen = dated.filter((one) => one.seen).map((one) => one.shown);
    const by = (sign: 1 | -1) => (a: { eventDate: string | null }, b: { eventDate: string | null }) => sign * (a.eventDate ?? "").localeCompare(b.eventDate ?? "");
    const others = dated.filter((one) => !one.seen);
    return {
      sets: [...seen.filter((set) => set.upcoming).sort(by(1)), ...seen.filter((set) => set.eventDate && !set.upcoming).sort(by(-1)), ...seen.filter((set) => !set.eventDate)],
      others: { sets: others.length, upcoming: others.filter((one) => one.shown.upcoming).length },
    };
  }
}

const NOT_THEIRS = () => new ForbiddenException("Only its owner's admins and who added it change it");
const partOf = ({ start, end }: { start?: number; end?: number }): MediaUse => ({ ...(start && { start }), ...(end && { end }) });

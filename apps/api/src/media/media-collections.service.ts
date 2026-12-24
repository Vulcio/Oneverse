import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { COLLECTION_MAX, COLLECTION_PARTS, CollectionShownSchema, type CollectionPart, type CollectionShown, type CreateMediaCollectionRequest, type MediaCollection, type MediaCollectionDetail, type MediaCollectionsQuery, type MediaKind, type UpdateMediaCollectionRequest } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { MEDIA_SELECT, presentMedia, readMediaUse, type MediaRow } from "./media-files.js";
import { MediaService, type MediaOwnerRow } from "./media.service.js";

const COLLECTION_SELECT = {
  id: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  name: true,
  shown: true,
  createdByUserId: true,
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
  // What's in the bin keeps its place, and isn't in the collection meanwhile.
  items: { where: { media: { deletedAt: null } }, orderBy: { position: "asc" }, select: { media: { select: MEDIA_SELECT } } },
  decks: { select: { setlistItems: { select: { setlistId: true } } } },
} satisfies Prisma.MediaCollectionSelect;
type CollectionRow = Prisma.MediaCollectionGetPayload<{ select: typeof COLLECTION_SELECT }>;

const PARTS = Object.keys(COLLECTION_MAX) as CollectionPart[];
/** What Media calls what's in a part. */
const kindsOf = (part: CollectionPart) => (Object.keys(COLLECTION_PARTS) as MediaKind[]).filter((kind) => COLLECTION_PARTS[kind] === part);
/** How many are shown to say what a collection is. */
const FIRST = 3;

const shownOf = (row: { shown: unknown }): CollectionShown => CollectionShownSchema.safeParse(row.shown).data ?? CollectionShownSchema.parse({});
const NOT_THERE = () => new NotFoundException("This collection isn't in Media any more");

/**
 * Media's collections (issue #910): photos, videos and sounds of one owner's
 * Media, in an order, with how a set shows and plays them at first. Seen as its
 * owner's Media is, made by its admins, changed by them and whoever made it.
 */
@Injectable()
export class MediaCollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
    private readonly media: MediaService,
  ) {}

  async list(user: AuthenticatedUser, query: MediaCollectionsQuery): Promise<MediaCollection[]> {
    let where: Prisma.MediaCollectionWhereInput;
    if (query.all) where = (await this.policy.decksVisibleTo(user)) as Prisma.MediaCollectionWhereInput;
    else {
      const owner = this.media.owner(user, query);
      await this.media.assertSees(user, owner);
      where = owner;
    }
    const [rows, edits] = await Promise.all([
      this.prisma.client.mediaCollection.findMany({ where: { AND: [where, ...(query.has ? [{ items: { some: { media: { kind: { in: kindsOf(query.has) }, deletedAt: null } } } }] : [])] }, select: COLLECTION_SELECT, orderBy: [{ name: "asc" }, { id: "asc" }] }),
      this.policy.editChecker(user),
    ]);
    return rows.map((row) => present(row, row.createdByUserId === user.id || edits(row)));
  }

  async get(user: AuthenticatedUser, collectionId: string): Promise<MediaCollectionDetail> {
    const row = await this.visible(user, collectionId);
    const canEdit = await this.mayChange(user, row);
    return { ...present(row, canEdit), items: row.items.map(({ media }) => presentMedia(media, false)), uses: await this.media.setsWith(user, { deck: { mediaCollectionId: collectionId } }) };
  }

  async create(user: AuthenticatedUser, { name, shown, mediaIds, ...asked }: CreateMediaCollectionRequest): Promise<MediaCollectionDetail> {
    const owner = this.media.owner(user, asked);
    if (!(await this.policy.canEdit(user, owner))) throw new ForbiddenException(owner.ownerScope === "TEAM" ? "Only the team's admins make its collections" : "Only the organisation's admins make its collections");
    const look = CollectionShownSchema.parse(shown ?? {});
    const holds = [...new Set(mediaIds ?? [])];
    assertFits(await this.kindsIn(owner, holds));
    const { id } = await this.prisma.client.mediaCollection.create({ data: { ...owner, name, shown: look, createdByUserId: user.id, items: { create: holds.map((mediaId, position) => ({ mediaId, position })) } }, select: { id: true } });
    return this.get(user, id);
  }

  async update(user: AuthenticatedUser, collectionId: string, { name, shown, add, remove, order }: UpdateMediaCollectionRequest): Promise<MediaCollectionDetail> {
    const row = await this.changeable(user, collectionId);
    if (add?.length) await this.kindsIn(row, [...new Set(add)]);
    await this.prisma.client.$transaction(async (tx) => {
      // Held while it changes: two people's changes both count.
      await tx.$queryRaw`SELECT id FROM "MediaCollection" WHERE id = ${collectionId} FOR UPDATE`;
      await tx.mediaCollection.update({ where: { id: collectionId }, data: { ...(name && { name }), ...(shown && { shown: CollectionShownSchema.parse(shown) }) } });
      if (!add && !remove && !order) return;
      const items = await tx.mediaCollectionItem.findMany({ where: { collectionId }, orderBy: { position: "asc" }, select: { mediaId: true, media: { select: { deletedAt: true } } } });
      const binned = new Set(items.filter((item) => item.media.deletedAt).map((item) => item.mediaId));
      let next = [...new Set([...items.map((item) => item.mediaId), ...(add ?? [])])].filter((id) => !remove?.includes(id));
      if (order) {
        const place = new Map(order.map((id, index) => [id, index]));
        // One in the bin isn't in the order asked: it keeps following the one it followed.
        const at = new Map<string, number>();
        let last = -1;
        for (const id of next) {
          last = place.get(id) ?? (binned.has(id) ? last : Infinity);
          at.set(id, last);
        }
        next = next.map((id) => ({ id, at: at.get(id)! })).sort((a, b) => (a.at === b.at ? Number(binned.has(a.id)) - Number(binned.has(b.id)) : a.at - b.at)).map((one) => one.id);
      }
      if (add?.length) assertFits((await tx.mediaFile.findMany({ where: { id: { in: next }, deletedAt: null }, select: { kind: true } })).map((one) => one.kind));
      await tx.mediaCollectionItem.deleteMany({ where: { collectionId } });
      await tx.mediaCollectionItem.createMany({ data: next.map((mediaId, position) => ({ collectionId, mediaId, position })) });
    });
    return this.get(user, collectionId);
  }

  async remove(user: AuthenticatedUser, collectionId: string): Promise<void> {
    await this.changeable(user, collectionId);
    await this.prisma.client.mediaCollection.deleteMany({ where: { id: collectionId } });
  }

  /** One put in a set: what's in it, in order, and how it's shown at first. */
  async toUse(user: AuthenticatedUser, collectionId: string): Promise<{ id: string; name: string; shown: CollectionShown; rows: MediaRow[] }> {
    const row = await this.visible(user, collectionId);
    return { id: row.id, name: row.name, shown: shownOf(row), rows: row.items.map((item) => item.media) };
  }

  /** The same, or null when it isn't there or isn't theirs to see. */
  async seen(user: AuthenticatedUser, collectionId: string) {
    return this.toUse(user, collectionId).catch((error: unknown) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
  }

  /** What kind each of these is; refused unless all are in its owner's Media: whoever sees the collection sees what's in it. */
  private async kindsIn({ ownerScope, ownerUserId, ownerTeamId, ownerOrganizationId }: Omit<MediaOwnerRow, "ownerScope"> & { ownerScope: CollectionRow["ownerScope"] }, mediaIds: string[]): Promise<string[]> {
    const found = await this.prisma.client.mediaFile.findMany({ where: { id: { in: mediaIds }, ownerScope, ownerUserId, ownerTeamId, ownerOrganizationId, deletedAt: null }, select: { kind: true } });
    if (found.length < mediaIds.length) throw new BadRequestException("A collection holds what's in the same Media as it");
    return found.map((one) => one.kind);
  }

  private async visible(user: AuthenticatedUser, collectionId: string): Promise<CollectionRow> {
    const row = await this.prisma.client.mediaCollection.findUnique({ where: { id: collectionId }, select: COLLECTION_SELECT });
    if (!row || !(await this.policy.canSeeDeck(user, row))) throw NOT_THERE();
    return row;
  }

  private async mayChange(user: AuthenticatedUser, row: CollectionRow): Promise<boolean> {
    return row.createdByUserId === user.id || (await this.policy.canEdit(user, row));
  }

  private async changeable(user: AuthenticatedUser, collectionId: string): Promise<CollectionRow> {
    const row = await this.visible(user, collectionId);
    if (!(await this.mayChange(user, row))) throw new ForbiddenException("Only its owner's admins and who made it change it");
    return row;
  }
}

function countsOf(kinds: readonly string[]): Record<CollectionPart, number> {
  const counts = { photos: 0, videos: 0, sounds: 0 };
  for (const kind of kinds) counts[COLLECTION_PARTS[kind as MediaKind]] += 1;
  return counts;
}

function assertFits(kinds: readonly string[]): void {
  const counts = countsOf(kinds);
  const over = PARTS.find((part) => counts[part] > COLLECTION_MAX[part]);
  if (over) throw new ConflictException(`A collection holds up to ${COLLECTION_MAX[over]} ${over}`);
}

function present(row: CollectionRow, canEdit: boolean): MediaCollection {
  const media = row.items.map((item) => item.media);
  const sounds = media.filter((one) => one.kind === "sound");
  const seen = media.filter((one) => one.kind !== "sound");
  return {
    id: row.id,
    name: row.name,
    owner: { scope: row.ownerScope as MediaCollection["owner"]["scope"], id: row.ownerTeamId ?? row.ownerOrganizationId, name: row.ownerTeam?.name ?? row.ownerOrganization?.name ?? null },
    shown: shownOf(row),
    counts: countsOf(media.map((one) => one.kind)),
    seconds: sounds.length ? playedFor(sounds) : null,
    first: [...seen, ...sounds].slice(0, FIRST).map((one) => presentMedia(one, false)),
    sets: new Set(row.decks.flatMap((deck) => deck.setlistItems.map((item) => item.setlistId))).size,
    canEdit,
  };
}

/** How long sounds play one after the other, each for its usual part; null when that of one isn't known. */
function playedFor(rows: MediaRow[]): number | null {
  let all = 0;
  for (const row of rows) {
    const { start = 0, end = Infinity } = readMediaUse(row.use) ?? {};
    const stops = Math.min(end, row.seconds ?? Infinity);
    if (!Number.isFinite(stops)) return null;
    all += Math.max(0, stops - start);
  }
  return Math.round(all);
}

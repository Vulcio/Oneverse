import type { Prisma } from "@oneverse/db";
import { deckYouTubePicture, MEDIA_BIN_DAYS, type MediaItem, type MediaKind, MediaUseSchema } from "@oneverse/core";
import { isValidAddress, signAddress } from "../common/utils/signed-address.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { StorageService } from "../storage/storage.service.js";

const DAY_MS = 24 * 60 * 60 * 1000;
/** The end of the next day (UTC): the same address all day, so a picture seen again is in the browser's cache. */
const expiry = (now: number) => (Math.floor(now / DAY_MS) + 2) * DAY_MS;
const apiOrigin = () => new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;

/** Where a browser gets something in Media, or its small picture: signed and expiring, given to who may see it. */
export function mediaUrl(mediaId: string, storageKey: string, now = Date.now()): string {
  const expires = expiry(now);
  const query = new URLSearchParams({ key: storageKey, expires: String(expires), signature: signAddress("media-files", `${mediaId}.${storageKey}`, expires) });
  return `${apiOrigin()}/media/files/${encodeURIComponent(mediaId)}?${query}`;
}

export function isValidMediaSignature(mediaId: string, storageKey: string, expires: string | undefined, given: string | undefined): boolean {
  return isValidAddress("media-files", `${mediaId}.${storageKey}`, expires, given);
}

export const MEDIA_SELECT = {
  id: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  kind: true,
  name: true,
  storageKey: true,
  youtubeId: true,
  mimeType: true,
  filename: true,
  sizeBytes: true,
  width: true,
  height: true,
  seconds: true,
  use: true,
  previewStorageKey: true,
  peaks: true,
  uploadedByUserId: true,
  deletedAt: true,
  deletedByUserId: true,
  createdAt: true,
  ownerTeam: { select: { name: true } },
  ownerOrganization: { select: { name: true } },
  uploadedBy: { select: { displayName: true } },
  deletedBy: { select: { displayName: true } },
} satisfies Prisma.MediaFileSelect;
export type MediaRow = Prisma.MediaFileGetPayload<{ select: typeof MEDIA_SELECT }>;

export const readMediaUse = (value: unknown) => MediaUseSchema.safeParse(value).data ?? null;

export function presentMedia(row: MediaRow, canEdit: boolean): MediaItem {
  return {
    id: row.id,
    kind: row.kind as MediaKind,
    name: row.name,
    owner: { scope: row.ownerScope as MediaItem["owner"]["scope"], id: row.ownerTeamId ?? row.ownerOrganizationId, name: row.ownerTeam?.name ?? row.ownerOrganization?.name ?? null },
    url: row.storageKey ? mediaUrl(row.id, row.storageKey) : null,
    preview: row.youtubeId ? deckYouTubePicture(row.youtubeId) : row.previewStorageKey ? mediaUrl(row.id, row.previewStorageKey) : null,
    peaks: row.peaks,
    youtube: row.youtubeId,
    mimeType: row.mimeType,
    filename: row.filename,
    sizeBytes: row.sizeBytes,
    width: row.width,
    height: row.height,
    seconds: row.seconds,
    use: readMediaUse(row.use),
    addedBy: row.uploadedBy?.displayName ?? null,
    createdAt: row.createdAt.toISOString(),
    canEdit,
    ...(row.deletedAt && { deletedAt: row.deletedAt.toISOString(), deletedBy: row.deletedBy?.displayName ?? null, purgeAt: new Date(row.deletedAt.getTime() + MEDIA_BIN_DAYS * DAY_MS).toISOString() }),
  };
}

/** Deletes some of Media for good; the sets and presentations showing it have a file of their own on the same stored object, which stays for them. */
export async function destroyMedia(prisma: PrismaService, storage: StorageService, rows: { id: string; storageKey: string | null; previewStorageKey: string | null }[]): Promise<void> {
  if (rows.length === 0) return;
  // Only what's still in the bin: one brought back meanwhile stays.
  await prisma.client.mediaFile.deleteMany({ where: { id: { in: rows.map((row) => row.id) }, deletedAt: { not: null } } });
  await storage.deleteUnreferenced(rows.flatMap((row) => [row.storageKey, row.previewStorageKey]).filter((key): key is string => !!key));
}

/** Deletes for good what was put in the bin more than MEDIA_BIN_DAYS ago (the Worker, hourly); how many. */
export async function purgeMediaBin(prisma: PrismaService, storage: StorageService): Promise<number> {
  const expired = await prisma.client.mediaFile.findMany({ where: { deletedAt: { lt: new Date(Date.now() - MEDIA_BIN_DAYS * DAY_MS) } }, select: { id: true, storageKey: true, previewStorageKey: true }, take: 500 });
  await destroyMedia(prisma, storage, expired);
  return expired.length;
}

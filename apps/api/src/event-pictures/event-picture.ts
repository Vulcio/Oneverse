import { createHash } from "node:crypto";
import { MediaPhotoUseSchema, type EventPicture } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";

/** What has a picture (issue #947), by the path the API serves it under. */
export const PICTURED = ["events", "organization-events", "dates", "types"] as const;
export type Pictured = (typeof PICTURED)[number];

export interface PictureRow {
  id: string;
  pictureStorageKey: string | null;
  pictureUse: Prisma.JsonValue;
}
export const PICTURE_SELECT = { id: true, pictureStorageKey: true, pictureUse: true } as const;

/** What a list shows, and what fills a screen (widths; an image is never enlarged). */
const SMALL = 256;
const LARGE = 1536;

/** How it's shown, as it was usually shown in the Media it's from: the crop is made by the server, the focus by whoever cuts its edges. */
export const pictureUseOf = (row: Pick<PictureRow, "pictureUse">) => MediaPhotoUseSchema.safeParse(row.pictureUse ?? {}).data ?? {};

/** Something's own picture. Its address has no signature, as a series' has none: screens and public links show it, and it names this row and these bytes. */
export function ownPicture(kind: Pictured, row: PictureRow | null | undefined): EventPicture | null {
  if (!row?.pictureStorageKey) return null;
  const { crop, focus } = pictureUseOf(row);
  const origin = new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;
  // Kept for ever by browsers: another crop is another address.
  const cut = crop ? `&crop=${createHash("sha256").update(JSON.stringify([crop.l, crop.t, crop.r, crop.b])).digest("hex").slice(0, 8)}` : "";
  const at = (size: number) => `${origin}/event-pictures/${kind}/${row.id}/${row.pictureStorageKey}?size=${size}${cut}`;
  return { small: at(SMALL), large: at(LARGE), ...(focus && { focus }) };
}

/** A series' picture (issue #612), as an event's. */
export const seriesPicture = (series: { avatarUrl: string | null } | null | undefined): EventPicture | null => (series?.avatarUrl ? { small: `${series.avatarUrl}?size=${SMALL}`, large: series.avatarUrl } : null);

/** The stored pictures of some events, their dates and their organisations' events: read before they're deleted, given to deleteUnreferenced() after. */
export async function eventPictureKeys(db: Prisma.TransactionClient, of: { eventId: string } | { organizationEventId: string } | { teamId: string } | { organizationId: string }): Promise<string[]> {
  const event: Prisma.TeamEventWhereInput = "eventId" in of ? { id: of.eventId } : "teamId" in of ? { teamId: of.teamId } : { organizationEvent: "organizationId" in of ? { organizationId: of.organizationId } : { id: of.organizationEventId } };
  const pictureStorageKey = { not: null };
  const select = { pictureStorageKey: true } as const;
  const [events, dates, planned, types] = await Promise.all([
    db.teamEvent.findMany({ where: { AND: [event, { pictureStorageKey }] }, select }),
    db.teamEventDate.findMany({ where: { event, pictureStorageKey }, select }),
    "organizationId" in of ? db.organizationEvent.findMany({ where: { organizationId: of.organizationId, pictureStorageKey }, select }) : "organizationEventId" in of ? db.organizationEvent.findMany({ where: { id: of.organizationEventId, pictureStorageKey }, select }) : [],
    "teamId" in of || "organizationId" in of ? db.teamEventType.findMany({ where: { ...of, pictureStorageKey }, select }) : [],
  ]);
  return [...new Set([...events, ...dates, ...planned, ...types].map((row) => row.pictureStorageKey!))];
}

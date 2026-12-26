import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { type EventDatePicture, type EventPicture } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { ImageService } from "../images/image.service.js";
import { MediaService } from "../media/media.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { announceCalendars } from "../screens/calendar-screens.js";
import { SeriesService } from "../series/series.service.js";
import { StorageService } from "../storage/storage.service.js";
import { detectAvatarImageType } from "../users/avatar-image.js";
import { ownPicture, PICTURE_SELECT, PICTURED, pictureUseOf, seriesPicture, type Pictured, type PictureRow } from "./event-picture.js";

/** What's written on a row: a stored object and how it's shown, or nothing. */
interface Stored {
  pictureStorageKey: string | null;
  pictureUse: Prisma.InputJsonValue | typeof Prisma.DbNull;
}
const NONE: Stored = { pictureStorageKey: null, pictureUse: Prisma.DbNull };
/** An upload, or one of Media's. */
export type PictureFrom = { upload: Buffer } | { mediaId: string };

/**
 * Events' pictures (issue #947): a team's or an organisation's event has one,
 * one of its dates its own, and an event type one for its events without. An
 * upload is made smaller and not counted, as a series' is; one from Media is
 * the same stored object, counted there. Changed by the event's admins.
 */
@Injectable()
export class EventPicturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly images: ImageService,
    private readonly media: MediaService,
    private readonly series: SeriesService,
  ) {}

  /** The picture a date shows, for whoever sees it, and its own and its event's for whoever changes them. */
  async ofDate(user: AuthenticatedUser, eventId: string, date: string): Promise<EventDatePicture> {
    const found = await this.found(user, eventId, date);
    const { event, parts, organizationEvent } = found;
    const [dates, planned, type, canSet] = await Promise.all([
      this.prisma.client.teamEventDate.findMany({ where: { eventId: { in: parts.map((one) => one.id) }, date: day(date) }, select: { ...PICTURE_SELECT, series: { select: { avatarUrl: true } } } }),
      event.organizationEventId ? this.prisma.client.organizationEvent.findUnique({ where: { id: event.organizationEventId }, select: PICTURE_SELECT }) : null,
      this.prisma.client.teamEventType.findFirst({ where: event.organizationEventId ? { organizationEvents: { some: { id: event.organizationEventId } } } : { events: { some: { id: event.id } } }, select: PICTURE_SELECT }),
      this.series.runsEvent(user, found),
    ]);
    const own = ownPicture("dates", dates.find((row) => row.pictureStorageKey));
    const whole = event.organizationEventId ? ownPicture("organization-events", planned) : ownPicture("events", event);
    const sources: [NonNullable<EventDatePicture["from"]>, EventPicture | null][] = [["date", own], ["event", whole], ["series", seriesPicture(dates.find((row) => row.series?.avatarUrl)?.series)], ["type", ownPicture("types", type)]];
    const [from, picture] = sources.find(([, one]) => one) ?? [null, null];
    return { picture, from, date: own, event: whole, repeats: !!event.repeatEveryWeeks, canSet, teamId: organizationEvent ? null : event.teamId, organizationId: organizationEvent?.organizationId ?? null };
  }

  /** A date's own picture, or (`whole`) its event's, every date of it. */
  async setDate(user: AuthenticatedUser, eventId: string, date: string, whole: boolean, from: PictureFrom | null): Promise<EventDatePicture> {
    const found = await this.found(user, eventId, date);
    if (!(await this.series.runsEvent(user, found))) throw new ForbiddenException("Only the event's admins change its picture");
    const { event, parts, organizationEvent } = found;
    const stored = from ? await this.stored(user, from) : NONE;
    const db = this.prisma.client;
    let before: { pictureStorageKey: string | null }[];
    if (!whole) {
      before = await db.teamEventDate.findMany({ where: { eventId: { in: parts.map((one) => one.id) }, date: day(date) }, select: PICTURE_SELECT });
      // An organisation's event: the same on every group's date that day.
      await db.$transaction(parts.map((one) => db.teamEventDate.upsert({ where: { eventId_date: { eventId: one.id, date: day(date) } }, create: { eventId: one.id, date: day(date), ...stored }, update: stored })));
    } else if (event.organizationEventId) {
      before = await db.organizationEvent.findMany({ where: { id: event.organizationEventId }, select: PICTURE_SELECT });
      await db.organizationEvent.update({ where: { id: event.organizationEventId }, data: stored });
    } else {
      before = [event];
      await db.teamEvent.update({ where: { id: event.id }, data: stored });
    }
    await this.replaced(before, stored);
    await announceCalendars(db, organizationEvent ? { organizationId: organizationEvent.organizationId } : { teamId: event.teamId });
    return this.ofDate(user, eventId, date);
  }

  /** An event type's: its events' without one of their own. */
  async setType(user: AuthenticatedUser, typeId: string, from: PictureFrom | null): Promise<{ picture: EventPicture | null }> {
    const type = await this.prisma.client.teamEventType.findUnique({ where: { id: typeId }, select: { ...PICTURE_SELECT, teamId: true, organizationId: true } });
    if (!type) throw new NotFoundException("Event type not found");
    const owner = type.organizationId ? { organizationId: type.organizationId } : { teamId: type.teamId! };
    if (!(await this.series.runsOwner(user, owner))) throw new ForbiddenException("Only its admins change its event types");
    const stored = from ? await this.stored(user, from) : NONE;
    const now = await this.prisma.client.teamEventType.update({ where: { id: typeId }, data: stored, select: PICTURE_SELECT });
    await this.replaced([type], stored);
    await announceCalendars(this.prisma.client, owner);
    return { picture: ownPicture("types", now) };
  }

  /** Only its current picture: keys are content hashes shared with private files. */
  async read(kind: string, id: string, key: string, size: number | undefined): Promise<{ body: Buffer; contentType: string }> {
    if (!PICTURED.includes(kind as Pictured)) throw new NotFoundException("Picture not found");
    const row = await this.row(kind as Pictured, id);
    if (row?.pictureStorageKey !== key) throw new NotFoundException("Picture not found");
    const { crop } = pictureUseOf(row);
    if (crop || (size !== undefined && Number.isFinite(size))) return this.images.resize(key, () => this.storage.get(key), size !== undefined && Number.isFinite(size) ? size : 2048, crop);
    const body = await this.storage.get(key);
    return { body, contentType: detectAvatarImageType(body) ?? "application/octet-stream" };
  }

  private row(kind: Pictured, id: string): Promise<PictureRow | null> {
    const asked = { where: { id }, select: PICTURE_SELECT };
    const db = this.prisma.client;
    if (kind === "events") return db.teamEvent.findUnique(asked);
    if (kind === "organization-events") return db.organizationEvent.findUnique(asked);
    return kind === "dates" ? db.teamEventDate.findUnique(asked) : db.teamEventType.findUnique(asked);
  }

  /** The event a date's id names, for whoever sees it. */
  private async found(user: AuthenticatedUser, eventId: string, date: string) {
    const found = await this.series.eventOf(eventId, date, "A rehearsal has no picture: it's its event's");
    if (!(await this.series.sees(user, found, date))) throw new NotFoundException("Event not found");
    return found;
  }

  private async stored(user: AuthenticatedUser, from: PictureFrom): Promise<Stored> {
    if ("upload" in from) {
      const { body, contentType } = await this.images.normalizePicture(from.upload);
      return { pictureStorageKey: (await this.storage.put(body, contentType)).hash, pictureUse: Prisma.DbNull };
    }
    const [row] = await this.media.toUse(user, [from.mediaId]);
    if (row?.kind !== "picture" || !row.storageKey) throw new BadRequestException("Only a photo of Media can be an event's picture");
    const { crop, focus } = pictureUseOf({ pictureUse: row.use });
    return { pictureStorageKey: row.storageKey, pictureUse: crop || focus ? { ...(crop && { crop }), ...(focus && { focus }) } : Prisma.DbNull };
  }

  private async replaced(before: { pictureStorageKey: string | null }[], now: Stored): Promise<void> {
    const gone = [...new Set(before.flatMap((row) => row.pictureStorageKey ?? []))].filter((key) => key !== now.pictureStorageKey);
    if (gone.length) await this.storage.deleteUnreferenced(gone);
  }
}

const day = (date: string) => new Date(`${date}T00:00:00Z`);

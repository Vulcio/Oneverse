import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import { deckFontsReplaced, SPEAKER_FILE_LIMITS, speakerFileLimit, speakerFileType, speakerLinkEmail, eventDatePath, eventDates, type EventFile, type EventFiles, type Messages, type SpeakerLink, type SpeakerSlides, type SpeakerUploadPage } from "@oneverse/core";
import en from "@oneverse/core/i18n/locales/en";
import fr from "@oneverse/core/i18n/locales/fr";
import { Prisma, type TeamEventFile } from "@oneverse/db";
import type { Request, Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { sendSpeakerLinkEmail } from "../auth/email.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { isValidAddress, signAddress } from "../common/utils/signed-address.js";
import { oneverseUrl, songverseUrl } from "../common/utils/web-apps.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { sendFile } from "../files/send-file.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageQuotaService } from "../storage/storage-quota.service.js";
import { StorageService } from "../storage/storage.service.js";
import { becomesDeck } from "../decks/deck-files.js";
import type { SlidesMade, SlidesReplaced } from "../decks/deck-history.js";
import { DecksService } from "../decks/decks.service.js";
import { hasFeature } from "../features/features.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AvailabilityService } from "./availability.service.js";
import { changesOf, comingDate, dateText, day, timingOf, titleOn } from "./team-events.service.js";

const MESSAGES: Record<string, Messages> = { en, fr };
const HOUR_MS = 60 * 60 * 1000;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Files for an event's date from a speaker without an account (issue #526):
 * the team's admins send them a link, one per place on the line-up, good
 * until the date is over or the place is gone. It opens a page with the date
 * and the files sent through it, nothing else. Whoever sees the date sees them.
 * A presentation is made into a deck of the team's as it arrives (issue
 * #835), as the admin who sent the link would, when they have Oneverse
 * Slides: the speaker looks at its slides, and says they're right.
 */
@Injectable()
export class EventFilesService {
  private readonly logger = new Logger(EventFilesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly quota: StorageQuotaService,
    private readonly availability: AvailabilityService,
    private readonly access: AccessPolicyService,
    private readonly notifications: NotificationsService,
    private readonly decks: DecksService,
  ) {}

  /** A new link for a place, emailed to its speaker; the one sent before stops working. Given back too, to pass on another way. */
  async sendLink(teamId: string, eventId: string, date: string, assignmentId: string, by: string): Promise<SpeakerLink> {
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const place = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date) }, select: { id: true, userId: true, guestName: true, guestEmail: true } });
    if (!place) throw new NotFoundException("Not on the line-up");
    if (place.userId || !place.guestEmail) throw new BadRequestException(["Only someone without an account, with an email, is sent a link"]);
    const token = randomBytes(24).toString("base64url");
    const fresh = { tokenHash: hash(token), sentAt: new Date(), sentById: by };
    await this.prisma.client.teamEventUploadLink.upsert({ where: { assignmentId }, create: { assignmentId, ...fresh }, update: fresh });
    const sender = await this.prisma.client.user.findUnique({ where: { id: by }, select: { locale: true } });
    const locale = sender?.locale && MESSAGES[sender.locale] ? sender.locale : "en";
    const [when] = eventDates(timingOf(event), date, date, changesOf(event));
    const url = `${oneverseUrl() ?? songverseUrl()}/speaker/${token}`;
    const email = speakerLinkEmail({ name: place.guestName ?? "", event: titleOn(event, date), team: event.team.name, startsAt: when!.startsAt, timeZone: event.timeZone }, MESSAGES[locale]!, locale);
    let emailed = false;
    try {
      emailed = (await sendSpeakerLinkEmail(place.guestEmail, { ...email, url })) === "sent";
    } catch {
      // The provider refused it: the admin is told, and has the link to pass on.
    }
    return { url, emailed, sentAt: fresh.sentAt.toISOString() };
  }

  /** The place a link is for, while it's good: its date to come, not cancelled. */
  private async byToken(token: string) {
    const link = await this.prisma.client.teamEventUploadLink.findUnique({
      where: { tokenHash: hash(token) },
      select: { sentBy: { select: { id: true, email: true, isGlobalAdmin: true } }, assignment: { select: { id: true, eventId: true, date: true, guestName: true, status: true, event: { select: { teamId: true } } } } },
    });
    const place = link?.assignment;
    if (!place || place.status === "DECLINED") throw notFound();
    const date = dateText(place.date);
    const event = await comingDate(this.prisma.client, place.event.teamId, place.eventId, date).catch(() => {
      throw notFound();
    });
    return { place, event, date, sentBy: link.sentBy };
  }

  /** GET /public/speaker/:token */
  async page(token: string): Promise<SpeakerUploadPage> {
    const { place, event, date } = await this.byToken(token);
    const [when] = eventDates(timingOf(event), date, date, changesOf(event));
    const files = await this.prisma.client.teamEventFile.findMany({ where: { assignmentId: place.id }, orderBy: { createdAt: "asc" } });
    return { name: place.guestName ?? "", title: titleOn(event, date), team: event.team.name, startsAt: when!.startsAt, endsAt: when!.endsAt, timeZone: event.timeZone, files: await Promise.all(files.map(async (file) => {
        const slides = file.deckId ? await this.decks.slidesState(file.deckId, madeOf(file)) : hasFailed(file) ? ("failed" as const) : undefined;
        return { id: file.id, filename: file.filename, sizeBytes: file.sizeBytes, ...(slides && { slides }), checkedAt: file.checkedAt?.toISOString() ?? null };
      })) };
  }

  /** Before a file is read: the link is good, and there's room for it (one that `replaces` another takes its place). */
  async assertCanSend(token: string, bytes: number, replaces?: string) {
    const found = await this.byToken(token);
    if ((await this.prisma.client.teamEventFile.count({ where: { assignmentId: found.place.id, ...(replaces && { id: { not: replaces } }) } })) >= SPEAKER_FILE_LIMITS.files) throw new ConflictException({ code: "TOO_MANY_FILES", message: `At most ${SPEAKER_FILE_LIMITS.files} files` });
    await this.quota.assertTeamHasRoom(found.place.event.teamId, bytes);
    return found;
  }

  /** A file sent through the link; `replaces`, the one sent before that it corrects, taken back once it's in. */
  async send(token: string, file: UploadedDiskFile | undefined, replaces?: string): Promise<SpeakerUploadPage> {
    if (!file) throw new BadRequestException(["file is needed"]);
    const mimeType = speakerFileType(file.originalname);
    if (!mimeType) throw new BadRequestException({ code: "FILE_TYPE", message: "That kind of file isn't taken" });
    if (file.size > speakerFileLimit(file.originalname)) throw new PayloadTooLargeException(`This file is over ${speakerFileLimit(file.originalname) / 1024 / 1024} MB`);
    const { place, event, date, sentBy } = await this.assertCanSend(token, file.size, replaces);
    const before = replaces ? await this.sentThrough(place.id, replaces) : null;
    const stored = await this.storage.putUpload(file, mimeType);
    const sent = await this.prisma.client.teamEventFile.create({
      data: { eventId: place.eventId, date: day(date), assignmentId: place.id, sentBy: place.guestName ?? "", filename: file.originalname.slice(0, 255), mimeType, sizeBytes: file.size, storageKey: stored.hash, ...(before && { replaces: replacedBy(before) ?? Prisma.DbNull }) },
    });
    if (sentBy) await this.makeSlides({ ...sentBy, isReviewer: false }, place.event.teamId, sent);
    if (before) await this.takenBack(before);
    await this.tellAdmins(place.event.teamId, { by: place.guestName ?? "", event: titleOn(event, date), date, team: event.team.name }, eventDatePath(place.eventId, date));
    return this.page(token);
  }

  /**
   * A presentation just sent made into a deck of the team's (issue #835), as
   * the admin who sent the link: only while they may make one. One that can't
   * be stays a file like the others, and its speaker is told.
   */
  private async makeSlides(maker: AuthenticatedUser, teamId: string, file: TeamEventFile): Promise<void> {
    if (!becomesDeck(file) || !(await hasFeature(this.prisma.client, maker, "slides")) || !(await this.access.canEdit(maker, teamDeck(teamId)))) return;
    try {
      await this.decks.createFromStored(maker, teamId, file, (deckId) => this.claim(file.id, deckId));
    } catch (error) {
      this.logger.warn(`No slides from the speaker's file ${file.id}: ${error instanceof Error ? error.message : String(error)}`);
      await this.prisma.client.teamEventFile.updateMany({ where: { id: file.id, deckId: null }, data: { made: { failed: true } satisfies SlidesMade } });
    }
  }

  /** A file's deck, before its slides are made; false when it has one already, or is gone. */
  private async claim(fileId: string, deckId: string): Promise<boolean> {
    return (await this.prisma.client.teamEventFile.updateMany({ where: { id: fileId, deckId: null }, data: { deckId, made: Prisma.DbNull, checkedAt: null } })).count > 0;
  }

  /** The slides made from one of the speaker's files (issue #835), as they came in: never what the team changed since. */
  async slides(token: string, fileId: string): Promise<SpeakerSlides> {
    const { place } = await this.byToken(token);
    const file = await this.sentThrough(place.id, fileId);
    const made = madeOf(file);
    const deck = file.deckId && made && "revision" in made ? await this.decks.atRevision(file.deckId, made.revision) : null;
    if (!deck || !made || !("revision" in made)) throw new NotFoundException("No slides to look at");
    return { ...deck, fonts: deckFontsReplaced(deck.document).map((use) => use.name), leftOut: made.leftOut ?? {} };
  }

  /** Its slides look right, its speaker says (issue #835). */
  async check(token: string, fileId: string): Promise<SpeakerUploadPage> {
    const { place } = await this.byToken(token);
    const file = await this.sentThrough(place.id, fileId);
    const made = madeOf(file);
    if (!file.deckId || !made || "failed" in made) throw new ConflictException("Its slides aren't ready");
    await this.prisma.client.teamEventFile.updateMany({ where: { id: file.id, deckId: file.deckId, checkedAt: null }, data: { checkedAt: new Date() } });
    return this.page(token);
  }

  private async sentThrough(assignmentId: string, fileId: string): Promise<TeamEventFile> {
    const file = await this.prisma.client.teamEventFile.findFirst({ where: { id: fileId, assignmentId } });
    if (!file) throw new NotFoundException("No such file");
    return file;
  }

  /** The team's admins, told once for the files someone sends together: again only for one sent an hour later, or once they've read it. */
  private async tellAdmins(teamId: string, data: { by: string; event: string; date: string; team: string }, url: string) {
    const admins = await this.access.teamAdminIds(teamId);
    const recent = await this.prisma.client.notification.findMany({
      where: { userId: { in: admins }, kind: "SPEAKER_FILES", url, readAt: null, createdAt: { gte: new Date(Date.now() - HOUR_MS) }, data: { path: ["by"], equals: data.by } },
      select: { userId: true },
    });
    const told = new Set(recent.map((row) => row.userId));
    await this.notifications.notify(admins.filter((userId) => !told.has(userId)).map((userId) => ({ userId, kind: "SPEAKER_FILES" as const, data, url, teamId })));
  }

  /** One of the files sent through this link, taken back. */
  async takeBack(token: string, fileId: string): Promise<SpeakerUploadPage> {
    const { place } = await this.byToken(token);
    await this.takenBack(await this.sentThrough(place.id, fileId));
    return this.page(token);
  }

  /** Gone, and the deck made from it unless the team uses it already: changed since, or in a set. */
  private async takenBack(file: TeamEventFile): Promise<void> {
    await this.delete(file);
    const made = madeOf(file);
    if (file.deckId) await this.decks.removeUntouched(file.deckId, made && "revision" in made ? made.revision : 0);
  }

  /** Whether a deck was made from a file sent for one of a set's dates (issue #886): who edits the set puts it there, on the speaker's team or not. */
  async isForSet(viewer: AuthenticatedUser, setlistId: string, deckId: string): Promise<boolean> {
    if (!(await this.prisma.client.teamEventFile.findFirst({ where: { deckId }, select: { id: true } }))) return false;
    const files = await this.list(viewer, { setlistId }).catch((error: unknown) => {
      if (error instanceof NotFoundException) return { files: [] };
      throw error;
    });
    return files.files.some((file) => file.forSet === deckId);
  }

  /** A date's files for whoever sees the date, or a set's: its dates'. An organisation's event is one date, whichever team the speaker is on. */
  async list(viewer: AuthenticatedUser, of: { eventId: string; date: string } | { setlistId: string }): Promise<EventFiles> {
    const dates = "setlistId" in of ? (await this.prisma.client.teamEventDate.findMany({ where: { setlistId: of.setlistId }, select: { eventId: true, date: true } })).map((row) => ({ eventId: row.eventId, date: dateText(row.date) })) : [of];
    const seen = (await Promise.all(dates.map(async (one) => ((await this.sees(viewer.id, one.eventId, one.date)) ? one : null)))).filter((one) => one !== null);
    if (seen.length === 0) throw new NotFoundException("No such date on your calendar");
    const files = await this.prisma.client.teamEventFile.findMany({
      where: { OR: await Promise.all(seen.map(async (one) => ({ eventId: { in: await this.partsOf(viewer, one.eventId) }, date: day(one.date) }))) },
      include: { event: { select: { teamId: true } } },
      orderBy: { createdAt: "asc" },
    });
    const slides = files.length > 0 && (await hasFeature(this.prisma.client, viewer, "slides"));
    const may = new Map(
      await Promise.all(
        [...new Set(files.map((file) => file.event.teamId))].map(async (teamId) => {
          const [remove, makeDecks, seeDecks] = await Promise.all([this.access.runsTeam(viewer, teamId), slides && this.access.canEdit(viewer, teamDeck(teamId)), slides && this.access.canSeeDeck(viewer, teamDeck(teamId))]);
          return [teamId, { remove, makeDecks, seeDecks }] as const;
        }),
      ),
    );
    return { files: files.map((file) => ({ ...view(file, may.get(file.event.teamId)!), ...("setlistId" in of && slides && file.deckId && isReady(file) && { forSet: file.deckId }) })) };
  }

  /** The deck made from a speaker's PDF, PowerPoint or HTML presentation (issue #829), the team's: made now, else the one made before. */
  async makeDeck(viewer: AuthenticatedUser, fileId: string): Promise<{ deckId: string }> {
    const file = await this.prisma.client.teamEventFile.findUnique({ where: { id: fileId }, include: { event: { select: { teamId: true } } } });
    if (!file || !(await this.sees(viewer.id, file.eventId, dateText(file.date)))) throw new NotFoundException("No such file");
    if (!(await this.access.canEdit(viewer, teamDeck(file.event.teamId)))) throw new ForbiddenException("Only the team's admins make presentations for it");
    if (file.deckId) return { deckId: file.deckId };
    const made = await this.decks.createFromStored(viewer, file.event.teamId, file, (deckId) => this.claim(fileId, deckId));
    if (made) return { deckId: made };
    // Another admin pressed it at the same time, or the file was removed.
    const now = await this.prisma.client.teamEventFile.findUnique({ where: { id: fileId }, select: { deckId: true } });
    if (!now?.deckId) throw new NotFoundException("No such file");
    return { deckId: now.deckId };
  }

  async remove(viewer: AuthenticatedUser, fileId: string): Promise<void> {
    const file = await this.prisma.client.teamEventFile.findUnique({ where: { id: fileId }, include: { event: { select: { teamId: true } } } });
    if (!file || !(await this.sees(viewer.id, file.eventId, dateText(file.date)))) throw new NotFoundException("No such file");
    if (!(await this.access.runsTeam(viewer, file.event.teamId))) throw new ForbiddenException("Only the team's admins remove its files");
    await this.delete(file);
  }

  /** GET /event-files/:id/content: at its signed address. */
  async sendContent(fileId: string, expires: string | undefined, signature: string | undefined, req: Request, res: Response): Promise<void> {
    const file = await this.prisma.client.teamEventFile.findUnique({ where: { id: fileId } });
    if (!file || !isValidAddress("event-files", `${file.id}.${file.storageKey}`, expires, signature)) throw new NotFoundException("No such file");
    await sendFile(this.storage, file, req, res, "inline");
  }

  private async sees(userId: string, eventId: string, date: string): Promise<boolean> {
    return this.availability.myDate(userId, eventId, date).then(
      () => true,
      (error: unknown) => {
        if (error instanceof NotFoundException) return false;
        throw error;
      },
    );
  }

  /** The events that are the same one for people: an organisation's, one per group it needs - but a hidden team's (issue #664), which only its own see. */
  private async partsOf(viewer: AuthenticatedUser, eventId: string): Promise<string[]> {
    const event = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, select: { organizationEvent: { select: { id: true, organizationId: true } } } });
    if (!event?.organizationEvent) return [eventId];
    const hidden = await this.access.hiddenTeamIds(viewer, event.organizationEvent.organizationId);
    return (await this.prisma.client.teamEvent.findMany({ where: { organizationEventId: event.organizationEvent.id }, select: { id: true, teamId: true } })).filter((one) => !hidden.has(one.teamId)).map((one) => one.id);
  }

  private async delete(file: Pick<TeamEventFile, "id" | "storageKey">): Promise<void> {
    await this.prisma.client.teamEventFile.delete({ where: { id: file.id } });
    await this.storage.deleteUnreferenced([file.storageKey]);
  }
}

const notFound = () => new NotFoundException({ code: "SPEAKER_LINK_OVER", message: "This link doesn't work any more" });

/** What became of the deck made from a file (issue #835); null while its slides are being made, or when none was. */
const madeOf = (file: TeamEventFile) => file.made as SlidesMade | null;
const isReady = (file: TeamEventFile) => {
  const made = madeOf(file);
  return !!made && "revision" in made;
};
/** What a file sent to correct this one takes the place of (issue #886): its deck, or the one it was itself to replace and hasn't. */
const replacedBy = (file: TeamEventFile): SlidesReplaced | null => {
  const made = madeOf(file);
  return (file.replaces as SlidesReplaced | null) ?? (file.deckId && made && "revision" in made ? { deckId: file.deckId, revision: made.revision } : null);
};
const hasFailed = (file: TeamEventFile) => {
  const made = madeOf(file);
  return !!made && "failed" in made;
};

/** Whose a deck made from a team's file is. */
const teamDeck = (teamId: string) => ({ ownerScope: "TEAM" as const, ownerUserId: null, ownerTeamId: teamId });

function view(file: TeamEventFile, may: { remove: boolean; makeDecks: boolean; seeDecks: boolean }): EventFile {
  // The end of the next hour at least: long enough to open it, and the page asks again.
  const expires = (Math.floor(Date.now() / HOUR_MS) + 2) * HOUR_MS;
  const query = new URLSearchParams({ expires: String(expires), signature: signAddress("event-files", `${file.id}.${file.storageKey}`, expires) });
  const origin = new URL(process.env.AUTH_URL ?? "http://localhost:3001").origin;
  return { id: file.id, filename: file.filename, mimeType: file.mimeType, sizeBytes: file.sizeBytes, sentBy: file.sentBy, createdAt: file.createdAt.toISOString(), url: `${origin}/event-files/${encodeURIComponent(file.id)}/content?${query}`, canRemove: may.remove, canMakeDeck: may.makeDecks && !file.deckId && becomesDeck(file), ...(file.deckId && may.seeDecks && { deckId: file.deckId }), checkedAt: file.checkedAt?.toISOString() ?? null };
}

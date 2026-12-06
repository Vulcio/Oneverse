import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { addDays, eventDatePath, eventDates, LEAD, localDate, REHEARSAL_DAYS_BEFORE_MAX, type DateRehearsals, type NotificationKind, type RehearsalOnDate } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { awaitingApproval, syncApprovals } from "../locations/booking-approvals.js";
import { eventClashes, refuseClashes } from "../locations/bookings.js";
import { eventLocation, eventRooms, roomsOnCreate, roomsOnUpdate } from "../locations/locations.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { PlanRehearsalDto, UpdateRehearsalDto } from "./dto/team-events.dto.js";
import { signedUpFor, signupKey } from "./signups.js";
import { changesOf, dateText, day, rehearsalDatesOf, timingOf, withDates, type EventRow } from "./team-events.service.js";

type Parent = EventRow & { team: { id: string; name: string; rehearsals: boolean } };

/**
 * Rehearsals planned date by date (issue #635), in a team that rehearses:
 * the date's leaders (its LEAD place) and the team's admins add, change and
 * cancel them; the people signed up for the date (its line-up) are invited,
 * told, and say whether they come - information for the planners, never a
 * change to the line-up. The team's usual rehearsal (a rehearsal for every
 * date, issue #235) is where a date starts: changed for one date, it becomes
 * that date's own, and the usual one is left out there.
 */
@Injectable()
export class RehearsalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly access: AccessPolicyService,
  ) {}

  /** The event (not a rehearsal) and its date, in a team that rehearses. */
  private async parentDate(eventId: string, date: string, teamId?: string): Promise<{ parent: Parent; title: string; cancelled: boolean }> {
    const parent = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, include: { ...withDates, team: { select: { id: true, name: true, rehearsals: true } } } });
    if (!parent || parent.rehearsalForId || (teamId && parent.teamId !== teamId)) throw new NotFoundException("Event not found");
    if (!parent.team.rehearsals) throw new NotFoundException("The team doesn't rehearse: turn Rehearsals on in its calendar");
    const [shown] = eventDates(timingOf(parent), date, date, changesOf(parent));
    if (!shown) throw new NotFoundException("The event isn't on that date");
    return { parent, title: shown.title || parent.title, cancelled: shown.cancelled };
  }

  private async invited(eventId: string, date: string): Promise<string[]> {
    return (await signedUpFor(this.prisma.client, [{ eventId, date }])).get(signupKey(eventId, date)) ?? [];
  }

  /** The team's admins (or its organisation's) and the date's leaders plan its rehearsals. */
  private async plans(user: AuthenticatedUser, parent: Parent, date: string): Promise<boolean> {
    if (await this.access.runsTeam(user, parent.teamId)) return true;
    return !!(await this.prisma.client.teamEventAssignment.findFirst({ where: { eventId: parent.id, date: day(date), partKey: LEAD, userId: user.id, status: { not: "DECLINED" } }, select: { id: true } }));
  }

  /** A date's rehearsals, for the team's members, whoever runs it, and those invited. */
  async forDate(user: AuthenticatedUser, eventId: string, date: string): Promise<DateRehearsals> {
    const found = await this.parentDate(eventId, date);
    const invited = await this.invited(eventId, date);
    const canPlan = await this.plans(user, found.parent, date);
    if (!canPlan && !invited.includes(user.id) && !(await this.access.seesTeam(user, found.parent.teamId))) throw new NotFoundException("Event not found");
    return this.block(user.id, found, date, canPlan, invited);
  }

  /** The rehearsals of the dates a set was made for (an organisation's date: each group's that rehearses), those the viewer sees. */
  async forSet(user: AuthenticatedUser, setlistId: string): Promise<DateRehearsals[]> {
    const rows = await this.prisma.client.teamEventDate.findMany({ where: { setlistId, event: { rehearsalForId: null, team: { rehearsals: true } } }, select: { eventId: true, date: true } });
    const out: DateRehearsals[] = [];
    for (const row of rows) {
      try {
        out.push(await this.forDate(user, row.eventId, dateText(row.date)));
      } catch (error) {
        if (!(error instanceof NotFoundException)) throw error;
      }
    }
    return out;
  }

  private async block(userId: string, found: { parent: Parent; title: string }, date: string, canPlan: boolean, invited: string[]): Promise<DateRehearsals> {
    const { parent } = found;
    const rehearsals = await this.prisma.client.teamEvent.findMany({ where: { rehearsalForId: parent.id, OR: [{ rehearsalForDate: null }, { rehearsalForDate: day(date) }] }, include: withDates });
    const dates = rehearsals.flatMap((rehearsal) =>
      rehearsalDatesOf(rehearsal, parent, addDays(date, -REHEARSAL_DAYS_BEFORE_MAX), date)
        .filter((one) => one.forDate === date)
        .map((one) => ({ rehearsal, one })),
    );
    const replies = await this.prisma.client.rehearsalReply.findMany({ where: { eventId: { in: rehearsals.map((one) => one.id) }, forDate: day(date) }, include: { user: { select: { displayName: true } } }, orderBy: { updatedAt: "asc" } });
    const setlistId = parent.dates.find((row) => dateText(row.date) === date)?.setlist?.id ?? null;
    const names = new Map((await this.prisma.client.user.findMany({ where: { id: { in: invited } }, select: { id: true, displayName: true } })).map((one) => [one.id, one.displayName]));
    const replied = new Set<string>();
    const shown: RehearsalOnDate[] = dates
      .map(({ rehearsal, one }) => {
        const theirs = replies.filter((reply) => reply.eventId === rehearsal.id);
        if (!one.cancelled) theirs.forEach((reply) => replied.add(reply.userId));
        return {
          id: rehearsal.id,
          usual: !rehearsal.rehearsalForDate,
          date: one.date,
          startTime: one.startTime,
          durationMinutes: rehearsal.durationMinutes,
          startsAt: one.startsAt,
          endsAt: one.endsAt,
          place: rehearsal.place,
          locationId: rehearsal.locationId,
          rooms: rehearsal.rooms,
          awaitingApproval: awaitingApproval(rehearsal.bookingApprovals),
          address: rehearsal.address,
          note: rehearsal.note,
          cancelled: one.cancelled,
          myReply: theirs.find((reply) => reply.userId === userId)?.coming ?? null,
          coming: theirs.filter((reply) => reply.coming).map((reply) => reply.user.displayName),
          notComing: theirs.filter((reply) => !reply.coming).map((reply) => reply.user.displayName),
        };
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    const usual = rehearsals.find((one) => !one.rehearsalForDate);
    return {
      teamId: parent.teamId,
      teamName: parent.team.name,
      eventId: parent.id,
      date,
      title: found.title,
      timeZone: parent.timeZone,
      canPlan,
      invited: invited.includes(userId),
      invitedCount: invited.length,
      noReply: invited.filter((id) => !replied.has(id)).map((id) => names.get(id) ?? "").filter(Boolean),
      setlistId,
      usual: usual ? { daysBefore: usual.daysBefore ?? 0, startTime: usual.startTime, durationMinutes: usual.durationMinutes } : null,
      rehearsals: shown,
    };
  }

  /** A planner's change, checked: the date not over, the day before it by up to two weeks. */
  private async planning(user: AuthenticatedUser, teamId: string, eventId: string, date: string) {
    const found = await this.parentDate(eventId, date, teamId);
    if (found.cancelled) throw new BadRequestException(["That date is cancelled"]);
    if (date < localDate(new Date(), found.parent.timeZone)) throw new BadRequestException(["That date is over"]);
    if (!(await this.plans(user, found.parent, date))) throw new ForbiddenException("Only the date's leaders and the team's admins plan its rehearsals");
    return found;
  }

  private checkDay(parent: Parent, date: string, on: string) {
    if (on > date || on < addDays(date, -REHEARSAL_DAYS_BEFORE_MAX)) throw new BadRequestException([`date must be the event's date or up to ${REHEARSAL_DAYS_BEFORE_MAX} days before`]);
    if (on < localDate(new Date(), parent.timeZone)) throw new BadRequestException(["date must not be over"]);
  }

  async plan(user: AuthenticatedUser, teamId: string, eventId: string, date: string, dto: PlanRehearsalDto): Promise<DateRehearsals> {
    const found = await this.planning(user, teamId, eventId, date);
    const { parent } = found;
    this.checkDay(parent, date, dto.date);
    const location = dto.locationId ? await eventLocation(this.prisma, { teamId }, dto.locationId) : null;
    const rooms = roomsOnCreate(await eventRooms(this.prisma, location?.id ?? null, dto.roomIds));
    const made = await this.prisma.client.$transaction(async (tx) => {
      const row = await tx.teamEvent.create({
      data: {
        teamId,
        title: parent.title,
        date: day(dto.date),
        startTime: dto.startTime,
        durationMinutes: dto.durationMinutes ?? 90,
        timeZone: parent.timeZone,
        place: dto.place || location?.name || null,
        locationId: location?.id ?? null,
        rooms,
        address: dto.address || null,
        note: dto.note || null,
        rehearsalForId: parent.id,
        rehearsalForDate: day(date),
        leaders: 0,
        withSet: false,
        createdByUserId: user.id,
      },
      });
      await this.book(tx, row.id, user.id);
      return row;
    });
    await this.tell(user.id, found, date, "REHEARSAL_PLANNED", made);
    return this.block(user.id, found, date, true, await this.invited(eventId, date));
  }

  /** The usual rehearsal changed for one date becomes that date's own (the usual one replaced there); the replies stay when its day and time do. */
  async update(user: AuthenticatedUser, teamId: string, eventId: string, date: string, rehearsalId: string, dto: UpdateRehearsalDto): Promise<DateRehearsals> {
    const found = await this.planning(user, teamId, eventId, date);
    const { parent } = found;
    const rehearsal = await this.rehearsalOf(parent, date, rehearsalId);
    const [was] = rehearsalDatesOf(rehearsal, parent, addDays(date, -REHEARSAL_DAYS_BEFORE_MAX), date).filter((one) => one.forDate === date);
    if (!was || was.cancelled) throw new BadRequestException(["That rehearsal is cancelled: plan another"]);
    const on = dto.date ?? was.date;
    this.checkDay(parent, date, on);
    const location = dto.locationId ? await eventLocation(this.prisma, { teamId }, dto.locationId) : null;
    const place = dto.place === undefined ? (location && location.id !== rehearsal.locationId ? location.name : rehearsal.place) : dto.place;
    const locationId = dto.locationId === undefined ? rehearsal.locationId : (location?.id ?? null);
    // Its rooms: those sent, none on another venue, else the ones it had (the usual one's, for a date's own).
    const roomIds = (await eventRooms(this.prisma, locationId, dto.roomIds, locationId !== rehearsal.locationId)) ?? rehearsal.rooms.map((room) => room.id);
    const data = {
      date: day(on),
      startTime: dto.startTime ?? was.startTime,
      durationMinutes: dto.durationMinutes ?? rehearsal.durationMinutes,
      place: place || null,
      locationId,
      address: dto.address === undefined ? rehearsal.address : dto.address || null,
      note: dto.note === undefined ? rehearsal.note : dto.note || null,
    };
    const roomsChanged = roomIds.join() !== rehearsal.rooms.map((room) => room.id).join();
    const moved = on !== was.date || data.startTime !== was.startTime;
    const changed = moved || roomsChanged || data.place !== rehearsal.place || data.address !== rehearsal.address || data.durationMinutes !== rehearsal.durationMinutes;
    const saved = await this.prisma.client.$transaction(async (tx) => {
      if (rehearsal.rehearsalForDate) {
        if (moved) await tx.rehearsalReply.deleteMany({ where: { eventId: rehearsal.id } });
        const row = await tx.teamEvent.update({ where: { id: rehearsal.id }, data: { ...data, rooms: roomsOnUpdate(roomIds) } });
        await this.book(tx, row.id, user.id);
        return row;
      }
      const own = await tx.teamEvent.create({
        data: { ...data, rooms: roomsOnCreate(roomIds), teamId, title: rehearsal.title, timeZone: rehearsal.timeZone, callMinutes: rehearsal.callMinutes, rehearsalForId: parent.id, rehearsalForDate: day(date), leaders: 0, withSet: false, createdByUserId: user.id },
      });
      await tx.teamEventDate.upsert({ where: { eventId_date: { eventId: rehearsal.id, date: day(date) } }, create: { eventId: rehearsal.id, date: day(date), replaced: true }, update: { replaced: true, cancelled: false } });
      if (!moved) await tx.rehearsalReply.updateMany({ where: { eventId: rehearsal.id, forDate: day(date) }, data: { eventId: own.id } });
      else await tx.rehearsalReply.deleteMany({ where: { eventId: rehearsal.id, forDate: day(date) } });
      // Booked after the usual one is replaced there: its own rooms on that day aren't a clash.
      await this.book(tx, own.id, user.id);
      return own;
    });
    if (changed) await this.tell(user.id, found, date, "REHEARSAL_CHANGED", saved);
    return this.block(user.id, found, date, true, await this.invited(eventId, date));
  }

  /** Cancelled: this date's own goes; the usual one is cancelled for this date only. */
  async cancel(user: AuthenticatedUser, teamId: string, eventId: string, date: string, rehearsalId: string): Promise<DateRehearsals> {
    const found = await this.planning(user, teamId, eventId, date);
    const rehearsal = await this.rehearsalOf(found.parent, date, rehearsalId);
    const [was] = rehearsalDatesOf(rehearsal, found.parent, addDays(date, -REHEARSAL_DAYS_BEFORE_MAX), date).filter((one) => one.forDate === date);
    if (rehearsal.rehearsalForDate) await this.prisma.client.teamEvent.delete({ where: { id: rehearsal.id } });
    else {
      await this.prisma.client.teamEventDate.upsert({ where: { eventId_date: { eventId: rehearsal.id, date: day(date) } }, create: { eventId: rehearsal.id, date: day(date), cancelled: true }, update: { cancelled: true } });
      await this.prisma.client.rehearsalReply.deleteMany({ where: { eventId: rehearsal.id, forDate: day(date) } });
    }
    if (was && !was.cancelled) await this.tell(user.id, found, date, "REHEARSAL_CANCELLED", { ...rehearsal, date: day(was.date), startTime: was.startTime });
    return this.block(user.id, found, date, true, await this.invited(eventId, date));
  }

  /** One says whether one comes: those invited only. */
  async reply(user: AuthenticatedUser, teamId: string, eventId: string, date: string, rehearsalId: string, coming: boolean): Promise<DateRehearsals> {
    const found = await this.parentDate(eventId, date, teamId);
    const invited = await this.invited(eventId, date);
    if (!invited.includes(user.id)) throw new ForbiddenException("Only the people on the date's line-up reply to its rehearsals");
    const rehearsal = await this.rehearsalOf(found.parent, date, rehearsalId);
    const [one] = rehearsalDatesOf(rehearsal, found.parent, addDays(date, -REHEARSAL_DAYS_BEFORE_MAX), date).filter((shown) => shown.forDate === date);
    if (!one || one.cancelled) throw new BadRequestException(["That rehearsal is cancelled"]);
    await this.prisma.client.rehearsalReply.upsert({
      where: { eventId_forDate_userId: { eventId: rehearsal.id, forDate: day(date), userId: user.id } },
      create: { eventId: rehearsal.id, forDate: day(date), userId: user.id, coming },
      update: { coming },
    });
    return this.block(user.id, found, date, await this.plans(user, found.parent, date), invited);
  }

  /** Its rooms and resources booked (issue #565): a room taken then refuses the change; one that needs approval is asked for. */
  private async book(tx: Prisma.TransactionClient, eventId: string, userId: string) {
    refuseClashes(await eventClashes(tx, { teamEventId: eventId }));
    await syncApprovals(tx, { teamEventId: eventId }, userId);
  }

  /** One of the date's rehearsals: the usual one, or this date's own. */
  private async rehearsalOf(parent: Parent, date: string, rehearsalId: string): Promise<EventRow> {
    const rehearsal = await this.prisma.client.teamEvent.findFirst({ where: { id: rehearsalId, rehearsalForId: parent.id, OR: [{ rehearsalForDate: null }, { rehearsalForDate: day(date) }] }, include: withDates });
    if (!rehearsal) throw new NotFoundException("Rehearsal not found");
    return rehearsal;
  }

  /** Those invited told (not whoever did it, nor, for a change, those who said they can't come). */
  private async tell(by: string, found: { parent: Parent; title: string }, date: string, kind: NotificationKind, rehearsal: { id: string; date: Date; startTime: string; place: string | null }) {
    const { parent } = found;
    const notComing = kind === "REHEARSAL_PLANNED" ? new Set<string>() : new Set((await this.prisma.client.rehearsalReply.findMany({ where: { eventId: rehearsal.id, forDate: day(date), coming: false }, select: { userId: true } })).map((row) => row.userId));
    const people = (await this.invited(parent.id, date)).filter((userId) => !notComing.has(userId));
    await this.notifications.notify(
      people.map((userId) => ({
        userId,
        kind,
        data: { event: found.title, date: dateText(rehearsal.date), startTime: rehearsal.startTime, team: parent.team.name, ...(rehearsal.place ? { place: rehearsal.place } : {}) },
        url: eventDatePath(parent.id, date),
        teamId: parent.teamId,
      })),
      by,
    );
  }
}

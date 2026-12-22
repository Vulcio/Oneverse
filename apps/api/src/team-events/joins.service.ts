import { ConflictException, ForbiddenException, Injectable } from "@nestjs/common";
import { eventDatePath, LEAD, partKey, type EventJoinRequest, type NotificationKind } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { leadersOn, offerWaits } from "./signups.js";
import { comingDate, dateText, day, partsOf, refuseWhenFull, TeamEventsService, titleOn, type EventWithTeam } from "./team-events.service.js";

/** What confirming someone takes in: whether they lead, and the positions their team has its admins confirm (issue #559). */
type Accepting = { leading: boolean; offers: boolean };

/**
 * Joining that waits to be confirmed (issue #788), on an event that says so:
 * someone who joins, or offers to take a place, has asked - they're not on
 * the date (signedUpFor, peopleOn) until one of the team's admins or the
 * date's leaders confirms. A team admin is in at once, and so is whoever an
 * admin puts on the line-up; asking to lead waits for an admin alone, so
 * that nobody lets themselves in by leading.
 */
@Injectable()
export class JoinsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly events: TeamEventsService,
    private readonly access: AccessPolicyService,
  ) {}

  /** Whether someone runs the team (its admins, its organisation's, a server admin), by their id. */
  async runs(userId: string, teamId: string): Promise<boolean> {
    const user = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { id: true, isGlobalAdmin: true } });
    return !!user && this.access.runsTeam(user, teamId);
  }

  /** Whether someone joining a date now would wait, or waits already: not one who's on it, nor one who runs the team. */
  async waits(event: { id: string; teamId: string; joinSupervised: boolean }, date: string, userId: string): Promise<boolean> {
    const where = { eventId: event.id, date: day(date), userId };
    const answer = await this.prisma.client.teamEventAnswer.findFirst({ where, select: { answer: true, waiting: true } });
    if (answer?.answer === "AVAILABLE" ? !answer.waiting : !event.joinSupervised) return false;
    if (await this.runs(userId, event.teamId)) return false;
    // On its line-up already: put there by an admin, or confirmed on it before.
    const places = await this.prisma.client.teamEventAssignment.findMany({ where: { ...where, status: { not: "DECLINED" } }, select: { userId: true, assignedByUserId: true, status: true } });
    return places.every(offerWaits);
  }

  /** The team's admins and the date's leaders are told someone asks to join. */
  async tellAsked(event: EventWithTeam, date: string, userId: string): Promise<void> {
    const [admins, leaders, user] = await Promise.all([
      this.access.teamAdminIds(event.teamId),
      leadersOn(this.prisma.client, event.id, date),
      this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
    ]);
    const data = { event: titleOn(event, date), date, team: event.team.name, by: user?.displayName ?? "" };
    await this.notifications.notify([...new Set([...admins, ...leaders])].map((one) => ({ userId: one, kind: "JOIN_TO_CONFIRM" as const, data, url: eventDatePath(event.id, date), teamId: event.teamId })), userId);
  }

  /** A guest with an account (not in the team) sees the date's set, read-only, as a guest of it. */
  async letSeeSet(teamId: string, eventId: string, date: string, userId: string): Promise<void> {
    const { setlistId } = await this.events.ensureDateSet(teamId, eventId, date);
    if (setlistId) await this.prisma.client.setlistGuest.upsert({ where: { setlistId_userId: { setlistId, userId } }, create: { setlistId, userId }, update: {} });
  }

  /**
   * Someone who asked is on the date: no longer waiting, and the places they
   * offered to take are theirs, but those `accepting` leaves for an admin.
   * False when they weren't waiting (any more).
   */
  async accept(client: Prisma.TransactionClient, event: EventWithTeam, date: string, userId: string, accepting: Accepting): Promise<boolean> {
    const where = { eventId: event.id, date: day(date), userId };
    const { count } = await client.teamEventAnswer.updateMany({ where: { ...where, waiting: true }, data: { waiting: false } });
    if (count === 0) return false;
    // A guest's answer is only their asking: their place says the rest.
    const member = await client.teamMembership.count({ where: { teamId: event.teamId, userId } });
    if (member === 0) await client.teamEventAnswer.deleteMany({ where });
    const offers = (await client.teamEventAssignment.findMany({ where: { ...where, status: "PENDING" } })).filter(offerWaits);
    const parts = partsOf(event, date);
    const confirmed = accepting.offers ? new Set<string>() : new Set((await client.team.findMany({ where: { id: { in: parts.flatMap((part) => part.openTo ?? []) }, confirmOffers: true }, select: { id: true } })).map((team) => team.id));
    const theirs = offers.filter((offer) => {
      if (offer.partKey === LEAD) return accepting.leading;
      return !parts.find((part) => partKey(part) === offer.partKey)?.openTo?.some((id) => confirmed.has(id));
    });
    await client.teamEventAssignment.updateMany({ where: { id: { in: theirs.map((offer) => offer.id) } }, data: { status: "ACCEPTED", respondedAt: new Date() } });
    return true;
  }

  /** Someone who asked takes it back, or is declined: the places they offered to take go too. */
  async takeBack(client: Prisma.TransactionClient, eventId: string, date: string, userId: string): Promise<void> {
    await client.teamEventAssignment.deleteMany({ where: { eventId, date: day(date), userId, assignedByUserId: userId, status: "PENDING" } });
  }

  /** Refused unless `by` may answer this person: whoever runs the team, or a leader of the date when they don't ask to lead. */
  private async mayAnswer(event: EventWithTeam, date: string, userId: string, by: Viewer): Promise<{ runs: boolean }> {
    if (await this.access.runsTeam(by, event.teamId)) return { runs: true };
    if (by.id === userId || !(await leadersOn(this.prisma.client, event.id, date)).includes(by.id)) throw new ForbiddenException("Only the team's admins and the date's leaders confirm who joins");
    const lead = await this.prisma.client.teamEventAssignment.findFirst({ where: { eventId: event.id, date: day(date), userId, partKey: LEAD, status: { not: "DECLINED" } } });
    if (lead) throw new ForbiddenException("Only the team's admins confirm who leads");
    return { runs: false };
  }

  /**
   * Someone who asked to join is confirmed: they're told, and on the date.
   * `leading`: with the leading place they asked for (an admin's to give).
   * Refused when the team has all its people, or someone answered them first.
   */
  async confirm(teamId: string, eventId: string, date: string, userId: string, by: Viewer, leading = true): Promise<void> {
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const { runs } = await this.mayAnswer(event, date, userId, by);
    try {
      await this.prisma.client.$transaction(
        async (tx) => {
          const asked = await tx.teamEventAnswer.count({ where: { eventId, date: day(date), userId, waiting: true } });
          if (asked === 0) throw new ConflictException("They're no longer waiting: someone answered them, or they took it back");
          await refuseWhenFull(tx, event, date, userId);
          await this.accept(tx, event, date, userId, { leading: runs && leading, offers: runs });
        },
        { isolationLevel: "Serializable" },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new ConflictException("Someone answered at the same time: try again");
      throw error;
    }
    const member = await this.prisma.client.teamMembership.count({ where: { teamId, userId } });
    if (member === 0 && event.withSet) await this.letSeeSet(teamId, eventId, date, userId);
    await this.tellAnswered(event, date, userId, "JOIN_CONFIRMED", by.id);
  }

  /** Someone who asked to join is declined: told, and back to no answer. */
  async decline(teamId: string, eventId: string, date: string, userId: string, by: Viewer): Promise<void> {
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    await this.mayAnswer(event, date, userId, by);
    await this.prisma.client.$transaction(async (tx) => {
      const { count } = await tx.teamEventAnswer.deleteMany({ where: { eventId, date: day(date), userId, waiting: true } });
      if (count === 0) throw new ConflictException("They're no longer waiting: someone answered them, or they took it back");
      await this.takeBack(tx, eventId, date, userId);
    });
    await this.tellAnswered(event, date, userId, "JOIN_DECLINED", by.id);
  }

  private async tellAnswered(event: EventWithTeam, date: string, userId: string, kind: NotificationKind, by: string): Promise<void> {
    const user = await this.prisma.client.user.findUnique({ where: { id: by }, select: { displayName: true } });
    await this.notifications.notify([{ userId, kind, data: { event: titleOn(event, date), date, team: event.team.name, by: user?.displayName ?? "" }, url: eventDatePath(event.id, date), teamId: event.teamId }], by);
  }

  /**
   * Who waits on these events' dates, for whoever may confirm them: by
   * `eventId|date`, with what they'd play. A leader isn't shown those who ask
   * to lead: only an admin answers them.
   */
  async asking(viewerId: string, dates: readonly { eventId: string; date: string; runs: boolean }[]): Promise<Map<string, EventJoinRequest[]>> {
    const out = new Map<string, EventJoinRequest[]>();
    if (dates.length === 0) return out;
    const days = dates.map((one) => one.date).sort();
    const range = { eventId: { in: [...new Set(dates.map((one) => one.eventId))] }, date: { gte: day(days[0]!), lte: day(days.at(-1)!) } };
    const rows = await this.prisma.client.teamEventAnswer.findMany({ where: { ...range, waiting: true }, include: { user: { select: { displayName: true, avatarUrl: true } } }, orderBy: { updatedAt: "asc" } });
    if (rows.length === 0) return out;
    const places = await this.prisma.client.teamEventAssignment.findMany({ where: { ...range, userId: { in: [viewerId, ...rows.map((row) => row.userId)] }, status: { not: "DECLINED" } } });
    for (const one of dates) {
      const on = places.filter((place) => place.eventId === one.eventId && dateText(place.date) === one.date);
      if (!one.runs && !on.some((place) => place.userId === viewerId && place.partKey === LEAD && !offerWaits(place))) continue;
      const waiting = rows
        .filter((row) => row.eventId === one.eventId && dateText(row.date) === one.date)
        .map((row) => {
          const offered = on.filter((place) => place.userId === row.userId).map((place) => place.partKey);
          return { userId: row.userId, displayName: row.user.displayName, avatarUrl: row.user.avatarUrl, parts: [...new Set([...offered.filter((key) => key !== LEAD), ...row.wishes])], leading: offered.includes(LEAD) };
        })
        .filter((row) => one.runs || !row.leading);
      if (waiting.length > 0) out.set(`${one.eventId}|${one.date}`, waiting);
    }
    return out;
  }
}

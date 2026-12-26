import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { addDays, coversPart, effectiveAnswer, eventDatePath, eventDates, LEAD, leadingWaits, localDate, partKey, type EventPart, type OfferSwitchRequest, type PlaceSwitch, type SwitchOption, type SwitchPlace } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { JoinsService } from "./joins.service.js";
import { LineupService } from "./lineup.service.js";
import { offerWaits } from "./signups.js";
import { teamClashesOn } from "./team-clashes.js";
import { changesOf, comingDate, dateText, day, partsOf, timingOf, titleOn, withDates, type EventRow, type EventWithTeam } from "./team-events.service.js";

/** How far ahead someone's places are looked for, to give in return. */
const RETURN_DAYS = 26 * 7;

/** A place with its event, as a switch reads it. */
const withEvent = { event: { include: { ...withDates, team: { select: { name: true } } } } } as const;
type PlaceRow = Prisma.TeamEventAssignmentGetPayload<{ include: typeof withEvent }>;

/** A place as the two people of a switch see it; null when its date is over, cancelled, or no longer asks for its part. */
export function switchPlace(row: { id: string; eventId: string; date: Date; partKey: string; event: EventRow }, now = new Date()): SwitchPlace | null {
  const date = dateText(row.date);
  const [when] = eventDates(timingOf(row.event), date, date, changesOf(row.event));
  const part = partsOf(row.event, date).find((one) => partKey(one) === row.partKey);
  if (!when || when.cancelled || !part || date < localDate(now, row.event.timeZone)) return null;
  return { assignmentId: row.id, eventId: row.eventId, date, startsAt: when.startsAt, timeZone: row.event.timeZone, title: when.title || row.event.title, partKey: row.partKey, part };
}

/**
 * The places offered to one person (issue #950) among these, for `viewerId`:
 * theirs that they offered, and those offered to them. No one else is told
 * there's an offer.
 */
export async function switchesOn(prisma: PrismaService["client"], viewerId: string, assignmentIds: readonly string[]): Promise<Map<string, PlaceSwitch>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = await prisma.placeSwitch.findMany({
    where: { assignmentId: { in: [...assignmentIds] }, OR: [{ toUserId: viewerId }, { assignment: { userId: viewerId } }] },
    include: { toUser: { select: { id: true, displayName: true } }, forAssignment: { include: { event: { include: withDates } } } },
  });
  return new Map(rows.map((row) => [row.assignmentId, { to: { userId: row.toUser.id, displayName: row.toUser.displayName ?? "" }, for: row.forAssignment && switchPlace(row.forAssignment), note: row.note, toMe: row.toUserId === viewerId }]));
}

/**
 * Switching with one person (issue #950): someone on a line-up offers one
 * member their place, for that member's own place on another date of the team
 * or for nothing in return. It stays between the two of them until it's
 * accepted; then both line-ups change and the admins are told. A replacement
 * looked for among everyone (LineupService.requestSwap) is something else.
 */
@Injectable()
export class SwitchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly lineup: LineupService,
    private readonly joins: JoinsService,
    private readonly access: AccessPolicyService,
  ) {}

  /**
   * Of these places of a team, those someone could take: a member who covers
   * the part, not on it that day, not unavailable or away, nor on a team that
   * clashes with it (issue #949).
   */
  private async couldTake(teamId: string, userId: string, places: readonly { id: string; eventId: string; date: string; part: EventPart }[]): Promise<Set<string>> {
    const member = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { positionIds: true, user: { select: { instruments: true, techRoles: true } } } });
    if (!member || places.length === 0) return new Set();
    const where = { userId, eventId: { in: [...new Set(places.map((place) => place.eventId))] }, date: { in: [...new Set(places.map((place) => place.date))].map(day) } };
    const [answers, away, on, clashOf] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where, select: { eventId: true, date: true, answer: true } }),
      this.prisma.client.userAway.findMany({ where: { userId }, select: { from: true, to: true } }),
      this.prisma.client.teamEventAssignment.findMany({ where: { ...where, status: { not: "DECLINED" } }, select: { eventId: true, date: true, partKey: true } }),
      teamClashesOn(this.prisma.client, places, [userId]),
    ]);
    const ranges = away.map((range) => ({ from: dateText(range.from), to: dateText(range.to) }));
    const free = places.filter((place) => {
      const same = (row: { eventId: string; date: Date }) => row.eventId === place.eventId && dateText(row.date) === place.date;
      if (!coversPart({ ...member.user, positionIds: member.positionIds }, place.part)) return false;
      if (on.some((row) => same(row) && row.partKey === partKey(place.part))) return false;
      return effectiveAnswer(answers.find(same)?.answer ?? null, ranges, place.date).answer !== "UNAVAILABLE" && !clashOf(place.eventId, place.date, userId);
    });
    return new Set(free.map((place) => place.id));
  }

  /** One's own place on a coming date, with its part: not one that waits for an admin, which isn't one's own yet. */
  private async ownPlace(teamId: string, eventId: string, date: string, assignmentId: string, userId: string) {
    const row = await this.lineup.ownPlace(teamId, eventId, date, assignmentId, userId);
    if (offerWaits(row)) throw new BadRequestException(["An admin hasn't confirmed that place yet"]);
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const part = partsOf(event, date).find((one) => partKey(one) === row.partKey);
    if (!part) throw new BadRequestException(["That part isn't one this event needs any more"]);
    return { row, event, part };
  }

  /** Who one could offer one's place to, and the places of theirs one could take in return, soonest first. */
  async options(teamId: string, eventId: string, date: string, assignmentId: string, userId: string): Promise<SwitchOption[]> {
    const { part } = await this.ownPlace(teamId, eventId, date, assignmentId, userId);
    const candidates = (await this.lineup.swapCandidatesFor(teamId, eventId, date, part, userId)).map((one) => one.userId);
    if (candidates.length === 0) return [];
    const today = new Date().toISOString().slice(0, 10);
    const [people, rows] = await Promise.all([
      this.prisma.client.user.findMany({ where: { id: { in: candidates } }, select: { id: true, displayName: true, avatarUrl: true }, orderBy: { displayName: "asc" } }),
      this.prisma.client.teamEventAssignment.findMany({ where: { userId: { in: candidates }, status: { not: "DECLINED" }, date: { gte: day(addDays(today, -1)), lte: day(addDays(today, RETURN_DAYS)) }, event: { teamId } }, include: withEvent, orderBy: { date: "asc" } }),
    ]);
    const places = rows.filter((row) => !offerWaits(row)).flatMap((row) => {
      const place = switchPlace(row);
      return place ? [{ userId: row.userId!, place }] : [];
    });
    const mine = await this.couldTake(teamId, userId, places.map(({ place }) => ({ id: place.assignmentId, eventId: place.eventId, date: place.date, part: place.part })));
    return people.map((person) => ({ userId: person.id, displayName: person.displayName ?? "", avatarUrl: person.avatarUrl, places: places.filter((one) => one.userId === person.id && mine.has(one.place.assignmentId)).map((one) => one.place) }));
  }

  /** One's place offered to one person; offered again, to someone else or for another date, it replaces the last offer. */
  async offer(teamId: string, eventId: string, date: string, assignmentId: string, userId: string, dto: OfferSwitchRequest) {
    const { row, event } = await this.ownPlace(teamId, eventId, date, assignmentId, userId);
    const option = (await this.options(teamId, eventId, date, assignmentId, userId)).find((one) => one.userId === dto.userId);
    if (!option) throw new BadRequestException(["They can't take that place"]);
    const given = dto.forAssignmentId ? option.places.find((place) => place.assignmentId === dto.forAssignmentId) : null;
    if (dto.forAssignmentId && !given) throw new BadRequestException(["You can't take that place of theirs"]);
    const data = { toUserId: dto.userId, forAssignmentId: given?.assignmentId ?? null, note: dto.note || null };
    const saved = await this.prisma.client.placeSwitch.upsert({ where: { assignmentId: row.id }, create: { assignmentId: row.id, ...data }, update: { ...data, createdAt: new Date() } });
    await this.tell([dto.userId], "SWITCH_OFFERED", event, date, row.partKey, userId, { to: given?.date });
    return { id: saved.id };
  }

  /** The offer taken back: the place stays one's own. */
  async cancel(teamId: string, eventId: string, date: string, assignmentId: string, userId: string): Promise<void> {
    const row = await this.lineup.ownPlace(teamId, eventId, date, assignmentId, userId);
    await this.prisma.client.placeSwitch.deleteMany({ where: { assignmentId: row.id } });
  }

  /**
   * The one asked answers. Declined, the place stays whose it was, and they're
   * told. Accepted, each takes the other's place - no admin approves it, but
   * where an event has its leaders or whoever joins confirmed, that still holds.
   */
  async answer(teamId: string, eventId: string, date: string, assignmentId: string, userId: string, accept: boolean): Promise<void> {
    const offer = await this.prisma.client.placeSwitch.findFirst({ where: { assignmentId, toUserId: userId, assignment: { eventId, date: day(date), event: { teamId } } }, include: { assignment: { include: withEvent }, forAssignment: { include: withEvent } } });
    if (!offer) throw new NotFoundException("That offer was taken back, or answered already");
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const given = offer.assignment;
    const returned = offer.forAssignment;
    const from = given.userId!;
    if (!accept) {
      const { count } = await this.prisma.client.placeSwitch.deleteMany({ where: { id: offer.id } });
      if (count > 0) await this.tell([from], "SWITCH_DECLINED", event, date, given.partKey, userId, {});
      return;
    }
    // Things may have changed since: each must still have their place, and be able to take the other's.
    const place = switchPlace(given);
    const back = returned && switchPlace(returned);
    const theirs = given.status !== "DECLINED" && (!returned || (returned.userId === userId && returned.status !== "DECLINED"));
    if (!place || !theirs || (returned && !back)) throw new ConflictException("One of the two places is no longer there to switch");
    const asPlace = (one: SwitchPlace) => ({ id: one.assignmentId, eventId: one.eventId, date: one.date, part: one.part });
    if (!(await this.couldTake(teamId, userId, [asPlace(place)])).has(place.assignmentId)) throw new ConflictException("You can't take that place any more");
    if (back && !(await this.couldTake(teamId, from, [asPlace(back)])).has(back.assignmentId)) throw new ConflictException("They can't take your place any more");
    const moves = [{ row: given, event, date, to: userId }, ...(returned && back ? [{ row: returned, event: returned.event, date: back.date, to: from }] : [])];
    const confirms = await Promise.all(moves.map(async (move) => ({ ...move, ...(await this.waits(teamId, move.event, move.date, move.row.partKey, move.to)) })));
    await this.prisma.client.$transaction(async (tx) => {
      // Only while the offer stands: answered once.
      const { count } = await tx.placeSwitch.deleteMany({ where: { id: offer.id } });
      if (count === 0) throw new ConflictException("That offer was taken back, or answered already");
      const { count: gone } = await tx.teamEventAssignment.deleteMany({ where: { OR: moves.map(({ row }) => ({ id: row.id, userId: row.userId, status: { not: "DECLINED" as const } })) } });
      if (gone !== moves.length) throw new ConflictException("One of the two places is no longer there to switch");
      for (const { row, to, confirm } of confirms) {
        // A place they'd declined before would be in the way.
        await tx.teamEventAssignment.deleteMany({ where: { eventId: row.eventId, date: row.date, partKey: row.partKey, userId: to, status: "DECLINED" } });
        await tx.teamEventAssignment.create({ data: { eventId: row.eventId, date: row.date, partKey: row.partKey, userId: to, ...(confirm ? { status: "PENDING", assignedByUserId: to } : { status: "ACCEPTED", respondedAt: new Date(), assignedByUserId: row.assignedByUserId === row.userId ? to : row.assignedByUserId }) } });
      }
      for (const { row, to, joining } of confirms) {
        const where = { eventId: row.eventId, date: row.date };
        await tx.teamEventAnswer.upsert({ where: { eventId_date_userId: { ...where, userId: to } }, create: { ...where, userId: to, answer: "AVAILABLE", waiting: joining }, update: { answer: "AVAILABLE", answeredByUserId: null, waiting: joining } });
        // Whoever left isn't on that date any more, unless they have another place on it.
        const left = await tx.teamEventAssignment.count({ where: { ...where, userId: row.userId, status: { not: "DECLINED" } } });
        if (left === 0) await tx.teamEventAnswer.updateMany({ where: { ...where, userId: row.userId!, answer: "AVAILABLE" }, data: { answer: "UNAVAILABLE", wishes: [] } });
      }
    });
    await this.tell([from], "SWITCH_ACCEPTED", event, date, given.partKey, userId, { to: back?.date });
    const admins = (await this.access.teamAdminIds(teamId)).filter((admin) => admin !== from && admin !== userId);
    const other = await this.prisma.client.user.findUnique({ where: { id: from }, select: { displayName: true } });
    await this.tell(admins, "SWITCH_MADE", event, date, given.partKey, userId, { to: back?.date, with: other?.displayName ?? "" });
    for (const move of confirms.filter((one) => one.confirm)) {
      if (move.row.partKey === LEAD) await this.lineup.tellAdmins(teamId, move.event, move.date, LEAD, "OFFER_TO_CONFIRM", await this.nameOf(move.to), move.to);
      else await this.joins.tellAsked(move.event, move.date, move.to);
    }
  }

  /** Whether someone taking a place waits to be confirmed, as when they'd take a replacement (issues #605, #788). */
  private async waits(teamId: string, event: EventWithTeam, date: string, key: string, userId: string): Promise<{ joining: boolean; confirm: boolean }> {
    const joining = await this.joins.waits(event, date, userId);
    return { joining, confirm: joining || (key === LEAD && leadingWaits(event) && !(await this.joins.runs(userId, teamId))) };
  }

  private async nameOf(userId: string): Promise<string> {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }

  private async tell(userIds: readonly string[], kind: "SWITCH_OFFERED" | "SWITCH_ACCEPTED" | "SWITCH_DECLINED" | "SWITCH_MADE", event: EventWithTeam, date: string, key: string, by: string, more: { to?: string; with?: string }): Promise<void> {
    const data = { event: titleOn(event, date), date, team: event.team.name, by: await this.nameOf(by), ...(await this.lineup.partData(event, key)), ...(more.to && { to: more.to }), ...(more.with && { with: more.with }) };
    await this.notifications.notify(userIds.map((userId) => ({ userId, kind, data, url: eventDatePath(event.id, date), teamId: event.teamId })), by);
  }
}

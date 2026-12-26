import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { eventDatePath, addDays, coversPart, LEAD, daysBetween, leadingWaits, isMembersOnlyPart, placesLeft, type VolunteerRequest, effectiveAnswer, eventDates, localDate, partKey, swapCandidates, swapWidensAt, type AssignPartRequest, type EventPart, type NotificationData, type RequestSwapRequest, type RespondAssignmentRequest } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { JoinsService } from "./joins.service.js";
import { offerWaits } from "./signups.js";
import { changesOf, comingDate, dateText, day, partsOf, refuseWhenFull, timingOf, titleOn, withDates, type EventRow, type EventWithTeam } from "./team-events.service.js";
import { withGroupsAbove } from "./groups-above.js";
import { refuseTeamsClash, teamClashesOn } from "./team-clashes.js";

type Client = PrismaService["client"];

/** Why someone scheduled on a date might not be able to: away, said Not available, on another event then, or on a team of the same event that clashes (issue #949). */
export type LineupConflict = "AWAY" | "UNAVAILABLE" | "ELSEWHERE" | "CLASH";

/**
 * Of these people's line-up places, the ones that clash with another place
 * of theirs (any team's), not declined: an event at the same time.
 * `places` are their places to check, with when the date starts and ends.
 */
export async function placesElsewhere(prisma: Client, places: { id: string; userId: string; eventId: string; startsAt: string; endsAt: string; date: string }[]): Promise<Set<string>> {
  const clashing = new Set<string>();
  if (places.length === 0) return clashing;
  const dates = places.map((place) => place.date).sort();
  const from = new Date(`${dates[0]}T00:00:00Z`);
  const to = new Date(`${dates.at(-1)}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  to.setUTCDate(to.getUTCDate() + 1);
  const others = await prisma.teamEventAssignment.findMany({
    where: { userId: { in: [...new Set(places.map((place) => place.userId))] }, status: { not: "DECLINED" }, date: { gte: from, lte: to } },
    include: { event: { include: withDates } },
  });
  for (const place of places) {
    for (const other of others) {
      if (other.id === place.id || other.userId !== place.userId) continue;
      const otherDate = dateText(other.date);
      const [when] = eventDates(timingOf(other.event), otherDate, otherDate, changesOf(other.event));
      if (!when || when.cancelled) continue;
      // The same date of the same event (another part of it) isn't elsewhere.
      if (other.eventId === place.eventId && otherDate === place.date) continue;
      if (when.startsAt < place.endsAt && place.startsAt < when.endsAt) clashing.add(place.id);
    }
  }
  return clashing;
}

/**
 * Scheduling by part (issue #235, phase 7): a team's admins put members on
 * the parts a date needs; each is told and accepts or declines (declining
 * tells the admins). The people on it signed up for the date, as did
 * those who joined it without a place (signedUpFor).
 */
@Injectable()
export class LineupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly joins: JoinsService,
    private readonly access: AccessPolicyService,
  ) {}

  /** Whether two people are connected in People (#79): an admin can schedule their People as guests. */
  private async connected(a: string, b: string): Promise<boolean> {
    const found = await this.prisma.client.connection.findFirst({
      where: { status: "ACCEPTED", OR: [{ requesterId: a, addresseeId: b }, { requesterId: b, addresseeId: a }] },
      select: { id: true },
    });
    return !!found;
  }

  /** A part as a notification names it: its instrument or role key, else its own name (a team's, or a custom instrument's). */
  async partData(event: EventRow & { team?: { name: string } }, key: string): Promise<Pick<NotificationData, "part" | "partName">> {
    // A team's leading place (issue #605): by the team's name.
    if (key === LEAD) return { partName: event.team?.name ?? (await this.prisma.client.team.findUnique({ where: { id: event.teamId }, select: { name: true } }))?.name ?? "" };
    // Its parts, or one a date asks for besides (issue #549).
    const part = [...partsOf(event), ...(event.dates ?? []).flatMap((row) => partsOf({ parts: [], dates: [row] }, dateText(row.date)))].find((one) => partKey(one) === key);
    // One of the group's positions (issue #241): by its name.
    if (part?.position) return { partName: (await this.prisma.client.teamPosition.findUnique({ where: { id: part.position }, select: { name: true } }))?.name ?? "" };
    if (!part?.part) return { partName: part?.name ?? key.replace(/^name:/, "") };
    const custom = await this.prisma.client.customInstrument.findUnique({ where: { id: part.part }, select: { label: true } });
    return custom ? { partName: custom.label } : { part: part.part };
  }

  /** Whether someone is in the organisation the team belongs to (none: no). */
  private async inOrganizationOf(teamId: string, userId: string): Promise<boolean> {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    if (!team?.organizationId) return false;
    return !!(await this.prisma.client.organizationMembership.findFirst({ where: { organizationId: team.organizationId, userId }, select: { id: true } }));
  }

  /**
   * Someone put on a part for a date: a member, or a guest - one of the
   * admin's People (they're told and answer like a member, and see the
   * date's set), or someone without an account, by name, for reference
   * only (accepted, never told). Admins scheduling themselves: accepted.
   */
  async assign(teamId: string, eventId: string, date: string, dto: AssignPartRequest, by: string) {
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const part = partsOf(event, date).find((one) => partKey(one) === dto.part);
    if (!part) throw new BadRequestException(["part isn't one this event needs"]);
    let guest = false;
    // Someone from the team the place comes from (issue #559: a host from the organisation's Présidence group) needn't be in the team.
    const fromItsTeam = !!dto.userId && !!part.openTo?.length && !!(await this.prisma.client.teamMembership.findFirst({ where: { userId: dto.userId, teamId: { in: part.openTo } }, select: { userId: true } }));
    // Hosting is never a guest's (issue #520): someone of the team or its organisation, with an account.
    // A team that takes guests to lead (issue #605: a guest speaker) takes them on its leading place.
    const membersOnly = isMembersOnlyPart(dto.part) && !(dto.part === LEAD && event.takesGuests);
    if (membersOnly && !dto.userId) throw new BadRequestException(["Only a member of the team or its organisation can be put on that part"]);
    if (dto.userId) {
      const member = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId: dto.userId } } });
      guest = !member;
      if (membersOnly && guest && !fromItsTeam && !(await this.inOrganizationOf(teamId, dto.userId))) {
        throw new BadRequestException(["Only a member of the team or its organisation can be put on that part"]);
      }
      if (guest && !fromItsTeam && !membersOnly && !(await this.connected(by, dto.userId))) throw new BadRequestException(["userId isn't a member of the team or one of your People"]);
    }
    // On a team that clashes with this one that day (issue #949): only when the admin says so.
    if (dto.userId && !dto.anyway) await refuseTeamsClash(this.prisma.client, this.access, event, date, dto.userId, by);
    // A team admin may put someone on without asking (issue #627); asking is the default.
    const accepted = !dto.userId || dto.userId === by || dto.accepted === true;
    let row;
    try {
      row = await this.prisma.client.teamEventAssignment.create({
        data: {
          eventId,
          date: day(date),
          partKey: dto.part,
          userId: dto.userId ?? null,
          guestName: dto.userId ? null : dto.guestName,
          guestEmail: dto.userId ? null : (dto.guestEmail ?? null),
          assignedByUserId: by,
          ...(accepted ? { status: "ACCEPTED", respondedAt: new Date() } : {}),
        },
        include: { user: { select: { displayName: true } } },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("They're already on that part");
      throw error;
    }
    // Put on by an admin, they're confirmed (issue #788): no longer waiting to join; leading they asked for besides still waits.
    if (dto.userId) await this.prisma.client.$transaction((tx) => this.joins.accept(tx, event, date, dto.userId!, { leading: false, offers: false }));
    if (dto.userId && guest && event.withSet) await this.joins.letSeeSet(teamId, eventId, date, dto.userId);
    // Told either way: asked, or put on without asking (issue #627).
    if (dto.userId && dto.userId !== by) {
      await this.notifications.notify([{ userId: dto.userId, kind: "SCHEDULED", data: { event: titleOn(event, date), date, team: event.team.name, ...(await this.partData(event, dto.part)) }, url: eventDatePath(eventId, date), teamId }]);
    }
    return { id: row.id, userId: row.userId, displayName: row.user?.displayName ?? row.guestName ?? "", partKey: row.partKey, status: row.status, guest: row.userId ? (guest ? "account" : null) : "external", guestEmail: row.guestEmail };
  }

  /** Someone taken off a part; told, unless they'd declined it. */
  async unassign(teamId: string, eventId: string, date: string, assignmentId: string, by: string): Promise<void> {
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date), event: { teamId } }, include: { event: { include: { ...withDates, team: { select: { name: true } } } } } });
    if (!row) throw new NotFoundException("Not on the line-up");
    await this.prisma.client.teamEventAssignment.delete({ where: { id: row.id } });
    if (!row.userId) return;
    // A guest with no other place that date no longer sees its set.
    const member = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId: row.userId } } });
    const stillOn = await this.prisma.client.teamEventAssignment.count({ where: { eventId, date: day(date), userId: row.userId } });
    // A guest who asked for it (issue #788) has nothing left to wait for.
    if (!member && !stillOn) await this.prisma.client.teamEventAnswer.deleteMany({ where: { eventId, date: day(date), userId: row.userId } });
    const setlistId = row.event.dates.find((one) => dateText(one.date) === date)?.setlist?.id;
    if (!member && !stillOn && setlistId) await this.prisma.client.setlistGuest.deleteMany({ where: { setlistId, userId: row.userId } });
    if (row.userId !== by && row.status !== "DECLINED" && date >= localDate(new Date(), row.event.timeZone)) {
      await this.notifications.notify([{ userId: row.userId, kind: "UNSCHEDULED", data: { event: titleOn(row.event, date), date, team: row.event.team.name, ...(await this.partData(row.event, row.partKey)) }, url: eventDatePath(eventId, date), teamId }]);
    }
  }

  /**
   * The person scheduled answers. Accepting says they're available that
   * date; declining tells the team's admins (not one declining their own).
   */
  async respond(teamId: string, eventId: string, date: string, assignmentId: string, userId: string, dto: RespondAssignmentRequest) {
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date), userId, event: { teamId } } });
    if (!row) throw new NotFoundException("Not on the line-up");
    // One's own offer that waits for an admin (issue #559): an admin confirms it, not oneself.
    if (offerWaits(row) && dto.status === "ACCEPTED") throw new ForbiddenException("An admin confirms your offer");
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    // Nor by declining it first, then accepting it (issue #788).
    if (row.assignedByUserId === userId && row.status === "DECLINED" && dto.status === "ACCEPTED") {
      const waits = row.partKey === LEAD ? leadingWaits(event) && !(await this.joins.runs(userId, teamId)) : await this.joins.waits(event, date, userId);
      if (waits) throw new ForbiddenException("An admin confirms your offer");
    }
    // Declined, then on a team that clashes (issue #949): a place an admin put them on stands.
    if (dto.status === "ACCEPTED") await refuseTeamsClash(this.prisma.client, this.access, event, date, userId);
    const updated = await this.prisma.client.teamEventAssignment.update({
      where: { id: row.id },
      data: { status: dto.status, note: dto.note === undefined ? undefined : dto.note, respondedAt: new Date() },
    });
    // Declined, there's nothing left to switch (issue #950): theirs, or in return for another's.
    if (dto.status === "DECLINED") await this.prisma.client.placeSwitch.deleteMany({ where: { OR: [{ assignmentId: row.id }, { forAssignmentId: row.id }] } });
    if (dto.status === "ACCEPTED") {
      await this.prisma.client.teamEventAnswer.upsert({
        where: { eventId_date_userId: { eventId, date: day(date), userId } },
        create: { eventId, date: day(date), userId, answer: "AVAILABLE" },
        update: { answer: "AVAILABLE", answeredByUserId: null, waiting: false },
      });
    } else if (row.status !== "DECLINED") {
      const [me, admins] = await Promise.all([
        this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
        this.access.teamAdminIds(teamId).then((ids) => ids.map((userId) => ({ userId }))),
      ]);
      const data = { event: titleOn(event, date), date, team: event.team.name, by: me?.displayName ?? "", ...(await this.partData(event, row.partKey)) };
      await this.notifications.notify(
        admins.map(({ userId: admin }) => ({ userId: admin, kind: "SCHEDULE_DECLINED" as const, data, url: eventDatePath(eventId, date), teamId })),
        userId,
      );
    }
    return { id: updated.id, status: updated.status, note: updated.note };
  }

  /** One's own place on a coming date, not declined: the one to swap. */
  async ownPlace(teamId: string, eventId: string, date: string, assignmentId: string, userId: string) {
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date), userId, event: { teamId } } });
    if (!row || row.status === "DECLINED") throw new NotFoundException("Not on the line-up");
    return row;
  }

  /**
   * Who a place on a date could go to (swapCandidates): the members who
   * play its part, not on it already, not unavailable or away that date nor
   * on a team that clashes (issue #949), with their answers.
   */
  async swapCandidatesFor(teamId: string, eventId: string, date: string, part: EventPart, userId: string) {
    const [members, answers, away, lineup, clashOf] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { teamId }, select: { userId: true, positionIds: true, user: { select: { instruments: true, techRoles: true } } } }),
      this.prisma.client.teamEventAnswer.findMany({ where: { eventId, date: day(date) }, select: { userId: true, answer: true } }),
      this.prisma.client.userAway.findMany({ where: { user: { teamMemberships: { some: { teamId } } }, from: { lte: day(date) }, to: { gte: day(date) } }, select: { userId: true, from: true, to: true } }),
      this.prisma.client.teamEventAssignment.findMany({ where: { eventId, date: day(date), userId: { not: null } }, select: { userId: true, partKey: true, status: true } }),
      teamClashesOn(this.prisma.client, [{ eventId, date }]),
    ]);
    const answered = members.filter((member) => !clashOf(eventId, date, member.userId)).map(({ userId: member, user, positionIds }) => {
      const own = answers.find((answer) => answer.userId === member)?.answer ?? null;
      const ranges = away.filter((range) => range.userId === member).map((range) => ({ from: dateText(range.from), to: dateText(range.to) }));
      return { userId: member, ...user, positionIds, answer: effectiveAnswer(own, ranges, date).answer };
    });
    const offered = swapCandidates(part, answered, lineup.map((one) => ({ ...one, userId: one.userId! })), userId);
    return offered.map((candidate) => ({ userId: candidate, answer: answered.find((one) => one.userId === candidate)!.answer }));
  }

  /**
   * Someone asks for a replacement (a swap): the members who play the part,
   * not on it already and not unavailable or away that date, are offered it
   * (swapCandidates) - those who answered If needed first (issue #240), the
   * others once swapWidensAt passes with no one taking it (widenSwaps), or
   * at once when none answered If needed. Their place stays theirs until
   * someone takes it.
   */
  async requestSwap(teamId: string, eventId: string, date: string, assignmentId: string, userId: string, dto: RequestSwapRequest) {
    const row = await this.ownPlace(teamId, eventId, date, assignmentId, userId);
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const part = partsOf(event, date).find((one) => partKey(one) === row.partKey);
    if (!part) throw new BadRequestException(["That part isn't one this event needs any more"]);
    const candidates = await this.swapCandidatesFor(teamId, eventId, date, part, userId);
    const first = candidates.filter((one) => one.answer === "IF_NEEDED");
    const now = new Date();
    await this.prisma.client.teamEventAssignment.update({ where: { id: row.id }, data: { swapRequestedAt: now, swapNote: dto.note || null, swapWidenedAt: first.length > 0 ? null : now } });
    const me = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    const data = { event: titleOn(event, date), date, team: event.team.name, by: me?.displayName ?? "", ...(await this.partData(event, row.partKey)) };
    const asked = first.length > 0 ? first : candidates;
    const notified = await this.notifications.notify(asked.map((candidate) => ({ userId: candidate.userId, kind: "SWAP_OFFERED" as const, data, url: eventDatePath(eventId, date), teamId })));
    return { id: row.id, swapRequestedAt: now.toISOString(), notified };
  }

  /**
   * The replacements asked for that no one who answered If needed took in
   * time (swapWidensAt, issue #240): offered to the others who play the
   * part. Run by the hourly reminders job; returns how many were told.
   */
  async widenSwaps(now = new Date()): Promise<number> {
    const rows = await this.prisma.client.teamEventAssignment.findMany({
      where: { swapRequestedAt: { not: null }, swapWidenedAt: null, status: { not: "DECLINED" }, userId: { not: null }, date: { gte: day(addDays(now.toISOString().slice(0, 10), -1)) } },
      include: { event: { include: { ...withDates, team: { select: { name: true } } } }, user: { select: { displayName: true } } },
    });
    let told = 0;
    for (const row of rows) {
      const date = dateText(row.date);
      const [when] = eventDates(timingOf(row.event), date, date, changesOf(row.event));
      if (!when || when.cancelled || new Date(when.startsAt) <= now) continue;
      if (new Date(swapWidensAt(row.swapRequestedAt!, when.startsAt)) > now) continue;
      // Marked first: the API's instances and the Worker may run this at once; one tells.
      const { count } = await this.prisma.client.teamEventAssignment.updateMany({ where: { id: row.id, swapWidenedAt: null, swapRequestedAt: { not: null } }, data: { swapWidenedAt: now } });
      if (count === 0) continue;
      const part = partsOf(row.event, date).find((one) => partKey(one) === row.partKey);
      if (!part) continue;
      const others = (await this.swapCandidatesFor(row.event.teamId, row.eventId, date, part, row.userId!)).filter((one) => one.answer !== "IF_NEEDED");
      const data = { event: titleOn(row.event, date), date, team: row.event.team.name, by: row.user?.displayName ?? "", ...(await this.partData(row.event, row.partKey)) };
      told += await this.notifications.notify(others.map((one) => ({ userId: one.userId, kind: "SWAP_OFFERED" as const, data, url: eventDatePath(row.eventId, date), teamId: row.event.teamId })));
    }
    return told;
  }

  /** The replacement no longer looked for: the place stays theirs. */
  async cancelSwap(teamId: string, eventId: string, date: string, assignmentId: string, userId: string): Promise<void> {
    const row = await this.ownPlace(teamId, eventId, date, assignmentId, userId);
    await this.prisma.client.teamEventAssignment.update({ where: { id: row.id }, data: { swapRequestedAt: null, swapNote: null, swapWidenedAt: null } });
  }

  /**
   * A member takes the place of someone who asked for a replacement: the
   * first to do so gets it (accepted, and available that date); the one
   * replaced and the team's admins are told. Taken already: a conflict.
   * On an event whose joining waits (issue #788), someone not on the date yet
   * takes it once confirmed, and the leading place waits for an admin.
   */
  async takeSwap(teamId: string, eventId: string, date: string, assignmentId: string, userId: string) {
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date), event: { teamId } } });
    if (!row || !row.swapRequestedAt || row.status === "DECLINED") throw new ConflictException("Someone already took it, or it's no longer offered");
    if (row.userId === userId) throw new BadRequestException(["It's your own place"]);
    const part = partsOf(event, date).find((one) => partKey(one) === row.partKey);
    const member = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { positionIds: true, user: { select: { instruments: true, techRoles: true, displayName: true } } } });
    if (!member || !part || !coversPart({ ...member.user, positionIds: member.positionIds }, part)) throw new BadRequestException(["You don't play that part"]);
    // Until it's offered to everyone, only those who answered If needed (issue #240).
    if (!row.swapWidenedAt && !(await this.swapCandidatesFor(teamId, eventId, date, part, row.userId!)).some((one) => one.userId === userId && one.answer === "IF_NEEDED")) {
      throw new BadRequestException(["It's offered to those who answered If needed first"]);
    }
    await refuseTeamsClash(this.prisma.client, this.access, event, date, userId);
    const waits = await this.joins.waits(event, date, userId);
    const confirm = waits || (row.partKey === LEAD && event.joinSupervised && !(await this.joins.runs(userId, teamId)));
    let created;
    try {
      created = await this.prisma.client.$transaction(async (tx) => {
        // Only while it's still offered: the first one wins.
        const { count } = await tx.teamEventAssignment.deleteMany({ where: { id: row.id, swapRequestedAt: { not: null } } });
        if (count === 0) throw new ConflictException("Someone already took it");
        // The one replaced can't make it: no longer counted as joined, unless they have another place.
        const others = await tx.teamEventAssignment.count({ where: { eventId, date: day(date), userId: row.userId, status: { not: "DECLINED" } } });
        if (others === 0) await tx.teamEventAnswer.updateMany({ where: { eventId, date: day(date), userId: row.userId!, answer: "AVAILABLE" }, data: { answer: "UNAVAILABLE", wishes: [] } });
        return tx.teamEventAssignment.create({ data: { eventId, date: day(date), partKey: row.partKey, userId, ...(confirm ? { status: "PENDING", assignedByUserId: userId } : { status: "ACCEPTED", respondedAt: new Date(), assignedByUserId: row.assignedByUserId }) } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("You're already on that part");
      throw error;
    }
    await this.prisma.client.teamEventAnswer.upsert({
      where: { eventId_date_userId: { eventId, date: day(date), userId } },
      create: { eventId, date: day(date), userId, answer: "AVAILABLE", waiting: waits },
      update: { answer: "AVAILABLE", answeredByUserId: null, waiting: waits },
    });
    if (row.partKey === LEAD && confirm) await this.tellAdmins(teamId, event, date, LEAD, "OFFER_TO_CONFIRM", member.user.displayName, userId);
    else if (waits) await this.joins.tellAsked(event, date, userId);
    const admins = (await this.access.teamAdminIds(teamId)).map((userId) => ({ userId }));
    const data = { event: titleOn(event, date), date, team: event.team.name, by: member.user.displayName, ...(await this.partData(event, row.partKey)) };
    const told = [...new Set([row.userId!, ...admins.map((admin) => admin.userId)])];
    await this.notifications.notify(
      told.map((person) => ({ userId: person, kind: "SWAP_TAKEN" as const, data, url: eventDatePath(eventId, date), teamId })),
      userId,
    );
    return { id: created.id, userId, partKey: created.partKey, status: created.status };
  }

  /** The teams someone is in, and those whose open places (issue #528) may be open to them: their teams and their organisations' other groups. */
  /** `reach`: their groups and those above them (issue #549), whose open places they may take. */
  private async teamsNear(userId: string): Promise<{ mine: Set<string>; near: string[]; reach: Set<string> }> {
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true, team: { select: { organizationId: true } } } });
    const mine = new Set(memberships.map((m) => m.teamId));
    const organizations = [...new Set(memberships.map((m) => m.team.organizationId).filter((id): id is string => !!id))];
    const others = organizations.length > 0 ? (await this.prisma.client.team.findMany({ where: { organizationId: { in: organizations } }, select: { id: true } })).map((row) => row.id) : [];
    return { mine, near: [...new Set([...mine, ...others])], reach: await withGroupsAbove(this.prisma.client, mine) };
  }

  /**
   * The open places someone may take (issue #528), from `from` to `to`:
   * parts open to one of their teams, with places left, on coming dates
   * not cancelled, that they aren't on already - nor on a team that clashes
   * with it that day (issue #949).
   */
  async openPlaces(userId: string, from: string, to: string) {
    if (to < from) throw new BadRequestException(["to must not be before from"]);
    if (daysBetween(from, to) > 400) throw new BadRequestException(["to must be at most 400 days after from"]);
    const { mine, near, reach } = await this.teamsNear(userId);
    if (mine.size === 0) return [];
    const events = (await this.prisma.client.teamEvent.findMany({ where: { teamId: { in: near }, rehearsalForId: null }, include: { ...withDates, team: { select: { name: true, color: true } } } })).filter((event) =>
      // Its parts, or what one of its dates asks for besides (issue #549).
      [...partsOf(event), ...event.dates.flatMap((row) => partsOf({ parts: [], dates: [row] }, dateText(row.date)))].some((part) => part.openTo?.some((id) => reach.has(id))),
    );
    if (events.length === 0) return [];
    const lineup = await this.prisma.client.teamEventAssignment.findMany({ where: { eventId: { in: events.map((e) => e.id) }, date: { gte: day(from), lte: day(to) } }, select: { eventId: true, date: true, partKey: true, status: true, userId: true } });
    const places = [];
    for (const event of events) {
      const today = localDate(new Date(), event.timeZone);
      for (const when of eventDates(timingOf(event), from < today ? today : from, to, changesOf(event))) {
        if (when.cancelled || when.date < today) continue;
        const on = lineup.filter((row) => row.eventId === event.id && dateText(row.date) === when.date);
        for (const part of partsOf(event, when.date)) {
          if (!part.openTo?.some((id) => reach.has(id))) continue;
          const left = placesLeft(part, on);
          const key = partKey(part);
          if (left === 0 || on.some((row) => row.partKey === key && row.userId === userId && row.status !== "DECLINED")) continue;
          places.push({
            teamId: event.teamId,
            teamName: event.team.name,
            teamColor: event.team.color,
            eventId: event.id,
            title: when.title || event.title,
            date: when.date,
            startsAt: when.startsAt,
            timeZone: event.timeZone,
            partKey: key,
            part: { part: part.part ?? null, position: part.position ?? null, name: part.name ?? null, count: part.count, required: !!part.required },
            placesLeft: left,
            guest: !mine.has(event.teamId),
          });
        }
      }
    }
    const clashOf = await teamClashesOn(this.prisma.client, places, [userId]);
    return places.filter((place) => !clashOf(place.eventId, place.date, userId)).sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.title.localeCompare(b.title));
  }

  /**
   * Someone puts themselves on an open place (issue #528): a member of a
   * team it's open to, while places are left. Accepted straight away,
   * unless it waits to be confirmed (issues #559, #605, #788); one from
   * another team becomes a guest of the date (sees its set). The team's
   * admins are told.
   */
  async volunteer(userId: string, dto: VolunteerRequest) {
    const { teamId, eventId, date } = dto;
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const part = partsOf(event, date).find((one) => partKey(one) === dto.part);
    const { mine, reach } = await this.teamsNear(userId);
    if (!part || !part.openTo?.some((id) => reach.has(id))) throw new BadRequestException(["That place isn't open to you"]);
    const member = mine.has(teamId);
    // Only a place they cover (issue #605): a position they have, an instrument they play; the leading place is anyone's in the team.
    if (part.part !== LEAD) {
      const [user, membership] = await Promise.all([
        this.prisma.client.user.findUnique({ where: { id: userId }, select: { instruments: true, techRoles: true } }),
        this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { positionIds: true } }),
      ]);
      if (!user || !coversPart({ ...user, positionIds: membership?.positionIds ?? [] }, part)) throw new BadRequestException(["You don't play that part"]);
    }
    await refuseTeamsClash(this.prisma.client, this.access, event, date, userId);
    // Leading waits for an admin when the event says so (issue #605); a position, when the team has its members' offers confirmed (issue #559).
    const through = part.openTo.filter((id) => reach.has(id));
    // Joining may wait too (issue #788), for whoever isn't on the date yet; a team admin leads without asking.
    const waits = await this.joins.waits(event, date, userId);
    const asked = waits && (await this.prisma.client.teamEventAnswer.count({ where: { eventId, date: day(date), userId, waiting: true } })) > 0;
    const confirm = waits || (part.part === LEAD ? leadingWaits(event) && !(await this.joins.runs(userId, teamId)) : (await this.prisma.client.team.count({ where: { id: { in: through }, confirmOffers: true } })) > 0);
    let row;
    try {
      row = await this.prisma.client.$transaction(async (tx) => {
        const on = await tx.teamEventAssignment.findMany({ where: { eventId, date: day(date), partKey: dto.part }, select: { partKey: true, status: true } });
        if (placesLeft(part, on) === 0) throw new ConflictException("Its places are all taken");
        // A team with all the people it takes (issue #605): only those on it already take another place.
        await refuseWhenFull(tx, event, date, userId);
        return tx.teamEventAssignment.create({
          data: { eventId, date: day(date), partKey: dto.part, userId, status: confirm ? "PENDING" : "ACCEPTED", respondedAt: confirm ? null : new Date(), assignedByUserId: userId },
          include: { user: { select: { displayName: true } } },
        });
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("You're already on that part");
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") throw new ConflictException("Someone took it at the same time: try again");
      throw error;
    }
    if (member || waits) {
      await this.prisma.client.teamEventAnswer.upsert({
        where: { eventId_date_userId: { eventId, date: day(date), userId } },
        create: { eventId, date: day(date), userId, answer: "AVAILABLE", waiting: waits },
        update: { answer: "AVAILABLE", answeredByUserId: null, waiting: waits },
      });
    } else if (event.withSet) await this.joins.letSeeSet(teamId, eventId, date, userId);
    // Asking to join is told once, to the date's leaders too; asking to lead, to the admins, who confirm it.
    if (waits && part.part !== LEAD) {
      if (!asked) await this.joins.tellAsked(event, date, userId);
    } else await this.tellAdmins(teamId, event, date, dto.part, confirm ? "OFFER_TO_CONFIRM" : "VOLUNTEERED", row.user?.displayName ?? "", userId);
    return { id: row.id, userId, displayName: row.user?.displayName ?? "", partKey: row.partKey, status: row.status, guest: member ? null : ("account" as const) };
  }

  /** Someone gives up an open place they took themselves (issue #528), on a coming date: the admins are told. */
  async withdraw(userId: string, assignmentId: string): Promise<void> {
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, userId, assignedByUserId: userId }, include: { event: { select: { teamId: true } }, user: { select: { displayName: true } } } });
    if (!row) throw new NotFoundException("Not a place you took");
    const date = dateText(row.date);
    const event = await comingDate(this.prisma.client, row.event.teamId, row.eventId, date);
    await this.unassign(row.event.teamId, row.eventId, date, row.id, userId);
    if (row.status !== "DECLINED") await this.tellAdmins(row.event.teamId, event, date, row.partKey, "VOLUNTEER_WITHDREW", row.user?.displayName ?? "", userId);
  }

  /**
   * An admin of the event's team, or of its organisation, confirms an offer
   * that waits for one (issue #559): the place is the volunteer's, and
   * they're told. Declining it is taking them off the line-up. Someone who
   * waits to join (issue #788) is confirmed with it.
   */
  async confirmOffer(teamId: string, eventId: string, date: string, assignmentId: string, by: AuthenticatedUser) {
    if (!(await this.confirms(by, teamId))) throw new ForbiddenException("Only the team's or its organisation's admins confirm an offer");
    const event = await comingDate(this.prisma.client, teamId, eventId, date);
    const row = await this.prisma.client.teamEventAssignment.findFirst({ where: { id: assignmentId, eventId, date: day(date), event: { teamId } } });
    if (!row?.userId || row.assignedByUserId !== row.userId || row.status !== "PENDING") throw new NotFoundException("No offer waiting to be confirmed");
    const joining = await this.prisma.client.teamEventAnswer.count({ where: { eventId, date: day(date), userId: row.userId, waiting: true } });
    if (joining > 0) {
      await this.joins.confirm(teamId, eventId, date, row.userId, by, row.partKey === LEAD);
      return { id: row.id, status: "ACCEPTED" as const, note: row.note };
    }
    const updated = await this.prisma.client.teamEventAssignment.update({ where: { id: row.id }, data: { status: "ACCEPTED", respondedAt: new Date() } });
    const data = { event: titleOn(event, date), date, team: event.team.name, ...(await this.partData(event, row.partKey)) };
    await this.notifications.notify([{ userId: row.userId, kind: "OFFER_CONFIRMED", data, url: eventDatePath(eventId, date), teamId }], by.id);
    return { id: updated.id, status: updated.status, note: updated.note };
  }

  /** Whether someone confirms offers on a team's events (issue #559): its admins, its organisation's, a server admin. */
  private async confirms(user: AuthenticatedUser, teamId: string): Promise<boolean> {
    return this.access.runsTeam(user, teamId);
  }

  async tellAdmins(teamId: string, event: EventWithTeam, date: string, key: string, kind: "VOLUNTEERED" | "OFFER_TO_CONFIRM" | "VOLUNTEER_WITHDREW", by: string, except: string) {
    const admins = (await this.access.teamAdminIds(teamId)).map((userId) => ({ userId }));
    const data = { event: titleOn(event, date), date, team: event.team.name, by, ...(await this.partData(event, key)) };
    await this.notifications.notify(admins.map(({ userId: admin }) => ({ userId: admin, kind, data, url: eventDatePath(event.id, date), teamId })), except);
  }
}

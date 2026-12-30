import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { eventDatePath, AVAILABILITY_ANSWERS, peopleOn, peopleShort, peopleWithoutPlace, teamFull, type EventTeam, REHEARSAL_DAYS_BEFORE_MAX, addDays, missingRequired, volunteerOptions, callAt, wishOptions, coversPart, partCoverage, partKey, type EventPart, daysBetween, effectiveAnswer, eventDates, eventFallsOn, localDate, type AvailabilityAnswer, type AwayRange, type EventJoinRequest } from "@oneverse/core";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AnswerEventDateDto, CreateAwayDto } from "./dto/team-events.dto.js";
import { JoinsService } from "./joins.service.js";
import { placesElsewhere, type LineupConflict } from "./lineup.service.js";
import { switchesOn } from "./switches.service.js";
import { signedUpFor, signupKey } from "./signups.js";
import { changesOf, dateText, day, partsOf, refuseWhenFull, teamOn, rehearsalDatesOf, SHOWN_REHEARSALS, seriesTag, timingOf, withDates, type EventRow, type EventWithTeam, type RehearsalOf } from "./team-events.service.js";
import { withGroupsAbove } from "./groups-above.js";
import { clashNames, refuseTeamsClash, teamClashesOn, type TeamClash } from "./team-clashes.js";
import { AccessPolicyService } from "../access/access-policy.service.js";

/** The longest range of dates asked for at once. */
const MAX_RANGE_DAYS = 400;

const key = (eventId: string, date: string) => `${eventId}|${date}`;

/** A team on a date (TeamEventsService's teamOn), with how many people it has (issue #605): full at its max, short of its min. */
function withPeople<T extends EventTeam>(team: T | null | undefined, answers: Parameters<typeof peopleOn>[0], lineup: Parameters<typeof peopleOn>[1]) {
  if (!team) return null;
  const on = peopleOn(answers, lineup);
  return { ...team, on, full: teamFull(team, on), short: peopleShort(team, on) };
}

/** Who else is there on a date besides its line-up (issue #1079), by name, in the order of the alphabet. */
function othersOn(answers: readonly (Parameters<typeof peopleWithoutPlace>[0][number] & { user: { displayName: string } })[], lineup: Parameters<typeof peopleWithoutPlace>[1], viewerId: string) {
  const { joined, ifNeeded } = peopleWithoutPlace(answers, lineup);
  const nameOf = new Map(answers.map((one) => [one.userId, one.user.displayName]));
  const named = (ids: string[]) => ids.map((userId) => ({ userId, displayName: nameOf.get(userId) ?? "", mine: userId === viewerId })).sort((a, b) => a.displayName.localeCompare(b.displayName));
  return { joined: named(joined), ifNeeded: named(ifNeeded) };
}

/** The clashing team someone's on that day (issue #949), by name, while they aren't on this one too (an admin may have put them on both). */
function clashWhenOff(clash: TeamClash | undefined, answer: { answer: AvailabilityAnswer | null; away: boolean }, lineup: { userId: string | null; status: string }[], userId: string): string | null {
  if (!clash || answer.answer === "AVAILABLE" || lineup.some((place) => place.userId === userId && place.status !== "DECLINED")) return null;
  return clash.teamName;
}

/** Counts of a date's answers among the team's members: no answer is counted, never taken as Available. */
export type AnswerCounts = Record<AvailabilityAnswer | "NONE", number>;

/**
 * Who can play when (issue #235): each person's answer for an event's
 * date - Available, If needed, Not available, with a note seen only by
 * them and the team's admins - and the days they're away, across all
 * their teams, which answer Not available for every date in them that
 * they haven't answered themselves. Admins see everyone's answers and can
 * answer for someone (marked as theirs).
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly joins: JoinsService,
    private readonly access: AccessPolicyService,
  ) {}

  private async awayOf(userIds: string[], from: string, to: string): Promise<Map<string, (AwayRange & { note: string | null })[]>> {
    const rows = await this.prisma.client.userAway.findMany({ where: { userId: { in: userIds }, from: { lte: day(to) }, to: { gte: day(from) } } });
    const byUser = new Map<string, (AwayRange & { note: string | null })[]>();
    for (const row of rows) byUser.set(row.userId, [...(byUser.get(row.userId) ?? []), { from: dateText(row.from), to: dateText(row.to), note: row.note }]);
    return byUser;
  }

  /**
   * The viewer's answer on each of `dates`, and for the team's admins the
   * counts among its members and how its parts are covered (issue #235,
   * phase 7). Dates come from TeamEventsService.dates().
   */
  async withAnswers<T extends { eventId: string; date: string; startsAt: string; endsAt: string; parts?: EventPart[]; rehearsalFor?: object | null; team?: (EventTeam & { own: object | null }) | null }>(teamId: string, viewerId: string, isAdmin: boolean, dates: T[]) {
    if (dates.length === 0) return [];
    const from = dates.reduce((min, d) => (d.date < min ? d.date : min), dates[0]!.date);
    const to = dates.reduce((max, d) => (d.date > max ? d.date : max), dates[0]!.date);
    const memberRows = isAdmin ? await this.prisma.client.teamMembership.findMany({ where: { teamId }, select: { userId: true, positionIds: true, user: { select: { instruments: true, techRoles: true } } } }) : [];
    // The team's members: anyone else on a line-up is a guest.
    const memberIds = new Set((await this.prisma.client.teamMembership.findMany({ where: { teamId }, select: { userId: true } })).map((m) => m.userId));
    // What the viewer plays: places offered for a swap they could take.
    const viewerUser = await this.prisma.client.user.findUnique({ where: { id: viewerId }, select: { instruments: true, techRoles: true } });
    // …and the group's positions they cover (issue #241).
    const viewerMembership = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId: viewerId } }, select: { positionIds: true } });
    const eventRows = await this.prisma.client.teamEvent.findMany({ where: { id: { in: [...new Set(dates.map((d) => d.eventId))] } }, select: { id: true, organizationEventId: true, timeZone: true } });
    const timeZoneOf = new Map(eventRows.map((e) => [e.id, e.timeZone]));
    const viewerAt = viewerUser ? { ...viewerUser, positionIds: viewerMembership?.positionIds ?? [] } : null;
    // The team's positions, by name (issue #605): those its members wish to play.
    const positions = await this.prisma.client.teamPosition.findMany({ where: { teamId }, select: { id: true, name: true } });
    // The viewer's teams: the open places (issue #528) they may take.
    // Their groups and those above them (issue #549): whose open places they may take.
    const viewerTeams = await withGroupsAbove(this.prisma.client, (await this.prisma.client.teamMembership.findMany({ where: { userId: viewerId }, select: { teamId: true } })).map((m) => m.teamId));
    const members = isAdmin ? memberRows.map((m) => m.userId) : [viewerId];
    const userIds = members.includes(viewerId) ? members : [...members, viewerId];
    const [answers, comingRows, away, lineupRows] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({
        where: { eventId: { in: [...new Set(dates.map((d) => d.eventId))] }, date: { gte: day(from), lte: day(to) }, userId: { in: userIds } },
      }),
      // Who joined (issue #605), for how many people each date has, and who can if needed (issue #1079).
      this.prisma.client.teamEventAnswer.findMany({ where: { eventId: { in: [...new Set(dates.map((d) => d.eventId))] }, date: { gte: day(from), lte: day(to) }, answer: { in: ["AVAILABLE", "IF_NEEDED"] } }, select: { eventId: true, date: true, userId: true, answer: true, waiting: true, user: { select: { displayName: true } } } }),
      this.awayOf(userIds, from, to),
      this.prisma.client.teamEventAssignment.findMany({
        where: { eventId: { in: [...new Set(dates.map((d) => d.eventId))] }, date: { gte: day(from), lte: day(to) } },
        include: { user: { select: { displayName: true } }, uploadLink: { select: { sentAt: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    // For the admins: the places that clash with another of the person's, at the same time.
    const dateOf = new Map(dates.map((d) => [key(d.eventId, d.date), d]));
    const elsewhere = isAdmin
      ? await placesElsewhere(
          this.prisma.client,
          lineupRows.flatMap((row) => {
            const when = dateOf.get(key(row.eventId, dateText(row.date)));
            return when && row.userId && row.status !== "DECLINED" ? [{ id: row.id, userId: row.userId, eventId: row.eventId, date: when.date, startsAt: when.startsAt, endsAt: when.endsAt }] : [];
          }),
        )
      : new Set<string>();
    // Who's on a team that clashes with this one that day (issue #949): the viewer, and for the admins everyone on the line-up.
    const clashOf = await teamClashesOn(this.prisma.client, dates, isAdmin ? undefined : [viewerId]);
    const onLineup = (row: { eventId: string; date: Date; userId: string | null }) => clashOf(row.eventId, dateText(row.date), row.userId);
    const clashName = await clashNames(this.access, viewerId, isAdmin ? lineupRows.flatMap((row) => onLineup(row)?.teamId ?? []) : []);
    // Places offered to one person (issue #950): the viewer's own, and those offered to them.
    const switches = await switchesOn(this.prisma.client, viewerId, lineupRows.map((row) => row.id));
    const byDate = new Map<string, typeof answers>();
    for (const answer of answers) {
      const k = key(answer.eventId, dateText(answer.date));
      byDate.set(k, [...(byDate.get(k) ?? []), answer]);
    }
    // Who asked to join and waits (issue #788), for whoever may confirm them.
    const asking = await this.joins.asking(viewerId, dates.filter((date) => !date.rehearsalFor).map((date) => ({ eventId: date.eventId, date: date.date, runs: isAdmin })));
    return dates.map((date) => {
      const viewer = viewerAt;
      const given = byDate.get(key(date.eventId, date.date)) ?? [];
      const mine = given.find((answer) => answer.userId === viewerId);
      const myAnswer = { ...effectiveAnswer(mine?.answer ?? null, away.get(viewerId) ?? [], date.date), note: mine?.note ?? null, byAdmin: !!mine?.answeredByUserId, wishes: mine?.wishes ?? [], waiting: !!mine?.waiting };
      const placed = lineupRows.filter((row) => row.eventId === date.eventId && dateText(row.date) === date.date);
      const onDate = comingRows.filter((one) => one.eventId === date.eventId && dateText(one.date) === date.date);
      const clash = clashWhenOff(clashOf(date.eventId, date.date, viewerId), myAnswer, placed, viewerId);
      let counts: AnswerCounts | null = null;
      let coverage: ReturnType<typeof partCoverage> | null = null;
      const shownOf = new Map<string, { answer: AvailabilityAnswer | null; away: boolean }>();
      // A rehearsal takes no answers: nothing to count.
      if (isAdmin && !date.rehearsalFor) {
        counts = { AVAILABLE: 0, IF_NEEDED: 0, UNAVAILABLE: 0, NONE: 0 };
        const answered = memberRows.map(({ userId, user, positionIds }) => {
          const own = given.find((answer) => answer.userId === userId)?.answer ?? null;
          const shown = effectiveAnswer(own, away.get(userId) ?? [], date.date);
          shownOf.set(userId, shown);
          return { ...user, positionIds, answer: shown.answer };
        });
        for (const member of answered) counts[member.answer ?? "NONE"]++;
        if (date.parts?.length) coverage = partCoverage(date.parts, answered, placed);
      }
      // Who's on which part (issue #235, phase 7): for everyone; their notes and the clashes, for the admins and themselves.
      const lineup = placed.map((row) => {
        const mine = row.userId === viewerId;
        const conflicts: LineupConflict[] = [];
        if (isAdmin && row.status !== "DECLINED") {
          const shown = row.userId ? shownOf.get(row.userId) : undefined;
          if (shown?.away) conflicts.push("AWAY");
          else if (shown?.answer === "UNAVAILABLE") conflicts.push("UNAVAILABLE");
          if (onLineup(row)) conflicts.push("CLASH");
          else if (elsewhere.has(row.id)) conflicts.push("ELSEWHERE");
        }
        const clashing = conflicts.includes("CLASH") ? onLineup(row) : undefined;
        const part = date.parts?.find((one) => partKey(one) === row.partKey);
        const onIt = placed.some((other) => other.userId === viewerId && other.partKey === row.partKey && other.status !== "DECLINED");
        return {
          id: row.id,
          userId: row.userId,
          displayName: row.user?.displayName ?? row.guestName ?? "",
          partKey: row.partKey,
          status: row.status,
          // A guest (issue #235, phase 7): one of an admin's People, or someone without an account.
          guest: !row.userId ? ("external" as const) : memberIds.has(row.userId) ? null : ("account" as const),
          // How to reach a speaker without an account (issue #523): the admins only.
          guestEmail: isAdmin ? row.guestEmail : null,
          // The link they send files with (issue #526): when it was last sent.
          speakerLinkSentAt: isAdmin ? (row.uploadLink?.sentAt.toISOString() ?? null) : null,
          mine,
          note: isAdmin || mine ? row.note : null,
          // A place one took oneself (issue #528): one may give it up.
          volunteered: !!row.userId && row.assignedByUserId === row.userId,
          conflicts,
          ...(clashing && { clash: clashName(clashing) }),
          // A replacement looked for (issue #235, phase 7), and whether the viewer could take it.
          swap: row.swapRequestedAt && row.status !== "DECLINED" ? { requestedAt: row.swapRequestedAt.toISOString(), note: row.swapNote } : null,
          // Those who answered If needed first, until it's offered to everyone (issue #240).
          canTake: !clash && !!row.swapRequestedAt && row.status !== "DECLINED" && !mine && !onIt && !!part && !!viewer && coversPart(viewer, part) && (!!row.swapWidenedAt || myAnswer.answer === "IF_NEEDED"),
          ...(row.status !== "DECLINED" && switches.has(row.id) && { switch: switches.get(row.id) }),
        };
      });
      // Issue #528: the required parts still to fill, and the open places the viewer may take (coming dates).
      const coming = date.date >= localDate(new Date(), timeZoneOf.get(date.eventId) ?? "UTC");
      return {
        ...date,
        myAnswer,
        counts,
        coverage,
        lineup,
        // Who else is there, for everyone in the team as the line-up is (issue #1079).
        ...(!date.rehearsalFor && { others: othersOn(onDate, placed, viewerId) }),
        asking: asking.get(key(date.eventId, date.date)) ?? [],
        wishOptions: viewer ? wishOptions(date.parts ?? [], viewer, positions) : [],
        missing: missingRequired(date.parts ?? [], placed),
        // Only the places they cover (issue #605); the team's admins name anyone.
        volunteerOptions: coming && !clash && !date.rehearsalFor ? volunteerOptions(date.parts ?? [], placed, viewerId, viewerTeams, viewer ?? undefined) : [],
        clash,
        team: withPeople(date.team, onDate, placed),
      };
    });
  }

  private async eventOn(teamId: string, eventId: string, date: string): Promise<EventWithTeam> {
    const event = await this.prisma.client.teamEvent.findFirst({ where: { id: eventId, teamId }, include: { ...withDates, team: { select: { name: true } } } });
    if (event?.rehearsalForId) throw new BadRequestException(["A rehearsal follows its event's line-up: answer for that event"]);
    if (!event || !eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    if (date < localDate(new Date(), event.timeZone)) throw new BadRequestException(["That date is over"]);
    return event;
  }

  /** Someone's answer for a date: their own, or an admin's for them (`by`). */
  async answer(teamId: string, eventId: string, date: string, userId: string, dto: AnswerEventDateDto, by: string | null = null) {
    const event = await this.eventOn(teamId, eventId, date);
    if (by) {
      const member = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } } });
      if (!member) throw new NotFoundException("Not a member of the team");
    }
    // The parts they'd like to play (issue #520): among those they may wish for; none when they can't come.
    const wishes = dto.answer === "UNAVAILABLE" ? [] : dto.wishes === undefined ? undefined : await this.checkedWishes(teamId, event, date, userId, dto.wishes);
    // Joining a team with all the people it takes (issue #605) is refused, unless they're on it already.
    const before = await this.prisma.client.teamEventAnswer.findUnique({ where: { eventId_date_userId: { eventId, date: day(date), userId } }, select: { waiting: true } });
    // Joining may wait to be confirmed (issue #788); an admin answering for them confirms them.
    const waiting = dto.answer === "AVAILABLE" && !by && (await this.joins.waits(event, date, userId));
    // On a team that clashes with this one that day (issue #949): an admin may answer for them anyway.
    if (dto.answer === "AVAILABLE" && !before?.waiting && !(by && dto.anyway)) await refuseTeamsClash(this.prisma.client, this.access, event, date, userId, by ?? undefined);
    if (dto.answer === "AVAILABLE" && !(waiting && before?.waiting)) await refuseWhenFull(this.prisma.client, event, date, userId);
    // Someone who asked, answering otherwise: what they asked for is taken back, or theirs now.
    if (before?.waiting && !waiting) {
      if (dto.answer === "AVAILABLE") await this.prisma.client.$transaction((tx) => this.joins.accept(tx, event, date, userId, { leading: true, offers: true }));
      else await this.joins.takeBack(this.prisma.client, eventId, date, userId);
    }
    const data = { answer: dto.answer, note: dto.note === undefined ? undefined : dto.note, answeredByUserId: by, waiting, ...(wishes !== undefined && { wishes }) };
    const row = await this.prisma.client.teamEventAnswer.upsert({
      where: { eventId_date_userId: { eventId, date: day(date), userId } },
      create: { eventId, date: day(date), userId, ...data, note: dto.note ?? null },
      update: data,
    });
    if (waiting && !before?.waiting) await this.joins.tellAsked(event, date, userId);
    // Can't make it (issue #605): they leave their places that date - those they took themselves go, the others are declined.
    if (dto.answer === "UNAVAILABLE") await this.leavePlaces(eventId, date, userId);
    if (by) {
      // They're told an admin answered for them (issue #236).
      const [admin, team] = await Promise.all([this.prisma.client.user.findUnique({ where: { id: by }, select: { displayName: true } }), this.prisma.client.team.findUnique({ where: { id: teamId }, select: { name: true } })]);
      const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
      await this.notifications.notify([{ userId, kind: "ANSWERED_FOR_YOU", data: { event: shown?.title || event.title, date, team: team?.name ?? "", answer: row.answer, by: admin?.displayName ?? "" }, url: eventDatePath(eventId, date), teamId }], by);
    }
    return { answer: row.answer, note: row.note, away: false, byAdmin: !!row.answeredByUserId, wishes: row.wishes, waiting: row.waiting };
  }

  /**
   * Someone who can't make a date leaves its line-up (issue #605): the
   * places they took themselves go, those they were given are declined
   * (their admins see it, as when they decline).
   */
  private async leavePlaces(eventId: string, date: string, userId: string): Promise<void> {
    const where = { eventId, date: day(date), userId };
    await this.prisma.client.teamEventAssignment.deleteMany({ where: { ...where, assignedByUserId: userId } });
    // Nothing left to switch (issue #950).
    await this.prisma.client.placeSwitch.deleteMany({ where: { OR: [{ assignment: where }, { forAssignment: where }] } });
    await this.prisma.client.teamEventAssignment.updateMany({ where: { ...where, status: { not: "DECLINED" } }, data: { status: "DECLINED", respondedAt: new Date(), swapRequestedAt: null, swapNote: null, swapWidenedAt: null } });
  }

  /** What someone may wish to play on an event's date (issues #520, #605): its positions, then what they play that it doesn't ask for. */
  private async wishOptionsOf(teamId: string, event: Pick<EventRow, "parts" | "dates" | "organizationEventId">, date: string, userId: string): Promise<EventPart[]> {
    const [user, membership, positions] = await Promise.all([
      this.prisma.client.user.findUnique({ where: { id: userId }, select: { instruments: true, techRoles: true } }),
      this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { positionIds: true } }),
      this.prisma.client.teamPosition.findMany({ where: { teamId }, select: { id: true, name: true } }),
    ]);
    return wishOptions(partsOf(event, date), { instruments: user?.instruments ?? [], techRoles: user?.techRoles ?? [], positionIds: membership?.positionIds ?? [] }, positions);
  }

  private async checkedWishes(teamId: string, event: Pick<EventRow, "parts" | "dates" | "organizationEventId">, date: string, userId: string, wishes: string[]): Promise<string[]> {
    const allowed = new Set((await this.wishOptionsOf(teamId, event, date, userId)).map(partKey));
    const unknown = wishes.filter((wish) => !allowed.has(wish));
    if (unknown.length > 0) throw new BadRequestException([`wishes must be among the date's parts, or what they play when it lists none: ${unknown.join(", ")}`]);
    return [...new Set(wishes)];
  }

  /** A date's answer taken back: no answer again (or away, if the date is in a range they're away). */
  async clear(teamId: string, eventId: string, date: string, userId: string): Promise<void> {
    await this.eventOn(teamId, eventId, date);
    // Asking to join (issue #788) taken back, with the places asked for.
    const asked = await this.prisma.client.teamEventAnswer.count({ where: { eventId, date: day(date), userId, waiting: true } });
    if (asked > 0) await this.joins.takeBack(this.prisma.client, eventId, date, userId);
    await this.prisma.client.teamEventAnswer.deleteMany({ where: { eventId, date: day(date), userId } });
  }

  /** Every member's answer for a date, for the team's admins: with their notes, who answered, whether they're away, and the clashing team they're on (issue #949). */
  async answersFor(teamId: string, eventId: string, date: string, viewerId: string) {
    const event = await this.prisma.client.teamEvent.findFirst({ where: { id: eventId, teamId }, include: withDates });
    if (!event || !eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    const members = await this.prisma.client.teamMembership.findMany({
      where: { teamId },
      select: { role: true, positionIds: true, user: { select: { id: true, displayName: true, avatarUrl: true, instruments: true, techRoles: true } } },
    });
    const userIds = members.map((m) => m.user.id);
    const [answers, away, clashOf] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where: { eventId, date: day(date), userId: { in: userIds } }, include: { answeredBy: { select: { displayName: true } } } }),
      this.awayOf(userIds, date, date),
      teamClashesOn(this.prisma.client, [{ eventId, date }], userIds),
    ]);
    const clashName = await clashNames(this.access, viewerId, userIds.flatMap((userId) => clashOf(eventId, date, userId)?.teamId ?? []));
    const order: (AvailabilityAnswer | null)[] = [...AVAILABILITY_ANSWERS, null];
    return members
      .map(({ user, role, positionIds }) => {
        const own = answers.find((answer) => answer.userId === user.id);
        const ranges = away.get(user.id) ?? [];
        const shown = effectiveAnswer(own?.answer ?? null, ranges, date);
        const clash = clashOf(eventId, date, user.id);
        return {
          userId: user.id,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
          instruments: user.instruments,
          techRoles: user.techRoles,
          positionIds,
          role,
          ...shown,
          note: own?.note ?? (shown.away ? (ranges[0]?.note ?? null) : null),
          answeredBy: own?.answeredBy?.displayName ?? null,
          wishes: own?.wishes ?? [],
          waiting: !!own?.waiting,
          ...(clash && { clash: clashName(clash) }),
        };
      })
      .sort((a, b) => order.indexOf(a.answer) - order.indexOf(b.answer) || a.displayName.localeCompare(b.displayName));
  }

  // --- the days someone is away

  async awayList(userId: string) {
    const rows = await this.prisma.client.userAway.findMany({ where: { userId }, orderBy: { from: "asc" } });
    return rows.map((row) => ({ id: row.id, from: dateText(row.from), to: dateText(row.to), note: row.note }));
  }

  async addAway(userId: string, dto: CreateAwayDto) {
    if (daysBetween(dto.from, dto.to) > 366) throw new BadRequestException(["to must be at most a year after from"]);
    const row = await this.prisma.client.userAway.create({ data: { userId, from: day(dto.from), to: day(dto.to), note: dto.note || null } });
    return { id: row.id, from: dto.from, to: dto.to, note: row.note };
  }

  /** Days away changed: their first and last day, and note. */
  async updateAway(userId: string, id: string, dto: CreateAwayDto) {
    if (daysBetween(dto.from, dto.to) > 366) throw new BadRequestException(["to must be at most a year after from"]);
    const { count } = await this.prisma.client.userAway.updateMany({ where: { id, userId }, data: { from: day(dto.from), to: day(dto.to), note: dto.note || null } });
    if (count === 0) throw new NotFoundException("Not found");
    return { id, from: dto.from, to: dto.to, note: dto.note || null };
  }

  async removeAway(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.client.userAway.deleteMany({ where: { id, userId } });
    if (count === 0) throw new NotFoundException("Not found");
  }

  // --- someone's calendar, across their teams

  /**
   * One date, as on someone's calendar (issue #575): for its page in every
   * app. Only a date of one of their teams, or one they're on the line-up
   * of as a guest; with the event's rehearsals for it.
   */
  async myDate(userId: string, eventId: string, date: string) {
    // A group's date, for an admin of its organisation who runs it without being in it (issue #619).
    const owner = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, select: { teamId: true, team: { select: { organization: { select: { memberships: { where: { userId, role: "ADMIN" }, select: { id: true } } } } } } } });
    const runs = owner?.team.organization?.memberships.length ? [owner.teamId] : [];
    const [found] = (await this.myDates(userId, date, date, runs)).filter((one) => one.eventId === eventId && one.date === date);
    if (!found) throw new NotFoundException("No such date on your calendar");
    const parent = found.rehearsalFor ? null : await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, include: withDates });
    const rehearsals = parent ? await this.prisma.client.teamEvent.findMany({ where: { rehearsalForId: eventId, ...SHOWN_REHEARSALS }, include: withDates }) : [];
    return {
      ...found,
      locationId: parent?.locationId ?? null,
      note: parent?.note ?? null,
      event: parent ? await this.eventOfDate(userId, parent, found.isAdmin) : null,
      rehearsals: rehearsals
        .flatMap((rehearsal) => rehearsalDatesOf(rehearsal, parent!, addDays(date, -REHEARSAL_DAYS_BEFORE_MAX), date).filter((one) => one.forDate === date && !one.cancelled).map((one) => ({ eventId: rehearsal.id, date: one.date, startsAt: one.startsAt, endsAt: one.endsAt, title: rehearsal.title })))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    };
  }

  /**
   * The event a date comes from (issue #599), for its page: how it repeats,
   * the organisation's event it's a group's part of, and whether the viewer
   * may change it - a team's admins their team's own event, an organisation's
   * admins and the event's organiser the organisation's.
   */
  private async eventOfDate(userId: string, event: { id: string; date: Date; startTime: string; repeatEveryWeeks: number | null; repeatUntil: Date | null; organizationEventId: string | null }, teamAdmin: boolean) {
    const repeat = (everyWeeks: number | null, until: Date | null) => (everyWeeks ? { everyWeeks, until: until ? dateText(until) : null } : null);
    if (!event.organizationEventId) return { id: event.id, firstDate: dateText(event.date), startTime: event.startTime, repeat: repeat(event.repeatEveryWeeks, event.repeatUntil), organization: null, canEdit: teamAdmin };
    const planned = await this.prisma.client.organizationEvent.findUnique({
      where: { id: event.organizationEventId },
      select: { id: true, date: true, startTime: true, repeatEveryWeeks: true, repeatUntil: true, hostUserId: true, organization: { select: { id: true, name: true, memberships: { where: { userId }, select: { role: true } } } } },
    });
    if (!planned) return null;
    return {
      id: planned.id,
      firstDate: dateText(planned.date),
      startTime: planned.startTime,
      repeat: repeat(planned.repeatEveryWeeks, planned.repeatUntil),
      organization: { id: planned.organization.id, name: planned.organization.name },
      canEdit: planned.organization.memberships[0]?.role === "ADMIN" || planned.hostUserId === userId,
    };
  }

  /**
   * The dates of every team someone is in, from `from` to `to`, with their
   * answer and each date's set; `runs`: teams they run from their
   * organisation without being in them (issue #619), as their admin.
   */
  async myDates(userId: string, from: string, to: string, runs: string[] = []) {
    if (to < from) throw new BadRequestException(["to must not be before from"]);
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new BadRequestException([`to must be at most ${MAX_RANGE_DAYS} days after from`]);
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true, role: true, positionIds: true, team: { select: { name: true, color: true, avatarUrl: true } } } });
    const outside = runs.filter((teamId) => !memberships.some((m) => m.teamId === teamId));
    if (outside.length > 0) {
      const teams = await this.prisma.client.team.findMany({ where: { id: { in: outside } }, select: { id: true, name: true, color: true, avatarUrl: true } });
      memberships.push(...teams.map(({ id, ...team }) => ({ teamId: id, role: "ADMIN" as const, positionIds: [] as string[], team })));
    }
    // The positions they cover, team by team (issue #241).
    const positionsIn = new Map(memberships.map((m) => [m.teamId, m.positionIds]));
    const me = await this.prisma.client.user.findUnique({ where: { id: userId }, select: { instruments: true, techRoles: true } });
    const memberTeams = new Set(memberships.map((m) => m.teamId));
    const reach = await withGroupsAbove(this.prisma.client, memberTeams);
    // A guest's dates too (issue #235, phase 7): the events of other teams they're on a line-up for.
    const guestOn = await this.prisma.client.teamEventAssignment.findMany({ where: { userId, date: { gte: day(from), lte: day(to) }, event: { teamId: { notIn: [...memberTeams] } } }, select: { eventId: true, date: true } });
    const guestDates = new Set(guestOn.map((row) => key(row.eventId, dateText(row.date))));
    const events = await this.prisma.client.teamEvent.findMany({
      where: { AND: [{ OR: [{ teamId: { in: [...memberTeams] } }, { id: { in: guestOn.map((row) => row.eventId) } }, { rehearsalForId: { in: guestOn.map((row) => row.eventId) } }] }, SHOWN_REHEARSALS] },
      include: { ...withDates, team: { select: { name: true, color: true, avatarUrl: true } } },
    });
    const [answers, comingRows, positions, away, lineupRows] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where: { userId, eventId: { in: events.map((e) => e.id) }, date: { gte: day(from), lte: day(to) } } }),
      // Who joined (issue #605), for how many people each date has, and who can if needed (issue #1079).
      this.prisma.client.teamEventAnswer.findMany({ where: { eventId: { in: events.map((e) => e.id) }, date: { gte: day(from), lte: day(to) }, answer: { in: ["AVAILABLE", "IF_NEEDED"] } }, select: { eventId: true, date: true, userId: true, answer: true, waiting: true, user: { select: { displayName: true } } } }),
      // Their teams' positions, by name (issue #605): what they may wish to play.
      this.prisma.client.teamPosition.findMany({ where: { teamId: { in: [...memberTeams] } }, select: { id: true, name: true } }),
      this.awayOf([userId], from, to),
      this.prisma.client.teamEventAssignment.findMany({
        where: { eventId: { in: events.map((e) => e.id) }, date: { gte: day(from), lte: day(to) } },
        include: { user: { select: { displayName: true } }, uploadLink: { select: { sentAt: true } } },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    // The dates one's on a clashing team of the same event (issue #949).
    const clashOf = await teamClashesOn(this.prisma.client, events.flatMap((event) => (event.organizationEventId ? eventDates(timingOf(event), from, to, changesOf(event)).map((date) => ({ eventId: event.id, date: date.date })) : [])), [userId]);
    const switches = await switchesOn(this.prisma.client, userId, lineupRows.map((row) => row.id));
    const answerOf = new Map(answers.map((answer) => [key(answer.eventId, dateText(answer.date)), answer]));
    // Rehearsals (issue #235, phase 7): shown for the dates one signed up for.
    const rehearsalsOf = events.flatMap((event) => {
      const parent = event.rehearsalForId ? events.find((one) => one.id === event.rehearsalForId) : null;
      return parent ? rehearsalDatesOf(event, parent, from, to).map((date) => ({ event, parent, date })) : [];
    });
    const signedUp = await signedUpFor(this.prisma.client, rehearsalsOf.map(({ parent, date }) => ({ eventId: parent.id, date: date.forDate })));
    const rehearsalItems = rehearsalsOf
      .filter(({ parent, date }) => signedUp.get(signupKey(parent.id, date.forDate))?.includes(userId))
      .map(({ event, parent, date: { forDate, ...date } }) => {
        const membership = memberships.find((m) => m.teamId === event.teamId);
        const row = parent.dates.find((one) => dateText(one.date) === forDate);
        return {
          ...date,
          eventId: event.id,
          organizationEventId: null as string | null,
          title: event.title,
          place: event.place,
          rooms: event.rooms.map((room) => room.name),
          timeZone: event.timeZone,
          callAt: callAt(date.startsAt, event.callMinutes),
          repeats: !!parent.repeatEveryWeeks,
          teamId: event.teamId,
          teamName: event.team.name,
          teamColor: event.team.color,
          teamAvatarUrl: event.team.avatarUrl,
          isAdmin: membership?.role === "ADMIN",
          guest: !membership,
          setlistId: row?.setlist?.id ?? null,
          songCount: row?.setlist?._count.items ?? 0,
          myAnswer: { answer: null, away: false, note: null, byAdmin: false, wishes: [] as string[], waiting: false },
          parts: [],
          team: null as ReturnType<typeof withPeople>,
          wishOptions: [] as EventPart[],
          missing: [] as string[],
          volunteerOptions: [] as string[],
          clash: null as string | null,
          lineup: [],
          asking: [] as EventJoinRequest[],
          rehearsalFor: { eventId: parent.id, date: forDate, title: row?.title || parent.title } as RehearsalOf | null,
        };
      });
    // Who asked to join and waits (issue #788), for whoever may confirm them: each date's admins and leaders.
    const asking = await this.joins.asking(
      userId,
      events.filter((event) => !event.rehearsalForId).flatMap((event) => {
        const runs = memberships.find((m) => m.teamId === event.teamId)?.role === "ADMIN";
        return eventDates(timingOf(event), from, to, changesOf(event)).map((date) => ({ eventId: event.id, date: date.date, runs }));
      }),
    );
    return [
      ...rehearsalItems,
      ...events.filter((event) => !event.rehearsalForId).flatMap((event) => {
        const membership = memberships.find((m) => m.teamId === event.teamId);
        const rows = new Map(event.dates.map((row) => [dateText(row.date), row]));
        // In another team's event as a guest: only the dates one's on the line-up.
        return eventDates(timingOf(event), from, to, changesOf(event)).filter((date) => membership || guestDates.has(key(event.id, date.date))).map((date) => {
          const mine = answerOf.get(key(event.id, date.date));
          const row = rows.get(date.date);
          const dayLineup = lineupRows.filter((one) => one.eventId === event.id && dateText(one.date) === date.date);
          const myAnswer = { ...effectiveAnswer(mine?.answer ?? null, away.get(userId) ?? [], date.date), note: mine?.note ?? null, byAdmin: !!mine?.answeredByUserId, wishes: mine?.wishes ?? [], waiting: !!mine?.waiting };
          const onDate = comingRows.filter((one) => one.eventId === event.id && dateText(one.date) === date.date);
          const clash = clashWhenOff(clashOf(event.id, date.date, userId), myAnswer, dayLineup, userId);
          return {
            ...date,
            eventId: event.id,
            // A group's part of an organisation's event (issue #241): the calendars show the date once for all one's groups.
            organizationEventId: event.organizationEventId,
            title: date.title || event.title,
            place: event.place,
            // The venue's rooms (issue #563), by name.
            rooms: event.rooms.map((room) => room.name),
            timeZone: event.timeZone,
            callAt: callAt(date.startsAt, event.callMinutes),
            repeats: !!event.repeatEveryWeeks,
            teamId: event.teamId,
            teamName: event.team.name,
            teamColor: event.team.color,
            teamAvatarUrl: event.team.avatarUrl,
            isAdmin: membership?.role === "ADMIN",
            guest: !membership,
            setlistId: row?.setlist?.id ?? null,
            songCount: row?.setlist?._count.items ?? 0,
            // The series it's in (issue #612), if any.
            series: seriesTag(row),
            myAnswer,
            clash,
            parts: partsOf(event, date.date),
            // Its team's leaders and people that date (issue #605), and how many it has.
            team: withPeople(teamOn(event, date.date), onDate, dayLineup),
            // What they may say they'd like to play (issue #520).
            wishOptions: wishOptions(partsOf(event, date.date), { instruments: me?.instruments ?? [], techRoles: me?.techRoles ?? [], positionIds: positionsIn.get(event.teamId) ?? [] }, positions),
            rehearsalFor: null as RehearsalOf | null,
            // Issue #528: the required parts still to fill, and the open places one may take.
            missing: missingRequired(partsOf(event, date.date), dayLineup),
            volunteerOptions: !clash && date.date >= localDate(new Date(), event.timeZone) && me ? volunteerOptions(partsOf(event, date.date), dayLineup, userId, reach, { ...me, positionIds: positionsIn.get(event.teamId) ?? [] }) : [],
            asking: asking.get(key(event.id, date.date)) ?? [],
            // Who else is there (issue #1079): for the team's own, not a guest.
            ...(membership && { others: othersOn(onDate, dayLineup, userId) }),
            // Who's on which part; one's own place to accept or decline.
            lineup: dayLineup.map((row) => {
                const part = partsOf(event, date.date).find((one) => partKey(one) === row.partKey);
                const offered = !!row.swapRequestedAt && row.status !== "DECLINED";
                const onIt = lineupRows.some((other) => other.eventId === row.eventId && dateText(other.date) === date.date && other.userId === userId && other.partKey === row.partKey && other.status !== "DECLINED");
                return {
                  id: row.id,
                  userId: row.userId,
                  displayName: row.user?.displayName ?? row.guestName ?? "",
                  partKey: row.partKey,
                  status: row.status,
                  guest: !row.userId ? ("external" as const) : row.userId === userId && !memberTeams.has(event.teamId) ? ("account" as const) : null,
                  // As on the team's calendar (issues #523, #526): the admins only.
                  guestEmail: membership?.role === "ADMIN" ? row.guestEmail : null,
                  speakerLinkSentAt: membership?.role === "ADMIN" ? (row.uploadLink?.sentAt.toISOString() ?? null) : null,
                  mine: row.userId === userId,
                  note: row.userId === userId ? row.note : null,
                  volunteered: !!row.userId && row.assignedByUserId === row.userId,
                  conflicts: [] as LineupConflict[],
                  swap: offered ? { requestedAt: row.swapRequestedAt!.toISOString(), note: row.swapNote } : null,
                  canTake:
                    !clash &&
                    offered &&
                    row.userId !== userId &&
                    !onIt &&
                    !!part &&
                    !!me &&
                    coversPart({ ...me, positionIds: positionsIn.get(event.teamId) ?? [] }, part) &&
                    (!!row.swapWidenedAt || effectiveAnswer(answerOf.get(key(event.id, date.date))?.answer ?? null, away.get(userId) ?? [], date.date).answer === "IF_NEEDED"),
                  ...(row.status !== "DECLINED" && switches.has(row.id) && { switch: switches.get(row.id) }),
                };
              }),
          };
        });
      }),
    ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }
}

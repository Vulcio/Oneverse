import { Injectable, Logger } from "@nestjs/common";
import {
  addDays,
  ASK_TURN_HOURS,
  effectiveAnswer,
  emptyPlaces,
  emptyPlacesListDue,
  eventDatePath,
  eventDates,
  isAskedPart,
  isAskingTime,
  LEAD,
  localDate,
  partKey,
  PEOPLE_PLACE,
  placeAskOrder,
  placeAsking,
  type EmptyPlace,
  type EventPart,
  type NotificationPart,
} from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { NotificationsService, type NotificationInput } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { LineupService, placesElsewhere } from "./lineup.service.js";
import { teamClashesOn } from "./team-clashes.js";
import { changesOf, dateText, day, partsOf, teamOn, timingOf, withDates, type EventWithTeam } from "./team-events.service.js";

const HOUR_MS = 3_600_000;
/** Someone's dates counted for who serves least: this many days before and after the one asked about. */
const SERVING_DAYS = 45;
/** How many dates the admins' list names. */
const LISTED_DATES = 5;

/** A coming date with places empty. */
type EmptyDate = { event: EventWithTeam; date: string; title: string; startsAt: string; endsAt: string; parts: EventPart[]; places: EmptyPlace[] };

/**
 * Empty places looked after ahead of time (issue #950), for the teams whose
 * admins turned it on: people who could take one are asked, one person at a
 * time, then everyone as the date comes near; and the admins get one list a
 * week of what's still empty. Run by the hourly reminders job.
 */
@Injectable()
export class EmptyPlacesService {
  private readonly logger = new Logger(EmptyPlacesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly lineup: LineupService,
    private readonly access: AccessPolicyService,
  ) {}

  /** Asks what's due now, and sends the lists due; a team that fails doesn't stop the others. */
  async run(now = new Date()): Promise<{ placesAsked: number; placeLists: number }> {
    const teams = await this.prisma.client.team.findMany({ where: { askAheadWeeks: { not: null } }, select: { id: true, name: true, askAheadWeeks: true, emptyPlacesListAt: true } });
    let placesAsked = 0;
    let placeLists = 0;
    for (const team of teams) {
      try {
        const dates = await this.emptyDates(team.id, team.askAheadWeeks!, now);
        for (const date of dates) if (isAskingTime(date.event.timeZone, now)) placesAsked += await this.ask(date, team.askAheadWeeks!, now);
        if (await this.sendList(team, dates, now)) placeLists++;
      } catch (error) {
        this.logger.error(`Empty places of team ${team.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (placesAsked + placeLists > 0) this.logger.log(`Empty places: ${placesAsked} asked, ${placeLists} list(s) sent`);
    return { placesAsked, placeLists };
  }

  /** A team's coming dates with places empty, soonest first, up to `weeks` ahead. Those filled since are asked about afresh if they empty again. */
  private async emptyDates(teamId: string, weeks: number, now: Date): Promise<EmptyDate[]> {
    const events = await this.prisma.client.teamEvent.findMany({ where: { teamId, rehearsalForId: null }, include: { ...withDates, team: { select: { name: true } } } });
    const coming = events.flatMap((event) => {
      const today = localDate(now, event.timeZone);
      return eventDates(timingOf(event), today, addDays(today, weeks * 7), changesOf(event))
        .filter((when) => !when.cancelled && new Date(when.startsAt) > now)
        .map((when) => ({ event, date: when.date, title: when.title || event.title, startsAt: when.startsAt, endsAt: when.endsAt, parts: partsOf(event, when.date) }));
    });
    if (coming.length === 0) return [];
    const where = { eventId: { in: [...new Set(coming.map((one) => one.event.id))] }, date: { in: [...new Set(coming.map((one) => one.date))].map(day) } };
    const [joined, lineup, asked, members] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where: { ...where, answer: "AVAILABLE", waiting: false }, select: { eventId: true, date: true, userId: true, wishes: true, user: { select: { instruments: true, techRoles: true } } } }),
      this.prisma.client.teamEventAssignment.findMany({ where, select: { eventId: true, date: true, userId: true, guestName: true, partKey: true, status: true } }),
      this.prisma.client.placeAsk.findMany({ where, select: { id: true, eventId: true, date: true, partKey: true } }),
      this.prisma.client.teamMembership.findMany({ where: { teamId }, select: { userId: true, positionIds: true } }),
    ]);
    const positionsOf = new Map(members.map((member) => [member.userId, member.positionIds]));
    const filled: string[] = [];
    const out = coming.flatMap((one) => {
      const same = (row: { eventId: string; date: Date }) => row.eventId === one.event.id && dateText(row.date) === one.date;
      const places = emptyPlaces(
        one.parts,
        teamOn(one.event, one.date),
        joined.filter(same).map((row) => ({ ...row.user, userId: row.userId, wishes: row.wishes, positionIds: positionsOf.get(row.userId) ?? [] })),
        lineup.filter(same),
      );
      filled.push(...asked.filter((row) => same(row) && !places.some((place) => place.key === row.partKey)).map((row) => row.id));
      return places.length > 0 ? [{ ...one, places }] : [];
    });
    if (filled.length > 0) await this.prisma.client.placeAsk.deleteMany({ where: { id: { in: filled } } });
    return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  /** The people asked about one date's empty places now, each once whatever places they could take. Returns how many. */
  private async ask(one: EmptyDate, weeks: number, now: Date): Promise<number> {
    const asking = placeAsking(one.date, localDate(now, one.event.timeZone), weeks);
    if (asking === "NOT_YET") return 0;
    const open = one.places.flatMap((place) => {
      const part = one.parts.find((candidate) => partKey(candidate) === place.key) ?? null;
      return !part || isAskedPart(part) ? [{ ...place, part }] : [];
    });
    if (open.length === 0) return 0;
    const { candidates, lineup } = await this.candidates(one, open);
    const people = [...new Set([...candidates.values()].flat().map((candidate) => candidate.userId))];
    const [asks, busy] = await Promise.all([
      this.prisma.client.placeAsk.findMany({ where: { eventId: one.event.id, date: day(one.date) } }),
      // Someone thinking about another place isn't asked about a second one meanwhile.
      asking === "ONE" ? this.prisma.client.placeAsk.findMany({ where: { userId: { in: people }, askedAt: { gt: new Date(now.getTime() - ASK_TURN_HOURS * HOUR_MS) } }, select: { userId: true } }) : [],
    ]);
    const taken = new Set(busy.map((row) => row.userId));
    const told = new Map<string, string[]>();
    for (const place of open) {
      const order = placeAskOrder(place.part, candidates.get(place.key) ?? [], lineup);
      const before = asks.filter((ask) => ask.partKey === place.key);
      let next: string[];
      if (asking === "EVERYONE") next = order.filter((userId) => !before.some((ask) => ask.userId === userId && ask.everyoneAt));
      else {
        // As many people at once as there are places: those asked lately who still could have their turn.
        const waiting = before.filter((ask) => order.includes(ask.userId) && ask.askedAt.getTime() > now.getTime() - ASK_TURN_HOURS * HOUR_MS).length;
        next = order.filter((userId) => !taken.has(userId) && !before.some((ask) => ask.userId === userId)).slice(0, Math.max(0, place.count - waiting));
      }
      for (const userId of next) {
        if (!(await this.markAsked(one.event.id, one.date, place.key, userId, asking === "EVERYONE" ? now : null, now))) continue;
        taken.add(userId);
        told.set(userId, [...(told.get(userId) ?? []), place.key]);
      }
    }
    if (told.size === 0) return 0;
    const names = new Map<string, NotificationPart>(await Promise.all(open.filter((place) => place.key !== PEOPLE_PLACE).map(async (place): Promise<[string, NotificationPart]> => [place.key, await this.partName(one.event, place.key)])));
    return this.notifications.notify(
      [...told].map(([userId, keys]): NotificationInput => ({ userId, kind: "PLACE_ASKED", data: { event: one.title, date: one.date, team: one.event.team.name, parts: keys.flatMap((key) => names.get(key) ?? []) }, url: eventDatePath(one.event.id, one.date), teamId: one.event.teamId })),
    );
  }

  /** Marked before they're told: the API's instances and the Worker may run this at once, and one tells. */
  private async markAsked(eventId: string, date: string, key: string, userId: string, everyoneAt: Date | null, now: Date): Promise<boolean> {
    const at = { eventId, date: day(date), partKey: key, userId };
    if (everyoneAt) {
      const { count } = await this.prisma.client.placeAsk.updateMany({ where: { ...at, everyoneAt: null }, data: { everyoneAt } });
      if (count > 0) return true;
    }
    try {
      await this.prisma.client.placeAsk.create({ data: { ...at, askedAt: now, everyoneAt } });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
  }

  /**
   * Who could take each empty place: the team's members, or those of the
   * teams a position is open to (issue #528) - without those away, answering
   * Can't, on a team that clashes (issue #949) or at another event then, or
   * waiting to be confirmed already.
   */
  private async candidates(one: EmptyDate, open: readonly { key: string; part: EventPart | null }[]) {
    const { event, date } = one;
    const teamsOf = (part: EventPart | null) => (part?.openTo?.length ? part.openTo : [event.teamId]);
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { teamId: { in: [...new Set([event.teamId, ...open.flatMap((place) => teamsOf(place.part))])] } }, select: { teamId: true, userId: true, positionIds: true, user: { select: { instruments: true, techRoles: true } } } });
    const userIds = [...new Set(memberships.map((member) => member.userId))];
    const at = { eventId: event.id, date: day(date) };
    const [answers, away, lineup, serving, clashOf, elsewhere] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where: at, select: { userId: true, answer: true, waiting: true } }),
      this.prisma.client.userAway.findMany({ where: { userId: { in: userIds }, from: { lte: day(date) }, to: { gte: day(date) } }, select: { userId: true, from: true, to: true } }),
      this.prisma.client.teamEventAssignment.findMany({ where: at, select: { userId: true, partKey: true, status: true } }),
      this.prisma.client.teamEventAssignment.groupBy({ by: ["userId"], where: { userId: { in: userIds }, status: { not: "DECLINED" }, date: { gte: day(addDays(date, -SERVING_DAYS)), lte: day(addDays(date, SERVING_DAYS)) } }, _count: { _all: true } }),
      teamClashesOn(this.prisma.client, [{ eventId: event.id, date }], userIds),
      placesElsewhere(this.prisma.client, userIds.map((userId) => ({ id: userId, userId, eventId: event.id, date, startsAt: one.startsAt, endsAt: one.endsAt }))),
    ]);
    const answerOf = new Map(answers.map((answer) => [answer.userId, answer]));
    const free = memberships.filter(({ userId }) => !answerOf.get(userId)?.waiting && !elsewhere.has(userId) && !clashOf(event.id, date, userId));
    const own = new Map(memberships.filter((member) => member.teamId === event.teamId).map((member) => [member.userId, member.positionIds]));
    const candidates = new Map(
      open.map((place) => {
        const teams = teamsOf(place.part);
        const pool = new Map(free.filter((member) => teams.includes(member.teamId)).map((member) => [member.userId, member]));
        return [
          place.key,
          [...pool.values()].map(({ userId, user }) => ({
            ...user,
            userId,
            // The event's team's positions, as when they take the place.
            positionIds: own.get(userId) ?? [],
            answer: effectiveAnswer(answerOf.get(userId)?.answer ?? null, away.filter((range) => range.userId === userId).map((range) => ({ from: dateText(range.from), to: dateText(range.to) })), date).answer,
            serving: serving.find((row) => row.userId === userId)?._count._all ?? 0,
          })),
        ] as const;
      }),
    );
    return { candidates, lineup };
  }

  /** A part's name in a list: a leading place, by its team's name, is said by the notification's own words. */
  private partName(event: EventWithTeam, key: string): Promise<NotificationPart> | NotificationPart {
    return key === LEAD ? { part: LEAD } : this.lineup.partData(event, key);
  }

  /** The team's admins get what's still empty, when it's due and there's something: one notification for all of it. */
  private async sendList(team: { id: string; name: string; emptyPlacesListAt: Date | null }, dates: readonly EmptyDate[], now: Date): Promise<boolean> {
    if (dates.length === 0 || !emptyPlacesListDue(team.emptyPlacesListAt, dates[0]!.event.timeZone, now)) return false;
    // Marked first, as above.
    const { count } = await this.prisma.client.team.updateMany({ where: { id: team.id, emptyPlacesListAt: team.emptyPlacesListAt }, data: { emptyPlacesListAt: now } });
    if (count === 0) return false;
    const listed = await Promise.all(dates.slice(0, LISTED_DATES).map(async (one) => ({ event: one.title, date: one.date, parts: await Promise.all(one.places.filter((place) => place.key !== PEOPLE_PLACE).map((place) => this.partName(one.event, place.key))) })));
    const empty = dates.reduce((sum, one) => sum + one.places.reduce((places, place) => places + place.count, 0), 0);
    const admins = await this.access.teamAdminIds(team.id);
    await this.notifications.notify(admins.map((userId) => ({ userId, kind: "PLACES_EMPTY" as const, data: { team: team.name, count: empty, dates: listed }, url: `/teams/${team.id}`, teamId: team.id })));
    return true;
  }
}

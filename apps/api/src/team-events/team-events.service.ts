import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { eventDatePath, addDays, partKey, withAsks, callAt, daysBetween, eventDates, eventFallsOn, EVENT_ROLES, EVENT_TEAM_DEFAULTS, eventTeamProblem, INSTRUMENTS, LEAD, leadPart, OWN_TEAM, localDate, peopleOn, readUsualSegments, rehearsalDates, teamFull, teamOnDate, zonedInstant, type EventDate, type RehearsalDate, type EventPart, type EventTeam, type EventTiming, canMoveDate } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { NotificationsService, type NotificationInput } from "../notifications/notifications.service.js";
import { eventLocation, eventRooms, roomsOnCreate, roomsOnUpdate } from "../locations/locations.service.js";
import { eventResources, RESOURCES_TAKEN, resourcesOnCreate, resourcesOnUpdate, resourcesTaken } from "../locations/resources.service.js";
import { clashingDates, eventClashes, refuseClashes } from "../locations/bookings.js";
import { AWAITING_APPROVAL, awaitingApproval, syncApprovals } from "../locations/booking-approvals.js";
import { BookingsService } from "../locations/bookings.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { eventPictureKeys } from "../event-pictures/event-picture.js";
import { announceCalendars } from "../screens/calendar-screens.js";
import { leadersOn, signedUpFor, signupKey } from "./signups.js";
import type { CreateTeamEventDto, SetTeamEventDateAsksDto, SetTeamEventDateTeamDto, UpdateTeamCalendarDto, UpdateTeamEventDateDto, UpdateTeamEventDto } from "./dto/team-events.dto.js";

/** The longest range of dates asked for at once. */
const MAX_RANGE_DAYS = 400;

/** What a group's admins change on an organisation's event, besides its parts (issue #605): their team's leaders and people. */
const TEAM_FIELDS: readonly string[] = ["leaders", "leadSupervised", "joinSupervised", "peopleMin", "peopleMax", "required", "takesGuests"];

export type EventRow = Prisma.TeamEventGetPayload<{ include: { dates: { include: { setlist: { select: { id: true; _count: { select: { items: true } } } }; series: { select: { id: true; name: true; color: true; avatarUrl: true } } } }; rooms: { select: { id: true; name: true } }; resources: { select: { resourceId: true; quantity: true; resource: { select: { name: true } } } }; bookingApprovals: { select: { status: true; room: { select: { name: true } }; resource: { select: { name: true } } } } } }>;

export const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
export const dateText = (date: Date) => date.toISOString().slice(0, 10);

export function timingOf(event: EventRow): EventTiming {
  return {
    date: dateText(event.date),
    startTime: event.startTime,
    durationMinutes: event.durationMinutes,
    timeZone: event.timeZone,
    repeat: event.repeatEveryWeeks ? { everyWeeks: event.repeatEveryWeeks, until: event.repeatUntil ? dateText(event.repeatUntil) : null } : null,
    // Its dates moved to another day (issue #576).
    moves: event.dates.flatMap((row) => (row.movedFrom ? [{ from: dateText(row.movedFrom), to: dateText(row.date) }] : [])),
  };
}

export function changesOf(event: EventRow) {
  return event.dates.map((row) => ({ date: dateText(row.date), cancelled: row.cancelled, startTime: row.startTime, title: row.title }));
}

/** The positions an event asks of its team (issue #235, phase 7), as stored: without its leading place. */
export function storedParts(event: { parts: Prisma.JsonValue }): EventPart[] {
  return partList(event.parts);
}

/** A stored list of parts: its parts only, [] when it isn't a list (#605's migration left [null] on events that asked for nothing). */
export function partList(value: Prisma.JsonValue | undefined): EventPart[] {
  return Array.isArray(value) ? (value.filter((part) => part !== null && typeof part === "object" && !Array.isArray(part)) as unknown as EventPart[]) : [];
}

/** What an event row says of its team (issue #605): its leaders and people. */
export function eventTeamOf(event: Pick<EventTeam, keyof EventTeam>): EventTeam {
  return { leaders: event.leaders, leadSupervised: event.leadSupervised, joinSupervised: event.joinSupervised, peopleMin: event.peopleMin, peopleMax: event.peopleMax, required: event.required, takesGuests: event.takesGuests };
}

type DateTeamRow = { date: Date; leaders?: number | null; peopleMin?: number | null; peopleMax?: number | null };

/** The team on one of an event's dates (issue #605): the event's numbers, with the date's own where it changed them (`own`, null when none). */
export function teamOn(event: Pick<EventTeam, keyof EventTeam> & { dates?: DateTeamRow[] }, date: string) {
  const row = event.dates?.find((one) => dateText(one.date) === date);
  const own = row && (row.leaders != null || row.peopleMin != null || row.peopleMax != null) ? { leaders: row.leaders ?? null, peopleMin: row.peopleMin ?? null, peopleMax: row.peopleMax ?? null } : null;
  return { ...teamOnDate(eventTeamOf(event), row), own };
}

/**
 * The parts an event needs (issue #235, phase 7): its team's leading place
 * first (issue #605: LEAD, as many as it has leaders - on a date, that
 * date's number), then its positions; on a date (issue #549), with what that
 * date asks for besides (withAsks: the instruments its leaders asked for).
 * A row read without its team (no `teamId` or `leaders`) has no leading place.
 */
export function partsOf(event: { parts: Prisma.JsonValue; teamId?: string; leaders?: number; required?: boolean; dates?: (DateTeamRow & { asks?: Prisma.JsonValue })[] }, date?: string): EventPart[] {
  const row = date ? event.dates?.find((one) => dateText(one.date) === date) : undefined;
  const lead = event.teamId !== undefined && event.leaders !== undefined ? leadPart({ leaders: row?.leaders ?? event.leaders, required: !!event.required }, event.teamId) : null;
  const parts = lead ? [lead, ...storedParts(event)] : storedParts(event);
  if (!date) return parts;
  return withAsks(parts, asksOn(event, date));
}

/**
 * Refused when the team has all the people it takes that date (issue #605,
 * its max), unless `userId` is one of them already: on its line-up, or
 * joined (answered Available). Those who asked to join and wait (issue #788)
 * aren't counted: it's checked again when they're confirmed.
 */
export async function refuseWhenFull(client: Prisma.TransactionClient, event: Pick<EventTeam, keyof EventTeam> & { id: string; dates?: DateTeamRow[] }, date: string, userId: string): Promise<void> {
  const team = teamOn(event, date);
  if (team.peopleMax === null) return;
  const where = { eventId: event.id, date: day(date) };
  const [answers, lineup] = await Promise.all([
    client.teamEventAnswer.findMany({ where: { ...where, answer: "AVAILABLE" }, select: { userId: true, answer: true, waiting: true } }),
    client.teamEventAssignment.findMany({ where, select: { userId: true, guestName: true, status: true } }),
  ]);
  const waiting = answers.some((one) => one.userId === userId && one.waiting);
  const already = !waiting && (answers.some((one) => one.userId === userId) || lineup.some((one) => one.userId === userId && one.status !== "DECLINED"));
  if (!already && teamFull(team, peopleOn(answers, lineup))) throw new ConflictException("The team has all the people it takes that date");
}

/** What a date asks for besides its event's parts (issue #549). */
export function asksOn(event: { dates?: { date: Date; asks?: Prisma.JsonValue }[] }, date: string): EventPart[] {
  const asks = event.dates?.find((row) => dateText(row.date) === date)?.asks;
  return partList(asks);
}

export type EventWithTeam = EventRow & { team: { name: string } };

/** The event on a date that's coming and not cancelled: joining and scheduling are for those. */
export async function comingDate(prisma: Prisma.TransactionClient, teamId: string, eventId: string, date: string): Promise<EventWithTeam> {
  const event = await prisma.teamEvent.findFirst({ where: { id: eventId, teamId }, include: { ...withDates, team: { select: { name: true } } } });
  if (!event || !eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
  if (date < localDate(new Date(), event.timeZone)) throw new BadRequestException(["That date is over"]);
  const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
  if (shown?.cancelled) throw new BadRequestException(["That date is cancelled"]);
  return event;
}

/** An event's title on a date: the date's own, else the event's. */
export function titleOn(event: EventRow, date: string): string {
  const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
  return shown?.title || event.title;
}

/** The organisation's event a group's event is part of (issue #241). */
export type Planned = { organizationEventId: string; organizationId: string; organizationName: string; hostName: string | null };

/** What a rehearsal date is for: its event, the date, and its title. */
export type RehearsalOf = { eventId: string; date: string; title: string };

/**
 * A rehearsal's dates (issue #235, phase 7), from its event's: `parent` is
 * the event it's for. One for a single date (issue #635) is on its own day,
 * cancelled with its date; the usual one leaves out the dates that have their
 * own instead, and shows those it's cancelled on as cancelled.
 */
export function rehearsalDatesOf(rehearsal: EventRow, parent: EventRow, from: string, to: string): RehearsalDate[] {
  if (rehearsal.rehearsalForDate) {
    const forDate = dateText(rehearsal.rehearsalForDate);
    const [of] = eventDates(timingOf(parent), forDate, forDate, changesOf(parent));
    const date = dateText(rehearsal.date);
    if (!of || date < from || date > to) return [];
    const startsAt = zonedInstant(date, rehearsal.startTime, rehearsal.timeZone);
    const endsAt = new Date(new Date(startsAt).getTime() + rehearsal.durationMinutes * 60_000).toISOString();
    return [{ date, startTime: rehearsal.startTime, startsAt, endsAt, title: null, cancelled: of.cancelled, changed: false, movedFrom: null, forDate }];
  }
  const own = new Map(rehearsal.dates.map((row) => [dateText(row.date), row]));
  return rehearsalDates(timingOf(parent), { daysBefore: rehearsal.daysBefore ?? 0, startTime: rehearsal.startTime, durationMinutes: rehearsal.durationMinutes }, from, to, changesOf(parent))
    .filter((date) => !own.get(date.forDate)?.replaced)
    .map((date) => (own.get(date.forDate)?.cancelled ? { ...date, cancelled: true } : date));
}

/** Rehearsals shown only for teams that rehearse (issue #635): a query's filter on team events. */
export const SHOWN_REHEARSALS = { OR: [{ rehearsalForId: null }, { team: { rehearsals: true } }] } satisfies Prisma.TeamEventWhereInput;

/** A date's series (issue #612), as the calendars show it. */
const SERIES_TAG = { select: { id: true, name: true, color: true, avatarUrl: true } } as const;

/** A date's series (issue #612) as the calendars show it: which, and the date's own part of it. */
export function seriesTag(row: { seriesPart: string | null; series: { id: string; name: string; color: string | null; avatarUrl: string | null } | null } | undefined) {
  if (!row?.series) return null;
  return { id: row.series.id, name: row.series.name, color: row.series.color, avatarUrl: row.series.avatarUrl, part: row.seriesPart };
}

export const withDates = { dates: { include: { setlist: { select: { id: true, _count: { select: { items: true } } } }, series: SERIES_TAG } }, rooms: { select: { id: true, name: true }, orderBy: { name: "asc" } }, ...RESOURCES_TAKEN, ...AWAITING_APPROVAL } as const;

/**
 * A team's calendar (issue #235): its events, the dates they fall on, and
 * each date's set - made ahead of time (the team's `setsAheadWeeks`, by the
 * daily job, or on demand) and kept in step with its date: the same date
 * and title, deleted when its date is cancelled or goes while it's still
 * empty, kept (no longer the event's) when it has songs.
 */
@Injectable()
export class TeamEventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly bookings: BookingsService,
    private readonly storage: StorageService,
  ) {}

  /** Who signed up for an event's coming dates, from `today` (signedUpFor): each date and its people. */
  private async signedUp(eventId: string, today: string): Promise<{ date: string; userId: string }[]> {
    const where = { eventId, date: { gte: day(today) } };
    const [answers, lineup] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where: { ...where, answer: "AVAILABLE" }, select: { date: true } }),
      this.prisma.client.teamEventAssignment.findMany({ where, select: { date: true } }),
    ]);
    const dates = [...new Set([...answers, ...lineup].map((row) => dateText(row.date)))];
    const people = await signedUpFor(this.prisma.client, dates.map((date) => ({ eventId, date })));
    return dates.flatMap((date) => (people.get(signupKey(eventId, date)) ?? []).map((userId) => ({ date, userId })));
  }

  private async answeredOrScheduled(eventId: string, date: string): Promise<{ userId: string }[]> {
    const where = { eventId, date: day(date) };
    const [answers, lineup] = await Promise.all([
      this.prisma.client.teamEventAnswer.findMany({ where, select: { userId: true } }),
      this.prisma.client.teamEventAssignment.findMany({ where: { ...where, userId: { not: null }, status: { not: "DECLINED" } }, select: { userId: true } }),
    ]);
    return [...new Set([...answers, ...lineup].map((row) => row.userId!))].map((userId) => ({ userId }));
  }

  private async teamName(teamId: string): Promise<string> {
    return (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { name: true } }))?.name ?? "";
  }

  /**
   * What changed for the people signed up for a date, as their notification
   * (issue #236): cancelled (or gone), another time or another title; none if
   * nothing they'd see changed.
   */
  private dateNotice(before: EventRow, after: EventRow | null, date: string): Pick<NotificationInput, "kind" | "data"> | null {
    const [was] = eventDates(timingOf(before), date, date, changesOf(before));
    if (!was || was.cancelled) return null;
    const [now] = after && eventFallsOn(timingOf(after), date) ? eventDates(timingOf(after), date, date, changesOf(after)) : [];
    const wasTitle = was.title || before.title;
    if (!now || now.cancelled) return { kind: "EVENT_DATE_CANCELLED", data: { event: wasTitle, date } };
    const title = now.title || after!.title;
    if (now.startTime === was.startTime && title === wasTitle) return null;
    return { kind: "EVENT_DATE_CHANGED", data: { event: title, date, startTime: now.startTime } };
  }

  /** The people signed up for an event's coming dates told what changed for theirs; `by` made the change and isn't. */
  private async notifyDates(before: EventRow, after: EventRow | null, signedUp: { date: string; userId: string }[], by: string | null) {
    if (signedUp.length === 0) return;
    const team = await this.teamName(before.teamId);
    const notices = new Map<string, ReturnType<TeamEventsService["dateNotice"]>>();
    const sent: NotificationInput[] = [];
    for (const { date, userId } of signedUp) {
      if (!notices.has(date)) notices.set(date, this.dateNotice(before, after, date));
      const notice = notices.get(date);
      if (notice) sent.push({ userId, kind: notice.kind, data: { ...notice.data, team }, url: eventDatePath(before.id, date), teamId: before.teamId });
    }
    await this.notifications.notify(sent, by);
  }

  private summary(event: EventRow) {
    return {
      id: event.id,
      teamId: event.teamId,
      title: event.title,
      date: dateText(event.date),
      startTime: event.startTime,
      durationMinutes: event.durationMinutes,
      callMinutes: event.callMinutes,
      timeZone: event.timeZone,
      place: event.place,
      locationId: event.locationId,
      // The rooms of its location it takes (issue #563).
      rooms: event.rooms,
      // The resources it takes, and how many (issue #564).
      resources: resourcesTaken(event.resources),
      // Its rooms and resources whose booking waits for approval (issue #565).
      awaitingApproval: awaitingApproval(event.bookingApprovals),
      note: event.note,
      repeat: event.rehearsalForId ? null : (timingOf(event).repeat ?? null),
      parts: storedParts(event),
      // Its team's leaders and people (issue #605).
      ...eventTeamOf(event),
      rehearsalFor: event.rehearsalForId ? { eventId: event.rehearsalForId, daysBefore: event.daysBefore ?? 0 } : null,
      organizationEventId: event.organizationEventId,
      typeId: event.typeId,
      withSet: event.withSet,
      // Whether its people on a date's line-up edit the date's set (issue #578).
      editsSet: event.editsSet,
      onScreens: event.onScreens,
      // Asked to become its organisation's (issue #549), waiting for its admins.
      transferRequestedAt: event.transferRequestedAt?.toISOString() ?? null,
    };
  }

  /** The event a rehearsal is for: one of the same team's, itself not a rehearsal, not the rehearsal itself. */
  private async rehearsalParent(teamId: string, eventId: string, self: string | null = null) {
    const parent = await this.prisma.client.teamEvent.findFirst({ where: { id: eventId, teamId } });
    if (!parent || parent.rehearsalForId || parent.id === self) throw new BadRequestException(["rehearsalFor.eventId must be another of the team's events, not a rehearsal"]);
    return parent;
  }

  /** An event type (issue #523): one of the team's. */
  private async checkType(teamId: string, typeId: string | null | undefined): Promise<string | null | undefined> {
    if (!typeId) return typeId;
    // The team's own, or its organisation's (issue #528).
    const organizationId = (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } }))?.organizationId;
    const type = await this.prisma.client.teamEventType.findFirst({ where: { id: typeId, OR: [{ teamId }, ...(organizationId ? [{ organizationId }] : [])] }, select: { id: true } });
    if (!type) throw new BadRequestException(["typeId must be one of the team's event types"]);
    return type.id;
  }

  /**
   * Parts that name an instrument or role must be one: built in, or an
   * admin's custom instrument. A team's (`teamId`), or an organisation's
   * event type's (`{ organizationId }`, issue #528): no group's positions,
   * and its places open to the group the event is made in (OWN_TEAM) or
   * to named groups of its own.
   */
  async checkParts(parts: EventPart[] | undefined, owner: string | { organizationId: string }, had: readonly EventPart[] = []): Promise<Prisma.InputJsonValue | undefined> {
    if (!parts) return undefined;
    // A team's leading place is its leaders (issue #605), never a part.
    if (parts.some((part) => part.part === LEAD)) throw new BadRequestException([`parts: "${LEAD}" is the team's leading place: set leaders instead`]);
    const teamId = typeof owner === "string" ? owner : null;
    // The group's own positions (issue #241): its, not another group's.
    const positionIds = parts.map((part) => part.position).filter((id): id is string => !!id);
    // An organisation's type (issue #559): a group's position, from that group - "a Greeter from Welcome".
    const groupOf = new Map<string, string>();
    const groupNames = new Map<string, string>();
    if (!teamId && positionIds.length > 0) {
      const rows = await this.prisma.client.teamPosition.findMany({ where: { id: { in: positionIds }, team: { organizationId: (owner as { organizationId: string }).organizationId } }, select: { id: true, teamId: true, name: true } });
      for (const row of rows) groupOf.set(row.id, row.teamId);
      for (const row of rows) groupNames.set(row.id, row.name);
      const unfrom = parts.filter((part) => part.position && groupOf.has(part.position) && !(part.openTo ?? []).includes(groupOf.get(part.position)!));
      if (unfrom.length > 0) throw new BadRequestException(["parts: a group's position comes from that group"]);
    }
    const positions = new Map(teamId ? (await this.prisma.client.teamPosition.findMany({ where: { teamId, id: { in: positionIds } }, select: { id: true, name: true } })).map((row) => [row.id, row.name]) : []);
    const strangers = positionIds.filter((id) => !positions.has(id) && !groupOf.has(id));
    if (strangers.length > 0) throw new BadRequestException(strangers.map((id) => `parts: "${id}" isn't one of the team's positions`));
    const keys = parts.map((part) => part.part).filter((key): key is string => !!key);
    // The roles events asked for before teams led them (issue #605): kept where the event has them, never added.
    const kept = new Set(had.map((part) => part.part).filter((key): key is string => !!key && EVENT_ROLES.includes(key)));
    const known = new Set<string>([...INSTRUMENTS, ...kept]);
    const custom = new Set((await this.prisma.client.customInstrument.findMany({ where: { id: { in: keys.filter((key) => !known.has(key)) } }, select: { id: true } })).map((row) => row.id));
    const unknown = keys.filter((key) => !known.has(key) && !custom.has(key));
    if (unknown.length > 0) throw new BadRequestException(unknown.map((key) => `parts: "${key}" isn't an instrument`));
    // Open places (issue #528): to the team itself or groups of its organisation, no other.
    const openTo = [...new Set(parts.flatMap((part) => part.openTo ?? []))];
    const mine = (id: string) => (teamId ? id === teamId : id === OWN_TEAM);
    if (openTo.some((id) => !mine(id))) {
      const organizationId = teamId ? (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } }))?.organizationId : (owner as { organizationId: string }).organizationId;
      const near = new Set(organizationId ? (await this.prisma.client.team.findMany({ where: { organizationId, id: { in: openTo } }, select: { id: true } })).map((row) => row.id) : []);
      const far = openTo.filter((id) => !mine(id) && !near.has(id));
      if (far.length > 0) throw new BadRequestException(far.map((id) => `parts: "${id}" isn't this team or a group of its organisation`));
    }
    // What a part asks beyond its count (issue #528): only when set.
    // Who leads the set (issue #559): kept only when said, as Host and Music leader lead it otherwise.
    const extra = (part: EventPart) => ({ ...(part.required && { required: true }), ...(part.openTo?.length && { openTo: [...new Set(part.openTo)] }), ...(typeof part.leadsSet === "boolean" && { leadsSet: part.leadsSet }) });
    // A position keeps its name beside it, as it's shown (renaming it renames it there too).
    return parts.map((part) => ({
      ...(part.position ? { position: part.position, name: positions.get(part.position) ?? groupNames.get(part.position)!, count: part.count } : part.part ? { part: part.part, count: part.count } : { name: part.name, count: part.count }),
      ...extra(part),
    }));
  }

  async list(teamId: string) {
    // A rehearsal for one date only (issue #635) is that date's, not one of the team's events.
    const events = await this.prisma.client.teamEvent.findMany({ where: { teamId, rehearsalForDate: null }, include: withDates, orderBy: { date: "asc" } });
    const planned = await this.plannedBy(events);
    return events.map((event) => ({ ...this.summary(event), planned: planned.get(event.organizationEventId ?? "") ?? null }));
  }

  /** The organisations' events some of these are a group's part of (issue #241): which, and who hosts it. */
  private async plannedBy(events: { organizationEventId: string | null }[]) {
    const ids = [...new Set(events.map((event) => event.organizationEventId).filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map<string, Planned>();
    const rows = await this.prisma.client.organizationEvent.findMany({
      where: { id: { in: ids } },
      select: { id: true, organizationId: true, organization: { select: { name: true } }, host: { select: { displayName: true } } },
    });
    return new Map<string, Planned>(rows.map((row) => [row.id, { organizationEventId: row.id, organizationId: row.organizationId, organizationName: row.organization.name, hostName: row.host?.displayName ?? null }]));
  }

  /** Refused for a group's part of an organisation's event, whose timing is the organisation's (issue #241). */
  private notPlanned(event: { organizationEventId: string | null }, planned: boolean) {
    if (event.organizationEventId && !planned) throw new BadRequestException(["This event is planned by its organisation: change it there"]);
  }

  private async find(teamId: string, eventId: string): Promise<EventRow> {
    const event = await this.prisma.client.teamEvent.findFirst({ where: { id: eventId, teamId }, include: withDates });
    if (!event) throw new NotFoundException("Event not found");
    return event;
  }

  async get(teamId: string, eventId: string) {
    const event = await this.find(teamId, eventId);
    return { ...this.summary(event), planned: (await this.plannedBy([event])).get(event.organizationEventId ?? "") ?? null };
  }

  /**
   * Its team's leaders and people (issue #605), as given over `base` (an
   * update's: the event's; left out, it keeps them), checked together.
   */
  private teamFields(dto: Partial<{ [K in keyof EventTeam]: EventTeam[K] | null }>, base: EventTeam): EventTeam {
    const team: EventTeam = {
      leaders: dto.leaders ?? base.leaders,
      leadSupervised: dto.leadSupervised ?? base.leadSupervised,
      joinSupervised: dto.joinSupervised ?? base.joinSupervised,
      peopleMin: dto.peopleMin === undefined ? base.peopleMin : dto.peopleMin,
      peopleMax: dto.peopleMax === undefined ? base.peopleMax : dto.peopleMax,
      required: dto.required ?? base.required,
      takesGuests: dto.takesGuests ?? base.takesGuests,
    };
    const problem = eventTeamProblem(team);
    if (problem) throw new BadRequestException([problem]);
    return team;
  }

  /** `organizationEventId`: a group's part of an organisation's event (issue #241), made by it. */
  async create(teamId: string, userId: string, dto: CreateTeamEventDto, organizationEventId: string | null = null) {
    if (dto.repeat?.until && dto.repeat.until < dto.date) throw new BadRequestException(["repeat.until must not be before date"]);
    // A rehearsal (issue #235, phase 7): its dates are its event's; no repeat, parts or set of its own.
    const parent = dto.rehearsalFor ? await this.rehearsalParent(teamId, dto.rehearsalFor.eventId) : null;
    // Where it takes place (issue #320): its place is the location's name unless given.
    const location = dto.locationId ? await eventLocation(this.prisma, { teamId }, dto.locationId) : null;
    const rooms = roomsOnCreate(await eventRooms(this.prisma, location?.id ?? null, dto.roomIds));
    const resources = resourcesOnCreate(await eventResources(this.prisma, { teamId }, dto.resources));
    const event = await this.prisma.client.$transaction(async (tx) => {
      const made = await tx.teamEvent.create({
        data: {
          teamId,
          title: dto.title,
          date: day(dto.date),
          startTime: dto.startTime,
          durationMinutes: dto.durationMinutes ?? 90,
          callMinutes: dto.callMinutes ?? null,
          timeZone: dto.timeZone,
          place: dto.place || location?.name || null,
          locationId: location?.id ?? null,
          rooms,
          resources,
          note: dto.note || null,
          repeatEveryWeeks: parent ? null : (dto.repeat?.everyWeeks ?? null),
          repeatUntil: !parent && dto.repeat?.until ? day(dto.repeat.until) : null,
          parts: parent ? undefined : await this.checkParts(dto.parts, teamId),
          rehearsalForId: parent?.id ?? null,
          daysBefore: parent ? dto.rehearsalFor!.daysBefore : null,
          organizationEventId,
          typeId: (await this.checkType(teamId, dto.typeId)) ?? null,
          // Left out: a set for a Songverse team, none for a group that only plans (issue #531).
          withSet: dto.withSet ?? (await this.usesSongverse(teamId)),
          editsSet: dto.editsSet ?? true,
          onScreens: dto.onScreens ?? false,
          // Its team (issue #605): a rehearsal's people are its event's.
          ...(parent ? { leaders: 0, peopleMin: null } : this.teamFields(dto, EVENT_TEAM_DEFAULTS)),
          createdByUserId: userId,
        },
      });
      // Its rooms and resources booked (issue #565); a group's part of an organisation's event books through it.
      const requested = organizationEventId ? [] : await this.book(tx, made.id, dto.skipClashes, !!made.repeatEveryWeeks, userId);
      return { ...made, requested };
    });
    await this.bookings.tellManagers(event.requested, userId);
    // A usual rehearsal (issue #635): the team rehearses.
    if (parent) await this.prisma.client.team.update({ where: { id: teamId }, data: { rehearsals: true } });
    await this.makeSets(event.id);
    if (event.onScreens) await announceCalendars(this.prisma.client, { teamId });
    return this.summary(await this.find(teamId, event.id));
  }

  /** `planned`: the change comes from the organisation's event it's a group's part of (issue #241). */
  async update(teamId: string, eventId: string, dto: UpdateTeamEventDto, by: string | null = null, planned = false) {
    const before = await this.find(teamId, eventId);
    // The group's admins choose its parts, its call time and whether it has sets; the rest is the organisation's.
    if (Object.keys(dto).some((key) => !["parts", "callMinutes", "withSet", "editsSet", ...TEAM_FIELDS].includes(key) && dto[key as keyof UpdateTeamEventDto] !== undefined)) this.notPlanned(before, planned);
    const signedUp = await this.signedUp(eventId, localDate(new Date(), before.timeZone));
    const repeat = dto.repeat === undefined ? timingOf(before).repeat : dto.repeat;
    const date = dto.date ?? dateText(before.date);
    if (repeat?.until && repeat.until < date) throw new BadRequestException(["repeat.until must not be before date"]);
    const location = dto.locationId ? await eventLocation(this.prisma, { teamId }, dto.locationId) : null;
    const rooms = roomsOnUpdate(await eventRooms(this.prisma, dto.locationId === undefined ? before.locationId : dto.locationId, dto.roomIds, dto.locationId !== undefined && dto.locationId !== before.locationId));
    const resources = resourcesOnUpdate(await eventResources(this.prisma, { teamId }, dto.resources));
    const requested = await this.prisma.client.$transaction(async (tx) => {
      const changed = await tx.teamEvent.update({
        where: { id: eventId },
        data: {
          title: dto.title,
          date: dto.date ? day(dto.date) : undefined,
          startTime: dto.startTime,
          durationMinutes: dto.durationMinutes,
          callMinutes: dto.callMinutes,
          timeZone: dto.timeZone,
          // Another location, no place given: the location's name.
          place: dto.place === undefined && location && location.id !== before.locationId ? location.name : dto.place,
          locationId: dto.locationId,
          rooms,
          resources,
          note: dto.note,
          repeatEveryWeeks: dto.repeat === undefined ? undefined : (dto.repeat?.everyWeeks ?? null),
          repeatUntil: dto.repeat === undefined ? undefined : dto.repeat?.until ? day(dto.repeat.until) : null,
          parts: await this.checkParts(dto.parts, teamId, storedParts(before)),
          typeId: await this.checkType(teamId, dto.typeId),
          ...this.teamFields(dto, eventTeamOf(before)),
          withSet: dto.withSet,
          editsSet: dto.editsSet,
          onScreens: dto.onScreens,
          ...(dto.rehearsalFor === undefined
            ? {}
            : dto.rehearsalFor === null
              ? { rehearsalForId: null, daysBefore: null }
              : { rehearsalForId: (await this.rehearsalParent(teamId, dto.rehearsalFor.eventId, eventId)).id, daysBefore: dto.rehearsalFor.daysBefore, repeatEveryWeeks: null, repeatUntil: null }),
        },
      });
      return before.organizationEventId ? [] : await this.book(tx, eventId, dto.skipClashes, !!changed.repeatEveryWeeks, by);
    });
    await this.bookings.tellManagers(requested, by);
    if (dto.rehearsalFor) await this.prisma.client.team.update({ where: { id: teamId }, data: { rehearsals: true } });
    const after = await this.find(teamId, eventId);
    // Coming dates the event no longer falls on: their sets leave it (deleted while empty), their changes go.
    const today = localDate(new Date(), after.timeZone);
    const timing = timingOf(after);
    // A usual rehearsal's rows are kept by the date they're for (issue #635): its event's.
    const parent = after.rehearsalForId ? await this.prisma.client.teamEvent.findUnique({ where: { id: after.rehearsalForId }, include: withDates }) : null;
    const rowsOn = parent ? timingOf(parent) : timing;
    for (const row of after.dates) {
      const rowDate = dateText(row.date);
      if (rowDate < today || eventFallsOn(rowsOn, rowDate)) continue;
      await this.dropDate(row.id, row.setlist);
    }
    // Dates cancelled for their clashes (issue #565): their coming empty sets go.
    for (const row of after.dates) {
      if (!row.cancelled || dateText(row.date) < today || !row.setlist || row.setlist._count.items > 0) continue;
      await this.prisma.client.teamEventDate.update({ where: { id: row.id }, data: { setlistId: null, setCreatedAt: null } });
      await this.releaseSets([row.setlist.id]);
    }
    // No sets any more (issue #523): coming empty ones go, so they're made again if it changes back; sets with songs stay.
    if (before.withSet && !after.withSet) {
      for (const row of after.dates) {
        if (dateText(row.date) < today || !row.setlist || row.setlist._count.items > 0) continue;
        await this.prisma.client.teamEventDate.update({ where: { id: row.id }, data: { setlistId: null, setCreatedAt: null } });
        await this.releaseSets([row.setlist.id]);
      }
    }
    // Answers for coming dates it no longer falls on go too.
    const answers = await this.prisma.client.teamEventAnswer.findMany({ where: { eventId, date: { gte: day(today) } }, select: { id: true, date: true } });
    const gone = answers.filter((answer) => !eventFallsOn(timing, dateText(answer.date))).map((answer) => answer.id);
    if (gone.length > 0) await this.prisma.client.teamEventAnswer.deleteMany({ where: { id: { in: gone } } });
    // Read again: the dates dropped above are gone.
    await this.syncSetNames(await this.find(teamId, eventId), today);
    await this.makeSets(eventId);
    const fresh = await this.find(teamId, eventId);
    await this.notifyDates(before, fresh, signedUp, by);
    // An organisation's event is told of once, by it (OrganizationEventsService).
    if (before.onScreens || fresh.onScreens) await announceCalendars(this.prisma.client, { teamId });
    return this.summary(fresh);
  }

  /**
   * Asked to become its organisation's event (issue #549), by one of the
   * team's admins, one-off or series: the organisation's admins are told,
   * and accept or decline it (OrganizationEventsService.acceptTransfer).
   * `ask` false takes the request back.
   */
  async requestTransfer(teamId: string, eventId: string, userId: string, ask = true) {
    const event = await this.find(teamId, eventId);
    if (event.organizationEventId) throw new BadRequestException(["This event is the organisation's already"]);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal goes with its event: move that event"]);
    const team = await this.prisma.client.team.findUniqueOrThrow({ where: { id: teamId }, select: { name: true, organizationId: true } });
    if (!team.organizationId) throw new BadRequestException(["The team isn't part of an organisation"]);
    if (!ask) {
      await this.prisma.client.teamEvent.update({ where: { id: eventId }, data: { transferRequestedAt: null, transferRequestedByUserId: null } });
      return this.summary(await this.find(teamId, eventId));
    }
    if (event.transferRequestedAt) return this.summary(event);
    await this.prisma.client.teamEvent.update({ where: { id: eventId }, data: { transferRequestedAt: new Date(), transferRequestedByUserId: userId } });
    const [admins, by] = await Promise.all([
      this.prisma.client.organizationMembership.findMany({ where: { organizationId: team.organizationId, role: "ADMIN" }, select: { userId: true } }),
      this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
    ]);
    await this.notifications.notify(
      admins.map((admin) => ({ userId: admin.userId, kind: "EVENT_TRANSFER_REQUESTED" as const, data: { event: event.title, team: team.name, by: by?.displayName ?? "" }, url: `/organizations/${team.organizationId}/events`, app: "planiverse" as const })),
      userId,
    );
    return this.summary(await this.find(teamId, eventId));
  }

  /** The event goes; its coming dates' empty sets with it, the rest stay as the team's sets. */
  async remove(teamId: string, eventId: string, by: string | null = null, planned = false): Promise<void> {
    const event = await this.find(teamId, eventId);
    this.notPlanned(event, planned);
    const today = localDate(new Date(), event.timeZone);
    const signedUp = await this.signedUp(eventId, today);
    const empty = event.dates.filter((row) => dateText(row.date) >= today && row.setlist && row.setlist._count.items === 0).map((row) => row.setlist!.id);
    // What speakers sent for its dates (issue #526) goes with it.
    const sent = await this.prisma.client.teamEventFile.findMany({ where: { eventId }, select: { storageKey: true } });
    const pictures = await eventPictureKeys(this.prisma.client, { eventId });
    await this.prisma.client.teamEvent.delete({ where: { id: eventId } });
    await this.storage.deleteUnreferenced([...sent.map((file) => file.storageKey), ...pictures]);
    await this.releaseSets(empty);
    if (event.onScreens) await announceCalendars(this.prisma.client, { teamId });
    // Those signed up for a coming date of it are told, once each.
    const team = await this.teamName(teamId);
    const people = [...new Set(signedUp.map((one) => one.userId))];
    await this.notifications.notify(
      people.map((userId) => ({ userId, kind: "EVENT_CANCELLED", data: { event: event.title, team }, url: "/calendar?of=me", teamId })),
      by,
    );
  }

  /** A date's row and, while it has no songs, its set. */
  private async dropDate(rowId: string, setlist: { id: string; _count: { items: number } } | null) {
    const { pictureStorageKey } = await this.prisma.client.teamEventDate.delete({ where: { id: rowId }, select: { pictureStorageKey: true } });
    if (pictureStorageKey) await this.storage.deleteUnreferenced([pictureStorageKey]);
    if (setlist) await this.releaseSets([setlist.id]);
  }

  /**
   * Empty sets no date leads to any more are deleted. An organisation's date
   * has one set for all its groups (issue #578): it goes with the last of them.
   */
  private async releaseSets(setlistIds: readonly string[]) {
    if (setlistIds.length === 0) return;
    await this.prisma.client.setlist.deleteMany({ where: { id: { in: [...setlistIds] }, items: { none: {} }, eventDates: { none: {} } } });
  }

  /** Coming dates' sets named after their date's title or the event's. */
  private async syncSetNames(event: EventRow, today: string) {
    for (const row of event.dates) {
      if (!row.setlist || dateText(row.date) < today) continue;
      await this.prisma.client.setlist.update({ where: { id: row.setlist.id }, data: { name: row.title || event.title } });
    }
  }

  /** The team's dates from `from` to `to`, every event's, in time order, with their sets. */
  async dates(teamId: string, from: string, to: string) {
    if (to < from) throw new BadRequestException(["to must not be before from"]);
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw new BadRequestException([`to must be at most ${MAX_RANGE_DAYS} days after from`]);
    const events = await this.prisma.client.teamEvent.findMany({ where: { teamId, ...SHOWN_REHEARSALS }, include: withDates });
    return events
      .flatMap((event) => {
        const parent = event.rehearsalForId ? events.find((one) => one.id === event.rehearsalForId) : null;
        if (parent) {
          // A rehearsal: its event's dates, days before; the set it opens is that date's.
          const rows = new Map(parent.dates.map((row) => [dateText(row.date), row]));
          return rehearsalDatesOf(event, parent, from, to).map(({ forDate, ...date }) => ({
            ...this.dateSummary(event, date, rows.get(forDate)),
            rehearsalFor: { eventId: parent.id, date: forDate, title: rows.get(forDate)?.title || parent.title } as RehearsalOf | null,
          }));
        }
        const rows = new Map(event.dates.map((row) => [dateText(row.date), row]));
        return eventDates(timingOf(event), from, to, changesOf(event)).map((date) => ({ ...this.dateSummary(event, date, rows.get(date.date)), rehearsalFor: null as RehearsalOf | null }));
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  private dateSummary(event: EventRow, date: EventDate, row: EventRow["dates"][number] | undefined) {
    return {
      ...date,
      eventId: event.id,
      // Its own title, or the event's.
      title: date.title || event.title,
      ownTitle: date.title,
      eventTitle: event.title,
      place: event.place,
      // The venue's rooms (issue #563), by name.
      rooms: event.rooms.map((room) => room.name),
      locationId: event.locationId,
      timeZone: event.timeZone,
      callAt: callAt(date.startsAt, event.callMinutes),
      repeats: !!event.repeatEveryWeeks,
      withSet: event.withSet,
      // Whether the team edits this date's set (issue #578), and this date's exception (null: as usual).
      editsSet: row?.editsSet ?? event.editsSet,
      dateEditsSet: row?.editsSet ?? null,
      setlistId: row?.setlist?.id ?? null,
      songCount: row?.setlist?._count.items ?? 0,
      // The series it's in (issue #612), if any.
      series: seriesTag(row),
      // A group's part of an organisation's event (issue #241).
      organizationEventId: event.organizationEventId,
      // When an admin said its set is ready (issue #235).
      setReadyAt: row?.setReadyAt?.toISOString() ?? null,
      // The parts it needs (issue #235, phase 7), with what the date asks for besides (issue #549).
      parts: partsOf(event, date.date),
      asks: asksOn(event, date.date),
      // Its team's leaders and people that date (issue #605); how many it has is the answers' (AvailabilityService).
      team: event.rehearsalForId ? null : teamOn(event, date.date),
    };
  }

  /**
   * Its rooms and resources booked (issue #565), inside the change's
   * transaction: a clash refuses the change, or for a series asked to
   * (`skip`), cancels its clashing dates.
   */
  private async book(tx: Prisma.TransactionClient, eventId: string, skip: boolean | null | undefined, series: boolean, userId: string | null): Promise<string[]> {
    const clashes = await eventClashes(tx, { teamEventId: eventId });
    if (clashes.length > 0) {
      if (!skip || !series || clashes.dates === clashingDates(clashes).length) refuseClashes(clashes, clashes.dates);
      for (const date of clashingDates(clashes)) await tx.teamEventDate.upsert({ where: { eventId_date: { eventId, date: day(date) } }, create: { eventId, date: day(date), cancelled: true }, update: { cancelled: true } });
    }
    // Rooms and resources that need approval: asked for, holding the slot meanwhile.
    return syncApprovals(tx, { teamEventId: eventId }, userId);
  }

  /** One date changed by itself: cancelled (its empty set deleted), another time or title (its set renamed). */
  async updateDate(teamId: string, eventId: string, date: string, dto: UpdateTeamEventDateDto, by: string | null = null, planned = false) {
    const event = await this.find(teamId, eventId);
    this.notPlanned(event, planned);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal follows its event's dates: change that event's date"]);
    if (!eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    const existing = event.dates.find((row) => dateText(row.date) === date);
    const data = {
      cancelled: dto.cancelled,
      startTime: dto.startTime === undefined ? undefined : dto.startTime === event.startTime ? null : dto.startTime,
      title: dto.title === undefined ? undefined : dto.title === event.title ? null : dto.title,
    };
    let row = await this.prisma.client.$transaction(async (tx) => {
      const written = existing
        ? await tx.teamEventDate.update({ where: { id: existing.id }, data, include: withDates.dates.include })
        : await tx.teamEventDate.create({ data: { eventId, date: day(date), ...data }, include: withDates.dates.include });
      // Back, or at another time: its rooms and resources booked again (issue #565).
      if (!written.cancelled && (dto.cancelled === false || dto.startTime !== undefined)) refuseClashes((await eventClashes(tx, { teamEventId: eventId })).filter((clash) => clash.date === date));
      return written;
    });
    if (row.cancelled && row.setlist && row.setlist._count.items === 0) {
      // Cleared, so the set comes back if the date does.
      const gone = row.setlist.id;
      row = await this.prisma.client.teamEventDate.update({ where: { id: row.id }, data: { setlistId: null, setCreatedAt: null }, include: withDates.dates.include });
      await this.releaseSets([gone]);
    } else if (row.setlist) {
      await this.prisma.client.setlist.update({ where: { id: row.setlist.id }, data: { name: row.title || event.title } });
    }
    if (!row.cancelled) await this.makeSet(event, date);
    const fresh = await this.find(teamId, eventId);
    const signedUp = date >= localDate(new Date(), event.timeZone) ? (await this.signedUp(eventId, date)).filter((one) => one.date === date) : [];
    await this.notifyDates(event, fresh, signedUp, by);
    if (event.onScreens) await announceCalendars(this.prisma.client, { teamId });
    const [shown] = eventDates(timingOf(fresh), date, date, changesOf(fresh));
    return this.dateSummary(fresh, shown!, fresh.dates.find((one) => dateText(one.date) === date));
  }

  /**
   * One date moved to another day (issue #576), by the team's admins (or,
   * for an organisation's event, through it: `planned`): its answers,
   * line-up, asks and set go with it, and its rehearsals' too. The day must
   * be free of the event's other dates. Whoever answered or is on its line-up is told.
   */
  async moveDate(teamId: string, eventId: string, date: string, to: string, by: string | null = null, planned = false) {
    const event = await this.find(teamId, eventId);
    this.notPlanned(event, planned);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal follows its event's dates: move that event's date"]);
    const timing = timingOf(event);
    if (!eventFallsOn(timing, date)) throw new NotFoundException("The event isn't on that date");
    if (!canMoveDate(timing, date, to)) throw new BadRequestException(["to must be a day this event isn't on already"]);
    const existing = event.dates.find((row) => dateText(row.date) === date);
    if (event.dates.some((row) => dateText(row.date) === to && row.id !== existing?.id)) throw new BadRequestException(["to must be a day this event isn't on already"]);
    const original = existing?.movedFrom ? dateText(existing.movedFrom) : date;
    // Everyone who answered or is on its line-up is told, not only those signed up: their answer was for another day.
    const signedUp = date >= localDate(new Date(), event.timeZone) ? await this.answeredOrScheduled(eventId, date) : [];
    const rehearsals = await this.prisma.client.teamEvent.findMany({ where: { rehearsalForId: eventId, rehearsalForDate: null }, select: { id: true, daysBefore: true } });
    await this.prisma.client.$transaction(async (tx) => {
      const movedFrom = to === original ? null : day(original);
      if (existing) await tx.teamEventDate.update({ where: { id: existing.id }, data: { date: day(to), movedFrom } });
      else await tx.teamEventDate.create({ data: { eventId, date: day(to), movedFrom } });
      // What hangs on the date by its day goes with it; its reminders are sent again for the new day.
      for (const [id, shift] of [[eventId, 0] as const, ...rehearsals.map((one) => [one.id, one.daysBefore ?? 0] as const)]) {
        const at = { eventId: id, date: day(addDays(date, -shift)) };
        const now = { date: day(addDays(to, -shift)) };
        await tx.teamEventAnswer.deleteMany({ where: { eventId: id, date: now.date } });
        await tx.teamEventAssignment.deleteMany({ where: { eventId: id, date: now.date } });
        await tx.teamEventAnswer.updateMany({ where: at, data: now });
        await tx.teamEventAssignment.updateMany({ where: at, data: now });
        await tx.teamEventFile.updateMany({ where: at, data: now });
        await tx.teamEventReminder.deleteMany({ where: { eventId: id, date: { in: [at.date, now.date] } } });
        // Its empty places are asked about again, and the switches offered (issue #950) were for the other day.
        await tx.placeAsk.deleteMany({ where: { eventId: id, date: { in: [at.date, now.date] } } });
        await tx.placeSwitch.deleteMany({ where: { OR: [{ assignment: { eventId: id, date: now.date } }, { forAssignment: { eventId: id, date: now.date } }] } });
      }
      // Its rehearsals (issue #635): its own ones move as many days; the usual one's change for it and the replies follow it.
      const usual = rehearsals.map((one) => one.id);
      for (const own of await tx.teamEvent.findMany({ where: { rehearsalForId: eventId, rehearsalForDate: day(date) }, select: { id: true, date: true } })) {
        await tx.teamEvent.update({ where: { id: own.id }, data: { rehearsalForDate: day(to), date: day(addDays(dateText(own.date), daysBetween(date, to))) } });
      }
      await tx.teamEventDate.deleteMany({ where: { eventId: { in: usual }, date: day(to) } });
      await tx.teamEventDate.updateMany({ where: { eventId: { in: usual }, date: day(date) }, data: { date: day(to) } });
      await tx.rehearsalReply.deleteMany({ where: { event: { rehearsalForId: eventId }, forDate: day(to) } });
      await tx.rehearsalReply.updateMany({ where: { event: { rehearsalForId: eventId }, forDate: day(date) }, data: { forDate: day(to) } });
      if (existing?.setlist) await tx.setlist.update({ where: { id: existing.setlist.id }, data: { eventDate: day(to) } });
      // Its rooms and resources booked on the new day (issue #565).
      refuseClashes((await eventClashes(tx, { teamEventId: eventId })).filter((clash) => clash.date === to));
    });
    const fresh = await this.find(teamId, eventId);
    if (event.onScreens) await announceCalendars(this.prisma.client, { teamId });
    const [shown] = eventDates(timingOf(fresh), to, to, changesOf(fresh));
    if (signedUp.length > 0 && shown && !shown.cancelled) {
      const team = await this.teamName(teamId);
      const title = shown.title || fresh.title;
      await this.notifications.notify(
        signedUp.map(({ userId }) => ({ userId, kind: "EVENT_DATE_MOVED" as const, data: { event: title, date, to, startTime: shown.startTime, team }, url: eventDatePath(eventId, to), teamId })),
        by,
      );
    }
    return this.dateSummary(fresh, shown!, fresh.dates.find((one) => dateText(one.date) === to));
  }

  /**
   * What a date asks for besides its event's parts (issue #549): the
   * instruments and positions its leaders want that date, open to the team's
   * members (issue #605). The team's admins and the date's leaders (its
   * leading place, not declining) ask; places on a part no longer asked for
   * go with it.
   */
  async setAsks(teamId: string, eventId: string, date: string, dto: SetTeamEventDateAsksDto, userId: string, isAdmin: boolean) {
    const event = await this.find(teamId, eventId);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal uses its event's line-up"]);
    if (!eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    if (date < localDate(new Date(), event.timeZone)) throw new BadRequestException(["That date is over"]);
    if (!isAdmin) {
      if (!(await leadersOn(this.prisma.client, eventId, date)).includes(userId)) throw new ForbiddenException("Only the team's admins and the date's leaders ask for the date's positions");
    }
    // Checked as the team's parts, open to its members.
    const checked = ((await this.checkParts(dto.parts.map((part) => ({ ...part, openTo: undefined })), teamId)) ?? []) as unknown as EventPart[];
    const asks = checked.map((part) => ({ ...part, openTo: [teamId] }));
    const before = asksOn(event, date).map((part) => partKey(part));
    await this.prisma.client.teamEventDate.upsert({
      where: { eventId_date: { eventId, date: day(date) } },
      create: { eventId, date: day(date), asks: asks as unknown as Prisma.InputJsonValue },
      update: { asks: asks.length > 0 ? (asks as unknown as Prisma.InputJsonValue) : Prisma.DbNull },
    });
    const kept = new Set(withAsks(partsOf(event), asks).map((part) => partKey(part)));
    const gone = before.filter((key) => !kept.has(key));
    if (gone.length > 0) await this.prisma.client.teamEventAssignment.deleteMany({ where: { eventId, date: day(date), partKey: { in: gone } } });
    return { parts: asks };
  }

  /**
   * One date's own numbers for the team (issue #605, "Change for this
   * date"): its leaders and the people it needs, null for the event's. By
   * the team's admins, an organisation's group's too. Fewer leaders than
   * people on the leading place leaves them on it.
   */
  async setDateTeam(teamId: string, eventId: string, date: string, dto: SetTeamEventDateTeamDto) {
    const event = await this.find(teamId, eventId);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal uses its event's line-up"]);
    if (!eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    if (date < localDate(new Date(), event.timeZone)) throw new BadRequestException(["That date is over"]);
    const row = event.dates.find((one) => dateText(one.date) === date);
    const data = {
      leaders: dto.leaders === undefined ? (row?.leaders ?? null) : dto.leaders,
      peopleMin: dto.peopleMin === undefined ? (row?.peopleMin ?? null) : dto.peopleMin,
      peopleMax: dto.peopleMax === undefined ? (row?.peopleMax ?? null) : dto.peopleMax,
    };
    const problem = eventTeamProblem(teamOnDate(eventTeamOf(event), data));
    if (problem) throw new BadRequestException([problem]);
    await this.prisma.client.teamEventDate.upsert({ where: { eventId_date: { eventId, date: day(date) } }, create: { eventId, date: day(date), ...data }, update: data });
    const fresh = await this.find(teamId, eventId);
    const [shown] = eventDates(timingOf(fresh), date, date, changesOf(fresh));
    return this.dateSummary(fresh, shown!, fresh.dates.find((one) => dateText(one.date) === date));
  }

  /** A date's set now, however far ahead (someone opening it to plan). */
  async ensureDateSet(teamId: string, eventId: string, date: string) {
    const event = await this.find(teamId, eventId);
    if (event.rehearsalForId) throw new BadRequestException(["A rehearsal uses its event's set"]);
    if (!event.withSet) throw new BadRequestException(["This event's dates have no set"]);
    if (!eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    const setlistId = await this.makeSet(event, date, true);
    if (!setlistId) throw new BadRequestException(["That date is cancelled"]);
    return { setlistId };
  }

  /**
   * A date's set, made if it has none and never had one (a set someone
   * deleted isn't made again, unless `again`). Returns its ID, or null for
   * a cancelled date.
   */
  private async makeSet(event: EventRow, date: string, again = false): Promise<string | null> {
    const row = await this.prisma.client.teamEventDate.findUnique({ where: { eventId_date: { eventId: event.id, date: day(date) } } });
    if (row?.cancelled) return null;
    if (row?.setlistId) return row.setlistId;
    if (row?.setCreatedAt && !again) return null;
    // An event without sets (issue #523): its dates have none. A group that only plans has them too (issue #531): sets aren't only songs.
    if (!event.withSet) return null;
    return this.prisma.client.$transaction(async (tx) => {
      // An organisation's date: one set for all its groups (issue #578), the organisation's (issue #1037), changed by the first that edits it.
      const shared = event.organizationEventId ? await this.sharedSet(tx, event.organizationEventId, event.id, date) : null;
      const owner = shared?.organizationId
        ? { ownerOrganizationId: shared.organizationId, ...(shared.editorTeamId && { editorTeams: { create: [{ teamId: shared.editorTeamId }] } }) }
        : { ownerTeamId: event.teamId };
      const setlistId =
        shared?.setlistId ??
        (await tx.setlist.create({ data: { ...owner, name: row?.title || event.title, eventDate: day(date), segments: { create: await this.usualSegments(tx, event.typeId) } } })).id;
      await tx.teamEventDate.upsert({
        where: { eventId_date: { eventId: event.id, date: day(date) } },
        create: { eventId: event.id, date: day(date), setlistId, setCreatedAt: new Date() },
        update: { setlistId, setCreatedAt: new Date() },
      });
      return setlistId;
    });
  }

  /** The segments an event's sets start with (issue #887): its type's. */
  private async usualSegments(tx: Prisma.TransactionClient, typeId: string | null) {
    const type = typeId ? await tx.teamEventType.findUnique({ where: { id: typeId }, select: { segments: true } }) : null;
    const usual = readUsualSegments(type?.segments);
    // A team deleted since: the segment is nobody's in particular.
    const teams = new Set((await tx.team.findMany({ where: { id: { in: usual.flatMap(({ teamId }) => teamId ?? []) } }, select: { id: true } })).map((team) => team.id));
    return usual.map(({ name, teamId }, position) => ({ name, position, teamId: teamId && teams.has(teamId) ? teamId : null }));
  }

  /**
   * The set another group of the organisation's event has for the date, or,
   * for a new one, the organisation that owns it (issue #1037, ADR 0020) and
   * the group that changes it: the first that edits it and uses Songverse,
   * else the first that uses Songverse (issue #578).
   */
  private async sharedSet(tx: Prisma.TransactionClient, organizationEventId: string, eventId: string, date: string) {
    const groups = await tx.teamEvent.findMany({
      where: { organizationEventId },
      orderBy: { createdAt: "asc" },
      select: { id: true, teamId: true, editsSet: true, team: { select: { usesSongverse: true } }, dates: { where: { date: day(date) }, select: { setlistId: true, editsSet: true } } },
    });
    const linked = groups.find((group) => group.id !== eventId && group.dates[0]?.setlistId);
    if (linked) return { setlistId: linked.dates[0]!.setlistId!, organizationId: null, editorTeamId: null };
    const editor =
      groups.find((group) => group.team.usesSongverse && (group.dates[0]?.editsSet ?? group.editsSet)) ?? groups.find((group) => group.team.usesSongverse);
    const { organizationId } = await tx.organizationEvent.findUniqueOrThrow({ where: { id: organizationEventId }, select: { organizationId: true } });
    return { setlistId: null, organizationId, editorTeamId: editor?.teamId ?? null };
  }

  /** The sets of an event's dates from today to its team's `setsAheadWeeks` ahead. Returns how many were made. */
  async makeSets(eventId: string): Promise<number> {
    const event = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, include: { ...withDates, team: { select: { setsAheadWeeks: true } } } });
    if (!event || event.rehearsalForId) return 0;
    const today = localDate(new Date(), event.timeZone);
    let made = 0;
    for (const date of eventDates(timingOf(event), today, addDays(today, event.team.setsAheadWeeks * 7), changesOf(event))) {
      if (date.cancelled) continue;
      const row = event.dates.find((one) => dateText(one.date) === date.date);
      if (row?.setlistId || row?.setCreatedAt) continue;
      if (await this.makeSet(event, date.date)) made++;
    }
    return made;
  }

  private async usesSongverse(teamId: string): Promise<boolean> {
    return (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { usesSongverse: true } }))?.usesSongverse ?? true;
  }

  /** Every team's coming sets (the daily job). */
  async makeAllSets(): Promise<number> {
    const events = await this.prisma.client.teamEvent.findMany({ where: { rehearsalForId: null, withSet: true }, select: { id: true } });
    let made = 0;
    for (const { id } of events) made += await this.makeSets(id);
    return made;
  }

  async calendarSettings(teamId: string) {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { setsAheadWeeks: true, rehearsals: true, askAheadWeeks: true } });
    if (!team) throw new NotFoundException("Team not found");
    return team;
  }

  async updateCalendarSettings(teamId: string, dto: UpdateTeamCalendarDto) {
    const team = await this.prisma.client.team.update({ where: { id: teamId }, data: { setsAheadWeeks: dto.setsAheadWeeks, rehearsals: dto.rehearsals, askAheadWeeks: dto.askAheadWeeks }, select: { setsAheadWeeks: true, rehearsals: true, askAheadWeeks: true } });
    // Further ahead: made now. Nearer: the sets already made stay.
    const events = await this.prisma.client.teamEvent.findMany({ where: { teamId }, select: { id: true } });
    for (const { id } of events) await this.makeSets(id);
    return team;
  }
}

import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { eventDates, eventFallsOn, LEAD, localDate, SERIES_LIMIT, setLeadingKeys, type AddSeriesDatesRequest, type CreateSeriesRequest, type DecideSeriesRequestRequest, type RequestSeriesRequest, type SetDateSeriesRequest, type UpdateSeriesRequest } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { announceCalendars } from "../screens/calendar-screens.js";
import { offerWaits } from "../team-events/signups.js";
import { changesOf, dateText, day, partsOf, seriesTag, TeamEventsService, timingOf, withDates, type EventRow } from "../team-events/team-events.service.js";

/** Who's asking: their id, and whether they're one of the server's admins. */
export type Viewer = { id: string; isGlobalAdmin: boolean };

/** Whose series: an organisation's, or a team's own. */
export type SeriesOwner = { organizationId: string } | { teamId: string };

/** The longest stretch of dates offered at once to put in a series. */
const CANDIDATE_DAYS = 400;

const SERIES_FIELDS = {
  id: true,
  organizationId: true,
  teamId: true,
  name: true,
  description: true,
  color: true,
  avatarUrl: true,
  organization: { select: { name: true } },
  team: { select: { name: true, organizationId: true } },
} as const;
type SeriesRow = Prisma.EventSeriesGetPayload<{ select: typeof SERIES_FIELDS }>;

const eventWithTeam = { ...withDates, team: { select: { name: true, organizationId: true } } } as const;
type EventWithTeam = Prisma.TeamEventGetPayload<{ include: typeof eventWithTeam }>;

/**
 * Series (issue #612): a theme some events share - a sermon series, Advent,
 * a summer camp. An organisation's are offered to all its groups, a team's
 * to that team; their admins make, change and delete them. An event date is
 * in one series or none (TeamEventDate.seriesId), the same on every group's
 * date of an organisation's event. The admins of whoever holds an event, its
 * organiser and the date's set leaders put a date in one; anyone who sees a
 * date may ask for a new one, for those admins to make or decline.
 */
@Injectable()
export class SeriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: TeamEventsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async orgRole(viewer: Viewer, organizationId: string) {
    const membership = await this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId, userId: viewer.id } }, select: { role: true } });
    return membership?.role ?? (viewer.isGlobalAdmin ? "ADMIN" : null);
  }

  /** The viewer's role in a team: an admin of its organisation runs it without being in it (issue #619). */
  private async teamRole(viewer: Viewer, teamId: string) {
    const membership = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId: viewer.id } }, select: { role: true } });
    if (membership?.role === "ADMIN" || viewer.isGlobalAdmin) return "ADMIN";
    const runs = await this.prisma.client.team.count({ where: { id: teamId, organization: { memberships: { some: { userId: viewer.id, role: "ADMIN" } } } } });
    return runs > 0 ? "ADMIN" : (membership?.role ?? null);
  }

  /** The viewer's role over an owner's series; not in it: not found. */
  private async roleOver(viewer: Viewer, owner: SeriesOwner) {
    const role = "organizationId" in owner ? await this.orgRole(viewer, owner.organizationId) : await this.teamRole(viewer, owner.teamId);
    if (!role) throw new NotFoundException("organizationId" in owner ? "Organisation not found" : "Team not found");
    return role;
  }

  private async assertAdmin(viewer: Viewer, owner: SeriesOwner) {
    if ((await this.roleOver(viewer, owner)) !== "ADMIN") throw new ForbiddenException("Only its admins change its series");
  }

  private ownerOf(row: { organizationId: string | null; teamId: string | null }): SeriesOwner {
    return row.organizationId ? { organizationId: row.organizationId } : { teamId: row.teamId! };
  }

  private async summaries(rows: SeriesRow[], canManage: (row: SeriesRow) => boolean) {
    const today = localDate(new Date(), "UTC");
    const spans = rows.length
      ? await this.prisma.client.teamEventDate.groupBy({ by: ["seriesId"], where: { seriesId: { in: rows.map((row) => row.id) }, cancelled: false }, _min: { date: true }, _max: { date: true } })
      : [];
    const counts = rows.length ? await this.dateCounts(rows.map((row) => row.id)) : new Map<string, number>();
    return rows.map((row) => {
      const span = spans.find((one) => one.seriesId === row.id);
      const last = span?._max.date ? dateText(span._max.date) : null;
      return {
        id: row.id,
        organizationId: row.organizationId,
        teamId: row.teamId,
        ownerName: row.organization?.name ?? row.team?.name ?? "",
        name: row.name,
        description: row.description,
        color: row.color,
        avatarUrl: row.avatarUrl,
        firstDate: span?._min.date ? dateText(span._min.date) : null,
        lastDate: last,
        // Its events: an organisation's event once, however many groups it needs.
        dateCount: counts.get(row.id) ?? 0,
        over: !!last && last < today,
        canManage: canManage(row),
      };
    });
  }

  /** How many events each series has: an organisation's event counted once for all its groups. */
  private async dateCounts(seriesIds: string[]) {
    const rows = await this.prisma.client.teamEventDate.findMany({ where: { seriesId: { in: seriesIds }, cancelled: false }, select: { seriesId: true, date: true, eventId: true, event: { select: { organizationEventId: true } } } });
    const seen = new Map<string, Set<string>>();
    for (const row of rows) {
      const keys = seen.get(row.seriesId!) ?? new Set<string>();
      keys.add(`${row.event.organizationEventId ?? row.eventId}|${dateText(row.date)}`);
      seen.set(row.seriesId!, keys);
    }
    return new Map([...seen].map(([id, keys]) => [id, keys.size]));
  }

  private async requestsOf(owner: SeriesOwner) {
    const rows = await this.prisma.client.eventSeriesRequest.findMany({
      where: owner,
      include: { event: { select: { title: true, dates: { select: { date: true, title: true } } } }, requestedBy: { select: { displayName: true } } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      eventId: row.eventId,
      date: dateText(row.date),
      eventTitle: row.event.dates.find((one) => dateText(one.date) === dateText(row.date))?.title || row.event.title,
      requestedBy: row.requestedBy.displayName,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** An organisation's series, and for its admins the ones asked for. */
  async listOfOrganization(viewer: Viewer, organizationId: string) {
    const role = await this.roleOver(viewer, { organizationId });
    const rows = await this.prisma.client.eventSeries.findMany({ where: { organizationId }, select: SERIES_FIELDS, orderBy: { name: "asc" } });
    return {
      canManage: role === "ADMIN",
      series: await this.summaries(rows, () => role === "ADMIN"),
      requests: role === "ADMIN" ? await this.requestsOf({ organizationId }) : [],
    };
  }

  /** A team's own series and its organisation's, and for its admins the ones asked for. */
  async listOfTeam(viewer: Viewer, teamId: string) {
    const role = await this.roleOver(viewer, { teamId });
    const team = await this.prisma.client.team.findUniqueOrThrow({ where: { id: teamId }, select: { organizationId: true } });
    const rows = await this.prisma.client.eventSeries.findMany({ where: { OR: [{ teamId }, ...(team.organizationId ? [{ organizationId: team.organizationId }] : [])] }, select: SERIES_FIELDS, orderBy: { name: "asc" } });
    return {
      canManage: role === "ADMIN",
      series: await this.summaries(rows, (row) => row.teamId === teamId && role === "ADMIN"),
      requests: role === "ADMIN" ? await this.requestsOf({ teamId }) : [],
    };
  }

  /** The name's taken: one series of each name per organisation, and per team. */
  private async saving<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw new ConflictException("There's already a series of that name");
      throw err;
    }
  }

  async create(viewer: Viewer, owner: SeriesOwner, dto: CreateSeriesRequest) {
    await this.assertAdmin(viewer, owner);
    if ((await this.prisma.client.eventSeries.count({ where: owner })) >= SERIES_LIMIT) throw new BadRequestException([`At most ${SERIES_LIMIT} series are kept`]);
    const row = await this.saving(() =>
      this.prisma.client.eventSeries.create({ data: { ...owner, name: dto.name.trim(), description: dto.description ?? null, color: dto.color ?? null, createdByUserId: viewer.id }, select: SERIES_FIELDS }),
    );
    return (await this.summaries([row], () => true))[0]!;
  }

  private async find(seriesId: string) {
    const row = await this.prisma.client.eventSeries.findUnique({ where: { id: seriesId }, select: SERIES_FIELDS });
    if (!row) throw new NotFoundException("Series not found");
    return row;
  }

  /** For changing a series, or its picture: its owner's admins. */
  async assertManages(viewer: Viewer, seriesId: string) {
    const row = await this.find(seriesId);
    await this.assertAdmin(viewer, this.ownerOf(row));
    return row;
  }

  async update(viewer: Viewer, seriesId: string, dto: UpdateSeriesRequest) {
    await this.assertManages(viewer, seriesId);
    const row = await this.saving(() =>
      this.prisma.client.eventSeries.update({ where: { id: seriesId }, data: { name: dto.name?.trim(), description: dto.description, color: dto.color }, select: SERIES_FIELDS }),
    );
    return (await this.summaries([row], () => true))[0]!;
  }

  /** Its dates stay, in no series; its picture goes once nothing else has the same bytes. */
  async remove(viewer: Viewer, seriesId: string): Promise<string | null> {
    const row = await this.assertManages(viewer, seriesId);
    const { avatarStorageKey } = await this.prisma.client.eventSeries.delete({ where: { id: seriesId }, select: { avatarStorageKey: true } });
    if (avatarStorageKey) await announceCalendars(this.prisma.client, this.ownerOf(row));
    return avatarStorageKey;
  }

  /** Events with their dates (and, for a rehearsal, nothing: rehearsals follow their event). */
  private async eventsById(ids: string[]): Promise<Map<string, EventWithTeam>> {
    const rows = ids.length ? await this.prisma.client.teamEvent.findMany({ where: { id: { in: ids } }, include: eventWithTeam }) : [];
    return new Map(rows.map((row) => [row.id, row]));
  }

  /**
   * A series' page: what it is, and its events - each once, an
   * organisation's event through a group the viewer is in. Its members see
   * it: the organisation's, or the team's. A date shows where the viewer is
   * in its team (or one of its groups), or runs the series' owner; it opens
   * where the viewer is in its team.
   */
  async page(viewer: Viewer, seriesId: string) {
    const row = await this.find(seriesId);
    const owner = this.ownerOf(row);
    const role = await this.roleOver(viewer, owner);
    const [summary] = await this.summaries([row], () => role === "ADMIN");
    const dateRows = await this.prisma.client.teamEventDate.findMany({ where: { seriesId }, select: { eventId: true, date: true, seriesPart: true, event: { select: { teamId: true, organizationEventId: true } } } });
    const mine = new Set((await this.prisma.client.teamMembership.findMany({ where: { userId: viewer.id }, select: { teamId: true } })).map((m) => m.teamId));
    const events = await this.eventsById([...new Set(dateRows.map((one) => one.eventId))]);
    const byKey = new Map<string, { rows: typeof dateRows }>();
    for (const one of dateRows) {
      const key = `${one.event.organizationEventId ?? one.eventId}|${dateText(one.date)}`;
      byKey.set(key, { rows: [...(byKey.get(key)?.rows ?? []), one] });
    }
    const dates = [...byKey.values()].flatMap(({ rows }) => {
      const open = rows.find((one) => mine.has(one.event.teamId));
      if (!open && role !== "ADMIN") return [];
      const shownRow = open ?? rows[0]!;
      const event = events.get(shownRow.eventId);
      if (!event || event.rehearsalForId) return [];
      const date = dateText(shownRow.date);
      const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
      if (!shown) return [];
      return [
        {
          eventId: open ? shownRow.eventId : null,
          date,
          startsAt: shown.startsAt,
          endsAt: shown.endsAt,
          timeZone: event.timeZone,
          title: shown.title || event.title,
          part: shownRow.seriesPart,
          cancelled: shown.cancelled,
          // Whose event: the organisation's (one of its events), or a team's.
          heldBy: event.organizationEventId ? (row.organization?.name ?? null) : event.team.name,
        },
      ];
    });
    dates.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return { ...summary!, dates };
  }

  /**
   * The event a date's id names, with its organisation's event's groups (issue #241): all of their dates carry the series.
   * An organisation's event's own id names it too (its first group's), as its page has no group's.
   */
  async eventOf(eventId: string, date: string, onRehearsal = "A rehearsal follows its event: put that event's date in a series") {
    const event =
      (await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, include: eventWithTeam })) ??
      (await this.prisma.client.teamEvent.findFirst({ where: { organizationEventId: eventId }, orderBy: { createdAt: "asc" }, include: eventWithTeam }));
    if (!event) throw new NotFoundException("Event not found");
    if (event.rehearsalForId) throw new BadRequestException([onRehearsal]);
    if (!eventFallsOn(timingOf(event), date)) throw new NotFoundException("The event isn't on that date");
    const parts = event.organizationEventId ? await this.prisma.client.teamEvent.findMany({ where: { organizationEventId: event.organizationEventId }, include: eventWithTeam }) : [event];
    const organizationEvent = event.organizationEventId
      ? await this.prisma.client.organizationEvent.findUnique({ where: { id: event.organizationEventId }, select: { organizationId: true, hostUserId: true, title: true } })
      : null;
    return { event, parts, organizationEvent };
  }

  /** Whose series a date may be in: an organisation's event, the organisation's; a team's own, the team's and its organisation's. */
  private seriesOwnersFor(found: Awaited<ReturnType<SeriesService["eventOf"]>>): Prisma.EventSeriesWhereInput[] {
    if (found.organizationEvent) return [{ organizationId: found.organizationEvent.organizationId }];
    return [{ teamId: found.event.teamId }, ...(found.event.team.organizationId ? [{ organizationId: found.event.team.organizationId }] : [])];
  }

  /** Whose admins make the series asked for a date: the organisation's for its event, else the team's. */
  private requestOwner(found: Awaited<ReturnType<SeriesService["eventOf"]>>): SeriesOwner {
    return found.organizationEvent ? { organizationId: found.organizationEvent.organizationId } : { teamId: found.event.teamId };
  }

  /** Whether the viewer leads one of the groups' sets that date (a set-leading place on its line-up), or the team's leading place. */
  private async leadsDate(viewer: Viewer, parts: EventRow[], date: string) {
    const places = await this.prisma.client.teamEventAssignment.findMany({ where: { userId: viewer.id, eventId: { in: parts.map((one) => one.id) }, date: day(date), status: { not: "DECLINED" } }, select: { eventId: true, partKey: true, userId: true, assignedByUserId: true, status: true } });
    return places.filter((place) => !offerWaits(place)).some((place) => {
      const event = parts.find((one) => one.id === place.eventId);
      return place.partKey === LEAD || (!!event && setLeadingKeys(partsOf(event, date)).includes(place.partKey));
    });
  }

  /** Who puts a date in a series: the event's admins (a team's for its own, the organisation's or its organiser for its event) and its set leaders. */
  private async canSet(viewer: Viewer, found: Awaited<ReturnType<SeriesService["eventOf"]>>, date: string) {
    return (await this.runsEvent(viewer, found)) || this.leadsDate(viewer, found.parts, date);
  }

  /** An event's admins: a team's for its own, the organisation's or its organiser for its event. */
  async runsEvent(viewer: Viewer, found: Pick<Awaited<ReturnType<SeriesService["eventOf"]>>, "event" | "organizationEvent">) {
    if (viewer.isGlobalAdmin) return true;
    if (found.organizationEvent) return found.organizationEvent.hostUserId === viewer.id || this.runsOwner(viewer, { organizationId: found.organizationEvent.organizationId });
    return this.runsOwner(viewer, { teamId: found.event.teamId });
  }

  /** A team's admins (its organisation's too), or an organisation's. */
  async runsOwner(viewer: Viewer, owner: SeriesOwner) {
    return ("organizationId" in owner ? await this.orgRole(viewer, owner.organizationId) : await this.teamRole(viewer, owner.teamId)) === "ADMIN";
  }

  /** Who sees a date, and so may ask for a series for it: its team's members (any of its groups'), its organisation's for its event, and whoever's on its line-up. */
  async sees(viewer: Viewer, found: Awaited<ReturnType<SeriesService["eventOf"]>>, date: string) {
    if (viewer.isGlobalAdmin) return true;
    const teamIds = found.parts.map((one) => one.teamId);
    if ((await this.prisma.client.teamMembership.count({ where: { userId: viewer.id, teamId: { in: teamIds } } })) > 0) return true;
    if (found.organizationEvent && (await this.orgRole(viewer, found.organizationEvent.organizationId))) return true;
    return (await this.prisma.client.teamEventAssignment.count({ where: { userId: viewer.id, eventId: { in: found.parts.map((one) => one.id) }, date: day(date) } })) > 0;
  }

  /** A date's series and what the viewer may do with it: put it in one (and which), or ask for a new one. */
  async ofDate(viewer: Viewer, eventId: string, date: string) {
    const found = await this.eventOf(eventId, date);
    if (!(await this.sees(viewer, found, date))) throw new NotFoundException("Event not found");
    const canSet = await this.canSet(viewer, found, date);
    const row = await this.prisma.client.teamEventDate.findMany({ where: { eventId: { in: found.parts.map((one) => one.id) }, date: day(date), seriesId: { not: null } }, select: { seriesPart: true, series: { select: { id: true, name: true, color: true, avatarUrl: true } } } });
    const options = canSet ? await this.prisma.client.eventSeries.findMany({ where: { OR: this.seriesOwnersFor(found) }, select: SERIES_FIELDS, orderBy: { name: "asc" } }) : [];
    const owner = this.requestOwner(found);
    const asked = await this.prisma.client.eventSeriesRequest.findMany({ where: { requestedByUserId: viewer.id, eventId: { in: found.parts.map((one) => one.id) }, date: day(date) }, select: { id: true, name: true } });
    return {
      series: seriesTag(row[0]),
      canSet,
      canAsk: true,
      // Whose admins a request goes to.
      askedOf: "organizationId" in owner ? "organization" : "team",
      options: options.map((one) => ({ id: one.id, name: one.name, color: one.color, avatarUrl: one.avatarUrl, ownerName: one.organization?.name ?? one.team?.name ?? "", organizationId: one.organizationId, teamId: one.teamId })),
      // The viewer's own requests for this date, still waiting.
      asked: asked.map((one) => ({ id: one.id, name: one.name })),
    };
  }

  /** Writes a date's series on every group's date of it (one for a team's own event). */
  private async write(tx: Prisma.TransactionClient, parts: { id: string }[], date: string, seriesId: string | null, part: string | null) {
    for (const one of parts) {
      await tx.teamEventDate.upsert({
        where: { eventId_date: { eventId: one.id, date: day(date) } },
        create: { eventId: one.id, date: day(date), seriesId, seriesPart: seriesId ? part : null },
        update: { seriesId, seriesPart: seriesId ? part : null },
      });
    }
  }

  private async assertOffered(found: Awaited<ReturnType<SeriesService["eventOf"]>>, seriesId: string) {
    const offered = await this.prisma.client.eventSeries.count({ where: { id: seriesId, OR: this.seriesOwnersFor(found) } });
    if (!offered) throw new BadRequestException(["seriesId must be a series of the event's team or organisation"]);
  }

  /** One date put in a series, or taken out, by its admins or its set leaders. */
  async setDate(viewer: Viewer, eventId: string, date: string, dto: SetDateSeriesRequest) {
    const found = await this.eventOf(eventId, date);
    if (!(await this.sees(viewer, found, date))) throw new NotFoundException("Event not found");
    if (!(await this.canSet(viewer, found, date))) throw new ForbiddenException("Only the event's admins and its set leaders choose its series");
    if (dto.seriesId) await this.assertOffered(found, dto.seriesId);
    const part = dto.part === undefined ? undefined : dto.part;
    await this.prisma.client.$transaction(async (tx) => {
      const keep = part === undefined && dto.seriesId ? (await tx.teamEventDate.findFirst({ where: { eventId: { in: found.parts.map((one) => one.id) }, date: day(date), seriesId: dto.seriesId }, select: { seriesPart: true } }))?.seriesPart : null;
      await this.write(tx, found.parts, date, dto.seriesId, part === undefined ? (keep ?? null) : part);
    });
    // Its picture may be its series' (issue #947).
    await announceCalendars(this.prisma.client, this.requestOwner(found));
    return this.ofDate(viewer, eventId, date);
  }

  /** Several dates put in a series at once by its admins: any of the owner's events' dates, ahead, not only in a row. */
  async addDates(viewer: Viewer, seriesId: string, dto: AddSeriesDatesRequest) {
    const row = await this.assertManages(viewer, seriesId);
    const checked = [] as { parts: EventRow[]; date: string }[];
    for (const one of dto.dates) {
      const found = await this.eventOf(one.eventId, one.date);
      const fits = row.organizationId
        ? found.organizationEvent?.organizationId === row.organizationId || (!found.organizationEvent && found.event.team.organizationId === row.organizationId)
        : !found.organizationEvent && found.event.teamId === row.teamId;
      if (!fits) throw new BadRequestException(["dates must be events of the series' team or organisation"]);
      checked.push({ parts: found.parts, date: one.date });
    }
    await this.prisma.client.$transaction(async (tx) => {
      for (const one of checked) {
        const had = await tx.teamEventDate.findFirst({ where: { eventId: { in: one.parts.map((p) => p.id) }, date: day(one.date), seriesId }, select: { seriesPart: true } });
        await this.write(tx, one.parts, one.date, seriesId, had?.seriesPart ?? null);
      }
    });
    await this.announce(seriesId);
    return this.page(viewer, seriesId);
  }

  /** Its events show its picture when they have none (issue #947): the calendars with them read it again. */
  async announce(seriesId: string): Promise<void> {
    const row = await this.prisma.client.eventSeries.findUnique({ where: { id: seriesId }, select: { organizationId: true, teamId: true } });
    if (row) await announceCalendars(this.prisma.client, this.ownerOf(row));
  }

  /**
   * The dates its admins may put in a series, from `from` for a while: an
   * organisation's series, its events (once each) and its groups' own; a
   * team's, its own events. Each with the series it's in now.
   */
  async candidates(viewer: Viewer, seriesId: string, from: string) {
    const row = await this.assertManages(viewer, seriesId);
    const to = dateText(new Date(day(from).getTime() + CANDIDATE_DAYS * 86_400_000));
    const teamIds = row.teamId ? [row.teamId] : (await this.prisma.client.team.findMany({ where: { organizationId: row.organizationId }, select: { id: true } })).map((one) => one.id);
    const tagRows = await this.prisma.client.teamEventDate.findMany({ where: { event: { teamId: { in: teamIds } }, date: { gte: day(from), lte: day(to) }, seriesId: { not: null } }, select: { eventId: true, date: true, seriesPart: true, series: { select: { id: true, name: true, color: true, avatarUrl: true } } } });
    const tags = new Map(tagRows.map((one) => [`${one.eventId}|${dateText(one.date)}`, seriesTag(one)]));
    const events = await this.prisma.client.teamEvent.findMany({ where: { teamId: { in: teamIds }, rehearsalForId: null }, select: { id: true, teamId: true, organizationEventId: true, team: { select: { name: true } } } });
    const seen = new Set<string>();
    const out = [] as { eventId: string; date: string; startsAt: string; timeZone: string; title: string; heldBy: string; series: ReturnType<typeof seriesTag> }[];
    for (const teamId of teamIds) {
      const mine = events.filter((one) => one.teamId === teamId && (row.teamId ? !one.organizationEventId : true));
      if (mine.length === 0) continue;
      for (const date of await this.events.dates(teamId, from, to)) {
        const event = mine.find((one) => one.id === date.eventId);
        if (!event || date.cancelled || date.rehearsalFor) continue;
        const key = `${event.organizationEventId ?? event.id}|${date.date}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ eventId: event.id, date: date.date, startsAt: date.startsAt, timeZone: date.timeZone, title: date.title, heldBy: event.organizationEventId ? (row.organization?.name ?? "") : event.team.name, series: tags.get(`${event.id}|${date.date}`) ?? null });
      }
    }
    return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  }

  /** A new series asked for one date, by anyone who sees it: the admins who'd make it are told. */
  async request(viewer: Viewer, eventId: string, date: string, dto: RequestSeriesRequest) {
    const found = await this.eventOf(eventId, date);
    if (!(await this.sees(viewer, found, date))) throw new NotFoundException("Event not found");
    const owner = this.requestOwner(found);
    if ((await this.prisma.client.eventSeriesRequest.count({ where: { requestedByUserId: viewer.id, eventId: { in: found.parts.map((one) => one.id) }, date: day(date) } })) > 0) {
      throw new ConflictException("You already asked for a series for this date");
    }
    const made = await this.prisma.client.eventSeriesRequest.create({ data: { ...owner, name: dto.name.trim(), description: dto.description ?? null, eventId: found.event.id, date: day(date), requestedByUserId: viewer.id } });
    const admins =
      "organizationId" in owner
        ? await this.prisma.client.organizationMembership.findMany({ where: { organizationId: owner.organizationId, role: "ADMIN" }, select: { userId: true } })
        : await this.prisma.client.teamMembership.findMany({ where: { teamId: owner.teamId, role: "ADMIN" }, select: { userId: true } });
    const who = await this.prisma.client.user.findUnique({ where: { id: viewer.id }, select: { displayName: true } });
    const title = (await this.titleOn(found.event, date)) ?? found.organizationEvent?.title ?? found.event.title;
    await this.notifications.notify(
      admins.map(({ userId }) => ({
        userId,
        kind: "SERIES_REQUESTED" as const,
        data: { by: who?.displayName ?? "", series: made.name, event: title, date },
        url: "organizationId" in owner ? `/organizations/${owner.organizationId}#series` : `/teams/${owner.teamId}#series`,
        ...("organizationId" in owner ? { app: "planiverse" as const } : { teamId: owner.teamId }),
      })),
      viewer.id,
    );
    return { id: made.id, name: made.name };
  }

  private async titleOn(event: EventRow, date: string) {
    const [shown] = eventDates(timingOf(event), date, date, changesOf(event));
    return shown?.title || null;
  }

  /** One's own request taken back. */
  async withdraw(viewer: Viewer, requestId: string) {
    const row = await this.prisma.client.eventSeriesRequest.findUnique({ where: { id: requestId } });
    if (!row || row.requestedByUserId !== viewer.id) throw new NotFoundException("Request not found");
    await this.prisma.client.eventSeriesRequest.delete({ where: { id: requestId } });
  }

  /**
   * A request answered by the admins it went to: made (as they have it), with
   * its date in it, or declined. Who asked is told either way.
   */
  async decide(viewer: Viewer, requestId: string, dto: DecideSeriesRequestRequest) {
    const row = await this.prisma.client.eventSeriesRequest.findUnique({ where: { id: requestId }, include: { event: { include: eventWithTeam } } });
    if (!row) throw new NotFoundException("Request not found");
    const owner = this.ownerOf(row);
    await this.assertAdmin(viewer, owner);
    const date = dateText(row.date);
    const who = await this.prisma.client.user.findUnique({ where: { id: viewer.id }, select: { displayName: true } });
    const title = (await this.titleOn(row.event, date)) ?? row.event.title;
    const tell = (kind: "SERIES_ACCEPTED" | "SERIES_DECLINED", series: string, url: string) =>
      this.notifications.notify(
        [{ userId: row.requestedByUserId, kind, data: { by: who?.displayName ?? "", series, event: title, date }, url, ...("organizationId" in owner ? { app: "planiverse" as const } : { teamId: owner.teamId }) }],
        viewer.id,
      );
    if (!dto.accept) {
      await this.prisma.client.eventSeriesRequest.delete({ where: { id: requestId } });
      await tell("SERIES_DECLINED", row.name, `/events/${row.eventId}/${date}`);
      return null;
    }
    if ((await this.prisma.client.eventSeries.count({ where: owner })) >= SERIES_LIMIT) throw new BadRequestException([`At most ${SERIES_LIMIT} series are kept`]);
    let parts: { id: string }[] = [{ id: row.eventId }];
    let fallsOn = true;
    try {
      parts = (await this.eventOf(row.eventId, date)).parts;
    } catch {
      // The date went (moved, or the event changed): the series is still made.
      fallsOn = false;
    }
    const series = await this.saving(() =>
      this.prisma.client.$transaction(async (tx) => {
        const made = await tx.eventSeries.create({
          data: { ...owner, name: (dto.name ?? row.name).trim(), description: dto.description === undefined ? row.description : dto.description, color: dto.color ?? null, createdByUserId: viewer.id },
          select: SERIES_FIELDS,
        });
        if (fallsOn) await this.write(tx, parts, date, made.id, null);
        await tx.eventSeriesRequest.delete({ where: { id: requestId } });
        return made;
      }),
    );
    await tell("SERIES_ACCEPTED", series.name, `/series/${series.id}`);
    return (await this.summaries([series], () => true))[0]!;
  }
}

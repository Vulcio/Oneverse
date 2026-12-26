import { Injectable, NotFoundException } from "@nestjs/common";
import { addDays, DECK_CALENDAR_DAYS_AHEAD, deckCalendarKey, deckCalendarRefs, eventDates, screenCalendarRefs, wherePlace, type DeckCalendar, type DeckCalendarEvent, type DeckCalendarLeftOut, type DeckCalendars, type DeckCalendarSources, type DeckDocument, type EntityColor, type ScreenTheme } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { ownPicture, PICTURE_SELECT, seriesPicture } from "../event-pictures/event-picture.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { changesOf, dateText, timingOf, withDates } from "../team-events/team-events.service.js";

type ThemeWithWidgets = Parameters<typeof screenCalendarRefs>[0][number];
type Viewer = Pick<AuthenticatedUser, "id" | "isGlobalAdmin">;

/** A calendar holds this many dates at most, the soonest. */
const MOST_DATES = 300;
/** Events a calendar's panel names as left out. */
const MOST_LEFT_OUT = 30;

const TYPE = { ...PICTURE_SELECT, name: true, color: true } as const;
const WITH_OWNER = {
  ...withDates,
  team: { select: { id: true, name: true } },
  type: { select: TYPE },
  location: { select: { home: true } },
  organizationEvent: { select: { id: true, onScreens: true, typeId: true, type: { select: TYPE }, pictureStorageKey: true, pictureUse: true, hostUserId: true, organization: { select: { id: true, name: true } } } },
} as const;
type Row = Prisma.TeamEventGetPayload<{ include: typeof WITH_OWNER }>;

/**
 * The calendars slides show (issue #650), and screens' templates (issue #291): an organisation's or a team's
 * coming events, those marked "Shown on screens" only, whoever looks - a
 * slide may be on a public link. Rehearsals never are, nor an event's note,
 * line-up, or where it is when that's someone's home.
 */
@Injectable()
export class DeckCalendarsService {
  constructor(private readonly prisma: PrismaService) {}

  /** A deck's calendars, read with it. */
  async read(document: Pick<DeckDocument, "slides">): Promise<DeckCalendars> {
    return this.events(deckCalendarRefs(document));
  }

  /** The calendars of screens' templates (issue #291), read with them. */
  forThemes(themes: readonly ScreenTheme[]): Promise<DeckCalendars> {
    return this.events(screenCalendarRefs(themes));
  }

  private async events(refs: ReturnType<typeof deckCalendarRefs>): Promise<DeckCalendars> {
    const calendars: DeckCalendars = {};
    for (const { key, calendar } of refs) calendars[key] = datesOf((await this.rows(calendar)).filter(isShown));
    return calendars;
  }

  /** One calendar for whoever sets it up: its events, and those left out that they see in Plan. */
  async preview(user: Viewer, calendar: DeckCalendar): Promise<{ events: DeckCalendarEvent[]; leftOut: DeckCalendarLeftOut[] }> {
    if (!deckCalendarKey(calendar)) return { events: [], leftOut: [] };
    if (!(await this.seen(user))(calendar)) throw new NotFoundException("Calendar not found");
    const rows = await this.rows(calendar);
    const [teams, organizations] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id }, select: { teamId: true, role: true } }),
      this.prisma.client.organizationMembership.findMany({ where: { userId: user.id }, select: { organizationId: true, role: true } }),
    ]);
    const roleInTeam = new Map(teams.map((one) => [one.teamId, one.role]));
    const roleInOrganization = new Map(organizations.map((one) => [one.organizationId, one.role]));
    const leftOut = new Map<string, DeckCalendarLeftOut>();
    for (const row of rows) {
      if (isShown(row) || leftOut.size >= MOST_LEFT_OUT || datesOf([row]).length === 0) continue;
      const event = row.organizationEvent;
      if (event) {
        const role = user.isGlobalAdmin ? "ADMIN" : roleInOrganization.get(event.organization.id);
        if (role || roleInTeam.has(row.teamId)) leftOut.set(event.id, { kind: "organization", ownerId: event.organization.id, eventId: event.id, title: row.title, owner: event.organization.name, canShow: role === "ADMIN" || event.hostUserId === user.id });
        continue;
      }
      // A team's own events are seen by its members and its organisation's admins.
      const runsIt = user.isGlobalAdmin || roleInTeam.get(row.teamId) === "ADMIN" || (await this.runsOrganizationOf(row.teamId, roleInOrganization));
      if (runsIt || roleInTeam.has(row.teamId)) leftOut.set(row.id, { kind: "team", ownerId: row.teamId, eventId: row.id, title: row.title, owner: row.team.name, canShow: runsIt });
    }
    return { events: datesOf(rows.filter(isShown)), leftOut: [...leftOut.values()] };
  }

  private async runsOrganizationOf(teamId: string, roles: Map<string, string>): Promise<boolean> {
    if (![...roles.values()].includes("ADMIN")) return false;
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    return !!team?.organizationId && roles.get(team.organizationId) === "ADMIN";
  }

  /** What they may put on a slide: their organisations, those organisations' teams they see, and their own teams. */
  async sources(user: Viewer): Promise<DeckCalendarSources> {
    const organizations = await this.prisma.client.organization.findMany({ where: { memberships: { some: { userId: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    const teams = await this.prisma.client.team.findMany({ where: { AND: [teamsSeen(user.id), { usesPlan: true }] }, select: { id: true, name: true, organizationId: true, _count: { select: { subgroups: true } } }, orderBy: { name: "asc" } });
    const types = await this.prisma.client.teamEventType.findMany({
      where: { OR: [{ organizationId: { in: organizations.map((one) => one.id) } }, { teamId: { in: teams.map((one) => one.id) } }] },
      select: { id: true, name: true, teamId: true, organizationId: true },
      orderBy: { name: "asc" },
    });
    return { organizations, teams: teams.map(({ _count, ...team }) => ({ ...team, hasSubTeams: _count.subgroups > 0 })), types };
  }

  /** Whether a calendar is one they may put on a slide. */
  seen(user: Viewer) {
    return calendarsSeen(this.prisma.client, user);
  }

  /** Calendars are put on a template (issue #291) by someone who sees whose they are; the ones it had stay, whoever saves. */
  async assertThemeCalendars(user: Viewer, theme: ThemeWithWidgets, before?: ThemeWithWidgets): Promise<void> {
    const had = new Set(screenCalendarRefs([before]).map((ref) => ref.key));
    const added = screenCalendarRefs([theme]).filter((ref) => !had.has(ref.key));
    if (added.length === 0) return;
    const seen = await this.seen(user);
    if (added.some((ref) => !seen(ref.calendar))) throw new NotFoundException("Calendar not found");
  }

  /** The events of a calendar's filter, shown or not: each team's, an organisation's once per team it needs. Rehearsals left out. */
  private async rows(calendar: DeckCalendar): Promise<Row[]> {
    const { teamId, organizationId, subTeams } = calendar;
    let where: Prisma.TeamEventWhereInput;
    if (teamId) where = { teamId: { in: subTeams ? await this.withTeamsUnder(teamId) : [teamId] } };
    else if (organizationId) where = subTeams ? { OR: [{ organizationEvent: { organizationId } }, { team: { organizationId, joining: { not: "HIDDEN" } } }] } : { organizationEvent: { organizationId } };
    else return [];
    const types = calendar.typeIds ?? [];
    const rows = await this.prisma.client.teamEvent.findMany({ where: { AND: [where, { rehearsalForId: null }] }, include: WITH_OWNER, orderBy: { createdAt: "asc" } });
    // An organisation's event has its own type; its teams' parts have none.
    return types.length ? rows.filter((row) => types.includes((row.organizationEvent ? row.organizationEvent.typeId : row.typeId) ?? "")) : rows;
  }

  /** A team and the teams under it, however deep; a hidden one's events aren't another team's to show. */
  private async withTeamsUnder(teamId: string): Promise<string[]> {
    const all = new Set([teamId]);
    for (let above = [teamId]; above.length > 0; ) {
      const under = await this.prisma.client.team.findMany({ where: { parentId: { in: above }, joining: { not: "HIDDEN" } }, select: { id: true } });
      above = under.map((one) => one.id).filter((id) => !all.has(id));
      for (const id of above) all.add(id);
    }
    return [...all];
  }
}

/** Whether a calendar is one someone may put on a slide: their organisation's, their team's, or one of their organisation's they see. */
export async function calendarsSeen(db: Prisma.TransactionClient, user: Viewer): Promise<(calendar: DeckCalendar) => boolean> {
  if (user.isGlobalAdmin) return () => true;
  const [teams, organizations] = await Promise.all([
    db.team.findMany({ where: teamsSeen(user.id), select: { id: true } }),
    db.organizationMembership.findMany({ where: { userId: user.id }, select: { organizationId: true } }),
  ]);
  const mine = new Set([...teams.map((one) => one.id), ...organizations.map((one) => one.organizationId)]);
  return (calendar) => {
    const owner = calendar.teamId ?? calendar.organizationId;
    return !owner || mine.has(owner);
  };
}

const isShown = (row: Row) => (row.organizationEvent ? row.organizationEvent.onScreens : row.onScreens);

const teamsSeen = (userId: string): Prisma.TeamWhereInput => ({
  OR: [
    { memberships: { some: { userId } } },
    { organization: { memberships: { some: { userId } } }, joining: { not: "HIDDEN" } },
    { organization: { memberships: { some: { userId, role: "ADMIN" } } } },
  ],
});

function typeOf(row: Row): DeckCalendarEvent["type"] {
  const type = row.organizationEvent ? row.organizationEvent.type : row.type;
  return type && { id: type.id, name: type.name, color: type.color as EntityColor | null };
}

/** The picture of one date (issue #947): its own, its event's, its series', or its type's. */
function pictureOf(row: Row, date: Row["dates"][number] | undefined): DeckCalendarEvent["picture"] {
  const event = row.organizationEvent;
  return ownPicture("dates", date) ?? (event ? ownPicture("organization-events", event) : ownPicture("events", row)) ?? seriesPicture(date?.series) ?? ownPicture("types", event ? event.type : row.type);
}

/** The coming dates of some events, cancelled ones left out; an organisation's once, on while one of its teams' parts is. */
function datesOf(rows: Row[]): DeckCalendarEvent[] {
  const today = new Date().toISOString().slice(0, 10);
  // One that began days ago may still be on, and it's already tomorrow somewhere.
  const from = addDays(today, -8);
  const to = addDays(today, DECK_CALENDAR_DAYS_AHEAD);
  const dates = new Map<string, DeckCalendarEvent>();
  for (const row of rows) {
    const place = row.location?.home ? null : wherePlace(row.place, row.rooms.map((room) => room.name));
    for (const date of eventDates(timingOf(row), from, to, changesOf(row))) {
      const id = `${row.organizationEvent?.id ?? row.id}-${date.date}`;
      if (date.cancelled || dates.has(id)) continue;
      const own = row.dates.find((one) => dateText(one.date) === date.date);
      dates.set(id, { id, date: date.date, startsAt: date.startsAt, endsAt: date.endsAt, timeZone: row.timeZone, title: own?.title || row.title, place, team: row.organizationEvent ? null : row.team.name, type: typeOf(row), picture: pictureOf(row, own) });
    }
  }
  return [...dates.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).slice(0, MOST_DATES);
}

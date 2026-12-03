import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { eventDatePath, localDate } from "@oneverse/core";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { screenManagerScope } from "../roles/capabilities.js";
import { dateText, day, withDates } from "../team-events/team-events.service.js";
import { requestWindow, teamAllowed } from "./screen-use.js";

const SCREEN = { id: true, name: true, ownerOrganizationId: true, approvingTeamId: true, allowedTeams: { select: { id: true } }, expiresAt: true, kind: true } as const;
const REQUEST = {
  id: true,
  screenId: true,
  teamId: true,
  eventId: true,
  date: true,
  status: true,
  note: true,
  requestedByUserId: true,
  createdAt: true,
  screen: { select: SCREEN },
  team: { select: { name: true } },
  event: { select: { title: true } },
  requestedBy: { select: { displayName: true } },
} as const;

type Screen = { id: string; name: string; ownerOrganizationId: string | null; approvingTeamId: string | null; allowedTeams: { id: string }[] };

/**
 * Requests for an organisation's screen (issue #623): a team that isn't
 * allowed on it asks to use it for one of its event dates; its approving
 * team's members - or the organisation's admins and whoever manages its
 * screens by a role - approve it, for that date's window only, or decline
 * it with a note. Whoever asked is told either way.
 */
@Injectable()
export class ScreenRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Whether the user answers a screen's requests: its approving team's members, its organisation's admins, whoever manages its screens by a role. */
  private async approves(user: AuthenticatedUser, screen: Screen): Promise<boolean> {
    if (user.isGlobalAdmin || !screen.ownerOrganizationId) return user.isGlobalAdmin;
    const [membership, inApproving] = await Promise.all([
      this.prisma.client.organizationMembership.findUnique({ where: { organizationId_userId: { organizationId: screen.ownerOrganizationId, userId: user.id } }, select: { role: true } }),
      screen.approvingTeamId ? this.prisma.client.teamMembership.count({ where: { teamId: screen.approvingTeamId, userId: user.id } }) : 0,
    ]);
    if (membership?.role === "ADMIN" || inApproving > 0) return true;
    if (!membership) return false;
    return (await screenManagerScope(this.prisma.client, user.id, { teams: new Set(), organizations: new Set([screen.ownerOrganizationId]) })).organizations.has(screen.ownerOrganizationId);
  }

  /** Who is told of a new request: its approving team's members, else the organisation's admins. */
  private async approvers(screen: Screen): Promise<string[]> {
    const rows = screen.approvingTeamId
      ? await this.prisma.client.teamMembership.findMany({ where: { teamId: screen.approvingTeamId }, select: { userId: true } })
      : await this.prisma.client.organizationMembership.findMany({ where: { organizationId: screen.ownerOrganizationId!, role: "ADMIN" }, select: { userId: true } });
    return rows.map((row) => row.userId);
  }

  /** A team's event on a date, for one of its members (an organisation's event: their group's part). */
  private async eventDate(user: AuthenticatedUser, eventId: string, date: string) {
    const event = await this.prisma.client.teamEvent.findUnique({ where: { id: eventId }, include: { ...withDates, team: { select: { id: true, name: true, organizationId: true } } } });
    if (!event) throw new NotFoundException("Event not found");
    const member = await this.prisma.client.teamMembership.count({ where: { teamId: event.teamId, userId: user.id } });
    if (!member && !user.isGlobalAdmin) throw new NotFoundException("Event not found");
    const window = requestWindow(event, date);
    if (!window) throw new BadRequestException(["The event isn't on that date"]);
    return { event, window };
  }

  /**
   * An event date's organisation's screens (issue #623), for its team's
   * members: whether the team uses each without asking, and what it asked.
   * None outside an organisation.
   */
  async forDate(user: AuthenticatedUser, eventId: string, date: string) {
    const { event } = await this.eventDate(user, eventId, date);
    const organizationId = event.team.organizationId;
    if (!organizationId) return [];
    const screens = await this.prisma.client.screen.findMany({
      where: { ownerOrganizationId: organizationId, kind: "SCREEN", OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { ...SCREEN, requests: { where: { eventId, date: day(date) }, select: { id: true, status: true, note: true } } },
      orderBy: { name: "asc" },
    });
    return screens.map((screen) => ({ id: screen.id, name: screen.name, allowed: teamAllowed(screen, event.teamId), request: screen.requests[0] ?? null }));
  }

  /** A team asks for a screen for one of its dates (issue #623): its approvers are told. Asked again after a decline, it waits again. */
  async ask(user: AuthenticatedUser, screenId: string, { eventId, date }: { eventId: string; date: string }) {
    const screen = await this.prisma.client.screen.findUnique({ where: { id: screenId }, select: SCREEN });
    if (!screen || (screen.expiresAt && screen.expiresAt <= new Date())) throw new NotFoundException("Screen not found");
    const { event, window } = await this.eventDate(user, eventId, date);
    if (!screen.ownerOrganizationId || screen.ownerOrganizationId !== event.team.organizationId) throw new NotFoundException("Screen not found");
    if (screen.kind === "PULSE") throw new BadRequestException(["A Pulse runs its own set's session: it isn't asked for"]);
    if (teamAllowed(screen, event.teamId)) throw new BadRequestException([`${event.team.name} uses this screen already`]);
    if (window.until.getTime() <= Date.now()) throw new BadRequestException(["This date is over"]);
    const existing = await this.prisma.client.screenRequest.findUnique({ where: { screenId_eventId_date: { screenId, eventId, date: day(date) } }, select: { status: true } });
    if (existing && existing.status !== "DECLINED") throw new BadRequestException(["This date has asked for this screen already"]);
    // An approver asking for their own team's date: approved at once, as a booking by its manager is (#565).
    const approver = await this.approves(user, screen);
    const decided = approver ? { status: "APPROVED" as const, decidedByUserId: user.id, decidedAt: new Date(), note: null } : { status: "REQUESTED" as const, decidedByUserId: null, decidedAt: null, note: null };
    const row = await this.prisma.client.screenRequest.upsert({
      where: { screenId_eventId_date: { screenId, eventId, date: day(date) } },
      create: { screenId, eventId, teamId: event.teamId, date: day(date), requestedByUserId: user.id, ...decided },
      update: { requestedByUserId: user.id, createdAt: new Date(), ...decided },
      select: { id: true, status: true, note: true },
    });
    if (!approver) {
      const who = await this.prisma.client.user.findUnique({ where: { id: user.id }, select: { displayName: true } });
      const target = screen.approvingTeamId ? { url: `/teams/${screen.approvingTeamId}`, teamId: screen.approvingTeamId } : { url: `/organizations/${screen.ownerOrganizationId}`, app: "planiverse" as const };
      await this.notifications.notify(
        (await this.approvers(screen)).map((userId) => ({ userId, kind: "SCREEN_REQUESTED" as const, data: { by: who?.displayName ?? "", team: event.team.name, what: screen.name, event: event.title, date }, ...target })),
        user.id,
      );
    }
    return row;
  }

  /** The requests waiting for the user's answer (issue #623), oldest first; maybe only an organisation's screens', or those a team approves. */
  async pending(user: AuthenticatedUser, only: { organizationId?: string | undefined; teamId?: string | undefined } = {}) {
    const [teams, organizations] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id }, select: { teamId: true } }),
      this.prisma.client.organizationMembership.findMany({ where: { userId: user.id }, select: { organizationId: true, role: true } }),
    ]);
    const managed = await screenManagerScope(this.prisma.client, user.id, { teams: new Set(), organizations: new Set(organizations.map((one) => one.organizationId)) });
    const runs = [...new Set([...organizations.filter((one) => one.role === "ADMIN").map((one) => one.organizationId), ...managed.organizations])];
    let approving = teams.map((one) => one.teamId);
    let organizationIds = user.isGlobalAdmin && only.organizationId ? [only.organizationId] : runs;
    if (only.teamId) {
      approving = approving.filter((id) => id === only.teamId);
      organizationIds = [];
    } else if (only.organizationId) {
      approving = [];
      organizationIds = organizationIds.filter((id) => id === only.organizationId);
    }
    const rows = await this.prisma.client.screenRequest.findMany({
      where: { status: "REQUESTED", date: { gte: day(localDate(new Date(Date.now() - 86_400_000), "UTC")) }, screen: { OR: [{ approvingTeamId: { in: approving } }, { ownerOrganizationId: { in: organizationIds } }] } },
      select: REQUEST,
      orderBy: { createdAt: "asc" },
    });
    return rows.map((row) => ({
      id: row.id,
      screenId: row.screenId,
      screen: row.screen.name,
      teamId: row.teamId,
      team: row.team.name,
      eventId: row.eventId,
      event: row.event.title,
      date: dateText(row.date),
      requestedBy: row.requestedBy?.displayName ?? null,
      requestedAt: row.createdAt.toISOString(),
    }));
  }

  private async decidable(user: AuthenticatedUser, id: string) {
    const row = await this.prisma.client.screenRequest.findUnique({ where: { id }, select: REQUEST });
    if (!row) throw new NotFoundException("Screen request not found");
    if (!(await this.approves(user, row.screen))) throw new ForbiddenException("Only the screen's approving team, or the organisation's admins, answer this request");
    if (row.status !== "REQUESTED") throw new BadRequestException(["This request is answered already"]);
    return row;
  }

  /** Approved: the team uses the screen during that date's window. Whoever asked is told. */
  async approve(user: AuthenticatedUser, id: string): Promise<void> {
    const row = await this.decidable(user, id);
    await this.prisma.client.screenRequest.update({ where: { id }, data: { status: "APPROVED", decidedByUserId: user.id, decidedAt: new Date(), note: null } });
    await this.tellAsker(row, "SCREEN_REQUEST_APPROVED", user, null);
  }

  /** Declined, maybe saying why. Whoever asked is told; they may ask again. */
  async decline(user: AuthenticatedUser, id: string, note: string | undefined): Promise<void> {
    const row = await this.decidable(user, id);
    await this.prisma.client.screenRequest.update({ where: { id }, data: { status: "DECLINED", decidedByUserId: user.id, decidedAt: new Date(), note: note || null } });
    await this.tellAsker(row, "SCREEN_REQUEST_DECLINED", user, note || null);
  }

  private async tellAsker(row: { requestedByUserId: string | null; teamId: string; eventId: string; date: Date; screen: { name: string }; event: { title: string } }, kind: "SCREEN_REQUEST_APPROVED" | "SCREEN_REQUEST_DECLINED", by: AuthenticatedUser, note: string | null) {
    if (!row.requestedByUserId) return;
    const who = await this.prisma.client.user.findUnique({ where: { id: by.id }, select: { displayName: true } });
    const date = dateText(row.date);
    await this.notifications.notify([{ userId: row.requestedByUserId, kind, data: { by: who?.displayName ?? "", what: row.screen.name, event: row.event.title, date, note: note ?? "" }, url: eventDatePath(row.eventId, date), teamId: row.teamId }], by.id);
  }
}

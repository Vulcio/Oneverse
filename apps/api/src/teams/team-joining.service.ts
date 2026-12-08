import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import type { TeamRoleValue } from "@oneverse/core";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { joinTeamOrganization } from "../organizations/organizations.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * How an organisation's members get into its teams (issue #664): an open
 * team is joined at once, one that takes requests is asked and its admins
 * (else the organisation's) answer; one by invitation or hidden only by its
 * invite links, as before. A team in no organisation is joined only by
 * invitation, whatever its setting says: nobody else would see it.
 */
@Injectable()
export class TeamJoiningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The team, if `viewer` is in its organisation and may see it; else not found, as for a team they can't see. */
  private async teamFor(viewer: Viewer, teamId: string) {
    const team = await this.prisma.client.team.findUnique({
      where: { id: teamId },
      select: { id: true, name: true, joining: true, organizationId: true, organization: { select: { name: true } } },
    });
    if (!team?.organizationId) throw new NotFoundException("Team not found");
    const inOrganization = await this.prisma.client.organizationMembership.count({ where: { organizationId: team.organizationId, userId: viewer.id } });
    if (!inOrganization && !viewer.isGlobalAdmin) throw new NotFoundException("Team not found");
    if ((await this.access.hiddenTeamIds(viewer, team.organizationId)).has(teamId)) throw new NotFoundException("Team not found");
    return { ...team, organizationId: team.organizationId };
  }

  private async isMember(teamId: string, userId: string) {
    return (await this.prisma.client.teamMembership.count({ where: { teamId, userId } })) > 0;
  }

  private async nameOf(userId: string) {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }

  /** In as a member, and in its organisation (already, but said once, as everywhere a team is joined); the ask, if any, goes. */
  private async addMember(teamId: string, userId: string) {
    try {
      await this.prisma.client.$transaction(async (tx) => {
        await tx.teamMembership.create({ data: { teamId, userId, role: "MEMBER" } });
        await joinTeamOrganization(tx, teamId, [userId]);
        await tx.teamJoinRequest.deleteMany({ where: { teamId, userId } });
        // Joining a team asks again what they play or do, if they haven't said (issue #109).
        await tx.user.updateMany({ where: { id: userId, instruments: { isEmpty: true }, techRoles: { isEmpty: true } }, data: { profilePromptSkippedAt: null } });
      });
    } catch (error) {
      // Joined twice at once: the other one did it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
      throw error;
    }
    return true;
  }

  /**
   * Someone of the organisation joins an open team, as a member; its admins
   * are told. `role` other than MEMBER is for those who run it (issue #619),
   * decided before this is called.
   */
  async joinOpen(viewer: Viewer, teamId: string, role: TeamRoleValue): Promise<void> {
    const team = await this.teamFor(viewer, teamId);
    if (team.joining !== "OPEN") throw new ForbiddenException("This team is joined by invitation" + (team.joining === "REQUEST" ? " or by asking to join" : ""));
    if (role !== "MEMBER") throw new ForbiddenException("Only the team's admins make someone an admin");
    if (await this.isMember(teamId, viewer.id)) return;
    if (!(await this.addMember(teamId, viewer.id))) return;
    const [admins, by] = await Promise.all([this.access.teamAdminIds(teamId), this.nameOf(viewer.id)]);
    await this.notifications.notify(
      admins.map((userId) => ({ userId, kind: "TEAM_JOINED_OPEN" as const, data: { team: team.name, by, organization: team.organization?.name ?? "" }, url: `/teams/${teamId}`, teamId })),
      viewer.id,
    );
  }

  /** Asking to join a team that takes requests; asked again after a decline, it waits again. */
  async ask(viewer: Viewer, teamId: string, message: string | undefined): Promise<void> {
    const team = await this.teamFor(viewer, teamId);
    if (team.joining !== "REQUEST") throw new ForbiddenException(team.joining === "OPEN" ? "This team is open: join it" : "This team is joined by invitation");
    if (await this.isMember(teamId, viewer.id)) throw new ConflictException("You're in this team already");
    const existing = await this.prisma.client.teamJoinRequest.findUnique({ where: { teamId_userId: { teamId, userId: viewer.id } }, select: { status: true } });
    if (existing?.status === "PENDING") return;
    const fields = { message: message ?? null, status: "PENDING" as const, declineReason: null, answeredById: null, answeredAt: null };
    await this.prisma.client.teamJoinRequest.upsert({ where: { teamId_userId: { teamId, userId: viewer.id } }, create: { teamId, userId: viewer.id, ...fields }, update: { ...fields, createdAt: new Date() } });
    const [admins, by] = await Promise.all([this.access.teamAdminIds(teamId), this.nameOf(viewer.id)]);
    await this.notifications.notify(
      admins.map((userId) => ({ userId, kind: "TEAM_JOIN_REQUESTED" as const, data: { team: team.name, by, ...(message ? { note: message } : {}) }, url: `/teams/${teamId}#join-requests`, teamId })),
      viewer.id,
    );
  }

  /** Taking one's ask back, while it waits (a declined one stays, so they see why). */
  async cancel(viewer: Viewer, teamId: string): Promise<void> {
    await this.prisma.client.teamJoinRequest.deleteMany({ where: { teamId, userId: viewer.id, status: "PENDING" } });
  }

  /** Those asking to join, oldest first: for whoever runs the team (the route's guard). */
  async list(teamId: string) {
    const rows = await this.prisma.client.teamJoinRequest.findMany({
      where: { teamId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: { id: true, message: true, createdAt: true, user: { select: { id: true, displayName: true, avatarUrl: true } } },
    });
    return rows.map((row) => ({ id: row.id, user: row.user, message: row.message, createdAt: row.createdAt.toISOString() }));
  }

  private async pending(teamId: string, requestId: string) {
    const row = await this.prisma.client.teamJoinRequest.findUnique({ where: { id: requestId }, include: { team: { select: { name: true, organizationId: true } } } });
    if (!row || row.teamId !== teamId || row.status !== "PENDING") throw new NotFoundException("Request not found");
    return row;
  }

  /** In as a member; they're told. Someone who left the organisation meanwhile can't be let in this way. */
  async accept(viewer: Viewer, teamId: string, requestId: string): Promise<void> {
    const row = await this.pending(teamId, requestId);
    const inOrganization = row.team.organizationId ? await this.prisma.client.organizationMembership.count({ where: { organizationId: row.team.organizationId, userId: row.userId } }) : 0;
    if (!inOrganization) {
      await this.prisma.client.teamJoinRequest.delete({ where: { id: row.id } });
      throw new BadRequestException(["They're no longer in the organisation"]);
    }
    if (await this.isMember(teamId, row.userId)) await this.prisma.client.teamJoinRequest.delete({ where: { id: row.id } });
    else await this.addMember(teamId, row.userId);
    const by = await this.nameOf(viewer.id);
    await this.notifications.notify([{ userId: row.userId, kind: "TEAM_JOIN_ACCEPTED", data: { team: row.team.name, by }, url: `/teams/${teamId}`, teamId }], viewer.id);
  }

  /** Declined, with why if they say; the one who asked is told, and may ask again. */
  async decline(viewer: Viewer, teamId: string, requestId: string, reason: string | undefined): Promise<void> {
    const row = await this.pending(teamId, requestId);
    await this.prisma.client.teamJoinRequest.update({ where: { id: row.id }, data: { status: "DECLINED", declineReason: reason ?? null, answeredById: viewer.id, answeredAt: new Date() } });
    const by = await this.nameOf(viewer.id);
    await this.notifications.notify([{ userId: row.userId, kind: "TEAM_JOIN_DECLINED", data: { team: row.team.name, by, ...(reason ? { note: reason } : {}) }, url: row.team.organizationId ? `/organizations/${row.team.organizationId}#groups` : null, teamId }], viewer.id);
  }
}

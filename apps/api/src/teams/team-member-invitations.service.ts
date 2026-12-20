import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@oneverse/db";
import type { TeamRoleValue } from "@oneverse/core";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { joinTeamOrganization } from "../organizations/organizations.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

const PERSON = { id: true, displayName: true, avatarUrl: true } as const;

/**
 * Someone already on the server added to a team by whoever runs it (issue
 * #766), without a link: they're told, and in once they accept. Who may be
 * added is who the one adding knows: the team's organisation's members and
 * their connections (People), shown by name and picture only (issue #661). Email invitations and invite links (#550) stay
 * for people not on the server.
 */
@Injectable()
export class TeamMemberInvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Those `viewer` may add to the team: people they know, not in it yet nor waiting to answer. */
  private async addableWhere(viewer: Viewer, teamId: string): Promise<Prisma.UserWhereInput> {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    if (!team) throw new NotFoundException("Team not found");
    const notYet: Prisma.UserWhereInput = {
      id: { not: viewer.id },
      teamMemberships: { none: { teamId } },
      teamMemberInvitations: { none: { teamId, status: "PENDING" } },
    };
    const known: Prisma.UserWhereInput[] = [
      { connectionsAsked: { some: { addresseeId: viewer.id, status: "ACCEPTED" } } },
      { connectionsAnswered: { some: { requesterId: viewer.id, status: "ACCEPTED" } } },
    ];
    if (team.organizationId) known.push({ organizationMemberships: { some: { organizationId: team.organizationId } } });
    return { AND: [notYet, { OR: known }] };
  }

  /** Up to 20 of them, by a part of their name. */
  async peopleToAdd(viewer: Viewer, teamId: string, q: string | undefined) {
    const where = await this.addableWhere(viewer, teamId);
    return this.prisma.client.user.findMany({
      where: { AND: [where, ...(q ? [{ displayName: { contains: q, mode: "insensitive" as const } }] : [])] },
      select: PERSON,
      orderBy: { displayName: "asc" },
      take: 20,
    });
  }

  /** Those waiting to answer, oldest first: for whoever runs the team. */
  async list(teamId: string) {
    const rows = await this.prisma.client.teamMemberInvitation.findMany({
      where: { teamId, status: "PENDING" },
      orderBy: { createdAt: "asc" },
      select: { id: true, role: true, createdAt: true, user: { select: PERSON } },
    });
    return rows.map((row) => ({ id: row.id, user: row.user, role: row.role, createdAt: row.createdAt.toISOString() }));
  }

  /** Added: they're asked, with a notification to accept or decline. Added again while it waits, the role changes, not asked twice. */
  async add(viewer: Viewer, teamId: string, userId: string, role: TeamRoleValue) {
    const allowed = await this.prisma.client.user.count({ where: { AND: [{ id: userId }, await this.addableWhere(viewer, teamId)] } });
    if (!allowed) {
      if (await this.prisma.client.teamMembership.count({ where: { teamId, userId } })) throw new ConflictException("They're already in the team");
      const waiting = await this.prisma.client.teamMemberInvitation.findFirst({ where: { teamId, userId, status: "PENDING" }, select: { id: true } });
      if (waiting) {
        await this.prisma.client.teamMemberInvitation.update({ where: { id: waiting.id }, data: { role } });
        return (await this.list(teamId)).find((one) => one.id === waiting.id)!;
      }
      // Someone they don't know looks like no one: nobody learns who's on the server.
      throw new NotFoundException("Person not found");
    }
    const fields = { role, status: "PENDING" as const, invitedById: viewer.id, answeredAt: null };
    const row = await this.prisma.client.teamMemberInvitation.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId, ...fields },
      update: { ...fields, createdAt: new Date() },
      select: { id: true, role: true, createdAt: true, user: { select: PERSON }, team: { select: { name: true } } },
    });
    await this.notifications.notify(
      [{ userId, kind: "TEAM_INVITED", data: { team: row.team.name, by: await this.nameOf(viewer.id), role, invitationId: row.id, teamId }, url: "/teams", teamId }],
      viewer.id,
    );
    return { id: row.id, user: row.user, role: row.role, createdAt: row.createdAt.toISOString() };
  }

  /** Taken back while it waits; a declined one goes too. */
  async cancel(teamId: string, invitationId: string): Promise<void> {
    const { count } = await this.prisma.client.teamMemberInvitation.deleteMany({ where: { id: invitationId, teamId } });
    if (!count) throw new NotFoundException("Invitation not found");
  }

  /** The teams one was added to, waiting for one's answer, newest first. */
  async mine(userId: string) {
    const rows = await this.prisma.client.teamMemberInvitation.findMany({
      where: { userId, status: "PENDING" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        role: true,
        createdAt: true,
        invitedBy: { select: { id: true, displayName: true } },
        team: { select: { id: true, name: true, color: true, avatarUrl: true, organization: { select: { id: true, name: true } } } },
      },
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  private async waiting(userId: string, invitationId: string) {
    const row = await this.prisma.client.teamMemberInvitation.findUnique({ where: { id: invitationId }, include: { team: { select: { name: true } } } });
    // Someone else's, or answered already (on another device, from the Teams page): nothing to answer.
    if (!row || row.userId !== userId || row.status !== "PENDING") throw new NotFoundException("Invitation not found");
    return row;
  }

  /** In, with the role they were added with, and in its organisation; whoever runs it is told. */
  async accept(viewer: Viewer, invitationId: string): Promise<{ teamId: string }> {
    const row = await this.waiting(viewer.id, invitationId);
    try {
      await this.prisma.client.$transaction(async (tx) => {
        await tx.teamMembership.create({ data: { teamId: row.teamId, userId: viewer.id, role: row.role } });
        await joinTeamOrganization(tx, row.teamId, [viewer.id]);
        await tx.teamMemberInvitation.delete({ where: { id: row.id } });
        await tx.teamJoinRequest.deleteMany({ where: { teamId: row.teamId, userId: viewer.id } });
        // Joining a team asks again what they play or do, if they haven't said (issue #109).
        await tx.user.updateMany({ where: { id: viewer.id, instruments: { isEmpty: true }, techRoles: { isEmpty: true } }, data: { profilePromptSkippedAt: null } });
      });
    } catch (error) {
      // In already (another way, or this answered twice at once): the invitation has nothing left to do.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        await this.prisma.client.teamMemberInvitation.deleteMany({ where: { id: row.id } });
        return { teamId: row.teamId };
      }
      throw error;
    }
    const [admins, by] = await Promise.all([this.access.teamAdminIds(row.teamId), this.nameOf(viewer.id)]);
    await this.notifications.notify(
      admins.map((userId) => ({ userId, kind: "TEAM_INVITATION_ACCEPTED" as const, data: { team: row.team.name, by, role: row.role }, url: `/teams/${row.teamId}`, teamId: row.teamId })),
      viewer.id,
    );
    return { teamId: row.teamId };
  }

  /** Not in; whoever added them is told (else whoever runs the team), and may add them again later. */
  async decline(viewer: Viewer, invitationId: string): Promise<void> {
    const row = await this.waiting(viewer.id, invitationId);
    await this.prisma.client.teamMemberInvitation.update({ where: { id: row.id }, data: { status: "DECLINED", answeredAt: new Date() } });
    const told = row.invitedById ? [row.invitedById] : await this.access.teamAdminIds(row.teamId);
    const by = await this.nameOf(viewer.id);
    await this.notifications.notify(
      told.map((userId) => ({ userId, kind: "TEAM_INVITATION_DECLINED" as const, data: { team: row.team.name, by }, url: `/teams/${row.teamId}`, teamId: row.teamId })),
      viewer.id,
    );
  }

  private async nameOf(userId: string) {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }
}

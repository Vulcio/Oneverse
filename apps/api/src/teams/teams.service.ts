import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { sendTeamInvitation } from "../auth/email.js";
import { oneverseUrl, songverseUrl } from "../common/utils/web-apps.js";
import { customInstrumentIds } from "../instruments/instruments.service.js";
import { orderInstruments, orderTechRoles, slugify, type TeamRoleValue } from "@oneverse/core";
import { Prisma } from "@oneverse/db";
import { NotificationsService } from "../notifications/notifications.service.js";
import { joinTeamOrganization } from "../organizations/organizations.service.js";
import { AccessPolicyService } from "../access/access-policy.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { StorageService } from "../storage/storage.service.js";
import { filesGoneWith } from "../storage/owned-files.js";
import { destroySong } from "../song-versions/song-bin.service.js";
import { leaveTeams } from "./leave-teams.js";
import type { CreateInviteLinkDto } from "./dto/create-invite-link.dto.js";
import type { CreateTeamDto } from "./dto/create-team.dto.js";
import type { TeamInvitationDto } from "./dto/team-invitation.dto.js";
import type { UpdateTeamDto } from "./dto/update-team.dto.js";

/** The organisation a team is part of (issue #241). */
const withOrganization = { organization: { select: { id: true, name: true, color: true, bible: true } } } as const;

const LINK_USED_UP = "This invite link has reached its usage limit";

@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
    private readonly access: AccessPolicyService,
  ) {}

  /** One's Songverse teams; with `all`, an organisation's groups that only plan too (issue #241). */
  async findMyTeams(userId: string, all = false) {
    const memberships = await this.prisma.client.teamMembership.findMany({
      where: { userId, ...(all ? {} : { team: { usesSongverse: true } }) },
      include: { team: { include: { ...withOrganization, _count: { select: { memberships: true, ownedVersions: { where: { ownerScope: "TEAM", deletedAt: null } } } } } } },
    });
    return memberships.map((m) => ({
      id: m.team.id,
      name: m.team.name,
      slug: m.team.slug,
      description: m.team.description,
      currentUserRole: m.role,
      color: m.team.color,
      avatarUrl: m.team.avatarUrl,
      organization: m.team.organization,
      usesSongverse: m.team.usesSongverse,
      usesPlan: m.team.usesPlan,
      parentId: m.team.parentId,
      bible: m.team.bible,
      repeatWeeks: m.team.repeatWeeks,
      repeatLimit: m.team.repeatLimit,
      setRecordingDays: m.team.setRecordingDays,
      memberCount: m.team._count.memberships,
      // Its own songs, not those in the bin: the sidebar's count.
      songCount: m.team._count.ownedVersions,
    }));
  }

  /**
   * A team, to a member or to an admin of its organisation who runs it
   * without being in it (issue #619: `currentUserRole` null). `canManage`:
   * they run it; `adminCount`: its own admins - none, and its organisation's
   * admins run it.
   */
  async findOne(userId: string, teamId: string) {
    const [membership, team] = await Promise.all([
      this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId, userId } }, select: { role: true } }),
      this.prisma.client.team.findUnique({ where: { id: teamId }, include: { ...withOrganization, _count: { select: { memberships: { where: { role: "ADMIN" } } } } } }),
    ]);
    if (!team) throw new NotFoundException("Team not found");
    const runsFromOrganization = (await this.access.organizationAdminTeams(userId, [teamId])).has(teamId);
    if (!membership && !runsFromOrganization) throw new NotFoundException("Team not found");
    return {
      id: team.id,
      name: team.name,
      slug: team.slug,
      description: team.description,
      currentUserRole: membership?.role ?? null,
      canManage: membership?.role === "ADMIN" || runsFromOrganization,
      adminCount: team._count.memberships,
      color: team.color,
      avatarUrl: team.avatarUrl,
      organization: team.organization,
      usesSongverse: team.usesSongverse,
      usesPlan: team.usesPlan,
      parentId: team.parentId,
      bible: team.bible,
      repeatWeeks: team.repeatWeeks,
      repeatLimit: team.repeatLimit,
      setRecordingDays: team.setRecordingDays,
    };
  }

  /**
   * Someone who runs a group from its organisation joins it (issue #619), as
   * a member or as one of its admins; already in it, their role changes.
   * They're in the organisation already.
   */
  async join(userId: string, teamId: string, role: TeamRoleValue) {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    if (!team?.organizationId) throw new BadRequestException(["Only an organisation's group is joined this way: a team is joined by its invite link"]);
    await this.prisma.client.$transaction(async (tx) => {
      await tx.teamMembership.upsert({ where: { teamId_userId: { teamId, userId } }, create: { teamId, userId, role }, update: { role } });
      await joinTeamOrganization(tx, teamId, [userId]);
    });
    return this.findOne(userId, teamId);
  }

  async create(userId: string, dto: CreateTeamDto) {
    // Under a main team (issue #550): one in no organisation, that they run.
    if (dto.parentId) await this.checkMainTeam(userId, dto.parentId, null);
    const slug = dto.slug ?? (await this.freeSlug(dto.name));
    const team = await this.prisma.client.team
      .create({
        data: {
          name: dto.name,
          slug,
          description: dto.description,
          color: dto.color ?? null,
          parentId: dto.parentId ?? null,
          memberships: {
            create: { userId, role: "ADMIN" },
          },
        },
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          throw new ConflictException(`A team with the slug '${slug}' already exists`);
        }
        throw error;
      });
    return {
      id: team.id,
      name: team.name,
      slug: team.slug,
      description: team.description,
      currentUserRole: "ADMIN" as const,
      color: team.color,
      avatarUrl: team.avatarUrl,
      parentId: team.parentId,
    };
  }

  /** A free slug from a team's name. */
  private async freeSlug(name: string) {
    const base = slugify(name) || "team";
    const taken = new Set((await this.prisma.client.team.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } })).map((t) => t.slug));
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /**
   * The main team a team in no organisation goes under (issue #550): one in
   * no organisation either, that the user runs, not the team itself nor one
   * under it. Members aren't shared.
   */
  async checkMainTeam(userId: string, parentId: string, teamId: string | null) {
    const parent = await this.prisma.client.team.findUnique({ where: { id: parentId }, select: { organizationId: true, memberships: { where: { userId, role: "ADMIN" }, select: { userId: true } } } });
    if (!parent || parent.memberships.length === 0) throw new BadRequestException(["parentId must be a team you run"]);
    if (parent.organizationId) throw new BadRequestException(["parentId must be a team in no organisation: an organisation's groups go under one of its groups"]);
    for (let at: string | null = parentId; at; ) {
      if (at === teamId) throw new BadRequestException(["parentId can't be the team itself or one under it"]);
      at = (await this.prisma.client.team.findUnique({ where: { id: at }, select: { parentId: true } }))?.parentId ?? null;
    }
  }

  /**
   * An invitation by email (issue #550): a link for one use, two weeks, sent
   * to the address; it waits among the team's invite links until used. Asked
   * again for the same address, the waiting one is sent again, renewed.
   */
  async invite(teamId: string, inviterId: string, dto: TeamInvitationDto) {
    const email = dto.email.toLowerCase();
    const member = await this.prisma.client.teamMembership.findFirst({ where: { teamId, user: { email: { equals: email, mode: "insensitive" } } }, select: { userId: true } });
    if (member) throw new ConflictException("They're already in the team");
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
    const waiting = await this.prisma.client.teamInviteLink.findFirst({ where: { teamId, email, usedCount: 0 } });
    const link = waiting
      ? await this.prisma.client.teamInviteLink.update({ where: { id: waiting.id }, data: { expiresAt, role: dto.role ?? waiting.role } })
      : await this.prisma.client.teamInviteLink.create({ data: { teamId, email, role: dto.role ?? "MEMBER", maxUses: 1, expiresAt } });
    const [team, inviter] = await Promise.all([
      this.prisma.client.team.findUniqueOrThrow({ where: { id: teamId }, select: { name: true } }),
      this.prisma.client.user.findUnique({ where: { id: inviterId }, select: { displayName: true } }),
    ]);
    // Opened in Oneverse, where teams are managed (issue #550), or Songverse without it.
    await sendTeamInvitation(email, `${oneverseUrl() ?? songverseUrl()}/join/${link.token}`, team.name, inviter?.displayName ?? null);
    return link;
  }

  /** Its name, description and colour (issue #161), by its admins. */
  async update(userId: string, teamId: string, dto: UpdateTeamDto) {
    await this.prisma.client.team.update({
      where: { id: teamId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.color !== undefined && { color: dto.color }),
        ...(dto.bible !== undefined && { bible: dto.bible }),
        ...(dto.repeatWeeks !== undefined && { repeatWeeks: dto.repeatWeeks }),
        ...(dto.repeatLimit !== undefined && { repeatLimit: dto.repeatLimit }),
        ...(dto.setRecordingDays !== undefined && { setRecordingDays: dto.setRecordingDays }),
      },
    });
    return this.findOne(userId, teamId);
  }

  async listMembers(teamId: string) {
    const memberships = await this.prisma.client.teamMembership.findMany({
      where: { teamId },
      include: {
        // No email: other people's addresses aren't shown (issue #661).
        user: { select: { id: true, displayName: true, avatarUrl: true, instruments: true, techRoles: true } },
      },
      orderBy: { joinedAt: "asc" },
    });
    const custom = await customInstrumentIds(this.prisma.client);
    return memberships.map((m) => ({
      userId: m.user.id,
      displayName: m.user.displayName,
      avatarUrl: m.user.avatarUrl,
      role: m.role,
      joinedAt: m.joinedAt,
      instruments: orderInstruments(m.user.instruments, custom),
      techRoles: orderTechRoles(m.user.techRoles),
      positionIds: m.positionIds,
    }));
  }

  /** `by`: who changed it; the member is told (issue #149), unless it's themselves. */
  async updateMemberRole(teamId: string, memberUserId: string, role: TeamRoleValue, by: string | null = null) {
    const membership = await this.prisma.client.teamMembership.findUnique({
      where: { teamId_userId: { teamId, userId: memberUserId } },
    });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === "ADMIN" && role !== "ADMIN") {
      await this.assertNotLastAdmin(teamId, memberUserId);
    }

    const updated = await this.prisma.client.teamMembership.update({
      where: { teamId_userId: { teamId, userId: memberUserId } },
      data: { role },
      include: { user: { select: { id: true, displayName: true } } },
    });
    if (membership.role !== role) {
      const [team, changer] = await Promise.all([
        this.prisma.client.team.findUnique({ where: { id: teamId }, select: { name: true } }),
        by ? this.prisma.client.user.findUnique({ where: { id: by }, select: { displayName: true } }) : null,
      ]);
      await this.notifications.notify([{ userId: memberUserId, kind: "TEAM_ROLE_CHANGED", data: { team: team?.name ?? "", role, by: changer?.displayName ?? "" }, url: `/teams/${teamId}`, teamId }], by);
    }
    return {
      userId: updated.user.id,
      displayName: updated.user.displayName,
      role: updated.role,
      joinedAt: updated.joinedAt,
    };
  }

  async removeMember(teamId: string, memberUserId: string) {
    const membership = await this.prisma.client.teamMembership.findUnique({
      where: { teamId_userId: { teamId, userId: memberUserId } },
    });
    if (!membership) throw new NotFoundException("Membership not found");
    if (membership.role === "ADMIN") {
      await this.assertNotLastAdmin(teamId, memberUserId);
    }
    await this.prisma.client.$transaction((tx) => leaveTeams(tx, memberUserId, [teamId]));
  }

  leaveTeam(teamId: string, userId: string) {
    return this.removeMember(teamId, userId);
  }

  /**
   * Deleting a team cascades its memberships and invite links (see the
   * schema's onDelete: Cascade on those two relations) - kicking out
   * every member is an accepted, expected consequence of "this team no
   * longer exists". What's NOT acceptable is silently orphaning real
   * creative work: a Songbook, SongVersion, or Arrangement still owned by
   * this team has no onDelete behavior defined on that relation, so it
   * blocks deletion until the admin has moved or removed that content.
   */
  async remove(teamId: string): Promise<void> {
    const [songbookCount, songVersionCount, arrangementCount, deckCount, quizCount, mediaCount] = await Promise.all([
      this.prisma.client.songbook.count({ where: { ownerTeamId: teamId } }),
      this.prisma.client.songVersion.count({ where: { ownerTeamId: teamId } }),
      this.prisma.client.arrangement.count({ where: { ownerTeamId: teamId } }),
      // Its decks of slides (issue #646); its sets' own photos and videos (#906) go with its sets.
      this.prisma.client.deck.count({ where: { ownerTeamId: teamId, setMedia: { equals: Prisma.DbNull } } }),
      // Its quizzes and polls (issue #649).
      this.prisma.client.quiz.count({ where: { ownerTeamId: teamId } }),
      // Its Media (issue #910); what's in the bin goes with it.
      this.prisma.client.mediaFile.count({ where: { ownerTeamId: teamId, deletedAt: null } }),
    ]);
    if (songbookCount > 0 || songVersionCount > 0 || arrangementCount > 0 || deckCount > 0 || quizCount > 0 || mediaCount > 0) {
      throw new ConflictException(
        `This team still owns content (${songbookCount} songbook(s), ${songVersionCount} song(s), ${arrangementCount} arrangement(s), ${deckCount} deck(s), ${quizCount} quiz(zes), ${mediaCount} file(s) in Media) - move or delete it first.`,
      );
    }
    // Its songs in the bin (issue #340) go for good with it.
    const binned = await this.prisma.client.songVersion.findMany({ where: { ownerTeamId: teamId, deletedAt: { not: null } }, select: { id: true } });
    for (const { id } of binned) await destroySong(this.prisma, this.storage, id);

    // Its screen templates, brands, series, archives and Media's bin go with it (cascading), and their files with those.
    const files = await filesGoneWith(this.prisma.client, { teamId });
    // Its sets' photos and videos (issue #906): decks, which don't cascade.
    const media = await this.prisma.client.deckFile.findMany({ where: { deck: { ownerTeamId: teamId } }, select: { storageKey: true } });
    const [, { avatarStorageKey }] = await this.prisma.client.$transaction([
      this.prisma.client.deck.deleteMany({ where: { ownerTeamId: teamId, setMedia: { not: Prisma.DbNull } } }),
      this.prisma.client.team.delete({ where: { id: teamId }, select: { avatarStorageKey: true } }),
    ]).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictException("This team still has content referencing it - move or delete it first.");
      }
      throw error;
    });
    // Its picture (issue #161), unless something else holds the same bytes.
    await this.storage.deleteUnreferenced([...(avatarStorageKey ? [avatarStorageKey] : []), ...files, ...media.map((file) => file.storageKey)]);
  }

  /** A team keeps an admin; an organisation's group needn't: its organisation's admins run it (issue #619). */
  private async assertNotLastAdmin(teamId: string, excludingUserId: string): Promise<void> {
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    if (team?.organizationId) return;
    const otherAdmins = await this.prisma.client.teamMembership.count({
      where: { teamId, role: "ADMIN", userId: { not: excludingUserId } },
    });
    if (otherAdmins === 0) {
      throw new ConflictException("A team must have at least one admin");
    }
  }

  listInviteLinks(teamId: string) {
    return this.prisma.client.teamInviteLink.findMany({
      where: { teamId },
      orderBy: { createdAt: "desc" },
    });
  }

  createInviteLink(teamId: string, dto: CreateInviteLinkDto): Promise<Prisma.TeamInviteLinkGetPayload<object>> {
    return this.prisma.client.teamInviteLink.create({
      data: {
        teamId,
        role: dto.role ?? "MEMBER",
        expiresAt: dto.expiresInDays ? new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000) : null,
        maxUses: dto.maxUses ?? null,
      },
    });
  }

  async revokeInviteLink(teamId: string, linkId: string): Promise<void> {
    const link = await this.prisma.client.teamInviteLink.findUnique({ where: { id: linkId } });
    if (!link || link.teamId !== teamId) throw new NotFoundException("Invite link not found");
    await this.prisma.client.teamInviteLink.delete({ where: { id: linkId } });
  }

  async joinByToken(userId: string, token: string) {
    const link = await this.prisma.client.teamInviteLink.findUnique({
      where: { token },
      include: { team: true },
    });
    if (!link) throw new NotFoundException("Invite link not found or revoked");
    // Already in it - or joined a moment ago by the same link opened twice (a page and its sign-in): the team, not an error.
    const member = async () => {
      const existing = await this.prisma.client.teamMembership.findUnique({ where: { teamId_userId: { teamId: link.teamId, userId } } });
      return existing && {
        id: link.team.id,
        name: link.team.name,
        slug: link.team.slug,
        description: link.team.description,
        currentUserRole: existing.role,
      };
    };
    const already = await member();
    if (already) return already;

    if (link.expiresAt && link.expiresAt < new Date()) {
      throw new ForbiddenException("This invite link has expired");
    }
    if (link.maxUses !== null && link.usedCount >= link.maxUses) {
      throw new ForbiddenException(LINK_USED_UP);
    }

    try {
      await this.prisma.client.$transaction(async (tx) => {
        // Counted first, only while uses are left: people joining at once are let in one after the other (issue #789).
        const { count } = await tx.teamInviteLink.updateMany({ where: { id: link.id, ...(link.maxUses !== null && { usedCount: { lt: link.maxUses } }) }, data: { usedCount: { increment: 1 } } });
        if (count === 0) throw new ForbiddenException(LINK_USED_UP);
        await tx.teamMembership.create({ data: { teamId: link.teamId, userId, role: link.role } });
        // A team's members are its organisation's too (issue #241).
        await joinTeamOrganization(tx, link.teamId, [userId]);
        // Joining a team asks again what they play or do, if they haven't said (issue #109).
        await tx.user.updateMany({ where: { id: userId, instruments: { isEmpty: true }, techRoles: { isEmpty: true } }, data: { profilePromptSkippedAt: null } });
      });
    } catch (error) {
      // The same person joining by two requests at once: the other one did (and may have had the link's last use).
      const raced = error instanceof ForbiddenException || (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ? await member() : null;
      if (raced) return raced;
      throw error;
    }
    // Its admins told who joined (issue #149).
    const [admins, joiner] = await Promise.all([
      this.access.teamAdminIds(link.teamId).then((ids) => ids.map((id) => ({ userId: id }))),
      this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }),
    ]);
    await this.notifications.notify(
      admins.map((admin) => ({ userId: admin.userId, kind: "TEAM_JOINED" as const, data: { team: link.team.name, by: joiner?.displayName ?? "", role: link.role }, url: `/teams/${link.teamId}`, teamId: link.teamId })),
      userId,
    );

    return {
      id: link.team.id,
      name: link.team.name,
      slug: link.team.slug,
      description: link.team.description,
      currentUserRole: link.role,
    };
  }
}

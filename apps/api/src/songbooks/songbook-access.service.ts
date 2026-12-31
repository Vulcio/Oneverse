import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { SongbookReaders } from "@oneverse/core";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma/prisma.service.js";

/**
 * Organisation songbooks only some teams read (issue #665): its admins say
 * who reads one (everyone in the organisation, or only the teams given it),
 * and teams ask for one - to read it, or to read and edit it - which its
 * admins grant (a share to the team, or the team edits it) or decline.
 */
@Injectable()
export class SongbookAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
    private readonly notifications: NotificationsService,
  ) {}

  /** An organisation's songbook, or not found. */
  private async organizationSongbook(songbookId: string) {
    const songbook = await this.prisma.client.songbook.findUnique({
      where: { id: songbookId },
      select: { id: true, name: true, readers: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (!songbook) throw new NotFoundException("Songbook not found");
    if (songbook.ownerScope !== "ORGANIZATION" || !songbook.ownerOrganizationId) throw new BadRequestException(["Only an organisation's songbook is limited to some teams, or asked for"]);
    return { ...songbook, ownerOrganizationId: songbook.ownerOrganizationId };
  }

  private async assertOrganizationAdmin(viewer: Viewer, organizationId: string) {
    if ((await this.access.organizationRoles(viewer.id)).get(organizationId) !== "ADMIN") throw new ForbiddenException("Only the organisation's admins decide who reads its songbooks");
  }

  private async nameOf(userId: string) {
    return (await this.prisma.client.user.findUnique({ where: { id: userId }, select: { displayName: true } }))?.displayName ?? "";
  }

  /** Who reads it, by the organisation's admins. */
  async setReaders(viewer: Viewer, songbookId: string, readers: SongbookReaders): Promise<void> {
    const songbook = await this.organizationSongbook(songbookId);
    await this.assertOrganizationAdmin(viewer, songbook.ownerOrganizationId);
    // The songs made for the organisation go in it (issue #1081): limited, they'd be hidden from everyone else.
    if (readers === "TEAMS" && (await this.prisma.client.organization.count({ where: { defaultSongbookId: songbookId } })) > 0)
      throw new ConflictException("This is the organisation's default songbook, so everyone in it reads it: choose another default first");
    await this.prisma.client.songbook.update({ where: { id: songbookId }, data: { readers } });
  }

  /** What a team has of it now: editing it, reading it (given, or open to everyone), or nothing. */
  private async teamHas(songbook: { id: string; readers: string }, teamId: string): Promise<"edit" | "read" | null> {
    if (await this.prisma.client.songbookEditorTeam.count({ where: { songbookId: songbook.id, teamId } })) return "edit";
    const share = await this.prisma.client.songbookShare.findUnique({ where: { songbookId_teamId: { songbookId: songbook.id, teamId } }, select: { canEdit: true } });
    if (share?.canEdit) return "edit";
    return share || songbook.readers === "ORGANIZATION" ? "read" : null;
  }

  /**
   * An admin of a team of the organisation asks for it, for the team; its
   * admins are told. Asked again while it waits: the newer ask replaces it.
   */
  async ask(viewer: Viewer, songbookId: string, teamId: string, canEdit: boolean, message: string | undefined): Promise<void> {
    const songbook = await this.organizationSongbook(songbookId);
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { name: true, organizationId: true, usesSongverse: true } });
    if (!team || team.organizationId !== songbook.ownerOrganizationId) throw new BadRequestException(["teamId must be a team of the songbook's organisation"]);
    if ((await this.access.teamRole(viewer.id, teamId)) !== "ADMIN") throw new ForbiddenException("Only the team's admins ask for a songbook for it");
    if (canEdit && !team.usesSongverse) throw new BadRequestException(["A team that doesn't use Songverse reads a songbook, it doesn't edit one"]);
    const has = await this.teamHas(songbook, teamId);
    if (has === "edit" || (has === "read" && !canEdit)) throw new ConflictException("The team has it already");
    const fields = { canEdit, askedById: viewer.id, message: message ?? null, status: "PENDING" as const, declineReason: null, answeredById: null, answeredAt: null };
    await this.prisma.client.songbookAccessRequest.upsert({ where: { songbookId_teamId: { songbookId, teamId } }, create: { songbookId, teamId, ...fields }, update: { ...fields, createdAt: new Date() } });
    const admins = await this.prisma.client.organizationMembership.findMany({ where: { organizationId: songbook.ownerOrganizationId, role: "ADMIN" }, select: { userId: true } });
    const by = await this.nameOf(viewer.id);
    await this.notifications.notify(
      admins.map((admin) => ({
        userId: admin.userId,
        kind: "SONGBOOK_ACCESS_REQUESTED" as const,
        data: { songbook: songbook.name, team: team.name, by, canEdit, ...(message ? { note: message } : {}) },
        url: `/organizations/${songbook.ownerOrganizationId}#songbooks`,
        teamId,
      })),
      viewer.id,
    );
  }

  /** The team's admins take their ask back while it waits. */
  async cancel(viewer: Viewer, songbookId: string, teamId: string): Promise<void> {
    if ((await this.access.teamRole(viewer.id, teamId)) !== "ADMIN") throw new ForbiddenException("Only the team's admins take its ask back");
    await this.prisma.client.songbookAccessRequest.deleteMany({ where: { songbookId, teamId, status: "PENDING" } });
  }

  /** The asks waiting, for the organisation's admins; for a team's admins, their teams' asks (waiting or declined, with why). */
  async list(viewer: Viewer, songbookId: string) {
    const songbook = await this.organizationSongbook(songbookId);
    const admin = (await this.access.organizationRoles(viewer.id)).get(songbook.ownerOrganizationId) === "ADMIN";
    const adminTeams = admin ? [] : (await this.prisma.client.teamMembership.findMany({ where: { userId: viewer.id, role: "ADMIN", team: { organizationId: songbook.ownerOrganizationId } }, select: { teamId: true } })).map((row) => row.teamId);
    if (!admin && adminTeams.length === 0) throw new ForbiddenException("Only the organisation's admins and its teams' admins see the asks");
    const rows = await this.prisma.client.songbookAccessRequest.findMany({
      where: { songbookId, ...(admin ? { status: "PENDING" as const } : { teamId: { in: adminTeams } }) },
      orderBy: { createdAt: "asc" },
      select: { id: true, canEdit: true, message: true, status: true, declineReason: true, createdAt: true, team: { select: { id: true, name: true } }, askedBy: { select: { id: true, displayName: true } } },
    });
    return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
  }

  /**
   * An organisation's songbooks as its page shows them (issue #665): for its
   * admins, each with who reads it and the asks waiting; for its teams'
   * admins, each with what every team they run has of it and asked, to ask
   * for it. Someone who's neither gets nothing: a limited songbook isn't theirs to see.
   */
  async overview(viewer: Viewer, organizationId: string) {
    const manages = (await this.access.organizationRoles(viewer.id)).get(organizationId) === "ADMIN";
    const teams = await this.prisma.client.team.findMany({
      where: { organizationId, memberships: { some: { userId: viewer.id, role: "ADMIN" } } },
      select: { id: true, name: true, usesSongverse: true },
      orderBy: { name: "asc" },
    });
    if (!manages && teams.length === 0) return { manages, defaultSongbookId: null, songbooks: [] };
    const teamIds = teams.map((team) => team.id);
    const books = await this.prisma.client.songbook.findMany({
      where: { ownerScope: "ORGANIZATION", ownerOrganizationId: organizationId },
      select: {
        id: true,
        name: true,
        readers: true,
        sourceCatalogId: true,
        defaultOf: { where: { id: organizationId }, select: { id: true } },
        editorTeams: { where: { teamId: { in: teamIds } }, select: { teamId: true } },
        shares: { where: { teamId: { in: teamIds } }, select: { teamId: true, canEdit: true } },
        accessRequests: {
          where: manages ? { OR: [{ status: "PENDING" }, { teamId: { in: teamIds } }] } : { teamId: { in: teamIds } },
          orderBy: { createdAt: "asc" },
          select: { id: true, teamId: true, canEdit: true, message: true, status: true, declineReason: true, createdAt: true, team: { select: { id: true, name: true } }, askedBy: { select: { id: true, displayName: true } } },
        },
      },
      orderBy: { name: "asc" },
    });
    return {
      manages,
      defaultSongbookId: books.find((book) => book.defaultOf.length > 0)?.id ?? null,
      songbooks: books.map((book) => ({
        id: book.id,
        name: book.name,
        fromCatalog: book.sourceCatalogId !== null,
        readers: book.readers,
        teams: teams.map((team) => {
          const share = book.shares.find((one) => one.teamId === team.id);
          const has = book.editorTeams.some((one) => one.teamId === team.id) || share?.canEdit ? "edit" : share || book.readers === "ORGANIZATION" ? "read" : null;
          const request = book.accessRequests.find((one) => one.teamId === team.id);
          return { teamId: team.id, teamName: team.name, usesSongverse: team.usesSongverse, has, request: request ? { canEdit: request.canEdit, status: request.status, declineReason: request.declineReason } : null };
        }),
        requests: manages
          ? book.accessRequests.filter((one) => one.status === "PENDING").map(({ teamId: _teamId, ...one }) => ({ ...one, createdAt: one.createdAt.toISOString() }))
          : [],
      })),
    };
  }

  private async pending(songbookId: string, requestId: string) {
    const row = await this.prisma.client.songbookAccessRequest.findUnique({ where: { id: requestId }, include: { team: { select: { name: true, usesSongverse: true } } } });
    if (!row || row.songbookId !== songbookId || row.status !== "PENDING") throw new NotFoundException("Request not found");
    return row;
  }

  /** Granted: a share to read, or the team edits it; whoever asked is told. */
  async accept(viewer: Viewer, songbookId: string, requestId: string): Promise<void> {
    const songbook = await this.organizationSongbook(songbookId);
    await this.assertOrganizationAdmin(viewer, songbook.ownerOrganizationId);
    const row = await this.pending(songbookId, requestId);
    await this.prisma.client.$transaction(async (tx) => {
      if (row.canEdit && row.team.usesSongverse) await tx.songbookEditorTeam.createMany({ data: [{ songbookId, teamId: row.teamId }], skipDuplicates: true });
      else await tx.songbookShare.upsert({ where: { songbookId_teamId: { songbookId, teamId: row.teamId } }, create: { songbookId, teamId: row.teamId, canEdit: false, sharedById: viewer.id }, update: {} });
      await tx.songbookAccessRequest.delete({ where: { id: row.id } });
    });
    if (row.askedById) {
      const by = await this.nameOf(viewer.id);
      await this.notifications.notify([{ userId: row.askedById, kind: "SONGBOOK_ACCESS_GRANTED", data: { songbook: songbook.name, team: row.team.name, by, canEdit: row.canEdit }, url: row.team.usesSongverse ? `/songbooks/${songbookId}` : `/organizations/${songbook.ownerOrganizationId}#songbooks`, teamId: row.teamId }], viewer.id);
    }
  }

  /** Declined, with why if they say; whoever asked is told, and may ask again. */
  async decline(viewer: Viewer, songbookId: string, requestId: string, reason: string | undefined): Promise<void> {
    const songbook = await this.organizationSongbook(songbookId);
    await this.assertOrganizationAdmin(viewer, songbook.ownerOrganizationId);
    const row = await this.pending(songbookId, requestId);
    await this.prisma.client.songbookAccessRequest.update({ where: { id: row.id }, data: { status: "DECLINED", declineReason: reason ?? null, answeredById: viewer.id, answeredAt: new Date() } });
    if (row.askedById) {
      const by = await this.nameOf(viewer.id);
      await this.notifications.notify([{ userId: row.askedById, kind: "SONGBOOK_ACCESS_DECLINED", data: { songbook: songbook.name, team: row.team.name, by, ...(reason ? { note: reason } : {}) }, url: `/organizations/${songbook.ownerOrganizationId}#songbooks`, teamId: row.teamId }], viewer.id);
    }
  }
}

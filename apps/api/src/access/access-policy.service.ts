import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@oneverse/db";
import { PrismaService } from "../prisma/prisma.service.js";
import { requestMemo } from "../common/request-memo.js";

/** Who's asking: enough of a user to decide what they can see and change. */
export interface Viewer {
  id: string;
  isGlobalAdmin: boolean;
  isReviewer?: boolean;
}

/** Anything owned by a user, a team, or everyone (GLOBAL). */
export interface OwnedRecord {
  ownerScope: string;
  ownerUserId: string | null;
  ownerTeamId: string | null;
}

type OwnedSong = OwnedRecord & { publicationState: string };

/** A submission to the global catalogue that's still waiting on someone. */
export const OPEN_SUBMISSION_STATES = ["SUBMITTED", "UNDER_REVIEW", "NEEDS_CHANGES"] as const;

/**
 * The access rules, in one place. Every guard and service asks here
 * rather than restating them (each rule also comes as a database filter,
 * for lists, and as a yes/no, for one record):
 *
 * - Songs: anyone sees approved global songs (global admins, every global
 *   song), a user's own songs, their teams' songs, songs shared with them
 *   (AccessGrant, issue #77), with one of their teams (#331) or one of their
 *   organisations (#350, to view), and the songs of a songbook shared with them
 *   or their teams, while they're in it (issue #211). Reviewers can also
 *   open a song while it's submitted to the global catalogue.
 * - Songbooks: anyone sees global songbooks, plus their own, their teams',
 *   and those shared with them or their teams (SongbookShare, issue #211).
 * - Tags: approved global tags, the user's own, and their teams'.
 * - Arrangements: the user's own and their teams' (of songs they can see;
 *   through a set, anyone who can open the set sees the one it plays).
 * - Changing a song, songbook or arrangement: its owner for a personal one, the team's
 *   admins for a team one, and only global admins for a global one. Global
 *   admins can change anything. A songbook shared to edit: its entries and
 *   details too (canEditSongbook), not deleting or sharing it. Someone a song is shared with to edit
 *   changes its chart, details and credits (canEditContent), not the rest
 *   (deleting, publishing, sharing it…); shared with a team to edit, the
 *   team's admins do, as for the team's own songs (#331).
 * - Global admins (issue #340): the whole catalogue and global songbooks,
 *   to see and change, and songs sent for review; people's and teams'
 *   songs, songbooks and arrangements are as private from them as from
 *   anyone - the same in lists and by link.
 * - A song in the bin (issue #340) is seen by nobody.
 */
@Injectable()
export class AccessPolicyService {
  constructor(private readonly prisma: PrismaService) {}

  /** The teams the user belongs to. */
  async teamIds(userId: string): Promise<string[]> {
    return requestMemo(`teamIds:${userId}`, async () => {
      const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true } });
      return memberships.map((m) => m.teamId);
    });
  }

  /**
   * Songs, songbooks and arrangements belong to Songverse's teams only,
   * not to an organisation's groups that only plan (issue #241). Sets are
   * every team's (issue #531): they aren't only songs.
   */
  async assertSongverseTeam(teamId: string): Promise<void> {
    if (!(await this.usesSongverse(teamId))) throw new BadRequestException(["teamId must be a team that uses Songverse"]);
  }

  /** Whether a team has songs of its own (issue #241); true for one that doesn't exist, left to the caller's own check. */
  async usesSongverse(teamId: string): Promise<boolean> {
    return requestMemo(`usesSongverse:${teamId}`, async () => (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { usesSongverse: true } }))?.usesSongverse ?? true);
  }

  /** The user's role in a team, or null when they're not in it. */
  async teamRole(userId: string, teamId: string): Promise<"ADMIN" | "MEMBER" | null> {
    return requestMemo(`teamRole:${userId}:${teamId}`, async () => {
      const membership = await this.prisma.client.teamMembership.findUnique({
        where: { teamId_userId: { teamId, userId } },
        select: { role: true },
      });
      return membership?.role ?? null;
    });
  }

  /**
   * Whether `viewer` runs the team (issue #619): its admin, an admin of the
   * organisation it's part of (without being in it), or a global admin.
   * Running a team is managing it - members, invites, settings, events,
   * line-ups, its dates' sets - never its own songs, songbooks or
   * arrangements, which stay its members'.
   */
  async runsTeam(viewer: Viewer, teamId: string): Promise<boolean> {
    if (viewer.isGlobalAdmin) return true;
    if ((await this.teamRole(viewer.id, teamId)) === "ADMIN") return true;
    return (await this.organizationAdminTeams(viewer.id, [teamId])).has(teamId);
  }

  /** Whether `viewer` sees the team's page: a member, or someone who runs it (issue #619). */
  async seesTeam(viewer: Viewer, teamId: string): Promise<boolean> {
    if ((await this.teamRole(viewer.id, teamId)) !== null) return true;
    return this.runsTeam(viewer, teamId);
  }

  /** Of `teamIds`, the groups of organisations `userId` is an admin of (issue #619). */
  async organizationAdminTeams(userId: string, teamIds: readonly string[]): Promise<Set<string>> {
    if (teamIds.length === 0) return new Set();
    const key = `organizationAdminTeams:${userId}:${[...teamIds].sort().join(",")}`;
    return requestMemo(key, async () => {
      const teams = await this.prisma.client.team.findMany({
        where: { id: { in: [...teamIds] }, organization: { memberships: { some: { userId, role: "ADMIN" } } } },
        select: { id: true },
      });
      return new Set(teams.map((team) => team.id));
    });
  }

  /**
   * Who's told what a team's admins are told (issue #619): its admins, or,
   * for a group with none, the admins of its organisation, who run it.
   */
  async teamAdminIds(teamId: string): Promise<string[]> {
    const admins = await this.prisma.client.teamMembership.findMany({ where: { teamId, role: "ADMIN" }, select: { userId: true } });
    if (admins.length > 0) return admins.map((admin) => admin.userId);
    const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } });
    if (!team?.organizationId) return [];
    const organizationAdmins = await this.prisma.client.organizationMembership.findMany({ where: { organizationId: team.organizationId, role: "ADMIN" }, select: { userId: true } });
    return organizationAdmins.map((admin) => admin.userId);
  }

  /** Songs `viewer` can see, given the teams they're in. */
  songsVisibleWhere(viewer: Viewer, teamIds: string[]): Prisma.SongVersionWhereInput {
    return {
      // Not in the bin (issue #340): said here too, for where this is a relation's filter.
      deletedAt: null,
      OR: [
        viewer.isGlobalAdmin ? { ownerScope: "GLOBAL" } : { ownerScope: "GLOBAL", publicationState: "APPROVED" },
        { ownerScope: "USER", ownerUserId: viewer.id },
        { ownerScope: "TEAM", ownerTeamId: { in: teamIds } },
        { ownerScope: { not: "GLOBAL" }, accessGrants: { some: this.grantTo(viewer.id, teamIds) } },
        // In a songbook shared with them or their teams (issue #211).
        { ownerScope: { not: "GLOBAL" }, songbookEntries: { some: { songbook: { shares: { some: this.shareTo(viewer.id, teamIds) } } } } },
      ],
    };
  }

  /** An AccessGrant to the user, one of their teams (issue #331) or one of their organisations (#350). */
  grantTo(userId: string, teamIds: string[]): Prisma.AccessGrantWhereInput {
    return {
      OR: [
        { grantedToUserId: userId },
        ...(teamIds.length > 0 ? [{ grantedToTeamId: { in: teamIds } }] : []),
        { grantedToOrganization: { memberships: { some: { userId } } } },
      ],
    };
  }

  /**
   * An AccessGrant that lets the user edit the song: one to them to edit, or
   * one to a team they're an admin of, to edit (issue #331).
   */
  private async editGrantTo(userId: string): Promise<Prisma.AccessGrantWhereInput> {
    const adminTeams = await this.prisma.client.teamMembership.findMany({ where: { userId, role: "ADMIN" }, select: { teamId: true } });
    // A share with an organisation is to view only (issue #350).
    return { canEdit: true, grantedToOrganizationId: null, ...this.grantTo(userId, adminTeams.map((membership) => membership.teamId)) };
  }

  /** A SongbookShare to the user or one of their teams. */
  private shareTo(userId: string, teamIds: string[]): Prisma.SongbookShareWhereInput {
    return { OR: [{ userId }, ...(teamIds.length > 0 ? [{ teamId: { in: teamIds } }] : [])] };
  }

  /**
   * The songs shared with the user (issue #77) or their teams (#331): which,
   * and whether to edit (a team's, its admins) - with those of the songbooks
   * shared with them or their teams (#211), to view.
   */
  async sharedWith(userId: string): Promise<Map<string, { canEdit: boolean }>> {
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true, role: true } });
    const teamIds = memberships.map((membership) => membership.teamId);
    const adminOf = new Set(memberships.filter((membership) => membership.role === "ADMIN").map((membership) => membership.teamId));
    const [grants, entries] = await Promise.all([
      this.prisma.client.accessGrant.findMany({ where: this.grantTo(userId, teamIds), select: { songVersionId: true, canEdit: true, grantedToTeamId: true, grantedToOrganizationId: true } }),
      this.prisma.client.songbookEntry.findMany({
        where: { songbook: { shares: { some: this.shareTo(userId, teamIds) } }, songVersion: { ownerScope: { not: "GLOBAL" } } },
        select: { songVersionId: true },
      }),
    ]);
    const shared = new Map<string, { canEdit: boolean }>(entries.map((entry) => [entry.songVersionId, { canEdit: false }]));
    for (const grant of grants) {
      const canEdit = grant.canEdit && !grant.grantedToOrganizationId && (!grant.grantedToTeamId || adminOf.has(grant.grantedToTeamId));
      shared.set(grant.songVersionId, { canEdit: canEdit || (shared.get(grant.songVersionId)?.canEdit ?? false) });
    }
    return shared;
  }

  /** Songs `viewer` can see. */
  async songsVisibleTo(viewer: Viewer): Promise<Prisma.SongVersionWhereInput> {
    return this.songsVisibleWhere(viewer, await this.teamIds(viewer.id));
  }

  async canSeeSong(viewer: Viewer, song: OwnedSong & { id?: string; deletedAt?: Date | null }): Promise<boolean> {
    if (song.deletedAt) return false;
    if (song.ownerScope === "GLOBAL") return viewer.isGlobalAdmin || song.publicationState === "APPROVED";
    if (await this.ownsOrBelongsTo(viewer, song)) return true;
    if (!song.id) return false;
    const teamIds = await this.teamIds(viewer.id);
    if ((await this.prisma.client.accessGrant.count({ where: { songVersionId: song.id, ...this.grantTo(viewer.id, teamIds) } })) > 0) return true;
    if ((await this.prisma.client.songbookEntry.count({ where: { songVersionId: song.id, songbook: { shares: { some: this.shareTo(viewer.id, teamIds) } } } })) > 0) return true;
    return (!!viewer.isReviewer || viewer.isGlobalAdmin) && (await this.isAwaitingReview(song.id));
  }

  /**
   * Whether `viewer` may change the song's chart, details and credits: who
   * can edit it (canEdit), or someone it's shared with to edit (#77), or
   * an admin of a team it's shared with to edit (#331).
   */
  async canEditContent(viewer: Viewer, song: OwnedRecord & { id: string }): Promise<boolean> {
    if (await this.canEdit(viewer, song)) return true;
    if (song.ownerScope === "GLOBAL") return false;
    return (await this.prisma.client.accessGrant.count({ where: { songVersionId: song.id, ...(await this.editGrantTo(viewer.id)) } })) > 0;
  }

  /** Whether the song has a submission to the global catalogue still open. */
  async isAwaitingReview(songVersionId: string): Promise<boolean> {
    const open = await this.prisma.client.submission.count({
      where: { songVersionId, state: { in: [...OPEN_SUBMISSION_STATES] } },
    });
    return open > 0;
  }

  /** canSeeSong for many songs at once, given the viewer's teams (see teamIds) and the songs shared with them (see sharedWith). */
  songVisibleGivenTeams(viewer: Viewer, teamIds: ReadonlySet<string>, song: OwnedSong & { id?: string; deletedAt?: Date | null }, shared: ReadonlyMap<string, unknown> = new Map()): boolean {
    if (song.deletedAt) return false;
    if (song.ownerScope === "GLOBAL") return viewer.isGlobalAdmin || song.publicationState === "APPROVED";
    if (song.id && shared.has(song.id)) return true;
    if (song.ownerScope === "USER") return song.ownerUserId === viewer.id;
    return !!song.ownerTeamId && teamIds.has(song.ownerTeamId);
  }

  /** Throws unless the song exists and `viewer` can see it. */
  async assertCanSeeSong(viewer: Viewer, songVersionId: string): Promise<void> {
    const song = await this.prisma.client.songVersion.findUnique({
      where: { id: songVersionId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, publicationState: true, deletedAt: true },
    });
    if (!song) throw new NotFoundException("Song version not found");
    if (!(await this.canSeeSong(viewer, song))) throw new ForbiddenException("Not visible to you");
  }

  /** Songbooks `viewer` can see. */
  async songbooksVisibleTo(viewer: Viewer): Promise<Prisma.SongbookWhereInput> {
    const teamIds = await this.teamIds(viewer.id);
    return {
      OR: [
        { ownerScope: "GLOBAL" },
        { ownerScope: "USER", ownerUserId: viewer.id },
        { ownerScope: "TEAM", ownerTeamId: { in: teamIds } },
        // Shared with them or their teams (issue #211).
        { shares: { some: this.shareTo(viewer.id, teamIds) } },
      ],
    };
  }

  async canSeeSongbook(viewer: Viewer, songbook: OwnedRecord & { id?: string }): Promise<boolean> {
    if (songbook.ownerScope === "GLOBAL" || (await this.ownsOrBelongsTo(viewer, songbook))) return true;
    return !!songbook.id && (await this.songbookShareOf(viewer, songbook.id)) !== null;
  }

  /** How a songbook is shared with the user, or one of their teams (to edit, when either share says so); null when it isn't. */
  async songbookShareOf(viewer: Viewer, songbookId: string): Promise<{ canEdit: boolean } | null> {
    const shares = await this.prisma.client.songbookShare.findMany({ where: { songbookId, ...this.shareTo(viewer.id, await this.teamIds(viewer.id)) }, select: { canEdit: true } });
    return shares.length === 0 ? null : { canEdit: shares.some((share) => share.canEdit) };
  }

  /**
   * Whether `viewer` may change the songbook's entries and details: who can
   * edit it (canEdit), or someone it's shared with to edit (issue #211).
   * Deleting and sharing it stay its owner's (canEdit).
   */
  async canEditSongbook(viewer: Viewer, songbook: OwnedRecord & { id: string }): Promise<boolean> {
    if (await this.canEdit(viewer, songbook)) return true;
    return (await this.songbookShareOf(viewer, songbook.id))?.canEdit === true;
  }

  /** Arrangements `viewer` can see (their own and their teams'), of a song they can see. */
  async arrangementsVisibleTo(viewer: Viewer): Promise<Prisma.ArrangementWhereInput> {
    return {
      OR: [
        { ownerScope: "USER", ownerUserId: viewer.id },
        { ownerScope: "TEAM", ownerTeamId: { in: await this.teamIds(viewer.id) } },
      ],
    };
  }

  async canSeeArrangement(viewer: Viewer, arrangement: OwnedRecord): Promise<boolean> {
    return this.ownsOrBelongsTo(viewer, arrangement);
  }

  /** Tags `viewer` can use. */
  async tagsVisibleTo(viewer: Pick<Viewer, "id">): Promise<Prisma.TagWhereInput> {
    return {
      OR: [
        { scope: "GLOBAL", isApproved: true },
        { scope: "USER", ownerUserId: viewer.id },
        { scope: "TEAM", ownerTeamId: { in: await this.teamIds(viewer.id) } },
      ],
    };
  }

  /** Whether `viewer` can change a song, songbook or arrangement (see the class comment). */
  async canEdit(viewer: Viewer, record: OwnedRecord): Promise<boolean> {
    if (record.ownerScope === "GLOBAL") return viewer.isGlobalAdmin;
    if (record.ownerScope === "USER") return record.ownerUserId === viewer.id;
    if (record.ownerScope === "TEAM" && record.ownerTeamId) return (await this.teamRole(viewer.id, record.ownerTeamId)) === "ADMIN";
    return false;
  }

  /**
   * canEdit for many records at once (issue #122): the user's admin teams
   * are looked up once, then each record is decided without a query.
   */
  async editChecker(viewer: Viewer): Promise<(record: OwnedRecord) => boolean> {
    const admin = await this.prisma.client.teamMembership.findMany({ where: { userId: viewer.id, role: "ADMIN" }, select: { teamId: true } });
    const adminTeams = new Set(admin.map((membership) => membership.teamId));
    return (record) =>
      record.ownerScope === "GLOBAL" ? viewer.isGlobalAdmin : record.ownerScope === "USER" ? record.ownerUserId === viewer.id : record.ownerScope === "TEAM" && !!record.ownerTeamId && adminTeams.has(record.ownerTeamId);
  }

  /** Throws the reason `viewer` can't change `record` (a "song version", a "songbook"), if they can't. */
  async assertCanEdit(viewer: Viewer, record: OwnedRecord, noun: string): Promise<void> {
    if (await this.canEdit(viewer, record)) return;
    if (record.ownerScope === "GLOBAL") throw new ForbiddenException(`Only global admins can edit a global ${noun}`);
    if (record.ownerScope === "USER") throw new ForbiddenException(`Not the owner of this ${noun}`);
    throw new ForbiddenException(`Team admin role required to edit this ${noun}`);
  }

  /** The owner, or anyone in the owning team; for a global record, a global admin. */
  private async ownsOrBelongsTo(viewer: Viewer, record: OwnedRecord): Promise<boolean> {
    if (record.ownerScope === "GLOBAL") return viewer.isGlobalAdmin;
    if (record.ownerScope === "USER") return record.ownerUserId === viewer.id;
    if (record.ownerScope === "TEAM" && record.ownerTeamId) return (await this.teamRole(viewer.id, record.ownerTeamId)) !== null;
    return false;
  }
}

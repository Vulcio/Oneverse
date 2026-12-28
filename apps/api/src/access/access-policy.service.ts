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

/** Anything owned by a user, a team, an organisation (songs and songbooks, issue #620), or everyone (GLOBAL). */
export interface OwnedRecord {
  ownerScope: string;
  ownerUserId: string | null;
  ownerTeamId: string | null;
  /** Select it with the rest: an organisation's record read without it is nobody's to change. */
  ownerOrganizationId?: string | null;
}

type OwnedSong = OwnedRecord & { publicationState: string };

/** An organisation's songbook only some teams read (issue #665). */
const LIMITED_SONGBOOK = { ownerScope: "ORGANIZATION", readers: "TEAMS" } as const satisfies Prisma.SongbookWhereInput;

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
 * - An organisation's (issue #620): its members see its songbooks, the songs
 *   in them (its own, and others' listed there) and the songbooks shared with
 *   it, to view. Its admins change its songs and songbooks; the admins of a
 *   team it names to edit one of its songbooks change that songbook's entries
 *   and details, and the chart, details and credits of its songs in it.
 * - Tags: approved global tags, the user's own, and their teams'.
 * - Decks of slides (issue #646): their owner's, its team's members' or its
 *   organisation's members'; changed like a songbook (canEdit), never global.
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

  /**
   * An organisation's hidden teams (issue #664) that `viewer` doesn't see:
   * every one they're not in, unless they're an admin of the organisation or
   * of the server. Left out of everything listed to them - its groups, its
   * events' groups - as if they weren't there.
   */
  async hiddenTeamIds(viewer: Viewer, organizationId: string): Promise<Set<string>> {
    if (viewer.isGlobalAdmin) return new Set();
    return requestMemo(`hiddenTeamIds:${viewer.id}:${organizationId}`, async () => {
      const admin = await this.prisma.client.organizationMembership.count({ where: { organizationId, userId: viewer.id, role: "ADMIN" } });
      if (admin > 0) return new Set<string>();
      const teams = await this.prisma.client.team.findMany({ where: { organizationId, joining: "HIDDEN", memberships: { none: { userId: viewer.id } } }, select: { id: true } });
      return new Set(teams.map((team) => team.id));
    });
  }

  /** Of `teamIds`, the hidden ones (issue #664) `viewer` doesn't see, whatever their organisation. */
  async hiddenAmong(viewer: Viewer, teamIds: readonly string[]): Promise<Set<string>> {
    if (viewer.isGlobalAdmin || teamIds.length === 0) return new Set();
    const teams = await this.prisma.client.team.findMany({
      where: { id: { in: [...teamIds] }, joining: "HIDDEN", memberships: { none: { userId: viewer.id } }, NOT: { organization: { memberships: { some: { userId: viewer.id, role: "ADMIN" } } } } },
      select: { id: true },
    });
    return new Set(teams.map((team) => team.id));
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
        this.organizationSongReadable(viewer.id, teamIds),
        { ownerScope: { not: "GLOBAL" }, accessGrants: { some: this.grantTo(viewer.id, teamIds) } },
        // In a songbook shared with them, their teams or organisations (issue #211), or one of their organisations' (#620).
        { ownerScope: { not: "GLOBAL" }, songbookEntries: { some: { songbook: this.songbookOpenTo(viewer.id, teamIds) } } },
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
    // A share with an organisation is to view only (issue #350).
    return { canEdit: true, grantedToOrganizationId: null, ...this.grantTo(userId, await this.adminTeamIds(userId)) };
  }

  /** A SongbookShare or a DeckShare to the user, one of their teams, or one of their organisations (issue #620, to view). */
  private shareTo(userId: string, teamIds: string[]): Prisma.SongbookShareWhereInput & Prisma.DeckShareWhereInput {
    return { OR: [{ userId }, ...(teamIds.length > 0 ? [{ teamId: { in: teamIds } }] : []), { organization: this.memberOf(userId) }] };
  }

  /** An organisation the user is in. */
  private memberOf(userId: string): Prisma.OrganizationWhereInput {
    return { memberships: { some: { userId } } };
  }

  /** A songbook whose songs the user reads without owning them: shared with them (#211), or one of their organisations' they read (#620, #665). */
  private songbookOpenTo(userId: string, teamIds: string[]): Prisma.SongbookWhereInput {
    return { OR: [{ shares: { some: this.shareTo(userId, teamIds) } }, this.organizationSongbookReadable(userId, teamIds)] };
  }

  /** An organisation the user is an admin of. */
  private adminOf(userId: string): Prisma.OrganizationWhereInput {
    return { memberships: { some: { userId, role: "ADMIN" } } };
  }

  /**
   * One of the user's organisations' songbooks they read (issue #665): one
   * open to everyone in it, or, limited to some teams, one they're an admin
   * of the organisation for, or in a team that edits it or was given it.
   */
  organizationSongbookReadable(userId: string, teamIds: string[]): Prisma.SongbookWhereInput {
    return {
      ownerScope: "ORGANIZATION",
      ownerOrganization: this.memberOf(userId),
      OR: [
        { readers: "ORGANIZATION" },
        { ownerOrganization: this.adminOf(userId) },
        ...(teamIds.length > 0 ? [{ editorTeams: { some: { teamId: { in: teamIds } } } }, { shares: { some: { teamId: { in: teamIds } } } }] : []),
      ],
    };
  }

  /**
   * One of the user's organisations' own songs they read (issues #620, #665):
   * every one for its admins; for its other members, one that's in no
   * songbook limited to some teams, or in a songbook they read.
   */
  organizationSongReadable(userId: string, teamIds: string[]): Prisma.SongVersionWhereInput {
    return {
      ownerScope: "ORGANIZATION",
      ownerOrganization: this.memberOf(userId),
      OR: [
        { ownerOrganization: this.adminOf(userId) },
        { songbookEntries: { none: { songbook: LIMITED_SONGBOOK } } },
        { songbookEntries: { some: { songbook: this.organizationSongbookReadable(userId, teamIds) } } },
      ],
    };
  }

  /**
   * The same for a team (issue #665), for what its sets may hold: the
   * organisation's songs in no limited songbook, or in one open to everyone
   * or that the team edits or was given.
   */
  organizationSongReadableByTeam(teamId: string, organizationId: string): Prisma.SongVersionWhereInput {
    return {
      ownerScope: "ORGANIZATION",
      ownerOrganizationId: organizationId,
      OR: [{ songbookEntries: { none: { songbook: LIMITED_SONGBOOK } } }, { songbookEntries: { some: { songbook: this.organizationSongbookReadableByTeam(teamId, organizationId) } } }],
    };
  }

  /** An organisation's own song everyone in it reads (issues #665, #1037): in no songbook limited to some teams, or in one open to everyone. */
  organizationSongReadableByAll(organizationId: string): Prisma.SongVersionWhereInput {
    return {
      ownerScope: "ORGANIZATION",
      ownerOrganizationId: organizationId,
      OR: [{ songbookEntries: { none: { songbook: LIMITED_SONGBOOK } } }, { songbookEntries: { some: { songbook: { ownerScope: "ORGANIZATION", ownerOrganizationId: organizationId, readers: "ORGANIZATION" } } } }],
    };
  }

  /** An organisation's songbook a team of it reads (issue #665). */
  organizationSongbookReadableByTeam(teamId: string, organizationId: string): Prisma.SongbookWhereInput {
    return { ownerScope: "ORGANIZATION", ownerOrganizationId: organizationId, OR: [{ readers: "ORGANIZATION" }, { editorTeams: { some: { teamId } } }, { shares: { some: { teamId } } }] };
  }

  /** The organisations the user is in, with their role in each (issue #620). */
  async organizationRoles(userId: string): Promise<Map<string, "ADMIN" | "MEMBER">> {
    return requestMemo(`organizationRoles:${userId}`, async () => {
      const memberships = await this.prisma.client.organizationMembership.findMany({ where: { userId }, select: { organizationId: true, role: true } });
      return new Map(memberships.map((membership) => [membership.organizationId, membership.role]));
    });
  }

  /** Whether the user makes and gives songs to the organisation (issue #620): one of its admins, or an admin of a team that edits one of its songbooks. */
  async editsOrganizationSongs(viewer: Viewer, organizationId: string): Promise<boolean> {
    if ((await this.organizationRoles(viewer.id)).get(organizationId) === "ADMIN") return true;
    const edits = await this.editsAsTeam(viewer.id);
    return !!edits && (await this.prisma.client.songbook.count({ where: { ...edits, ownerOrganizationId: organizationId } })) > 0;
  }

  /** Of `ids`, the organisations' songs the user edits as the admin of a team that edits one of their songbooks they're in (issue #620). */
  async organizationSongsEditedAsTeam(userId: string, ids: string[]): Promise<Set<string>> {
    const edits = await this.editsAsTeam(userId);
    if (!edits || ids.length === 0) return new Set();
    const entries = await this.prisma.client.songbookEntry.findMany({
      where: { songVersionId: { in: ids }, songVersion: { ownerScope: "ORGANIZATION" }, songbook: edits },
      select: { songVersionId: true, songVersion: { select: { ownerOrganizationId: true } }, songbook: { select: { ownerOrganizationId: true } } },
    });
    return new Set(entries.filter((entry) => entry.songVersion.ownerOrganizationId === entry.songbook.ownerOrganizationId).map((entry) => entry.songVersionId));
  }

  /** The teams the user is an admin of. */
  private async adminTeamIds(userId: string): Promise<string[]> {
    return requestMemo(`adminTeamIds:${userId}`, async () => {
      const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId, role: "ADMIN" }, select: { teamId: true } });
      return memberships.map((membership) => membership.teamId);
    });
  }

  /**
   * An organisation's songbook the user edits without being its admin
   * (issue #620): one naming a team they're an admin of to edit it.
   */
  private async editsAsTeam(userId: string): Promise<Prisma.SongbookWhereInput | null> {
    const adminTeams = await this.adminTeamIds(userId);
    return adminTeams.length === 0 ? null : { ownerScope: "ORGANIZATION", editorTeams: { some: { teamId: { in: adminTeams } } } };
  }

  /**
   * The songs shared with the user (issue #77) or their teams (#331): which,
   * and whether to edit (a team's, its admins) - with those of the songbooks
   * shared with them or their teams (#211), to view - and their
   * organisations' songs and those listed in their songbooks (#620), to
   * edit for who edits them.
   */
  async sharedWith(userId: string): Promise<Map<string, { canEdit: boolean }>> {
    const memberships = await this.prisma.client.teamMembership.findMany({ where: { userId }, select: { teamId: true, role: true } });
    const teamIds = memberships.map((membership) => membership.teamId);
    const adminOf = new Set(memberships.filter((membership) => membership.role === "ADMIN").map((membership) => membership.teamId));
    const organizations = await this.organizationRoles(userId);
    const adminOrganizations = [...organizations].filter(([, role]) => role === "ADMIN").map(([id]) => id);
    const [grants, entries, owned] = await Promise.all([
      this.prisma.client.accessGrant.findMany({ where: this.grantTo(userId, teamIds), select: { songVersionId: true, canEdit: true, grantedToTeamId: true, grantedToOrganizationId: true } }),
      this.prisma.client.songbookEntry.findMany({
        where: { songbook: this.songbookOpenTo(userId, teamIds), songVersion: { ownerScope: { not: "GLOBAL" } } },
        select: { songVersionId: true, songVersion: { select: { ownerOrganizationId: true } }, songbook: { select: { ownerOrganizationId: true, editorTeams: { select: { teamId: true } } } } },
      }),
      organizations.size === 0
        ? Promise.resolve([])
        : this.prisma.client.songVersion.findMany({ where: { ...this.organizationSongReadable(userId, teamIds), deletedAt: null }, select: { id: true, ownerOrganizationId: true } }),
    ]);
    const shared = new Map<string, { canEdit: boolean }>(owned.map((song) => [song.id, { canEdit: adminOrganizations.includes(song.ownerOrganizationId!) }]));
    for (const entry of entries) {
      // An organisation's song in its songbook a team of theirs edits (#620).
      const edits = !!entry.songVersion.ownerOrganizationId && entry.songVersion.ownerOrganizationId === entry.songbook.ownerOrganizationId && entry.songbook.editorTeams.some((team) => adminOf.has(team.teamId));
      shared.set(entry.songVersionId, { canEdit: edits || (shared.get(entry.songVersionId)?.canEdit ?? false) });
    }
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
    // An organisation's song (issue #665): not to all its members when it's only in songbooks limited to some teams.
    if (song.ownerScope !== "ORGANIZATION" && (await this.ownsOrBelongsTo(viewer, song))) return true;
    if (!song.id) return false;
    const teamIds = await this.teamIds(viewer.id);
    if (song.ownerScope === "ORGANIZATION" && (await this.prisma.client.songVersion.count({ where: { id: song.id, ...this.organizationSongReadable(viewer.id, teamIds) } })) > 0) return true;
    if ((await this.prisma.client.accessGrant.count({ where: { songVersionId: song.id, ...this.grantTo(viewer.id, teamIds) } })) > 0) return true;
    if ((await this.prisma.client.songbookEntry.count({ where: { songVersionId: song.id, songbook: this.songbookOpenTo(viewer.id, teamIds) } })) > 0) return true;
    return (!!viewer.isReviewer || viewer.isGlobalAdmin) && (await this.isAwaitingReview(song.id));
  }

  /**
   * Whether `viewer` may change the song's chart, details and credits: who
   * can edit it (canEdit), or someone it's shared with to edit (#77), or
   * an admin of a team it's shared with to edit (#331), or, for an
   * organisation's song, an admin of a team that edits one of its songbooks
   * the song is in (#620).
   */
  async canEditContent(viewer: Viewer, song: OwnedRecord & { id: string }): Promise<boolean> {
    if (await this.canEdit(viewer, song)) return true;
    if (song.ownerScope === "GLOBAL") return false;
    if (song.ownerScope === "ORGANIZATION" && song.ownerOrganizationId) {
      const edits = await this.editsAsTeam(viewer.id);
      if (edits && (await this.prisma.client.songbookEntry.count({ where: { songVersionId: song.id, songbook: { ...edits, ownerOrganizationId: song.ownerOrganizationId } } })) > 0) return true;
    }
    return (await this.prisma.client.accessGrant.count({ where: { songVersionId: song.id, ...(await this.editGrantTo(viewer.id)) } })) > 0;
  }

  /** canEditContent as a database filter, for lists (issue #789): the songs of people, teams and organisations - never the catalogue's - the user can edit. */
  async contentEditableBy(userId: string): Promise<Prisma.SongVersionWhereInput> {
    const [adminTeams, organizations, edits, editGrant] = await Promise.all([this.adminTeamIds(userId), this.organizationRoles(userId), this.editsAsTeam(userId), this.editGrantTo(userId)]);
    const adminOf = [...organizations].filter(([, role]) => role === "ADMIN").map(([id]) => id);
    // A songbook their team edits counts for its own organisation's songs only.
    const editedAsTeam = edits ? await this.prisma.client.songbook.findMany({ where: edits, select: { id: true, ownerOrganizationId: true } }) : [];
    const editedIn = [...new Set(editedAsTeam.map((book) => book.ownerOrganizationId))];
    return {
      OR: [
        { ownerScope: "USER", ownerUserId: userId },
        { ownerScope: "TEAM", ownerTeamId: { in: adminTeams } },
        { ownerScope: "ORGANIZATION", ownerOrganizationId: { in: adminOf } },
        ...editedIn.map((ownerOrganizationId) => ({ ownerScope: "ORGANIZATION" as const, ownerOrganizationId, songbookEntries: { some: { songbookId: { in: editedAsTeam.filter((book) => book.ownerOrganizationId === ownerOrganizationId).map((book) => book.id) } } } })),
        { ownerScope: { not: "GLOBAL" }, accessGrants: { some: editGrant } },
      ],
    };
  }

  /**
   * Who may change a song's chart, details and credits (canEditContent),
   * as people to tell (issue #754): its owner, the owning team's or
   * organisation's admins, the admins of the teams that edit an organisation
   * songbook it's in, and those it's shared with to edit (a team's, its
   * admins). A catalogue song's are its reviewers, not listed here.
   */
  async contentEditorsOf(songVersionId: string): Promise<string[]> {
    const song = await this.prisma.client.songVersion.findUnique({
      where: { id: songVersionId },
      select: { ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
    });
    if (!song || song.ownerScope === "GLOBAL") return [];
    const grants = await this.prisma.client.accessGrant.findMany({
      where: { songVersionId, canEdit: true, grantedToOrganizationId: null },
      select: { grantedToUserId: true, grantedToTeamId: true },
    });
    const teamIds = grants.flatMap((grant) => (grant.grantedToTeamId ? [grant.grantedToTeamId] : []));
    if (song.ownerScope === "TEAM" && song.ownerTeamId) teamIds.push(song.ownerTeamId);
    if (song.ownerScope === "ORGANIZATION" && song.ownerOrganizationId) {
      const editing = await this.prisma.client.songbookEditorTeam.findMany({
        where: { songbook: { ownerScope: "ORGANIZATION", ownerOrganizationId: song.ownerOrganizationId, entries: { some: { songVersionId } } } },
        select: { teamId: true },
      });
      teamIds.push(...editing.map((team) => team.teamId));
    }
    const [teamAdmins, organizationAdmins] = await Promise.all([
      teamIds.length === 0 ? [] : this.prisma.client.teamMembership.findMany({ where: { teamId: { in: teamIds }, role: "ADMIN" }, select: { userId: true } }),
      song.ownerScope === "ORGANIZATION" && song.ownerOrganizationId
        ? this.prisma.client.organizationMembership.findMany({ where: { organizationId: song.ownerOrganizationId, role: "ADMIN" }, select: { userId: true } })
        : [],
    ]);
    return [
      ...new Set([
        ...(song.ownerScope === "USER" && song.ownerUserId ? [song.ownerUserId] : []),
        ...grants.flatMap((grant) => (grant.grantedToUserId ? [grant.grantedToUserId] : [])),
        ...teamAdmins.map((member) => member.userId),
        ...organizationAdmins.map((member) => member.userId),
      ]),
    ];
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
    // An organisation's song is among `shared` (#620).
    return song.ownerScope === "TEAM" && !!song.ownerTeamId && teamIds.has(song.ownerTeamId);
  }

  /** Throws unless the song exists and `viewer` can see it. */
  async assertCanSeeSong(viewer: Viewer, songVersionId: string): Promise<void> {
    const song = await this.prisma.client.songVersion.findUnique({
      where: { id: songVersionId },
      select: { id: true, ownerScope: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true, publicationState: true, deletedAt: true },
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
        // Shared with them, their teams (issue #211) or organisations, or one of their organisations' (#620).
        this.songbookOpenTo(viewer.id, teamIds),
      ],
    };
  }

  async canSeeSongbook(viewer: Viewer, songbook: OwnedRecord & { id?: string }): Promise<boolean> {
    if (songbook.ownerScope === "GLOBAL") return true;
    // An organisation's (issue #665): to everyone in it, or only the teams given it.
    if (songbook.ownerScope === "ORGANIZATION") {
      if (songbook.id && (await this.prisma.client.songbook.count({ where: { id: songbook.id, ...this.organizationSongbookReadable(viewer.id, await this.teamIds(viewer.id)) } })) > 0) return true;
    } else if (await this.ownsOrBelongsTo(viewer, songbook)) return true;
    return !!songbook.id && (await this.songbookShareOf(viewer, songbook.id)) !== null;
  }

  /**
   * How a songbook is shared with the user, one of their teams (to edit, when
   * either share says so) or organisations (to view), or edited by a team
   * they're an admin of (#620); null when it isn't.
   */
  async songbookShareOf(viewer: Viewer, songbookId: string): Promise<{ canEdit: boolean } | null> {
    const edits = await this.editsAsTeam(viewer.id);
    if (edits && (await this.prisma.client.songbook.count({ where: { id: songbookId, ...edits } })) > 0) return { canEdit: true };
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

  /**
   * Decks of slides (Oneverse Slides, issue #646) `viewer` sees: their own,
   * their teams' and their organisations'. Changed as songbooks are
   * (canEdit): its owner, its team's admins, its organisation's admins.
   */
  async decksVisibleTo(viewer: Viewer): Promise<Prisma.DeckWhereInput> {
    const [teamIds, organizations] = await Promise.all([this.teamIds(viewer.id), this.organizationRoles(viewer.id)]);
    return {
      OR: [
        { ownerScope: "USER", ownerUserId: viewer.id },
        { ownerScope: "TEAM", ownerTeamId: { in: teamIds } },
        { ownerScope: "ORGANIZATION", ownerOrganizationId: { in: [...organizations.keys()] } },
      ],
    };
  }

  async canSeeDeck(viewer: Viewer, deck: OwnedRecord): Promise<boolean> {
    return deck.ownerScope !== "GLOBAL" && (await this.ownsOrBelongsTo(viewer, deck));
  }

  /** The shares by name (issue #921) a deck reaches `viewer` by: with them, one of their teams or organisations. */
  async deckSharesTo(viewer: Viewer): Promise<Prisma.DeckShareWhereInput> {
    return this.shareTo(viewer.id, await this.teamIds(viewer.id));
  }

  /** Quizzes and polls (issue #649) `viewer` sees: as decks are, their own, their teams' and their organisations'. */
  async quizzesVisibleTo(viewer: Viewer): Promise<Prisma.QuizWhereInput> {
    return (await this.decksVisibleTo(viewer)) as Prisma.QuizWhereInput;
  }

  async canSeeQuiz(viewer: Viewer, quiz: OwnedRecord): Promise<boolean> {
    return this.canSeeDeck(viewer, quiz);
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
    if (record.ownerScope === "ORGANIZATION" && record.ownerOrganizationId) return (await this.organizationRoles(viewer.id)).get(record.ownerOrganizationId) === "ADMIN";
    return false;
  }

  /**
   * canEdit for many records at once (issue #122): the user's admin teams
   * are looked up once, then each record is decided without a query.
   */
  async editChecker(viewer: Viewer): Promise<(record: OwnedRecord) => boolean> {
    const [adminTeams, organizations] = await Promise.all([this.adminTeamIds(viewer.id).then((ids) => new Set(ids)), this.organizationRoles(viewer.id)]);
    return (record) => {
      if (record.ownerScope === "GLOBAL") return viewer.isGlobalAdmin;
      if (record.ownerScope === "USER") return record.ownerUserId === viewer.id;
      if (record.ownerScope === "ORGANIZATION") return !!record.ownerOrganizationId && organizations.get(record.ownerOrganizationId) === "ADMIN";
      return record.ownerScope === "TEAM" && !!record.ownerTeamId && adminTeams.has(record.ownerTeamId);
    };
  }

  /** Throws the reason `viewer` can't change `record` (a "song version", a "songbook"), if they can't. */
  async assertCanEdit(viewer: Viewer, record: OwnedRecord, noun: string): Promise<void> {
    if (await this.canEdit(viewer, record)) return;
    if (record.ownerScope === "GLOBAL") throw new ForbiddenException(`Only global admins can edit a global ${noun}`);
    if (record.ownerScope === "USER") throw new ForbiddenException(`Not the owner of this ${noun}`);
    if (record.ownerScope === "ORGANIZATION") throw new ForbiddenException(`Organisation admin role required to edit this ${noun}`);
    throw new ForbiddenException(`Team admin role required to edit this ${noun}`);
  }

  /** The owner, or anyone in the owning team; for a global record, a global admin. */
  private async ownsOrBelongsTo(viewer: Viewer, record: OwnedRecord): Promise<boolean> {
    if (record.ownerScope === "GLOBAL") return viewer.isGlobalAdmin;
    if (record.ownerScope === "USER") return record.ownerUserId === viewer.id;
    if (record.ownerScope === "TEAM" && record.ownerTeamId) return (await this.teamRole(viewer.id, record.ownerTeamId)) !== null;
    if (record.ownerScope === "ORGANIZATION" && record.ownerOrganizationId) return (await this.organizationRoles(viewer.id)).has(record.ownerOrganizationId);
    return false;
  }
}

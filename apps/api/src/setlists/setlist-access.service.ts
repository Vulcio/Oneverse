import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@oneverse/db";
import { SHOWN_CREDIT_ROLES, reordersOnly, setEditors, setRight, type SetDateTeam } from "@oneverse/core";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { AccessPolicyService, type Viewer } from "../access/access-policy.service.js";
import { offerWaits } from "../team-events/signups.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { requestMemo } from "../common/request-memo.js";
import { organizationSetManagerOf } from "../roles/capabilities.js";

export const SONG_SELECT = {
  id: true,
  title: true,
  versionName: true,
  workId: true,
  ownerScope: true,
  ownerUserId: true,
  ownerTeamId: true,
  ownerOrganizationId: true,
  publicationState: true,
  // In the bin (issue #340): its set items show as placeholders until it's put back.
  deletedAt: true,
  documentJson: true,
  capo: true,
  // Its image, for the lock screen while it plays (issue #173).
  imageStorageKey: true,
  ownerTeam: { select: { name: true } },
  // Its artists (who wrote it, with none), for the Live view's title (issue #68).
  contributors: { where: { roles: { hasSome: [...SHOWN_CREDIT_ROLES] } }, select: { source: true, roles: true }, orderBy: { displayOrder: "asc" } },
} satisfies Prisma.SongVersionSelect;

export type SongRow = Prisma.SongVersionGetPayload<{ select: typeof SONG_SELECT }>;
export type SetRow = { id: string; ownerUserId: string | null; ownerTeamId: string | null; ownerOrganizationId: string | null };

export interface SetAccess {
  canView: boolean;
  canEdit: boolean;
  /** Deletes it or hands it to another owner: its owner, the team's admins - not those who edit it through a date (issues #520, #578). */
  canManage: boolean;
  /** Joined through the set's share link, or it was shared with them by name (issue #921), rather than owning it or being on its team. */
  isGuest: boolean;
  /** They edit it only because it was shared with them to edit (issue #921): not theirs to share on, and they add songs they see themselves. */
  byShare?: boolean;
  /** Without editing the set, the segments whose items they change: their teams' (issue #887). */
  segments?: readonly string[];
}

/** What someone changes in a set: all of it, or only what's in their teams' segments (issue #887). */
export interface EditablePart {
  set: SetRow;
  /** Null: the whole set. */
  segments: ReadonlySet<string> | null;
  /** Edited through a share (issue #921): the songs to add are those they see, not its owner's. */
  byShare?: boolean;
}

const NOT_THEIRS = "You change only what's in your team's segments of this set";

/** The shares by name (issue #921) that reach someone: to them, a team or an organisation of theirs. */
export function sharedWithUser(userId: string): Prisma.SetlistShareWhereInput {
  return { OR: [{ userId }, { team: { memberships: { some: { userId } } } }, { organization: { memberships: { some: { userId } } } }] };
}

const NO_ACCESS: SetAccess = { canView: false, canEdit: false, canManage: false, isGuest: false };

/** A date a set was made for, with its team's choices and line-up (issue #578). */
export type SetDate = SetDateTeam & { eventId: string; date: Date };


/**
 * Who can open or change a set, and which of its songs they can read.
 *
 * - The owner of a personal set, and admins of a team set's team, edit it;
 *   other team members view it. Global admins can do anything.
 * - A date's set (issue #578): every team whose date it is views it, and in
 *   the teams that edit it (setRight() in core) their admins and their
 *   people on the date's line-up edit it - without deleting it or giving it
 *   away - as does a viewer whose ask to edit was granted.
 * - A segment given to a team (issue #887): the team's members view the set,
 *   and its admins and its leaders that date change what's in the segment.
 * - Guests (joined through the share link) view it.
 * - Those it's shared with by name (issue #921) - a person, a team's members,
 *   an organisation's - view it, or edit it when it's shared to edit, without
 *   managing it or sharing it on.
 * - Everyone who can open a set can read every song in it that its owner
 *   could put there today (see addableWhere) - so a guest sees songs that
 *   aren't in their own library - plus songs shared into it by their owner
 *   (SetlistItem.sharedByUserId) for as long as that person can still see
 *   them. Anything else shows as a placeholder.
 */
@Injectable()
export class SetlistAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: AccessPolicyService,
  ) {}

  async access(user: Viewer, set: SetRow): Promise<SetAccess> {
    return (await this.accessAll(user, [set])).get(set.id) ?? NO_ACCESS;
  }

  /** access() for several sets at once (the list of sets). */
  async accessAll(user: Viewer, sets: readonly SetRow[]): Promise<Map<string, SetAccess>> {
    const out = new Map<string, SetAccess>();
    const left = sets.filter((set) => {
      if (user.isGlobalAdmin || set.ownerUserId === user.id) out.set(set.id, { canView: true, canEdit: true, canManage: true, isGuest: false });
      return !out.has(set.id);
    });
    if (left.length === 0) return out;
    const dates = await this.datesOfAll(left.map((set) => set.id));
    const segments = await this.prisma.client.setSegment.findMany({ where: { setlistId: { in: left.map((set) => set.id) }, teamId: { not: null } }, select: { id: true, setlistId: true, teamId: true } });
    // An organisation's sets (issue #1037): the teams that change them, the organisations' members, and who manages them.
    const ofOrganizations = left.filter((set) => set.ownerOrganizationId);
    const organizationIds = [...new Set(ofOrganizations.map((set) => set.ownerOrganizationId!))];
    const editors = await this.editorTeamsOfAll(ofOrganizations.map((set) => set.id));
    const [organizationRoles, managed] = organizationIds.length ? await Promise.all([this.policy.organizationRoles(user.id), organizationSetManagerOf(this.prisma.client, user.id, organizationIds)]) : [new Map<string, string>(), new Set<string>()];
    const teamIds = [
      ...new Set([...left.flatMap((set) => (set.ownerTeamId ? [set.ownerTeamId] : [])), ...segments.map((segment) => segment.teamId!), ...[...dates.values()].flat().map((date) => date.teamId), ...[...editors.values()].flat()]),
    ];
    const [memberships, granted, guestOf, sharedTo] = await Promise.all([
      this.prisma.client.teamMembership.findMany({ where: { userId: user.id, teamId: { in: teamIds } }, select: { teamId: true, role: true } }),
      this.prisma.client.setEditRequest.findMany({ where: { userId: user.id, status: "GRANTED", setlistId: { in: left.map((set) => set.id) } }, select: { setlistId: true } }),
      this.prisma.client.setlistGuest.findMany({ where: { userId: user.id, setlistId: { in: left.map((set) => set.id) } }, select: { setlistId: true } }),
      this.prisma.client.setlistShare.findMany({ where: { setlistId: { in: left.map((set) => set.id) }, ...sharedWithUser(user.id) }, select: { setlistId: true, canEdit: true } }),
    ]);
    // An organisation's admins plan its groups' sets as their admins (issue #619), without being in them.
    const runs = await this.policy.organizationAdminTeams(user.id, teamIds);
    const teamRoles: Record<string, "ADMIN" | "MEMBER"> = Object.fromEntries([...runs].map((teamId) => [teamId, "ADMIN" as const]));
    for (const m of memberships) if (!runs.has(m.teamId) || m.role === "ADMIN") teamRoles[m.teamId] = m.role as "ADMIN" | "MEMBER";
    const grants = new Set(granted.map((row) => row.setlistId));
    const guests = new Set([...guestOf, ...sharedTo].map((row) => row.setlistId));
    const editShares = new Set(sharedTo.filter((share) => share.canEdit).map((share) => share.setlistId));
    for (const set of left) {
      const organizationId = set.ownerOrganizationId;
      if ((set.ownerTeamId && teamRoles[set.ownerTeamId] === "ADMIN") || (organizationId && (organizationRoles.get(organizationId) === "ADMIN" || managed.has(organizationId)))) {
        out.set(set.id, { canView: true, canEdit: true, canManage: true, isGuest: false });
        continue;
      }
      const ofSet = dates.get(set.id) ?? [];
      // A set made by hand for a team: its members view it.
      const given = segments.filter((segment) => segment.setlistId === set.id);
      // An organisation's set: everyone in it reads it, and the admins of the teams that change it edit it.
      const editing = editors.get(set.id) ?? [];
      const ofOrganization = !!organizationId && (organizationRoles.has(organizationId) || editing.some((teamId) => teamRoles[teamId]));
      const ofDate = ofSet.length > 0 ? setRight({ userId: user.id, teamRoles, granted: grants.has(set.id) }, ofSet) : null;
      const right = editing.some((teamId) => teamRoles[teamId] === "ADMIN")
        ? "edit"
        : (ofDate ?? ((ofSet.length === 0 && set.ownerTeamId && teamRoles[set.ownerTeamId]) || ofOrganization || given.some((segment) => teamRoles[segment.teamId!]) ? "view" : null));
      // A segment's team edits it whether or not it edits the date's set.
      const editsFor = (teamId: string) => teamRoles[teamId] === "ADMIN" || setRight({ userId: user.id, teamRoles }, ofSet.filter((date) => date.teamId === teamId).map((date) => ({ ...date, dateEditsSet: true }))) === "edit";
      if (right !== "edit" && editShares.has(set.id)) out.set(set.id, { canView: true, canEdit: true, canManage: false, isGuest: !right, byShare: true });
      else if (right) out.set(set.id, { canView: true, canEdit: right === "edit", canManage: false, isGuest: false, ...(right === "view" && { segments: given.filter((segment) => editsFor(segment.teamId!)).map((segment) => segment.id) }) });
      else if (guests.has(set.id)) out.set(set.id, { canView: true, canEdit: false, canManage: false, isGuest: true });
      else out.set(set.id, NO_ACCESS);
    }
    return out;
  }

  /** The teams that change an organisation's set (issue #1037). */
  async editorTeamsOf(setlistId: string): Promise<string[]> {
    return (await this.editorTeamsOfAll([setlistId])).get(setlistId) ?? [];
  }

  private async editorTeamsOfAll(setlistIds: readonly string[]): Promise<Map<string, string[]>> {
    if (setlistIds.length === 0) return new Map();
    return requestMemo(`setEditorTeams:${[...setlistIds].sort().join(",")}`, async () => {
      const out = new Map<string, string[]>();
      for (const row of await this.prisma.client.setEditorTeam.findMany({ where: { setlistId: { in: [...setlistIds] } }, select: { setlistId: true, teamId: true }, orderBy: { createdAt: "asc" } })) {
        out.set(row.setlistId, [...(out.get(row.setlistId) ?? []), row.teamId]);
      }
      return out;
    });
  }

  /** The dates a set was made for (issue #578): each team's, with its choice to edit and its line-up. */
  async datesOf(setlistId: string): Promise<SetDate[]> {
    return (await this.datesOfAll([setlistId])).get(setlistId) ?? [];
  }

  private async datesOfAll(setlistIds: readonly string[]): Promise<Map<string, SetDate[]>> {
    const key = `setDates:${[...setlistIds].sort().join(",")}`;
    return requestMemo(key, async () => {
      const rows = await this.prisma.client.teamEventDate.findMany({
        where: { setlistId: { in: [...setlistIds] } },
        select: { setlistId: true, eventId: true, date: true, editsSet: true, event: { select: { teamId: true, editsSet: true } } },
      });
      const lineup = rows.length
        ? await this.prisma.client.teamEventAssignment.findMany({ where: { OR: rows.map((row) => ({ eventId: row.eventId, date: row.date })) }, select: { eventId: true, date: true, userId: true, status: true, partKey: true, assignedByUserId: true } })
        : [];
      const out = new Map<string, SetDate[]>();
      for (const row of rows) {
        const dates = out.get(row.setlistId!) ?? [];
        dates.push({
          eventId: row.eventId,
          date: row.date,
          teamId: row.event.teamId,
          editsSet: row.event.editsSet,
          dateEditsSet: row.editsSet,
          lineup: lineup.filter((place) => place.eventId === row.eventId && place.date.getTime() === row.date.getTime()).map((place) => ({ ...place, waiting: offerWaits(place) })),
        });
        out.set(row.setlistId!, dates);
      }
      return out;
    });
  }

  /** Who edits a date's set through its teams (issue #578): told when someone asks to edit it. */
  async editorsOf(setlistId: string): Promise<string[]> {
    const dates = await this.datesOf(setlistId);
    const admins = await this.prisma.client.teamMembership.findMany({ where: { teamId: { in: dates.map((date) => date.teamId) }, role: "ADMIN" }, select: { teamId: true, userId: true } });
    const byTeam: Record<string, string[]> = {};
    for (const admin of admins) (byTeam[admin.teamId] ??= []).push(admin.userId);
    return setEditors(dates, byTeam);
  }

  /** 404 unless the user can open the set (not telling apart "doesn't exist" and "not yours"). */
  async findViewable(user: AuthenticatedUser, setlistId: string): Promise<{ set: SetRow; access: SetAccess }> {
    // Once per reading request (issue #341): a set kept offline asks for each of its songs.
    const set = await requestMemo(`set:${setlistId}`, () =>
      this.prisma.client.setlist.findUnique({
        where: { id: setlistId },
        select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true },
      }),
    );
    if (!set) throw new NotFoundException("Set not found");
    const access = await this.access(user, set);
    if (!access.canView) throw new NotFoundException("Set not found");
    return { set, access };
  }

  async findEditable(user: AuthenticatedUser, setlistId: string): Promise<SetRow> {
    const { set, access } = await this.findViewable(user, setlistId);
    if (!access.canEdit) throw new ForbiddenException("Only the set's owner, a team admin, or the people of the date's teams that edit it can change it");
    return set;
  }

  /** Whether they may leave it: they joined by its link, or it's shared with them, not only with a team or an organisation of theirs. */
  async ownInvitations(userId: string, setlistId: string): Promise<boolean> {
    const [guest, share] = await Promise.all([
      this.prisma.client.setlistGuest.count({ where: { setlistId, userId } }),
      this.prisma.client.setlistShare.count({ where: { setlistId, userId } }),
    ]);
    return guest + share > 0;
  }

  /** 403 for who edits it only because it was shared with them (issue #921): who else opens it isn't theirs to say. */
  async findShareable(user: AuthenticatedUser, setlistId: string): Promise<SetRow> {
    const set = await this.findEditable(user, setlistId);
    if ((await this.access(user, set)).byShare) throw new ForbiddenException("This set was shared with you: only those it belongs to share it");
    return set;
  }

  /** 403 unless they edit the set, or a segment of it (issue #887): what they change is then checked with `assertIn()`. */
  async findEditablePart(user: AuthenticatedUser, setlistId: string): Promise<EditablePart> {
    const { set, access } = await this.findViewable(user, setlistId);
    if (!access.canEdit && access.segments?.length) return { set, segments: new Set(access.segments) };
    return { set: await this.findEditable(user, setlistId), segments: null, byShare: access.byShare };
  }

  /** 403 unless what's in this segment (null: in none) is in the part they change. */
  assertIn(part: EditablePart, segmentId: string | null): void {
    if (part.segments && !(segmentId && part.segments.has(segmentId))) throw new ForbiddenException(NOT_THEIRS);
  }

  /** 403 when an order moves more than what's in the part they change, within it. */
  assertReorders(part: EditablePart, ...[before, after]: [Parameters<typeof reordersOnly>[0], Parameters<typeof reordersOnly>[1]]): void {
    if (part.segments && !reordersOnly(before, after, part.segments)) throw new ForbiddenException(NOT_THEIRS);
  }

  /**
   * Whether `user` changes a presentation because its owner shared it in a set
   * (issue #898): they change that set, or the segment it's in. Its owner's
   * word only: a set item somebody else marked, or from before it changed
   * hands, shares nothing.
   */
  async editsSharedDeck(user: Viewer, deck: { id: string; ownerScope: string; ownerUserId: string | null }): Promise<boolean> {
    if (deck.ownerScope !== "USER" || !deck.ownerUserId) return false;
    const items = await this.prisma.client.setlistItem.findMany({
      where: { deckId: deck.id, sharedByUserId: deck.ownerUserId },
      select: { segmentId: true, setlist: { select: { id: true, ownerUserId: true, ownerTeamId: true, ownerOrganizationId: true } } },
    });
    if (items.length === 0) return false;
    const access = await this.accessAll(user, items.map((item) => item.setlist));
    return items.some(({ segmentId, setlist }) => {
      const { canEdit, segments } = access.get(setlist.id) ?? NO_ACCESS;
      return canEdit || (!!segmentId && !!segments?.includes(segmentId));
    });
  }

  /** Deleting a set or handing it to another owner (issue #520): not for the date's host or music leader. */
  async findManageable(user: AuthenticatedUser, setlistId: string): Promise<SetRow> {
    const { set, access } = await this.findViewable(user, setlistId);
    if (!access.canManage) throw new ForbiddenException("Only the set's owner or a team admin can delete it or give it to someone else");
    return set;
  }

  async assertTeamAdmin(user: AuthenticatedUser, teamId: string): Promise<void> {
    if (user.isGlobalAdmin) {
      const team = await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { id: true } });
      if (!team) throw new NotFoundException("Team not found");
      return;
    }
    if (!(await this.policy.runsTeam(user, teamId))) throw new ForbiddenException("Team admin role required");
  }

  /** The organisations whose sets they make, give away and delete (issue #1037): those they're an admin of, or manage the sets of by a role. */
  async organizationsWhoseSetsTheyManage(user: Viewer): Promise<string[]> {
    const roles = await this.policy.organizationRoles(user.id);
    const managed = await organizationSetManagerOf(this.prisma.client, user.id, [...roles.keys()]);
    return [...roles].flatMap(([organizationId, role]) => (role === "ADMIN" || managed.has(organizationId) ? [organizationId] : []));
  }

  /** 403 unless they make, give away and delete the organisation's sets (issue #1037); 404 when there's no such organisation. */
  async assertManagesOrganizationSets(user: AuthenticatedUser, organizationId: string): Promise<void> {
    if (!(await this.prisma.client.organization.count({ where: { id: organizationId } }))) throw new NotFoundException("Organisation not found");
    if (user.isGlobalAdmin || (await this.organizationsWhoseSetsTheyManage(user)).includes(organizationId)) return;
    throw new ForbiddenException("Only the organisation's admins, or a role that manages its sets, make its sets or give sets to it");
  }

  /** The teams that may change an organisation's set (issue #1037): its own, refused by name otherwise. */
  async organizationTeams(organizationId: string, teamIds: readonly string[]): Promise<string[]> {
    const ids = [...new Set(teamIds)];
    const found = new Set((await this.prisma.client.team.findMany({ where: { id: { in: ids }, organizationId }, select: { id: true } })).map((team) => team.id));
    const outside = ids.filter((id) => !found.has(id));
    if (outside.length) throw new BadRequestException([`editorTeamIds must be teams of the set's organisation: ${outside.join(", ")} isn't`]);
    return ids;
  }

  /** The organisation a team is part of, if any (issue #241). */
  private async organizationOf(teamId: string): Promise<string | null> {
    return requestMemo(`teamOrganization:${teamId}`, async () => (await this.prisma.client.team.findUnique({ where: { id: teamId }, select: { organizationId: true } }))?.organizationId ?? null);
  }

  async teamIdsOf(userId: string): Promise<Set<string>> {
    return new Set(await this.policy.teamIds(userId));
  }

  /**
   * Songs everyone who can open this set can also open: approved global
   * songs, plus the owning team's songs and those shared with it (issue
   * #331) for a team set, or for a personal set anything its owner can see.
   * Mirrored in memory by `addableIn()`.
   */
  async addableWhere(set: SetRow): Promise<Prisma.SongVersionWhereInput> {
    const approvedGlobal: Prisma.SongVersionWhereInput = { ownerScope: "GLOBAL", publicationState: "APPROVED" };
    if (set.ownerOrganizationId) return { deletedAt: null, OR: [approvedGlobal, ...this.organizationSongsWhere(set.ownerOrganizationId)] };
    if (set.ownerTeamId) {
      const organizationId = await this.organizationOf(set.ownerTeamId);
      return {
        deletedAt: null,
        OR: [
          approvedGlobal,
          { ownerScope: "TEAM", ownerTeamId: set.ownerTeamId },
          { ownerScope: { not: "GLOBAL" }, accessGrants: { some: { grantedToTeamId: set.ownerTeamId } } },
          // Shared with the team's organisation (issue #350): its members are all in it.
          ...(organizationId
            ? [
                { ownerScope: { not: "GLOBAL" as const }, accessGrants: { some: { grantedToOrganizationId: organizationId } } },
                // The organisation's songs, and those in its songbooks or the songbooks shared with it (issue #620) - of those
                // only some teams read, the ones the team was given (issue #665).
                this.policy.organizationSongReadableByTeam(set.ownerTeamId, organizationId),
                { ownerScope: { not: "GLOBAL" as const }, songbookEntries: { some: { songbook: { OR: [this.policy.organizationSongbookReadableByTeam(set.ownerTeamId, organizationId), { shares: { some: { organizationId } } }] } } } },
              ]
            : []),
          // In a songbook shared with the team (issue #211).
          { ownerScope: { not: "GLOBAL" }, songbookEntries: { some: { songbook: { shares: { some: { teamId: set.ownerTeamId } } } } } },
        ],
      };
    }
    // What the owner sees in their own library (as a regular user, even if they're a global admin).
    return this.policy.songsVisibleWhere({ id: set.ownerUserId!, isGlobalAdmin: false }, await this.policy.teamIds(set.ownerUserId!));
  }

  /**
   * What everyone in an organisation reads, for its sets (issue #1037): its
   * songs and songbooks open to all of it, and the songs and songbooks shared
   * with it.
   */
  private organizationSongsWhere(organizationId: string): Prisma.SongVersionWhereInput[] {
    return [
      this.policy.organizationSongReadableByAll(organizationId),
      { ownerScope: { not: "GLOBAL" }, accessGrants: { some: { grantedToOrganizationId: organizationId } } },
      { ownerScope: { not: "GLOBAL" }, songbookEntries: { some: { songbook: { OR: [{ ownerScope: "ORGANIZATION", ownerOrganizationId: organizationId, readers: "ORGANIZATION" }, { shares: { some: { organizationId } } }] } } } },
    ];
  }

  /**
   * Whether what's added to the set is read in it as shared by who adds it,
   * when its owner couldn't put it there: a set shared with them to edit
   * (issue #921), or an organisation's (issue #1037), whose teams add what
   * they see.
   */
  sharesInto(part: EditablePart): boolean {
    return !!part.byShare || !!part.set.ownerOrganizationId;
  }

  /**
   * Songs `user` may pick for the set: what's addable, and in a team's set
   * their own personal songs too, shared with the team or moved to it as
   * they're added (issue #331, AddSetlistItem's teamAccess) - not in the set
   * of a group that only plans (issue #531), which has no songs to share with.
   */
  async pickableWhere(user: AuthenticatedUser, part: EditablePart): Promise<Prisma.SongVersionWhereInput> {
    const { set } = part;
    // Shared with them to edit (issue #921): what they see themselves, never its owner's library.
    if (part.byShare) return this.policy.songsVisibleWhere(user, await this.policy.teamIds(user.id));
    const addable = await this.addableWhere(set);
    // An organisation's (issue #1037): what it reads, and what they see themselves, shared into it by them.
    if (set.ownerOrganizationId) return { OR: [addable, this.policy.songsVisibleWhere(user, await this.policy.teamIds(user.id))] };
    if (part.segments) return { OR: [addable, await this.segmentSongsWhere(user, part)] };
    return set.ownerTeamId && (await this.policy.usesSongverse(set.ownerTeamId)) ? { OR: [addable, { ownerScope: "USER", ownerUserId: user.id }] } : addable;
  }

  /** What a segment's team may put in its own sets, of what `user` sees (issue #887): shared into this one by who adds it. */
  async segmentSongsWhere(user: AuthenticatedUser, part: EditablePart): Promise<Prisma.SongVersionWhereInput> {
    const rows = await this.prisma.client.setSegment.findMany({ where: { id: { in: [...(part.segments ?? [])] } }, select: { teamId: true } });
    const teamIds = [...new Set(rows.flatMap((row) => row.teamId ?? []))];
    const ofTeams = await Promise.all(teamIds.map((ownerTeamId) => this.addableWhere({ id: part.set.id, ownerUserId: null, ownerTeamId, ownerOrganizationId: null })));
    return { AND: [{ OR: ofTeams }, await this.policy.songsVisibleWhere(user, await this.policy.teamIds(user.id))] };
  }

  /** In-memory twin of `addableWhere()`, for songs already loaded. */
  async addableIn(set: SetRow): Promise<(song: SongRow) => boolean> {
    if (set.ownerOrganizationId) {
      const organizationId = set.ownerOrganizationId;
      const reads = await requestMemo(`organizationSetSongs:${organizationId}`, async () => new Set((await this.prisma.client.songVersion.findMany({ where: { deletedAt: null, OR: this.organizationSongsWhere(organizationId) }, select: { id: true } })).map((song) => song.id)));
      return (song) => !song.deletedAt && (song.ownerScope === "GLOBAL" ? song.publicationState === "APPROVED" : reads.has(song.id));
    }
    const ownerTeams = set.ownerTeamId ? new Set([set.ownerTeamId]) : await this.teamIdsOf(set.ownerUserId!);
    // Songs shared with a personal set's owner (issue #77) are theirs to put in it.
    const shared = set.ownerTeamId ? new Map() : await this.policy.sharedWith(set.ownerUserId!);
    // A team set: the songs shared with the team (issue #331), and those of the songbooks shared with it (#211).
    const teamId = set.ownerTeamId;
    const teamOrganization = teamId ? await this.organizationOf(teamId) : null;
    const teamShared = teamId
      ? await requestMemo(
          `teamShared:${teamId}`,
          async () =>
            new Set([
              ...(
                await this.prisma.client.accessGrant.findMany({
                  where: { OR: [{ grantedToTeamId: teamId }, { grantedToOrganization: { teams: { some: { id: teamId } } } }] },
                  select: { songVersionId: true },
                })
              ).map((grant) => grant.songVersionId),
              ...(
                await this.prisma.client.songbookEntry.findMany({
                  // Its organisation's songbooks, and those shared with it (issue #620).
                  where: { songbook: { OR: [{ shares: { some: { teamId } } }, ...(teamOrganization ? [this.policy.organizationSongbookReadableByTeam(teamId, teamOrganization)] : []), { shares: { some: { organization: { teams: { some: { id: teamId } } } } } }] } },
                  select: { songVersionId: true },
                })
              ).map((entry) => entry.songVersionId),
              ...(teamOrganization ? await this.prisma.client.songVersion.findMany({ where: this.policy.organizationSongReadableByTeam(teamId, teamOrganization), select: { id: true } }) : []).map((song) => song.id),
            ]),
        )
      : new Set<string>();
    return (song) => {
      if (song.deletedAt) return false;
      if (song.ownerScope === "GLOBAL") return song.publicationState === "APPROVED";
      if (!set.ownerTeamId && shared.has(song.id)) return true;
      if (set.ownerTeamId && teamShared.has(song.id)) return true;
      if (song.ownerScope === "TEAM") return !!song.ownerTeamId && ownerTeams.has(song.ownerTeamId);
      return !set.ownerTeamId && song.ownerUserId === set.ownerUserId;
    };
  }

  /** Ids of the items whose song anyone who can open the set may read (see the class comment). */
  async readableItems(set: SetRow, items: { id: string; sharedByUserId: string | null; songVersion: SongRow }[]): Promise<Set<string>> {
    const addable = await this.addableIn(set);
    const sharerIds = [...new Set(items.map((item) => item.sharedByUserId).filter((id): id is string => !!id))];
    const sharers = new Map<string, (song: SongRow) => boolean>();
    if (sharerIds.length > 0) {
      const users = await this.prisma.client.user.findMany({ where: { id: { in: sharerIds } }, select: { id: true, isGlobalAdmin: true } });
      for (const sharer of users) sharers.set(sharer.id, await this.visibilityFor(sharer));
    }
    return new Set(
      items
        .filter((item) => addable(item.songVersion) || (!!item.sharedByUserId && !!sharers.get(item.sharedByUserId)?.(item.songVersion)))
        .map((item) => item.id),
    );
  }

  /** Whether a user can see a song in their own library. */
  async visibilityFor(user: Viewer): Promise<(song: SongRow) => boolean> {
    const [teams, shared] = await Promise.all([this.teamIdsOf(user.id), this.policy.sharedWith(user.id)]);
    return (song) => this.policy.songVisibleGivenTeams(user, teams, song, shared);
  }
}

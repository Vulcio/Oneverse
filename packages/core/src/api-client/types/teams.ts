import type { TechRoleValue } from "../../constants/index.js";
import type { CreateInviteLinkSchema } from "../../requests/index.js";
import type { z } from "zod";

/**
 * The roles a team's or an organisation's admins give their members, there
 * only (issue #270): those Admin made team-assignable, and who has which.
 */
export interface ScopedRolesView {
  /** The server's roles teams may give. */
  roles: { id: string; name: string; description: string; canOperateScreens: boolean; canCue: boolean; canRoute: boolean; canManageScreens: boolean; canManageRegistrations: boolean; canManageOrganizationSets: boolean }[];
  /** The team's or organisation's own (issue #206). */
  own: OwnRole[];
  members: { userId: string; roleIds: string[] }[];
  /** An organisation's teams, and which of its own roles each has (a team's: none). */
  teams: { teamId: string; name: string; roleIds: string[] }[];
}

/** A team's or an organisation's own role (issue #206): what it allows, there only. */
export interface OwnRole {
  id: string;
  name: string;
  description: string;
  canSeparateStems: boolean;
  /** Makes sheet music from the PDFs of the songs they can edit (issue #1091). */
  canConvertSheets: boolean;
  canKeepLosslessAudio: boolean;
  canUploadAudio: boolean;
  canOperateScreens: boolean;
  canCue: boolean;
  canRoute: boolean;
  canManageScreens: boolean;
  /** Manages the registrations of its events (issue #593). */
  canManageRegistrations: boolean;
  /** Makes, gives away and deletes their organisations' sets, and names the teams that change them (issue #1037). */
  canManageOrganizationSets: boolean;
  /** An organisation's: keeps files in its own bucket. */
  canStoreFiles: boolean;
  stemSeparationMonthlyLimit: number | null;
  storageLimitMb: number | null;
}

export type TeamRole = "MEMBER" | "ADMIN";

export interface TeamSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  currentUserRole: TeamRole;
  /** Its colour (issue #161); null: one derived from its name (entityColor). */
  color: string | null;
  /** Its picture, if it has one. */
  avatarUrl: string | null;
  /** The organisation it's part of (issue #241), if any; `bible`: it turned the Bible on for its teams (issue #310). */
  organization?: { id: string; name: string; color: string | null; bible?: boolean } | null;
  /** A Bible in its members' sidebar (issue #310), turned on by its admins. */
  bible?: boolean;
  /** Songs played often (issue #335): the weeks a song's plays are counted over, and from how many it's flagged (null: never). */
  repeatWeeks?: number;
  repeatLimit?: number | null;
  /** How long recordings for its sets are kept (issue #728), in days after the set's last date. */
  setRecordingDays?: number;
  /** A Songverse team (songs, songbooks, sets), or a group that only plans (issue #241). */
  usesSongverse?: boolean;
  /** Shown in Plan (issue #622): its calendar, dates and page; left out by an older API, it is. */
  usesPlan?: boolean;
  /** The group it's under, in its organisation. */
  parentId?: string | null;
  /** How many people are in it: in the list of one's teams (`listTeams`) only. */
  memberCount?: number;
  /** How many songs it owns, not those in the bin: in the list of one's teams (`listTeams`) only. */
  songCount?: number;
}

/**
 * One team (`getTeam`), seen by a member or by an admin of its organisation
 * who runs it without being in it (issue #619): then `currentUserRole` is null.
 */
export interface TeamDetail extends Omit<TeamSummary, "currentUserRole"> {
  currentUserRole: TeamRole | null;
  /** They run it: one of its admins, or of its organisation's. */
  canManage: boolean;
  /** Its own admins; none: its organisation's admins run it. */
  adminCount: number;
}

/** A group's own position (issue #241): "Greeter", "Coffee". */
export interface TeamPosition {
  id: string;
  name: string;
}

/** Someone added to a team, waiting to accept (issue #766): for whoever runs the team. */
export interface TeamMemberInvitationView {
  id: string;
  user: { id: string; displayName: string; avatarUrl: string | null };
  role: TeamRole;
  createdAt: string;
}

/** A team one was added to, waiting for one's answer (issue #766). */
export interface MyTeamInvitation {
  id: string;
  team: { id: string; name: string; color: string | null; avatarUrl: string | null; organization: { id: string; name: string } | null };
  role: TeamRole;
  invitedBy: { id: string; displayName: string } | null;
  createdAt: string;
}

/** Someone a team's admins may add (issue #766): name and picture only. */
export interface PersonToAdd {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface TeamJoinRequestView {
  id: string;
  user: { id: string; displayName: string; avatarUrl: string | null };
  message: string | null;
  createdAt: string;
}

/** Other people are shown by name and picture, never their address (issue #661). */
export interface TeamMember {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: TeamRole;
  joinedAt: string;
  instruments: string[];
  techRoles: TechRoleValue[];
  /** The group's own positions they cover (TeamPosition ids, issue #241). */
  positionIds?: string[];
}

export interface TeamInviteLink {
  id: string;
  token: string;
  role: TeamRole;
  createdAt: string;
  expiresAt: string | null;
  usedCount: number;
  maxUses: number | null;
  /** Sent to this address (issue #550): an invitation by email, waiting until used. */
  email?: string | null;
}

export type CreateInviteLinkInput = z.input<typeof CreateInviteLinkSchema>;

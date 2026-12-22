import type { SaveOrganizationAnnouncementRequest, SaveTeamAnnouncementRequest } from "../../requests/announcements.js";
import type { z } from "zod";
import type { UpdateTeamRequest } from "../../requests/accounts.js";
import type { AskToJoinTeamRequest, CreateGroupRequest, DeclineTeamJoinRequestRequest, CreateOrganizationRequest, RequestOrganizationRequest, SaveOwnStorageRequest, OwnStorageLimitsRequest, UpdateGroupRequest, UpdateOrganizationRequest } from "../../requests/organizations.js";
import type { OrganizationDateEditorsRequest } from "../../requests/events.js";
import type { AskSongbookAccessRequest, DeclineSongbookAccessRequest, SongbookReaders } from "../../requests/songbooks.js";
import type { AssignRolesRequest, CreateOwnRoleRequest, UpdateOwnRoleRequest } from "../../requests/roles.js";
import type { AddTeamMemberSchema, CreateTeamSchema, TeamInvitationSchema } from "../../requests/index.js";
import type { Announcement } from "../types/notifications.js";
import type { MyOrganizationRequests, MyOrganizations, OrganizationDetail, OrganizationMember, OrganizationRequestView, OrganizationSongbookAccess, OrganizationSummary } from "../types/organizations.js";
import type { OwnStorageSummary } from "../types/storage.js";
import type { CreateInviteLinkInput, MyTeamInvitation, OwnRole, PersonToAdd, ScopedRolesView, TeamDetail, TeamInviteLink, TeamJoinRequestView, TeamMember, TeamMemberInvitationView, TeamRole, TeamSummary } from "../types/teams.js";
import { ownerPath } from "../paths.js";
import type { EndpointContext } from "./context.js";

export function organizationsEndpoints({ request }: EndpointContext) {
  return {
    getOwnStorage: (organizationId: string) => request<OwnStorageSummary>(`/organizations/${encodeURIComponent(organizationId)}/storage`),
    saveOwnStorage: (organizationId: string, data: SaveOwnStorageRequest) =>
      request<OwnStorageSummary>(`/organizations/${encodeURIComponent(organizationId)}/storage`, { method: "PUT", body: JSON.stringify(data) }),
    setOwnStorageLimits: (organizationId: string, data: OwnStorageLimitsRequest) =>
      request<OwnStorageSummary>(`/organizations/${encodeURIComponent(organizationId)}/storage/limits`, { method: "PUT", body: JSON.stringify(data) }),
    stopOwnStorage: (organizationId: string) => request<OwnStorageSummary>(`/organizations/${encodeURIComponent(organizationId)}/storage/stop`, { method: "POST" }),
    /** Songverse's teams; with `all`, an organisation's groups that only plan too (issue #241). */
    listTeams: (all = false) => request<TeamSummary[]>(all ? "/teams?all=true" : "/teams"),
    createTeam: (data: z.input<typeof CreateTeamSchema>) =>
      request<TeamSummary>("/teams", {
        method: "POST",
        body: JSON.stringify(data),
      }),
    getTeam: (teamId: string) => request<TeamDetail>(`/teams/${teamId}`),
    deleteTeam: (teamId: string) => request<void>(`/teams/${teamId}`, { method: "DELETE" }),
    updateTeam: (teamId: string, data: UpdateTeamRequest) => request<TeamSummary>(`/teams/${teamId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** A team's, a songbook's or a series' (issue #612) picture (issue #161), normalised by the API. */
    uploadPicture: (owner: "teams" | "songbooks" | "series", id: string, file: Blob, filename = "picture") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<{ avatarUrl: string }>(`/${owner}/${id}/avatar`, { method: "PUT", body: form });
    },
    removePicture: (owner: "teams" | "songbooks" | "series", id: string) => request<void>(`/${owner}/${id}/avatar`, { method: "DELETE" }),
    joinTeamByToken: (token: string) => request<TeamSummary>(`/teams/join/${token}`, { method: "POST" }),
    listTeamMembers: (teamId: string) => request<TeamMember[]>(`/teams/${teamId}/members`),
    updateTeamMemberRole: (teamId: string, memberUserId: string, role: TeamRole) =>
      request<TeamMember>(`/teams/${teamId}/members/${memberUserId}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }),
    removeTeamMember: (teamId: string, memberUserId: string) =>
      request<void>(`/teams/${teamId}/members/${memberUserId}`, { method: "DELETE" }),
    leaveTeam: (teamId: string) => request<void>(`/teams/${teamId}/leave`, { method: "POST" }),
    /** An admin of its organisation joins a group they run (issue #619), or anyone in it joins an open one as a member (issue #664). */
    joinTeam: (teamId: string, role: TeamRole) => request<TeamDetail>(`/teams/${teamId}/join`, { method: "POST", body: JSON.stringify({ role }) }),
    /** Asking to join a team that takes requests (issue #664), and taking the ask back. */
    askToJoinTeam: (teamId: string, data: AskToJoinTeamRequest = {}) => request<void>(`/teams/${teamId}/join-requests`, { method: "POST", body: JSON.stringify(data) }),
    cancelTeamJoinRequest: (teamId: string) => request<void>(`/teams/${teamId}/join-requests/mine`, { method: "DELETE" }),
    /** Those asking to join it, for whoever runs it; accepted, they're members. */
    listTeamJoinRequests: (teamId: string) => request<TeamJoinRequestView[]>(`/teams/${teamId}/join-requests`),
    acceptTeamJoinRequest: (teamId: string, requestId: string) => request<void>(`/teams/${teamId}/join-requests/${requestId}/accept`, { method: "POST" }),
    declineTeamJoinRequest: (teamId: string, requestId: string, data: DeclineTeamJoinRequestRequest = {}) =>
      request<void>(`/teams/${teamId}/join-requests/${requestId}/decline`, { method: "POST", body: JSON.stringify(data) }),
    /** People already on the server added by whoever runs the team (issue #766): in once they accept. */
    peopleToAdd: (teamId: string, q = "") => request<PersonToAdd[]>(`/teams/${teamId}/people-to-add${q ? `?${new URLSearchParams({ q })}` : ""}`),
    listTeamMemberInvitations: (teamId: string) => request<TeamMemberInvitationView[]>(`/teams/${teamId}/member-invitations`),
    addTeamMember: (teamId: string, data: z.input<typeof AddTeamMemberSchema>) => request<TeamMemberInvitationView>(`/teams/${teamId}/member-invitations`, { method: "POST", body: JSON.stringify(data) }),
    cancelTeamMemberInvitation: (teamId: string, invitationId: string) => request<void>(`/teams/${teamId}/member-invitations/${invitationId}`, { method: "DELETE" }),
    /** The teams one was added to, waiting for one's answer; accepted, one is in. */
    myTeamInvitations: () => request<MyTeamInvitation[]>("/team-invitations"),
    acceptTeamInvitation: (invitationId: string) => request<TeamSummary>(`/team-invitations/${invitationId}/accept`, { method: "POST" }),
    declineTeamInvitation: (invitationId: string) => request<void>(`/team-invitations/${invitationId}/decline`, { method: "POST" }),
    /** An organisation's songbooks: who reads each and the asks waiting (its admins), what their teams have (its teams' admins) - issue #665. */
    getOrganizationSongbookAccess: (organizationId: string) => request<OrganizationSongbookAccess>(`/organizations/${encodeURIComponent(organizationId)}/songbook-access`),
    setSongbookReaders: (songbookId: string, readers: SongbookReaders) => request<void>(`/songbooks/${songbookId}/readers`, { method: "PUT", body: JSON.stringify({ readers }) }),
    askSongbookAccess: (songbookId: string, data: AskSongbookAccessRequest) => request<void>(`/songbooks/${songbookId}/access-requests`, { method: "POST", body: JSON.stringify(data) }),
    cancelSongbookAccessRequest: (songbookId: string, teamId: string) => request<void>(`/songbooks/${songbookId}/access-requests/teams/${teamId}`, { method: "DELETE" }),
    acceptSongbookAccessRequest: (songbookId: string, requestId: string) => request<void>(`/songbooks/${songbookId}/access-requests/${requestId}/accept`, { method: "POST" }),
    declineSongbookAccessRequest: (songbookId: string, requestId: string, data: DeclineSongbookAccessRequest = {}) =>
      request<void>(`/songbooks/${songbookId}/access-requests/${requestId}/decline`, { method: "POST", body: JSON.stringify(data) }),
    listTeamInviteLinks: (teamId: string) => request<TeamInviteLink[]>(`/teams/${teamId}/invite-links`),
    createTeamInviteLink: (teamId: string, data: CreateInviteLinkInput) =>
      request<TeamInviteLink>(`/teams/${teamId}/invite-links`, { method: "POST", body: JSON.stringify(data) }),
    revokeTeamInviteLink: (teamId: string, linkId: string) =>
      request<void>(`/teams/${teamId}/invite-links/${linkId}`, { method: "DELETE" }),
    /** An invitation by email (issue #550): a link for one use, sent to the address; it waits in the invite links (`email`) until used. */
    inviteToTeam: (teamId: string, data: z.input<typeof TeamInvitationSchema>) =>
      request<TeamInviteLink>(`/teams/${teamId}/invitations`, { method: "POST", body: JSON.stringify(data) }),
    /** The organisation a team is part of (issue #241), or null for none. */
    setTeamOrganization: (teamId: string, organizationId: string | null) =>
      request<TeamSummary>(`/teams/${teamId}/organization`, { method: "PUT", body: JSON.stringify({ organizationId }) }),
    // Organisations (issue #241).
    listMyOrganizations: () => request<MyOrganizations>("/organizations"),
    createOrganization: (data: CreateOrganizationRequest) => request<OrganizationSummary>("/organizations", { method: "POST", body: JSON.stringify(data) }),
    /** Ask for one (issue #364); a 409 ApiError's details.looksLike lists what it looks like. */
    requestOrganization: (data: RequestOrganizationRequest) => request<OrganizationRequestView>("/organizations/requests", { method: "POST", body: JSON.stringify(data) }),
    withdrawOrganizationRequest: (requestId: string) => request<void>(`/organizations/requests/${requestId}`, { method: "DELETE" }),
    /** One's own requests, and whether the account waits for one to be approved (issue #533). */
    myOrganizationRequests: () => request<MyOrganizationRequests>("/organizations/requests/mine"),
    getOrganization: (organizationId: string) => request<OrganizationDetail>(`/organizations/${organizationId}`),
    updateOrganization: (organizationId: string, data: UpdateOrganizationRequest) =>
      request<OrganizationDetail>(`/organizations/${organizationId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteOrganization: (organizationId: string) => request<void>(`/organizations/${organizationId}`, { method: "DELETE" }),
    listOrganizationMembers: (organizationId: string) => request<OrganizationMember[]>(`/organizations/${organizationId}/members`),
    updateOrganizationMemberRole: (organizationId: string, userId: string, role: TeamRole) =>
      request<OrganizationMember>(`/organizations/${organizationId}/members/${userId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
    removeOrganizationMember: (organizationId: string, userId: string) => request<void>(`/organizations/${organizationId}/members/${userId}`, { method: "DELETE" }),
    leaveOrganization: (organizationId: string) => request<void>(`/organizations/${organizationId}/leave`, { method: "POST" }),
    listOrganizationInviteLinks: (organizationId: string) => request<TeamInviteLink[]>(`/organizations/${organizationId}/invite-links`),
    // An organisation's announcements to its members (issue #536), for its admins.
    listOrganizationAnnouncements: (organizationId: string) => request<Announcement[]>(`/organizations/${organizationId}/announcements`),
    createOrganizationAnnouncement: (organizationId: string, data: SaveOrganizationAnnouncementRequest) =>
      request<Announcement>(`/organizations/${organizationId}/announcements`, { method: "POST", body: JSON.stringify(data) }),
    updateOrganizationAnnouncement: (organizationId: string, id: string, data: SaveOrganizationAnnouncementRequest) =>
      request<Announcement>(`/organizations/${organizationId}/announcements/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    sendOrganizationAnnouncement: (organizationId: string, id: string) => request<Announcement>(`/organizations/${organizationId}/announcements/${id}/send`, { method: "POST" }),
    deleteOrganizationAnnouncement: (organizationId: string, id: string) => request<void>(`/organizations/${organizationId}/announcements/${id}`, { method: "DELETE" }),
    // A team's announcements to its members (issue #536), for its admins.
    listTeamAnnouncements: (teamId: string) => request<Announcement[]>(`/teams/${teamId}/announcements`),
    createTeamAnnouncement: (teamId: string, data: SaveTeamAnnouncementRequest) => request<Announcement>(`/teams/${teamId}/announcements`, { method: "POST", body: JSON.stringify(data) }),
    updateTeamAnnouncement: (teamId: string, id: string, data: SaveTeamAnnouncementRequest) => request<Announcement>(`/teams/${teamId}/announcements/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    sendTeamAnnouncement: (teamId: string, id: string) => request<Announcement>(`/teams/${teamId}/announcements/${id}/send`, { method: "POST" }),
    deleteTeamAnnouncement: (teamId: string, id: string) => request<void>(`/teams/${teamId}/announcements/${id}`, { method: "DELETE" }),
    createOrganizationInviteLink: (organizationId: string, data: CreateInviteLinkInput) =>
      request<TeamInviteLink>(`/organizations/${organizationId}/invite-links`, { method: "POST", body: JSON.stringify(data) }),
    revokeOrganizationInviteLink: (organizationId: string, linkId: string) => request<void>(`/organizations/${organizationId}/invite-links/${linkId}`, { method: "DELETE" }),
    joinOrganizationByToken: (token: string) => request<OrganizationSummary>(`/organizations/join/${token}`, { method: "POST" }),
    /** A group of the organisation (its admins), run by whoever makes it. */
    createOrganizationGroup: (organizationId: string, data: CreateGroupRequest) =>
      request<TeamSummary>(`/organizations/${organizationId}/groups`, { method: "POST", body: JSON.stringify(data) }),
    /** Whether a team uses Songverse, and the group it's under (its admins). */
    updateTeamGroup: (teamId: string, data: UpdateGroupRequest) => request<TeamSummary>(`/teams/${teamId}/group`, { method: "PATCH", body: JSON.stringify(data) }),
    /** Whether a group edits one date's set, against its usual choice (issue #578); editsSet null: as usual. */
    setOrganizationDateEditors: (organizationId: string, eventId: string, date: string, data: OrganizationDateEditorsRequest) =>
      request<void>(`/organizations/${organizationId}/events/${eventId}/dates/${date}/editors`, { method: "PUT", body: JSON.stringify(data) }),
    /** Takes a team out of the organisation (its admins). */
    removeOrganizationTeam: (organizationId: string, teamId: string) => request<void>(`/organizations/${organizationId}/teams/${teamId}`, { method: "DELETE" }),
    // Roles given on a team or an organisation only (issue #270), by its admins.
    getTeamScopedRoles: (teamId: string) => request<ScopedRolesView>(`/teams/${teamId}/roles`),
    setTeamMemberRoles: (teamId: string, userId: string, data: AssignRolesRequest) => request<void>(`/teams/${teamId}/members/${userId}/roles`, { method: "PUT", body: JSON.stringify(data) }),
    getOrganizationScopedRoles: (organizationId: string) => request<ScopedRolesView>(`/organizations/${organizationId}/roles`),
    setOrganizationMemberRoles: (organizationId: string, userId: string, data: AssignRolesRequest) =>
      request<void>(`/organizations/${organizationId}/members/${userId}/roles`, { method: "PUT", body: JSON.stringify(data) }),
    /** A team's or an organisation's own roles (issue #206). */
    createOwnRole: (owner: { teamId: string } | { organizationId: string }, data: CreateOwnRoleRequest) => request<OwnRole>(`${ownerPath(owner)}/roles`, { method: "POST", body: JSON.stringify(data) }),
    updateOwnRole: (owner: { teamId: string } | { organizationId: string }, roleId: string, data: UpdateOwnRoleRequest) =>
      request<OwnRole>(`${ownerPath(owner)}/roles/${encodeURIComponent(roleId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteOwnRole: (owner: { teamId: string } | { organizationId: string }, roleId: string) => request<void>(`${ownerPath(owner)}/roles/${encodeURIComponent(roleId)}`, { method: "DELETE" }),
    setOrganizationTeamRoles: (organizationId: string, teamId: string, data: AssignRolesRequest) =>
      request<void>(`/organizations/${encodeURIComponent(organizationId)}/teams/${encodeURIComponent(teamId)}/roles`, { method: "PUT", body: JSON.stringify(data) }),
  };
}

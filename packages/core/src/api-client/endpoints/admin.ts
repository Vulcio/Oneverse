import type { FeatureSettingsSummary, SaveFeatureSettingsRequest } from "../../features/index.js";
import type { MetadataCapability, MetadataProviderKey } from "../../schemas/metadata.js";
import type { CreateAnnouncementRequest, UpdateAnnouncementRequest } from "../../requests/announcements.js";
import type { z } from "zod";
import type { BibleUpdateSchema } from "../../requests/scriptures.js";
import type { SaveCollaborationSettingsRequest, SaveSecuritySettingsRequest, SaveStorageLimitsRequest } from "../../requests/accounts.js";
import type { SaveErrorReportingSettingsRequest } from "../../requests/error-reports.js";
import type { SaveAgentSettingsRequest } from "../../requests/agents.js";
import type { SaveBackupConfigRequest } from "../../requests/backups.js";
import type { CreateOrganizationRequest, DeclineOrganizationRequestRequest, SaveOrganizationSettingsRequest } from "../../requests/organizations.js";
import type { CreateSignupInvitationRequest } from "../../requests/invitations.js";
import type { SaveNotificationServerSettingsRequest } from "../../requests/notifications.js";
import type { SaveSonicServerRequest, SaveStemSeparationSettingsRequest } from "../../requests/stem-separation.js";
import type { AssignRolesRequest, CreateInstrumentRequest, CreateRoleRequest, UpdateInstrumentRequest, UpdateRoleRequest } from "../../requests/roles.js";
import type { SaveFileSizeLimitsRequest } from "../../requests/files.js";
import type { SendTestEmailSchema } from "../../requests/index.js";
import type { RepeatsBackfillRequest } from "../../requests/songs.js";
import type { SongProviderSourceInput, SongProviderSourceUpdate } from "../../requests/plugins.js";
import type { SignupInvitationSummary, TransferLink } from "../types/account.js";
import type { AdminCommandResult, AdminCustomInstrument, AdminRole, AdminStorageStats, AdminTeamSummary, AdminUserSummary, AgentSettingsSummary, ArtistSettings, ArtworkSettings, AuthConfigSummary, BackupSummary, CollaborationSettingsSummary, ConnectedSonicServer, ErrorReportingSummary, JobsStatus, MetadataSettings, PluginsSummary, SaveAuthConfigInput, SaveStorageConfigInput, SecuritySettingsSummary, ShirTest, SongProviderSourceSummary, SonicServerOwnerRef, SonicServerSummary, StemSeparationSummary, StemSeparationTest, StorageConfigSummary, UnusedFilesReport, UpdateUserByAdminInput } from "../types/admin.js";
import type { AdminBible, YouVersionAnswer, YouVersionSettings } from "../types/bibles.js";
import type { CustomInstrument } from "../types/charts.js";
import type { Announcement, NotificationServerSettingsSummary } from "../types/notifications.js";
import type { AdminOrganization, AdminOrganizationRequests, AdminOrganizations } from "../types/organizations.js";
import type { FileSizeLimits, StorageLimits } from "../types/storage.js";
import { sonicServerPath } from "../paths.js";
import type { EndpointContext } from "./context.js";

export function adminEndpoints({ request }: EndpointContext) {
  return {
    getArtworkSettings: () => request<ArtworkSettings>("/admin/artwork"),
    saveArtworkSettings: (change: { enabled?: boolean; country?: string }) => request<ArtworkSettings>("/admin/artwork", { method: "PUT", body: JSON.stringify(change) }),
    resetArtworkSettings: () => request<ArtworkSettings>("/admin/artwork", { method: "DELETE" }),
    /** Starts finding artwork for songs without one, as a background job (issue #92); false when one is already waiting or running. */
    backfillArtwork: () => request<{ queued: boolean; jobId: string | null }>("/admin/artwork/backfill", { method: "POST" }),
    backfillRepeats: (data: RepeatsBackfillRequest) => request<{ queued: boolean; jobId: string | null }>("/admin/repeats/backfill", { method: "POST", body: JSON.stringify(data) }),
    /** Who runs background jobs, each queue's counts and the last jobs (issue #92). */
    getJobsStatus: () => request<JobsStatus>("/admin/jobs"),
    /** Clears the failed jobs, once their errors have been read (issue #93). */
    clearFailedJobs: () => request<{ cleared: number }>("/admin/jobs/failed", { method: "DELETE" }),
    runScheduledJob: (name: "make-event-sets" | "event-reminders" | "clean-up-notifications" | "record-live-sessions" | "end-gone-live-sessions" | "give-back-screens" | "forget-set-recordings") => request<{ queued: string }>(`/admin/jobs/run/${name}`, { method: "POST" }),
    getArtistSettings: () => request<ArtistSettings>("/admin/artists"),
    saveArtistSettings: (enabled: boolean) => request<ArtistSettings>("/admin/artists", { method: "PUT", body: JSON.stringify({ enabled }) }),
    resetArtistSettings: () => request<ArtistSettings>("/admin/artists", { method: "DELETE" }),
    backfillArtists: () => request<{ queued: boolean; jobId: string | null }>("/admin/artists/backfill", { method: "POST" }),
    getMetadataSettings: () => request<MetadataSettings>("/admin/metadata"),
    saveMetadataSettings: (providers: ({ key: MetadataProviderKey } & Partial<Record<MetadataCapability, boolean>>)[]) =>
      request<MetadataSettings>("/admin/metadata", { method: "PUT", body: JSON.stringify({ providers }) }),
    resetMetadataSettings: () => request<MetadataSettings>("/admin/metadata", { method: "DELETE" }),
    /** A field left out keeps its value; an empty one clears it. */
    saveAppleMusicKey: (key: { teamId?: string; keyId?: string; privateKey?: string; tokenUrl?: string }) =>
      request<MetadataSettings>("/admin/metadata/apple-music", { method: "PUT", body: JSON.stringify(key) }),
    resetAppleMusicKey: () => request<MetadataSettings>("/admin/metadata/apple-music", { method: "DELETE" }),
    testAppleMusicKey: () => request<{ ok: boolean; message: string }>("/admin/metadata/apple-music/test", { method: "POST" }),
    /** Spotify's developer app (issue #89): a field left out keeps its value; an empty one clears it. */
    saveSpotifyApp: (app: { clientId?: string; clientSecret?: string; market?: string }) =>
      request<MetadataSettings>("/admin/metadata/spotify", { method: "PUT", body: JSON.stringify(app) }),
    resetSpotifyApp: () => request<MetadataSettings>("/admin/metadata/spotify", { method: "DELETE" }),
    testSpotifyApp: () => request<{ ok: boolean; message: string }>("/admin/metadata/spotify/test", { method: "POST" }),
    /** The YouTube Data API's key (issue #169); empty clears it. */
    saveYouTubeKey: (apiKey: string) => request<MetadataSettings>("/admin/metadata/youtube", { method: "PUT", body: JSON.stringify({ apiKey }) }),
    resetYouTubeKey: () => request<MetadataSettings>("/admin/metadata/youtube", { method: "DELETE" }),
    testYouTubeKey: () => request<{ ok: boolean; message: string }>("/admin/metadata/youtube/test", { method: "POST" }),
    /** The admin's: every imported Bible, a file to import (by the Worker), its details and rights, deleting one. */
    listAdminBibles: () => request<AdminBible[]>("/admin/scriptures/bibles"),
    importBible: (file: Blob, filename = "bible.xml") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<AdminBible>("/admin/scriptures/bibles", { method: "POST", body: form });
    },
    updateBible: (bibleId: string, data: z.input<typeof BibleUpdateSchema>) =>
      request<AdminBible>(`/admin/scriptures/bibles/${encodeURIComponent(bibleId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteBible: (bibleId: string) => request<void>(`/admin/scriptures/bibles/${encodeURIComponent(bibleId)}`, { method: "DELETE" }),
    /** YouVersion's App Key (issue #304); empty clears it. */
    getYouVersionSettings: () => request<YouVersionSettings>("/admin/scriptures/youversion"),
    saveYouVersionKey: (appKey: string) => request<YouVersionSettings>("/admin/scriptures/youversion", { method: "PUT", body: JSON.stringify({ appKey }) }),
    /** Whether YouVersion passages are kept as long as it allows (issue #485); null back to the environment's. */
    saveYouVersionCache: (cache: boolean | null) => request<YouVersionSettings>("/admin/scriptures/youversion", { method: "PUT", body: JSON.stringify({ cache }) }),
    /** YouVersion's last answers, newest first, with their Cache-Control (issue #485). */
    getYouVersionAnswers: () => request<YouVersionAnswer[]>("/admin/scriptures/youversion/answers"),
    resetYouVersionKey: () => request<YouVersionSettings>("/admin/scriptures/youversion", { method: "DELETE" }),
    testYouVersionKey: () => request<{ ok: boolean; message: string }>("/admin/scriptures/youversion/test", { method: "POST" }),
    /** MusicBrainz's contact, in its User-Agent; empty goes back to MUSICBRAINZ_CONTACT. */
    saveMusicBrainzContact: (contact: string) => request<MetadataSettings>("/admin/metadata/musicbrainz", { method: "PUT", body: JSON.stringify({ contact }) }),
    adminMigrationStatus: () => request<AdminCommandResult>("/admin/migrations/status"),
    adminRunSeed: () => request<AdminCommandResult>("/admin/seed", { method: "POST" }),
    adminListUsers: () => request<AdminUserSummary[]>("/admin/users"),
    adminUpdateUser: (userId: string, data: UpdateUserByAdminInput) =>
      request<void>(`/admin/users/${userId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** Resolves to the transfer link for contentAction "transfer", otherwise undefined. */
    adminDeleteUser: (userId: string, data: { contentAction: "delete" | "transfer"; retentionDays?: number }) =>
      request<TransferLink | undefined>(`/admin/users/${userId}/delete`, { method: "POST", body: JSON.stringify(data) }),
    adminRegenerateTransferLink: (userId: string) =>
      request<TransferLink>(`/admin/users/${userId}/transfer-link`, { method: "POST" }),
    adminGetStorageLimits: () => request<StorageLimits>("/admin/storage/limits"),
    adminGetFileSizeLimits: () => request<FileSizeLimits>("/admin/storage/file-size-limits"),
    adminSaveFileSizeLimits: (data: SaveFileSizeLimitsRequest) =>
      request<void>("/admin/storage/file-size-limits", { method: "PUT", body: JSON.stringify(data) }),
    adminSaveStorageLimits: (limits: SaveStorageLimitsRequest) =>
      request<void>("/admin/storage/limits", { method: "PUT", body: JSON.stringify(limits) }),
    adminStorageStats: () => request<AdminStorageStats>("/admin/storage"),
    adminGetStorageConfig: () => request<StorageConfigSummary>("/admin/storage/config"),
    adminSaveStorageConfig: (data: SaveStorageConfigInput) =>
      request<void>("/admin/storage/config", { method: "PUT", body: JSON.stringify(data) }),
    adminGetUnusedFiles: () => request<{ report: UnusedFilesReport | null }>("/admin/storage/unused-files"),
    adminLookForUnusedFiles: () => request<void>("/admin/storage/unused-files/look", { method: "POST" }),
    adminDeleteUnusedFiles: (reportId: string) => request<void>("/admin/storage/unused-files/delete", { method: "POST", body: JSON.stringify({ reportId }) }),
    adminClearStorageConfig: () => request<void>("/admin/storage/config", { method: "DELETE" }),
    adminListSignupInvitations: () => request<SignupInvitationSummary[]>("/admin/invitations"),
    adminCreateSignupInvitation: (data: CreateSignupInvitationRequest) => request<SignupInvitationSummary>("/admin/invitations", { method: "POST", body: JSON.stringify(data) }),
    adminDeleteSignupInvitation: (id: string) => request<void>(`/admin/invitations/${id}`, { method: "DELETE" }),
    adminGetAuthConfig: () => request<AuthConfigSummary>("/admin/auth"),
    adminSaveAuthConfig: (data: SaveAuthConfigInput) =>
      request<void>("/admin/auth", { method: "PUT", body: JSON.stringify(data) }),
    adminClearAuthEmailConfig: () => request<void>("/admin/auth/email", { method: "DELETE" }),
    /** Sends a test email (issue #38): `sent` false when no provider is set up (it was only logged); refused with why when the provider failed. */
    adminSendTestEmail: (data: z.input<typeof SendTestEmailSchema> = {}) =>
      request<{ sent: boolean; to: string }>("/admin/auth/email/test", { method: "POST", body: JSON.stringify(data) }),
    adminClearAuthGoogleConfig: () => request<void>("/admin/auth/google", { method: "DELETE" }),
    adminGetStemSeparation: () => request<StemSeparationSummary>("/admin/stem-separation"),
    adminSaveStemSeparation: (data: SaveStemSeparationSettingsRequest) => request<void>("/admin/stem-separation", { method: "PUT", body: JSON.stringify(data) }),
    adminClearStemSeparation: () => request<void>("/admin/stem-separation", { method: "DELETE" }),
    adminTestStemSeparation: () => request<StemSeparationTest>("/admin/stem-separation/test", { method: "POST" }),
    adminListSonicServers: () => request<ConnectedSonicServer[]>("/admin/stem-separation/servers"),
    getSonicServer: (owner: SonicServerOwnerRef) => request<SonicServerSummary>(sonicServerPath(owner)),
    saveSonicServer: (owner: SonicServerOwnerRef, data: SaveSonicServerRequest) => request<void>(sonicServerPath(owner), { method: "PUT", body: JSON.stringify(data) }),
    removeSonicServer: (owner: SonicServerOwnerRef) => request<void>(sonicServerPath(owner), { method: "DELETE" }),
    testSonicServer: (owner: SonicServerOwnerRef) => request<StemSeparationTest>(`${sonicServerPath(owner)}/test`, { method: "POST" }),
    adminListRoles: () => request<AdminRole[]>("/admin/roles"),
    adminListInstruments: () => request<AdminCustomInstrument[]>("/admin/instruments"),
    adminCreateInstrument: (data: CreateInstrumentRequest) => request<CustomInstrument>("/admin/instruments", { method: "POST", body: JSON.stringify(data) }),
    adminUpdateInstrument: (id: string, data: UpdateInstrumentRequest) => request<CustomInstrument>(`/admin/instruments/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    adminDeleteInstrument: (id: string) => request<void>(`/admin/instruments/${id}`, { method: "DELETE" }),
    adminCreateRole: (data: CreateRoleRequest) => request<{ id: string }>("/admin/roles", { method: "POST", body: JSON.stringify(data) }),
    adminUpdateRole: (roleId: string, data: UpdateRoleRequest) => request<void>(`/admin/roles/${roleId}`, { method: "PATCH", body: JSON.stringify(data) }),
    adminDeleteRole: (roleId: string) => request<void>(`/admin/roles/${roleId}`, { method: "DELETE" }),
    adminSetUserRoles: (userId: string, data: AssignRolesRequest) => request<void>(`/admin/users/${userId}/roles`, { method: "PUT", body: JSON.stringify(data) }),
    adminListTeams: () => request<AdminTeamSummary[]>("/admin/teams"),
    adminSetTeamRoles: (teamId: string, data: AssignRolesRequest) => request<void>(`/admin/teams/${teamId}/roles`, { method: "PUT", body: JSON.stringify(data) }),
    adminGetCollaborationSettings: () => request<CollaborationSettingsSummary>("/admin/collaboration"),
    /** Features not ready for everyone: who has each (everyone or admins). */
    adminGetFeatureSettings: () => request<FeatureSettingsSummary>("/admin/features"),
    adminSaveFeatureSettings: (data: SaveFeatureSettingsRequest) => request<void>("/admin/features", { method: "PUT", body: JSON.stringify(data) }),
    adminClearFeatureSettings: () => request<void>("/admin/features", { method: "DELETE" }),
    /** Admin > Plugins (issue #157). */
    adminGetPlugins: () => request<PluginsSummary>("/admin/plugins"),
    adminSetPluginEnabled: (id: string, enabled: boolean) => request<PluginsSummary>(`/admin/plugins/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ enabled }) }),
    adminResetPlugin: (id: string) => request<PluginsSummary>(`/admin/plugins/${encodeURIComponent(id)}`, { method: "DELETE" }),
    adminAddSongProvider: (data: SongProviderSourceInput) => request<PluginsSummary>("/admin/plugins/song-provider/sources", { method: "POST", body: JSON.stringify(data) }),
    adminUpdateSongProvider: (id: string, data: SongProviderSourceUpdate) =>
      request<PluginsSummary>(`/admin/plugins/song-provider/sources/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }),
    adminRemoveSongProvider: (id: string) => request<PluginsSummary>(`/admin/plugins/song-provider/sources/${encodeURIComponent(id)}`, { method: "DELETE" }),
    adminReorderSongProviders: (ids: string[]) => request<PluginsSummary>("/admin/plugins/song-provider/order", { method: "PUT", body: JSON.stringify({ ids }) }),
    /** shir.fr's songs asked for now (issue #925). */
    adminTestShir: () => request<ShirTest>("/admin/plugins/shir-fr/test", { method: "POST" }),
    adminTestSongProvider: (id: string) =>
      request<{ ok: boolean; message: string; source: SongProviderSourceSummary }>(`/admin/plugins/song-provider/sources/${encodeURIComponent(id)}/test`, { method: "POST" }),
    adminSaveCollaborationSettings: (data: SaveCollaborationSettingsRequest) => request<void>("/admin/collaboration", { method: "PUT", body: JSON.stringify(data) }),
    adminClearCollaborationSettings: () => request<void>("/admin/collaboration", { method: "DELETE" }),
    adminGetErrorReporting: () => request<ErrorReportingSummary>("/admin/error-reporting"),
    adminSaveErrorReporting: (data: SaveErrorReportingSettingsRequest) => request<void>("/admin/error-reporting", { method: "PUT", body: JSON.stringify(data) }),
    adminClearErrorReporting: () => request<void>("/admin/error-reporting", { method: "DELETE" }),
    adminGetAgents: () => request<AgentSettingsSummary>("/admin/agents"),
    adminSaveAgents: (data: SaveAgentSettingsRequest) => request<void>("/admin/agents", { method: "PUT", body: JSON.stringify(data) }),
    adminClearAgents: () => request<void>("/admin/agents", { method: "DELETE" }),
    adminTestErrorReporting: () => request<{ sent: boolean }>("/admin/error-reporting/test", { method: "POST" }),
    adminGetBackups: () => request<BackupSummary>("/admin/backups"),
    adminSaveBackupConfig: (data: SaveBackupConfigRequest) => request<void>("/admin/backups/config", { method: "PUT", body: JSON.stringify(data) }),
    adminClearBackupConfig: () => request<void>("/admin/backups/config", { method: "DELETE" }),
    /** "Back up now": queued for the Worker; 409 while one is running. */
    adminRunBackup: () => request<{ queued: true }>("/admin/backups/run", { method: "POST" }),
    adminGetSecuritySettings: () => request<SecuritySettingsSummary>("/admin/security"),
    adminSaveSecuritySettings: (data: SaveSecuritySettingsRequest) => request<void>("/admin/security", { method: "PUT", body: JSON.stringify(data) }),
    adminClearSecuritySettings: () => request<void>("/admin/security", { method: "DELETE" }),
    adminGetOrganizations: () => request<AdminOrganizations>("/admin/organizations"),
    adminSaveOrganizationSettings: (data: SaveOrganizationSettingsRequest) => request<void>("/admin/organizations/settings", { method: "PUT", body: JSON.stringify(data) }),
    adminClearOrganizationSettings: () => request<void>("/admin/organizations/settings", { method: "DELETE" }),
    adminCreateOrganization: (data: CreateOrganizationRequest) => request<AdminOrganization>("/admin/organizations", { method: "POST", body: JSON.stringify(data) }),
    adminListOrganizationRequests: () => request<AdminOrganizationRequests>("/admin/organizations/requests"),
    adminApproveOrganizationRequest: (requestId: string) => request<{ organizationId: string }>(`/admin/organizations/requests/${requestId}/approve`, { method: "POST" }),
    adminDeclineOrganizationRequest: (requestId: string, data: DeclineOrganizationRequestRequest) =>
      request<void>(`/admin/organizations/requests/${requestId}/decline`, { method: "POST", body: JSON.stringify(data) }),
    adminDeleteOrganization: (organizationId: string) => request<void>(`/admin/organizations/${organizationId}`, { method: "DELETE" }),
    adminGetNotificationSettings: () => request<NotificationServerSettingsSummary>("/admin/notifications"),
    adminSaveNotificationSettings: (data: SaveNotificationServerSettingsRequest) => request<void>("/admin/notifications", { method: "PUT", body: JSON.stringify(data) }),
    adminClearNotificationSettings: () => request<void>("/admin/notifications", { method: "DELETE" }),
    adminGeneratePushKeys: () => request<{ publicKey: string }>("/admin/notifications/vapid-keys", { method: "POST" }),
    // Announcements (issue #536): drafts and sent ones, newest first.
    adminListAnnouncements: () => request<Announcement[]>("/admin/announcements"),
    adminCreateAnnouncement: (data: CreateAnnouncementRequest) => request<Announcement>("/admin/announcements", { method: "POST", body: JSON.stringify(data) }),
    adminUpdateAnnouncement: (id: string, data: UpdateAnnouncementRequest) => request<Announcement>(`/admin/announcements/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    adminSendAnnouncement: (id: string) => request<Announcement>(`/admin/announcements/${id}/send`, { method: "POST" }),
    adminDeleteAnnouncement: (id: string) => request<void>(`/admin/announcements/${id}`, { method: "DELETE" }),
  };
}

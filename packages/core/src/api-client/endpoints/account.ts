import type { CapoDisplayModeValue, ChordNotationValue, ChordDiagramsValue, AppModeValue, LiveViewValue, TechRoleValue, AccountThemeValue } from "../../constants/index.js";
import type { CreatePushSubscriptionRequest, UpdateNotificationPreferencesRequest } from "../../requests/notifications.js";
import type { VolunteerRequest, CreateAwayRequest, UpdateAwayRequest } from "../../requests/events.js";
import type { AttachmentTypeValue } from "../../requests/files.js";
import type { AddressSuggestion, AppLink, AuthPublicConfig, ConnectedApp, ServerVersionInfo, SignupInvitationPreview, TransferPreview, UserProfile } from "../types/account.js";
import type { DisplaySettings } from "../types/charts.js";
import type { AwayDays, LineupPlace, MyEventDate, MyEventDateDetail, OpenPlace } from "../types/events.js";
import type { MyBackgroundTasks, MyNotificationPreferences, NotificationPage, PushDevice } from "../types/notifications.js";
import type { OfflinePin, OfflinePinKind, OfflineSyncCheck, OfflineSyncResponse, SongOfflineCopy } from "../types/offline.js";
import type { PeopleOverview, Person } from "../types/song-sharing.js";
import type { ArchiveOwnerRef, ContentArchive, StorageUsage } from "../types/storage.js";
import type { EndpointContext } from "./context.js";

export function accountEndpoints({ request, baseUrl }: EndpointContext) {
  return {
    getMe: () => request<UserProfile>("/users/me"),
    /** "What do you play or do?" skipped for now (issue #109): asked again in a while, or on joining a team. */
    skipProfilePrompt: () => request<void>("/users/me/profile-prompt/skip", { method: "POST" }),
    /** Omitted fields are left as they are; `instruments`/`techRoles` replace the whole list. */
    updateMe: (data: {
      locale?: string;
      displayName?: string;
      /** The name in two parts (issue #540): displayName becomes them joined. */
      firstName?: string;
      lastName?: string;
      /** Light or dark on every app (issue #540); null follows the device. */
      theme?: AccountThemeValue | null;
      /** 0 Sunday, 1 Monday, 6 Saturday; null from the language. */
      weekStartsOn?: 0 | 1 | 6 | null;
      instruments?: string[];
      techRoles?: TechRoleValue[];
      capoDisplayMode?: CapoDisplayModeValue;
      chordNotation?: ChordNotationValue;
      chordDiagrams?: ChordDiagramsValue;
      chordColors?: boolean;
      leftHanded?: boolean;
      guitarTuning?: string;
      ukuleleTuning?: string;
      pianoSmooth?: boolean;
      pianoHands?: string;
      pianoNoteNames?: string;
      liveView?: LiveViewValue;
      /** A Songverse of their own (issue #622): their songs, their organisation's songbooks to read. */
      personalSongverse?: boolean;
      /** A mode's display settings (issue #209), merged into what's kept; null back to the account's. */
      displaySettings?: Partial<Record<AppModeValue, { [K in keyof DisplaySettings]?: DisplaySettings[K] | null }>>;
    }) =>
      request<UserProfile>("/users/me", { method: "PATCH", body: JSON.stringify(data) }),
    getMyStorage: () => request<StorageUsage>("/users/me/storage"),
    /** The apps they can open (issue #552). */
    listMyApps: () => request<AppLink[]>("/users/me/apps"),
    listConnectedApps: () => request<ConnectedApp[]>("/users/me/connected-apps"),
    removeConnectedApp: (clientId: string) => request<void>(`/users/me/connected-apps/${encodeURIComponent(clientId)}`, { method: "DELETE" }),
    /** Archives of what you, a team or an organisation own (issue #351), and whether one's made weekly. */
    listArchives: (owner: ArchiveOwnerRef) => request<{ weekly: boolean; archives: ContentArchive[] }>(`/archives?${new URLSearchParams(owner as Record<string, string>)}`),
    makeArchive: (owner: ArchiveOwnerRef) => request<ContentArchive>("/archives", { method: "POST", body: JSON.stringify(owner) }),
    setArchiveSchedule: (owner: ArchiveOwnerRef, weekly: boolean) => request<{ weekly: boolean }>("/archives/schedule", { method: "PUT", body: JSON.stringify({ ...owner, weekly }) }),
    importArchive: (owner: ArchiveOwnerRef, file: Blob, filename = "archive.zip") => {
      const form = new FormData();
      form.append("scope", owner.scope);
      if ("id" in owner) form.append("id", owner.id);
      form.append("file", file, filename);
      return request<ContentArchive>("/archives/import", { method: "POST", body: form });
    },
    deleteArchive: (archiveId: string) => request<void>(`/archives/${encodeURIComponent(archiveId)}`, { method: "DELETE" }),
    /** An archive's download address, from its downloadPath: opened as it is (it's signed). */
    archiveDownloadUrl: (downloadPath: string) => `${baseUrl}${downloadPath}`,
    uploadAvatar: (file: Blob, filename = "avatar") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<UserProfile>("/users/me/avatar", { method: "PUT", body: form });
    },
    removeAvatar: () => request<UserProfile>("/users/me/avatar", { method: "DELETE" }),
    getTransfer: (token: string) => request<TransferPreview>(`/transfers/${encodeURIComponent(token)}`),
    claimTransfer: (token: string) =>
      request<void>(`/transfers/${encodeURIComponent(token)}/claim`, { method: "POST" }),
    /** Addresses like what's typed (issue #533), signed in or not; none when the lookup is off. */
    addressSuggestions: (q: string, country?: string, lang?: string) =>
      request<AddressSuggestion[]>(`/auth/address-suggestions?${new URLSearchParams({ q, ...(country ? { country } : {}), ...(lang ? { lang } : {}) })}`),
    listMyEventDates: (from: string, to: string) => request<MyEventDate[]>(`/users/me/event-dates?${new URLSearchParams({ from, to })}`),
    getMyEventDate: (eventId: string, date: string) => request<MyEventDateDetail>(`/users/me/event-dates/${eventId}/${date}`),
    listOpenPlaces: (from: string, to: string) => request<OpenPlace[]>(`/users/me/open-places?${new URLSearchParams({ from, to })}`),
    takeOpenPlace: (data: VolunteerRequest) => request<LineupPlace>("/users/me/open-places", { method: "POST", body: JSON.stringify(data) }),
    giveUpOpenPlace: (assignmentId: string) => request<void>(`/users/me/open-places/${assignmentId}`, { method: "DELETE" }),
    getMyCalendarFeed: () => request<{ url: string | null }>("/users/me/calendar-feed"),
    resetMyCalendarFeed: () => request<{ url: string }>("/users/me/calendar-feed", { method: "POST" }),
    turnOffMyCalendarFeed: () => request<void>("/users/me/calendar-feed", { method: "DELETE" }),
    listMyAway: () => request<AwayDays[]>("/users/me/away"),
    addMyAway: (data: CreateAwayRequest) => request<AwayDays>("/users/me/away", { method: "POST", body: JSON.stringify(data) }),
    updateMyAway: (id: string, data: UpdateAwayRequest) => request<AwayDays>(`/users/me/away/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    removeMyAway: (id: string) => request<void>(`/users/me/away/${id}`, { method: "DELETE" }),
    /** One's notifications, newest first; `announcements`: only those (issue #538, Oneverse's news). */
    listMyNotifications: (before?: string, limit?: number, announcements = false) =>
      request<NotificationPage>(`/users/me/notifications?${new URLSearchParams({ ...(before ? { before } : {}), ...(limit ? { limit: String(limit) } : {}), ...(announcements ? { announcements: "true" } : {}) })}`),
    getMyUnreadNotifications: () => request<{ unread: number }>("/users/me/notifications/unread"),
    getMyNotificationPreferences: () => request<MyNotificationPreferences>("/users/me/notifications/settings"),
    updateMyNotificationPreferences: (data: UpdateNotificationPreferencesRequest) =>
      request<MyNotificationPreferences>("/users/me/notifications/settings", { method: "PUT", body: JSON.stringify(data) }),
    listMyPushDevices: () => request<PushDevice[]>("/users/me/push-subscriptions"),
    addMyPushDevice: (data: CreatePushSubscriptionRequest) => request<PushDevice>("/users/me/push-subscriptions", { method: "POST", body: JSON.stringify(data) }),
    removeMyPushDevice: (id: string) => request<void>(`/users/me/push-subscriptions/${id}`, { method: "DELETE" }),
    testMyPushDevices: () => request<void>("/users/me/push-subscriptions/test", { method: "POST" }),
    markMyNotificationsRead: (ids?: string[]) => request<{ unread: number }>("/users/me/notifications/read", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) }),
    /** One's background tasks still going, and those over to say in a toast (issue #1098). */
    getMyTasks: () => request<MyBackgroundTasks>("/users/me/tasks"),
    /** Takes finished tasks to say them in a toast: answers those this page is the one to say. They're not pushed to one's devices then. */
    toastMyTasks: (ids: string[]) => request<{ ids: string[] }>("/users/me/tasks/toasted", { method: "POST", body: JSON.stringify({ ids }) }),
    /** What's running: the version, commit and latest migration (GET /health, issue #164). */
    getServerVersion: () => request<ServerVersionInfo & { status: string }>("/health"),
    syncOffline: (body: {
      days?: number;
      known: { id: string; version: string }[];
      knownSongs?: { id: string; version: string }[];
      knownSongbooks?: { id: string; version: string }[];
    }) => request<OfflineSyncResponse>("/offline/sync", { method: "POST", body: JSON.stringify(body) }),
    /** The same sync, asking first whether anything changed (issue #121). */
    checkOffline: (body: { days?: number; fingerprint: string; known: { id: string; version: string }[] }) =>
      request<OfflineSyncCheck>("/offline/sync", { method: "POST", body: JSON.stringify(body) }),
    pinOffline: (kind: OfflinePinKind, targetId: string, includeAudio = false) =>
      request<OfflinePin>("/offline/pins", { method: "PUT", body: JSON.stringify({ kind, targetId, includeAudio }) }),
    unpinOffline: (kind: OfflinePinKind, targetId: string) => request<void>(`/offline/pins/${kind}/${targetId}`, { method: "DELETE" }),
    getOfflineSongs: (ids: string[]) => request<SongOfflineCopy[]>("/offline/songs", { method: "POST", body: JSON.stringify({ ids }) }),
    /** Who one may share a set with by name (issue #921): one's people, and one's teammates. */
    getPeopleToShareWith: () => request<Person[]>("/people/to-share-with"),
    getPeople: () => request<PeopleOverview>("/people"),
    /** Asks someone to connect, by email or (someone from your teams) id; `connected` when they'd already asked you. */
    requestConnection: (to: { email?: string; userId?: string }) =>
      request<{ connected: boolean }>("/people/requests", { method: "POST", body: JSON.stringify(to) }),
    acceptConnection: (id: string) => request<void>(`/people/requests/${id}/accept`, { method: "POST" }),
    declineConnection: (id: string) => request<void>(`/people/requests/${id}/decline`, { method: "POST" }),
    cancelConnection: (id: string) => request<void>(`/people/requests/${id}`, { method: "DELETE" }),
    removePerson: (userId: string) => request<void>(`/people/${userId}`, { method: "DELETE" }),
    /** The largest song file of each type, in MB (issue #163). */
    /** What the viewer may upload (issues #163, #183): each type's largest file, and whether audio files at all (recording in Songverse needs no role). */
    /** For a song (`songVersionId`): its organisation's own roles may allow audio uploads too (issue #206). */
    getUploadLimits: (songVersionId?: string) =>
      request<{ limitsMb: Record<AttachmentTypeValue, number>; canUploadAudio: boolean }>(`/uploads/limits${songVersionId ? `?songVersionId=${encodeURIComponent(songVersionId)}` : ""}`),
    getAuthPublicConfig: () => request<AuthPublicConfig>("/auth/public-config"),
    /** Sign-up by invitation (issue #198). */
    getSignupInvitation: (token: string) => request<SignupInvitationPreview>(`/auth/invitations/${encodeURIComponent(token)}`),
  };
}

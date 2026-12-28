import type { ChartPreferences } from "../../schemas/arrangement-document-v2.js";
import type { z } from "zod";
import type { AddQuickSelectionSchema, AddSetlistItemSchema, AddSetSegmentSchema, AnswerSongRequestRequest, OperatorPresetsRequest, SetMediaUpload, UpdateSetSegmentSchema, UpdateSetlistItemRequest, UpdateSetlistRequest } from "../../requests/sets.js";
import type { SetlistOfflineCopy } from "../types/offline.js";
import type { OperatorPresets, QuickSelection, QuickSelectionAdded, SetAvailability, SetEditRequest, SetEditRequestStatus, SetForSong, SetInvitePreview, SetlistDetail, SetlistSharing, SetlistSongView, SetlistSummary } from "../types/sets.js";
import type { ShareTarget } from "../types/song-sharing.js";
import { shareTargetPath, type EndpointContext } from "./context.js";

export function setsEndpoints({ request }: EndpointContext) {
  return {
    listSetlists: () => request<SetlistSummary[]>("/setlists"),
    getQuickSelection: () => request<QuickSelection>("/quick-selection"),
    addToQuickSelection: (songVersionId: string) => request<QuickSelection>(`/quick-selection/songs/${songVersionId}`, { method: "PUT" }),
    removeFromQuickSelection: (songVersionId: string) => request<QuickSelection>(`/quick-selection/songs/${songVersionId}`, { method: "DELETE" }),
    clearQuickSelection: () => request<QuickSelection>("/quick-selection", { method: "DELETE" }),
    /** Its songs at the end of a set (issue #334); those added leave it unless `keep`. */
    addQuickSelectionTo: (setlistId: string, data: z.input<typeof AddQuickSelectionSchema> = {}) =>
      request<QuickSelectionAdded>(`/quick-selection/add-to/${setlistId}`, { method: "POST", body: JSON.stringify(data) }),
    /** The sets the user can change, not over, that a song could go in (issue #330). */
    setsForSong: (songVersionId: string) => request<SetForSong[]>(`/setlists/for-song/${songVersionId}`),
    createSetlist: (data: { name?: string; eventDate?: string; teamId?: string }) =>
      request<SetlistSummary>("/setlists", { method: "POST", body: JSON.stringify(data) }),
    getSetlist: (setlistId: string) => request<SetlistDetail>(`/setlists/${setlistId}`),
    /** Ask to edit a date's set one only views (issue #578): its editors are told. */
    askToEditSetlist: (setlistId: string) => request<{ id: string; status: SetEditRequestStatus }>(`/setlists/${setlistId}/edit-requests`, { method: "POST" }),
    /** The asks to edit it, for those who edit it. */
    listSetlistEditRequests: (setlistId: string) => request<SetEditRequest[]>(`/setlists/${setlistId}/edit-requests`),
    decideSetlistEditRequest: (setlistId: string, requestId: string, grant: boolean) =>
      request<SetEditRequest>(`/setlists/${setlistId}/edit-requests/${requestId}`, { method: "PUT", body: JSON.stringify({ grant }) }),
    /** Who can play on the date the set was made for (issue #520); 404 for a set not made for a calendar date. */
    getSetAvailability: (setlistId: string) => request<SetAvailability>(`/setlists/${setlistId}/availability`),
    /** `teamId` moves the set to that team, or (null) makes it the current user's personal set; `organizationId` gives it to an organisation, `editorTeamIds` names the teams that change it (issue #1037). */
    updateSetlist: (setlistId: string, data: UpdateSetlistRequest) =>
      request<SetlistDetail>(`/setlists/${setlistId}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteSetlist: (setlistId: string) => request<void>(`/setlists/${setlistId}`, { method: "DELETE" }),
    addSetlistItem: (setlistId: string, data: z.input<typeof AddSetlistItemSchema>) =>
      request<SetlistDetail>(`/setlists/${setlistId}/items`, { method: "POST", body: JSON.stringify(data) }),
    /** A music leader's answer to a song asked for (issue #621): `songVersionId` puts that song in its place, none declines it (with a `note`). */
    answerSongRequest: (setlistId: string, itemId: string, data: AnswerSongRequestRequest) =>
      request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/answer`, { method: "POST", body: JSON.stringify(data) }),
    updateSetlistItem: (
      setlistId: string,
      itemId: string,
      data: UpdateSetlistItemRequest,
    ) => request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** A photo or a track added to its item, a video item's file (issue #906), or another language or subtitles of its video (`track`, issue #996); `seconds`, a track's length. */
    uploadSetMedia: (setlistId: string, itemId: string, file: Blob, filename: string, about: SetMediaUpload = {}) => {
      const form = new FormData();
      form.append("file", file, filename);
      const query = new URLSearchParams(Object.entries(about).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])));
      return request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/media${query.size ? `?${query}` : ""}`, { method: "POST", body: form });
    },
    /** A text item, or photos or a video of the set's own, made into a deck of slides (issue #648): the item then shows the deck. */
    turnSetItemIntoSlides: (setlistId: string, itemId: string) => request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/slides`, { method: "POST" }),
    /** The current user's own preferences for this song as the set plays it (guests too). */
    setSetlistChartPreferences: (setlistId: string, itemId: string, preferences: Partial<ChartPreferences>) =>
      request<ChartPreferences>(`/setlists/${setlistId}/items/${itemId}/chart-preferences`, {
        method: "PUT",
        body: JSON.stringify({ preferences }),
      }),
    /** Gives a song of the set its own arrangement for this set (a copy of the one it played, or the song's order) and plays it. */
    createSetArrangement: (setlistId: string, itemId: string, name: string) =>
      request<{ arrangementId: string }>(`/setlists/${setlistId}/items/${itemId}/set-arrangement`, {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    removeSetlistItem: (setlistId: string, itemId: string) =>
      request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}`, { method: "DELETE" }),
    getSetlistSong: (setlistId: string, itemId: string) => request<SetlistSongView>(`/setlists/${setlistId}/items/${itemId}/song`),
    /** A set to keep on the device; `forScreens`, as the screens may show it (the operator's console, issue #301). */
    /** The operator's named timers and quick messages for a set (issue #358): its owner's. */
    getOperatorPresets: (setlistId: string) => request<OperatorPresets>(`/setlists/${setlistId}/operator-presets`),
    saveOperatorPresets: (setlistId: string, data: OperatorPresetsRequest) => request<OperatorPresets>(`/setlists/${setlistId}/operator-presets`, { method: "PUT", body: JSON.stringify(data) }),
    getSetlistOffline: (setlistId: string, { forScreens = false } = {}) => request<SetlistOfflineCopy>(`/setlists/${setlistId}/offline${forScreens ? "?for=screens" : ""}`),
    requestSongOwnership: (setlistId: string, itemId: string) =>
      request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/ownership-request`, { method: "POST" }),
    getSetlistSharing: (setlistId: string) => request<SetlistSharing>(`/setlists/${setlistId}/sharing`),
    /** Turns the share link on, or replaces it (the old one stops working). */
    resetSetlistShareLink: (setlistId: string) => request<SetlistSharing>(`/setlists/${setlistId}/share-link`, { method: "POST" }),
    removeSetlistShareLink: (setlistId: string) => request<SetlistSharing>(`/setlists/${setlistId}/share-link`, { method: "DELETE" }),
    /** Shares it by name (issue #921), or changes what they may do. */
    shareSetlist: (setlistId: string, to: ShareTarget, canEdit: boolean) => request<SetlistSharing>(`/setlists/${setlistId}/shares/${shareTargetPath(to)}`, { method: "PUT", body: JSON.stringify({ canEdit }) }),
    unshareSetlist: (setlistId: string, to: ShareTarget) => request<SetlistSharing>(`/setlists/${setlistId}/shares/${shareTargetPath(to)}`, { method: "DELETE" }),
    removeSetlistGuest: (setlistId: string, userId: string) =>
      request<SetlistSharing>(`/setlists/${setlistId}/guests/${userId}`, { method: "DELETE" }),
    leaveSetlist: (setlistId: string) => request<void>(`/setlists/${setlistId}/leave`, { method: "POST" }),
    getSetInvite: (token: string) => request<SetInvitePreview>(`/set-invites/${encodeURIComponent(token)}`),
    joinSetInvite: (token: string) =>
      request<{ setlistId: string }>(`/set-invites/${encodeURIComponent(token)}/join`, { method: "POST" }),
    /** A segment (issue #887): empty at the end, or starting at an item. */
    addSetSegment: (setlistId: string, data: z.input<typeof AddSetSegmentSchema>) => request<SetlistDetail>(`/setlists/${setlistId}/segments`, { method: "POST", body: JSON.stringify(data) }),
    /** The teams a segment of the set may be given to, for who edits the set. */
    listSetSegmentTeams: (setlistId: string) => request<{ id: string; name: string }[]>(`/setlists/${setlistId}/segment-teams`),
    updateSetSegment: (setlistId: string, segmentId: string, data: z.input<typeof UpdateSetSegmentSchema>) => request<SetlistDetail>(`/setlists/${setlistId}/segments/${segmentId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** Its items stay, in the segment above. */
    removeSetSegment: (setlistId: string, segmentId: string) => request<SetlistDetail>(`/setlists/${setlistId}/segments/${segmentId}`, { method: "DELETE" }),
    /** Items' ids, with the segments' among them where they start (setRows()). */
    reorderSetlistItems: (setlistId: string, itemIds: string[]) =>
      request<SetlistDetail>(`/setlists/${setlistId}/items/order`, { method: "PUT", body: JSON.stringify({ itemIds }) }),
  };
}

import type { BulkUploadFileMatch } from "../../bulk-upload-matching/index.js";
import type { SongInfoField } from "../../metadata/proposals.js";
import type { ApplySongInfoRefreshRequest, ConvertSongbookSheetsRequest, StartSongInfoRefreshRequest } from "../../requests/songbooks.js";
import type { BulkUploadCommitResult, BulkUploadContentType, CreateSongbookCatalogInput, CreateSongbookInput, ImportSongbookFromCatalogInput, SongInfoRefreshView, SongbookSheetCharts, SongbookSheetConversions, SongbookSheets, SongbookCatalogDetail, SongbookCatalogEntry, SongbookCatalogEntryInput, SongbookCatalogImportResult, SongbookCatalogLibrary, SongbookCatalogSummary, SongbookDetail, SongbookEntry, SongbookEntryHit, SongbookGiveResult, SongbookSong, SongbookSongInfo, SongbookSummary, UpdateSongbookCatalogInput, UpdateSongbookInput } from "../types/songbooks.js";
import type { ShareByName, ShareTarget } from "../types/song-sharing.js";
import { shareTargetPath, type EndpointContext } from "./context.js";

export function songbooksEndpoints({ request, baseUrl, getToken, failed }: EndpointContext) {
  return {
    listSongbooks: () => request<SongbookSummary[]>("/songbooks"),
    createSongbook: (data: CreateSongbookInput) =>
      request<SongbookSummary>("/songbooks", { method: "POST", body: JSON.stringify(data) }),
    getSongbook: (songbookId: string) => request<SongbookDetail>(`/songbooks/${songbookId}`),
    /** Its songs as the Library lists them, with key, tempo, time signature, length and the viewer's star (issue #440). */
    getSongbookSongs: (songbookId: string) => request<{ songs: SongbookSong[] }>(`/songbooks/${songbookId}/songs`),
    /** Its songs with their details, to edit in place (issue #353). */
    getSongbookSongInfo: (songbookId: string) => request<SongbookSongInfo[]>(`/songbooks/${songbookId}/song-info`),
    /** Its songs looked up again at the providers, by the Worker (issue #353): the running one if there is. */
    startSongInfoRefresh: (songbookId: string, data: StartSongInfoRefreshRequest = {}) =>
      request<SongInfoRefreshView>(`/songbooks/${songbookId}/song-info/refreshes`, { method: "POST", body: JSON.stringify(data) }),
    /** The latest refresh, or null. */
    latestSongInfoRefresh: (songbookId: string) => request<{ refresh: SongInfoRefreshView | null }>(`/songbooks/${songbookId}/song-info/refreshes/latest`),
    getSongInfoRefresh: (songbookId: string, refreshId: string) => request<SongInfoRefreshView>(`/songbooks/${songbookId}/song-info/refreshes/${refreshId}`),
    applySongInfoRefresh: (songbookId: string, refreshId: string, data: ApplySongInfoRefreshRequest) =>
      request<{ applied: { songVersionId: string; fields: SongInfoField[] }[]; refused: string[] }>(`/songbooks/${songbookId}/song-info/refreshes/${refreshId}/apply`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    updateSongbook: (songbookId: string, data: UpdateSongbookInput) =>
      request<SongbookSummary>(`/songbooks/${songbookId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** A section's picture (issue #1075), then named by the section's `image` when the sections are saved. */
    uploadSectionImage: (owner: "songbooks" | "songbook-catalogs", id: string, file: Blob, filename = "picture") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<{ image: string }>(`/${owner}/${id}/section-images`, { method: "POST", body: form });
    },
    deleteSongbook: (songbookId: string) => request<void>(`/songbooks/${songbookId}`, { method: "DELETE" }),
    importSongbookFromCatalog: (data: ImportSongbookFromCatalogInput) =>
      request<SongbookSummary>("/songbooks/import-from-catalog", { method: "POST", body: JSON.stringify(data) }),
    getSongbookCatalogLibrary: (catalogId: string) => request<SongbookCatalogLibrary>(`/songbooks/from-catalog/${catalogId}`),
    materializeSongbookCatalogEntry: (songbookId: string, catalogEntryId: string) =>
      request<SongbookEntry>(`/songbooks/${songbookId}/catalog-entries/${catalogEntryId}/materialize`, {
        method: "POST",
      }),
    /**
     * `teamAccess`: one's own personal song into a team's songbook, shared with the team or moved to it (issue #340);
     * `organizationAccess`: a song one can change into an organisation's songbook, listed or given to it (#620).
     */
    addSongbookEntry: (songbookId: string, songVersionId: string, entryCode?: string, teamAccess?: "share" | "move", organizationAccess?: "list" | "give") =>
      request<SongbookEntry>(`/songbooks/${songbookId}/entries`, {
        method: "POST",
        body: JSON.stringify({ songVersionId, entryCode, ...(teamAccess && { teamAccess }), ...(organizationAccess && { organizationAccess }) }),
      }),
    /** The teams whose admins edit an organisation's songbook (issue #620), for its admins. */
    setSongbookEditorTeams: (songbookId: string, teamIds: string[]) => request<SongbookDetail>(`/songbooks/${songbookId}/editor-teams`, { method: "PUT", body: JSON.stringify({ teamIds }) }),
    previewBulkUpload: (songbookId: string, filenames: string[], type?: BulkUploadContentType) =>
      request<BulkUploadFileMatch[]>(`/songbooks/${songbookId}/bulk-upload/preview`, {
        method: "POST",
        body: JSON.stringify({ filenames, ...(type && { type }) }),
      }),
    commitBulkUpload: (songbookId: string, type: BulkUploadContentType, files: File[], part: { bulkUploadId?: string; more?: boolean } = {}) => {
      const form = new FormData();
      form.append("type", type);
      if (part.bulkUploadId) form.append("bulkUploadId", part.bulkUploadId);
      if (part.more) form.append("more", "true");
      for (const file of files) form.append("files", file);
      return request<BulkUploadCommitResult>(`/songbooks/${songbookId}/bulk-upload`, {
        method: "POST",
        body: form,
      });
    },
    /** Its converted sheets and how many places each has to check (issue #1057). */
    /** Its PDFs made into sheet music at once (issue #1086): what there is to convert and how far it is, asking for them, and stopping those not sent yet. */
    getSongbookSheetConversions: (songbookId: string) => request<SongbookSheetConversions>(`/songbooks/${songbookId}/sheet-conversions`),
    convertSongbookSheets: (songbookId: string, which: ConvertSongbookSheetsRequest["which"]) =>
      request<SongbookSheetConversions>(`/songbooks/${songbookId}/sheet-conversions`, { method: "POST", body: JSON.stringify({ which }) }),
    stopSongbookSheetConversions: (songbookId: string) => request<SongbookSheetConversions>(`/songbooks/${songbookId}/sheet-conversions`, { method: "DELETE" }),
    /** Its songs' charts from their sheet music (issue #1099): what there is to make, making them, stopping, and taking the last ones back. */
    getSongbookSheetCharts: (songbookId: string) => request<SongbookSheetCharts>(`/songbooks/${songbookId}/sheet-charts`),
    makeSongbookSheetCharts: (songbookId: string) => request<SongbookSheetCharts>(`/songbooks/${songbookId}/sheet-charts`, { method: "POST" }),
    stopSongbookSheetCharts: (songbookId: string) => request<SongbookSheetCharts>(`/songbooks/${songbookId}/sheet-charts`, { method: "DELETE" }),
    undoSongbookSheetCharts: (songbookId: string) => request<SongbookSheetCharts>(`/songbooks/${songbookId}/sheet-charts/undo`, { method: "POST" }),
    getSongbookSheets: (songbookId: string) => request<SongbookSheets>(`/songbooks/${songbookId}/sheets`),
    removeSongbookEntry: (songbookId: string, entryId: string) =>
      request<void>(`/songbooks/${songbookId}/entries/${entryId}`, { method: "DELETE" }),
    listSongbookCatalogs: () => request<SongbookCatalogSummary[]>("/songbook-catalogs"),
    getSongbookCatalog: (catalogId: string) => request<SongbookCatalogDetail>(`/songbook-catalogs/${catalogId}`),
    createSongbookCatalog: (data: CreateSongbookCatalogInput) =>
      request<SongbookCatalogSummary>("/songbook-catalogs", { method: "POST", body: JSON.stringify(data) }),
    updateSongbookCatalog: (catalogId: string, data: UpdateSongbookCatalogInput) =>
      request<SongbookCatalogSummary>(`/songbook-catalogs/${catalogId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    deleteSongbookCatalog: (catalogId: string) =>
      request<void>(`/songbook-catalogs/${catalogId}`, { method: "DELETE" }),
    addSongbookCatalogEntry: (catalogId: string, data: SongbookCatalogEntryInput & { entryCode: string; title: string }) =>
      request<SongbookCatalogEntry>(`/songbook-catalogs/${catalogId}/entries`, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    /** Changes only the fields given. */
    updateSongbookCatalogEntry: (catalogId: string, entryId: string, data: SongbookCatalogEntryInput) =>
      request<SongbookCatalogEntry>(`/songbook-catalogs/${catalogId}/entries/${entryId}`, {
        method: "PATCH",
        body: JSON.stringify(data),
      }),
    removeSongbookCatalogEntry: (catalogId: string, entryId: string) =>
      request<void>(`/songbook-catalogs/${catalogId}/entries/${entryId}`, { method: "DELETE" }),
    /** A CSV or JSON catalogue file (see docs/songbook-catalog-format.md); `dryRun` previews. */
    importSongbookCatalogEntries: (
      catalogId: string,
      file: { content: string; filename?: string; mode?: "merge" | "replace"; dryRun?: boolean },
    ) =>
      request<SongbookCatalogImportResult>(`/songbook-catalogs/${catalogId}/entries/import`, {
        method: "POST",
        body: JSON.stringify(file),
      }),
    /** A new catalogue, details and entries, from a JSON export. */
    createSongbookCatalogFromFile: (file: { content: string; filename?: string }) =>
      request<{ catalog: SongbookCatalogSummary; import: SongbookCatalogImportResult }>("/songbook-catalogs/import", {
        method: "POST",
        body: JSON.stringify(file),
      }),
    exportSongbookCatalog: async (catalogId: string, format: "csv" | "json"): Promise<Blob> => {
      const token = await getToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetch(`${baseUrl}/songbook-catalogs/${catalogId}/export?format=${format}`, { headers });
      if (!response.ok) throw await failed(response);
      return response.blob();
    },
    /** Entries by number (issue #213): exactly it, then starting with it, then containing it; `more` for Show more. */
    /** Songbook entries by reference ("HY 42", "42"); `addableTo` a set's id, for the songs that can go in it (issue #328). */
    searchSongbookEntries: (q: string, more = false, addableTo?: string) =>
      request<SongbookEntryHit[]>(`/songbook-entries?q=${encodeURIComponent(q)}${more ? "&more=true" : ""}${addableTo ? `&addableTo=${encodeURIComponent(addableTo)}` : ""}`),
    getSongbookShares: (songbookId: string) => request<ShareByName[]>(`/songbooks/${songbookId}/shares`),
    /** With a person or team, to view or edit; with an organisation (issue #620), to view only. */
    shareSongbook: (songbookId: string, to: ShareTarget, canEdit: boolean) => request<ShareByName[]>(`/songbooks/${songbookId}/shares/${shareTargetPath(to)}`, { method: "PUT", body: JSON.stringify({ canEdit }) }),
    unshareSongbook: (songbookId: string, to: ShareTarget) => request<ShareByName[]>(`/songbooks/${songbookId}/shares/${shareTargetPath(to)}`, { method: "DELETE" }),
    /** Makes a personal or team songbook an organisation's (issue #620), for one of its admins: its owner's songs in it moved there or kept. */
    giveSongbookToOrganization: (songbookId: string, organizationId: string, songs: "move" | "keep") =>
      request<{ moved: number }>(`/songbooks/${songbookId}/give-to-organization`, { method: "POST", body: JSON.stringify({ organizationId, songs }) }),
    /** Makes a personal songbook a team's (issue #211), for one of its admins: the giver's own songs in it moved to the team, or shared with it. */
    giveSongbookToTeam: (songbookId: string, teamId: string, songs: "move" | "share") =>
      request<SongbookGiveResult>(`/songbooks/${songbookId}/give-to-team`, { method: "POST", body: JSON.stringify({ teamId, songs }) }),
    /** Takes a songbook shared with you out of your songbooks. */
    leaveSharedSongbook: (songbookId: string) => request<void>(`/songbooks/${songbookId}/shares/users/me`, { method: "DELETE" }),
  };
}

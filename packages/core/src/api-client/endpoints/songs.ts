import type { SheetConversions } from "../types/songbooks.js";
import type { ArrangementDocumentV2, ChartPreferences } from "../../schemas/arrangement-document-v2.js";
import type { WaveformWire } from "../../waveform/index.js";
import type { MetadataMatch } from "../../schemas/metadata.js";
import type { MusicBrainzWorkMatch } from "../../schemas/musicbrainz.js";
import type { ChordContent, ChordSong } from "../../song-provider/find-chords.js";
import type { StemPart } from "../../stems/index.js";
import type { SectionProgression } from "../../chords/progressions.js";
import type { CorrectSheetRequest, ReviewSheetRequest } from "../../requests/files.js";
import type { SheetReport } from "../../sheet-report/index.js";
import type { CuePoint } from "../../recording/cues.js";
import type { CreateNoteRequest, UpdateNoteRequest } from "../../requests/notes.js";
import type { AnalyseRecordingRequest, StemSeparationParts } from "../../requests/stem-separation.js";
import type { CreateSongLinkRequest } from "../../requests/song-links.js";
import type { LinkRelatedSongRequest, LinkRepeatsRequest } from "../../requests/songs.js";
import type { ArrangementDetail, ArrangementSummary, ChartReading, ChordShapeChoice, CustomInstrument } from "../types/charts.js";
import type { Attachment, AttachmentAudience, AttachmentType, AttachmentVisibility, RecordingDetails, StemSeparation, StemSeparations } from "../types/files.js";
import type { SongNote, SongNotes } from "../types/notes.js";
import type { SongPublication, SongRevisionDetail, SongRevisionEntry, Submission, Suggestion, SuggestionDetail } from "../types/song-changes.js";
import type { SongMoveResult, SongOrganizationShare, SongShare, SongTeamShare } from "../types/song-sharing.js";
import type { ArtistCount, TagCount, ArtistDetail, ArtworkCandidate, BinnedSong, CreateSongVersionInput, CreditSuggestion, LibraryHome, LinkCandidate, LinkSearchServices, ListSongVersionsQuery, MetadataSearchResult, SmartList, SmartListFilters, SongLink, SongMatch, SongNeighbors, SongOwnershipRequest, SongPage, SongRepeat, SongCatalogCopies, MergeableSong, SongToMerge, SongUsage, SongVersionDetail, SongVersionLink, SongVersionSongbookMembership, SongVersionSummary, StreamingLinkType, Tag, UpdateSongVersionInput, WorkDetail } from "../types/songs.js";
import type { EndpointContext } from "./context.js";

export function songsEndpoints({ request, baseUrl, getToken, failed, fetchRetrying }: EndpointContext) {
  return {
    getWork: (workId: string) => request<WorkDetail>(`/works/${workId}`),
    /** Links another song to this one as a related song (issue #557); answers this song's Work. */
    linkRelatedSong: (songVersionId: string, body: LinkRelatedSongRequest) =>
      request<WorkDetail>(`/song-versions/${songVersionId}/related`, { method: "POST", body: JSON.stringify(body) }),
    /** Unlinks a related song: it becomes a song on its own again; answers this song's Work. */
    unlinkRelatedSong: (songVersionId: string, otherId: string) =>
      request<WorkDetail>(`/song-versions/${songVersionId}/related/${otherId}`, { method: "DELETE" }),
    listSongVersions: (query: ListSongVersionsQuery = {}) => {
      const params = new URLSearchParams(
        Object.entries(query)
          .filter(([, value]) => value !== undefined && value !== "")
          .map(([key, value]) => [key, String(value)]),
      );
      return request<SongPage>(`/song-versions${params.size ? `?${params}` : ""}`);
    },
    getLibraryHome: () => request<LibraryHome>("/library/home"),
    getArtworkCandidates: (songVersionId: string) => request<ArtworkCandidate[]>(`/song-versions/${songVersionId}/artwork/candidates`),
    setArtwork: (songVersionId: string, url: string) => request<void>(`/song-versions/${songVersionId}/artwork`, { method: "PUT", body: JSON.stringify({ url }) }),
    clearArtwork: (songVersionId: string) => request<void>(`/song-versions/${songVersionId}/artwork`, { method: "DELETE" }),
    /**
     * A PDF's or a picture's chart read by the server (issue #124), when the
     * device can't: the file goes to a background job, followed by its id.
     */
    readChartFile: (file: Blob, filename = "chart") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<{ id: string }>("/chart-reading", { method: "POST", body: form });
    },
    chartReading: (id: string) => request<ChartReading>(`/chart-reading/${encodeURIComponent(id)}`),
    /** An image of the editor's own for the song (issue #88). */
    uploadArtwork: (songVersionId: string, file: Blob, filename = "artwork") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<void>(`/song-versions/${songVersionId}/artwork/upload`, { method: "POST", body: form });
    },
    /** The songs before and after one in a list of the library, searched and filtered as `query` says (issue #84). */
    getSongNeighbors: (songVersionId: string, query: ListSongVersionsQuery = {}) => {
      const params = new URLSearchParams(
        Object.entries(query)
          .filter(([key, value]) => value !== undefined && value !== "" && key !== "page" && key !== "pageSize")
          .map(([key, value]) => [key, String(value)]),
      );
      return request<SongNeighbors>(`/song-versions/${songVersionId}/neighbors${params.size ? `?${params}` : ""}`);
    },
    /** The user opened the song (Recently viewed, and their teams' Popular). */
    recordSongView: (songVersionId: string) => request<void>(`/song-versions/${songVersionId}/views`, { method: "POST" }),
    setFavorite: (songVersionId: string, on: boolean) => request<void>(`/song-versions/${songVersionId}/favorite`, { method: on ? "PUT" : "DELETE" }),
    tagCounts: () => request<TagCount[]>("/song-versions/tags"),
    listArtists: (q?: string) => request<ArtistCount[]>(`/song-versions/artists${q?.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`),
    getArtist: (name: string) => request<ArtistDetail>(`/artists/detail?${new URLSearchParams({ name })}`),
    /** Asks the providers about them: once for anyone, again (`force`) for admins. */
    lookUpArtist: (name: string, force = false) => request<ArtistDetail>("/artists/lookup", { method: "POST", body: JSON.stringify({ name, force }) }),
    uploadArtistPicture: (name: string, file: Blob, filename = "artist.webp") => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<void>(`/artists/picture?${new URLSearchParams({ name })}`, { method: "POST", body: form });
    },
    removeArtistPicture: (name: string) => request<void>(`/artists/picture?${new URLSearchParams({ name })}`, { method: "DELETE" }),
    /** An empty text removes the bio written here. */
    saveArtistBio: (name: string, language: string, text: string) =>
      request<void>("/artists/bio", { method: "PUT", body: JSON.stringify({ name, language, text }) }),
    /** An artist's names (issue #512): the one shown and the others; admins only. */
    saveArtistNames: (name: string, main: string, otherNames: string[]) =>
      request<ArtistDetail>("/artists/names", { method: "PUT", body: JSON.stringify({ name, main, otherNames }) }),
    listSmartLists: () => request<SmartList[]>("/smart-lists"),
    createSmartList: (name: string, filters: SmartListFilters) => request<SmartList>("/smart-lists", { method: "POST", body: JSON.stringify({ name, filters }) }),
    updateSmartList: (id: string, change: { name?: string; filters?: SmartListFilters }) =>
      request<SmartList>(`/smart-lists/${id}`, { method: "PATCH", body: JSON.stringify(change) }),
    deleteSmartList: (id: string) => request<void>(`/smart-lists/${id}`, { method: "DELETE" }),
    /** `ownSongCount`: theirs and their teams' (left out by an older API). */
    getSongStats: () => request<{ songCount: number; artistCount: number; ownSongCount?: number; favoriteCount?: number; binCount?: number }>("/song-versions/stats"),
    getSongVersion: (songVersionId: string) => request<SongVersionDetail>(`/song-versions/${songVersionId}`),
    getSongVersionSongbooks: (songVersionId: string) =>
      request<SongVersionSongbookMembership[]>(`/song-versions/${songVersionId}/songbooks`),
    /** The same song elsewhere (issue #1039): other owners' copies of its catalogue numbers. */
    getSongCatalogCopies: (songVersionId: string) => request<SongCatalogCopies>(`/song-versions/${songVersionId}/copies`),
    listAttachments: (songVersionId: string) => request<Attachment[]>(`/song-versions/${songVersionId}/attachments`),
    /** The waveforms of the song's audio files, as far as the server has them (issue #388): see readWaveform. */
    listWaveforms: (songVersionId: string) => request<WaveformWire[]>(`/song-versions/${songVersionId}/attachments/waveforms`),
    /** A file of your own on the song; only you see it unless `audience` says otherwise (issue #72). */
    uploadAttachment: (songVersionId: string, type: AttachmentType, file: File, stemPart?: StemPart | null, audience?: AttachmentAudience, recording?: RecordingDetails) => {
      const form = new FormData();
      form.append("type", type);
      if (stemPart) form.append("stemPart", stemPart);
      if (audience) form.append("visibility", audience.visibility);
      if (audience?.teamId) form.append("teamId", audience.teamId);
      for (const [field, value] of Object.entries(recording ?? {})) if (value !== null && value !== undefined) form.append(field, String(value));
      form.append("file", file);
      return request<Attachment>(`/song-versions/${songVersionId}/attachments`, { method: "POST", body: form });
    },
    /** An audio file's part (a stem) and its recording's key and tempo, a printed file's instrument and written key (issue #34); what's left out stays, null clears. */
    updateAttachment: (
      songVersionId: string,
      attachmentId: string,
      change: { stemPart?: StemPart | null; visibility?: AttachmentVisibility; teamId?: string | null } & { [K in Exclude<keyof RecordingDetails, "process" | "otherTake">]?: RecordingDetails[K] | null } & { otherTake?: boolean; cuePoints?: CuePoint[] | null; locked?: boolean; confirmDetected?: true; recordingBeatShift?: { seconds?: number; beats?: number }; instrument?: string | null; writtenKey?: string | null },
    ) => request<Attachment>(`/song-versions/${songVersionId}/attachments/${attachmentId}`, { method: "PATCH", body: JSON.stringify(change) }),
    /** Cleans up an audio file afterwards (issue #132): RNNoise on a voice, its level, its noise - in the background, back as Opus. */
    processAttachment: (songVersionId: string, attachmentId: string, steps: ("voice" | "level" | "noise")[]) =>
      request<Attachment>(`/song-versions/${songVersionId}/attachments/${attachmentId}/process`, { method: "POST", body: JSON.stringify({ steps }) }),
    /** Plays this take of its part (issue #127), instead of `instead` (kept as another take) if given; answers the song's files. */
    useTake: (songVersionId: string, attachmentId: string, instead: string | null = null) =>
      request<Attachment[]>(`/song-versions/${songVersionId}/attachments/${attachmentId}/use-take`, { method: "POST", body: JSON.stringify({ instead }) }),
    /** A recording asked for a team you run (issue #728): given to the team (accept), or left as its uploader had it. */
    answerRecordingAsk: (songVersionId: string, attachmentId: string, accept: boolean) =>
      request<Attachment>(`/song-versions/${songVersionId}/attachments/${attachmentId}/team-ask`, { method: "POST", body: JSON.stringify({ accept }) }),
    deleteAttachment: (songVersionId: string, attachmentId: string) =>
      request<void>(`/song-versions/${songVersionId}/attachments/${attachmentId}`, { method: "DELETE" }),
    /** What the converter that made a sheet said of it (issue #1057): 404 for a file without a report. */
    getSheetReport: (songVersionId: string, attachmentId: string) => request<SheetReport & { /** How many saved corrections can be taken back. */ undo: number }>(`/song-versions/${songVersionId}/attachments/${attachmentId}/sheet-report`),
    /** Marks a converted sheet's places as looked at, or the whole song (issue #1054); answers its report. */
    reviewSheet: (songVersionId: string, attachmentId: string, review: ReviewSheetRequest) =>
      request<SheetReport>(`/song-versions/${songVersionId}/attachments/${attachmentId}/sheet-report`, { method: "PATCH", body: JSON.stringify(review) }),
    /** The sheet as it was before the corrections saved last: a new file in its place. */
    undoSheet: (songVersionId: string, attachmentId: string, revision: number) => request<Attachment>(`/song-versions/${songVersionId}/attachments/${attachmentId}/sheet-corrections/undo`, { method: "POST", body: JSON.stringify({ revision }) }),
    /** Corrects a converted sheet; answers the corrected file, with an id of its own. SHEET_CHANGED (409) when someone else did meanwhile. */
    correctSheet: (songVersionId: string, attachmentId: string, corrections: CorrectSheetRequest) =>
      request<Attachment>(`/song-versions/${songVersionId}/attachments/${attachmentId}/sheet-corrections`, { method: "POST", body: JSON.stringify(corrections) }),
    /** The file; `onProgress` hears each chunk as it arrives (bytes so far, and the size if the server says). */
    downloadAttachment: async (
      songVersionId: string,
      attachmentId: string,
      onProgress?: (received: number, total: number | null) => void,
    ): Promise<Blob> => {
      const token = await getToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetchRetrying(`${baseUrl}/song-versions/${songVersionId}/attachments/${attachmentId}/download`, { headers });
      if (!response.ok) throw await failed(response);
      if (!onProgress || !response.body) return response.blob();
      const total = Number(response.headers.get("Content-Length")) || null;
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.byteLength;
        onProgress(received, total);
      }
      return new Blob(chunks as BlobPart[], { type: response.headers.get("Content-Type") ?? undefined });
    },
    /** A lossless upload's original, as FLAC (issue #182), when one was kept (`original` on the file). */
    downloadAttachmentOriginal: async (songVersionId: string, attachmentId: string): Promise<Blob> => {
      const token = await getToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetchRetrying(`${baseUrl}/song-versions/${songVersionId}/attachments/${attachmentId}/original`, { headers });
      if (!response.ok) throw await failed(response);
      return response.blob();
    },
    /**
     * A short-lived link to the file (issue #33), for an <audio src> that
     * streams and seeks without the Bearer token. Ask again once it expires.
     */
    getAttachmentLink: async (songVersionId: string, attachmentId: string): Promise<{ url: string; expiresAt: string }> => {
      const { path, expiresAt } = await request<{ path: string; expiresAt: string }>(`/song-versions/${songVersionId}/attachments/${attachmentId}/link`, { method: "POST" });
      return { url: `${baseUrl}${path}`, expiresAt };
    },
    /**
     * A resized WebP rendition of an image attachment. `width` snaps up to
     * one of 32-2048 on the server, and images are never enlarged.
     */
    getAttachmentImage: async (songVersionId: string, attachmentId: string, width: number): Promise<Blob> => {
      const token = await getToken();
      const headers = new Headers();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const response = await fetch(
        `${baseUrl}/song-versions/${songVersionId}/attachments/${attachmentId}/image?w=${width}`,
        { headers },
      );
      if (!response.ok) throw await failed(response);
      return response.blob();
    },
    listArrangements: (songVersionId: string) => request<ArrangementSummary[]>(`/song-versions/${songVersionId}/arrangements`),
    /** A new arrangement: the song's order to start with, or a copy of `copyFromId`; a team's when `teamId` is given. */
    createArrangement: (songVersionId: string, data: { name: string; description?: string | null; instrumentation?: string | null; teamId?: string; copyFromId?: string }) =>
      request<ArrangementDetail>(`/song-versions/${songVersionId}/arrangements`, { method: "POST", body: JSON.stringify(data) }),
    getArrangement: (arrangementId: string) => request<ArrangementDetail>(`/arrangements/${arrangementId}`),
    /** Omitted fields are left alone; `updatedAt` (as loaded) refuses a save over a newer one (409). */
    updateArrangement: (
      arrangementId: string,
      data: { name?: string; description?: string | null; instrumentation?: string | null; document?: ArrangementDocumentV2; isTeamDefault?: boolean; linkId?: string | null; multitrackId?: string | null; updatedAt?: string },
    ) => request<ArrangementDetail>(`/arrangements/${arrangementId}`, { method: "PATCH", body: JSON.stringify(data) }),
    markArrangementReviewed: (arrangementId: string) => request<ArrangementDetail>(`/arrangements/${arrangementId}/reviewed`, { method: "POST" }),
    deleteArrangement: (arrangementId: string) => request<void>(`/arrangements/${arrangementId}`, { method: "DELETE" }),
    /** Songs whose chords go like `q` ("1 5 6m 4"), in any key (issue #204). */
    searchProgressions: (q: string) =>
      request<{ query: string[] | null; songs: (SongVersionSummary & { sections: SectionProgression[] })[] }>(`/progressions/search?q=${encodeURIComponent(q)}`),
    /** A song's progressions, and the songs that move most like it (issue #204). */
    getSongProgressions: (songVersionId: string) =>
      request<{ sections: SectionProgression[]; similar: (SongVersionSummary & { score: number; shared: string[] })[] }>(`/progressions/songs/${songVersionId}`),
    /** The shapes this player chose for the song's chords (issue #207). */
    getChordShapeChoices: (songVersionId: string) => request<ChordShapeChoice[]>(`/song-versions/${songVersionId}/chord-shapes`),
    /** Keeps a shape for a chord of the song (frets null: back to the usual one); all of the song's choices back. */
    chooseChordShape: (songVersionId: string, choice: { instrument: "guitar" | "ukulele" | "piano"; tuning: string; chord: string; frets: string | null }) =>
      request<ChordShapeChoice[]>(`/song-versions/${songVersionId}/chord-shapes`, { method: "PUT", body: JSON.stringify(choice) }),
    getChartPreferences: (songVersionId: string, arrangementId?: string | null) =>
      request<ChartPreferences>(`/chart-preferences?songVersionId=${songVersionId}${arrangementId ? `&arrangementId=${arrangementId}` : ""}`),
    saveChartPreferences: (songVersionId: string, arrangementId: string | null, preferences: Partial<ChartPreferences>) =>
      request<ChartPreferences>("/chart-preferences", { method: "PUT", body: JSON.stringify({ songVersionId, arrangementId, preferences }) }),
    /** The notes one sees on a song (issue #256), opened in a set or not, and where a new one may go. */
    getSongNotes: (songVersionId: string, context: { setlistId?: string; songbookId?: string } = {}) => {
      const query = new URLSearchParams(Object.entries(context).filter((entry): entry is [string, string] => !!entry[1]));
      return request<SongNotes>(`/song-versions/${songVersionId}/notes${query.size ? `?${query}` : ""}`);
    },
    createNote: (body: CreateNoteRequest) => request<SongNote>("/notes", { method: "POST", body: JSON.stringify(body) }),
    updateNote: (noteId: string, body: UpdateNoteRequest) => request<SongNote>(`/notes/${noteId}`, { method: "PATCH", body: JSON.stringify(body) }),
    deleteNote: (noteId: string) => request<void>(`/notes/${noteId}`, { method: "DELETE" }),
    replyToNote: (noteId: string, content: string) => request<SongNote>(`/notes/${noteId}/replies`, { method: "POST", body: JSON.stringify({ content }) }),
    updateNoteReply: (noteId: string, replyId: string, content: string) =>
      request<SongNote>(`/notes/${noteId}/replies/${replyId}`, { method: "PATCH", body: JSON.stringify({ content }) }),
    deleteNoteReply: (noteId: string, replyId: string) => request<SongNote>(`/notes/${noteId}/replies/${replyId}`, { method: "DELETE" }),
    listOwnershipRequests: () => request<SongOwnershipRequest[]>("/ownership-requests"),
    acceptOwnershipRequest: (requestId: string) => request<void>(`/ownership-requests/${requestId}/accept`, { method: "POST" }),
    declineOwnershipRequest: (requestId: string) => request<void>(`/ownership-requests/${requestId}/decline`, { method: "POST" }),
    createSongVersion: (data: CreateSongVersionInput) =>
      request<SongVersionSummary>("/song-versions", { method: "POST", body: JSON.stringify(data) }),
    updateSongVersion: (songVersionId: string, data: UpdateSongVersionInput) =>
      request<SongVersionDetail>(`/song-versions/${songVersionId}`, { method: "PATCH", body: JSON.stringify(data) }),
    /** Puts the song in the bin (issue #340): back with restoreSong, gone for good after 30 days. */
    deleteSongVersion: (songVersionId: string) =>
      request<void>(`/song-versions/${songVersionId}`, { method: "DELETE" }),
    /** Where the song is used beyond its owner, before deleting it (issue #340). */
    getSongUsage: (songVersionId: string) => request<SongUsage>(`/song-versions/${songVersionId}/usage`),
    /** Songs that look like this one, among those one could merge it with (issue #1034). */
    listSongDuplicates: (songVersionId: string) => request<MergeableSong[]>(`/song-versions/${songVersionId}/duplicates`),
    /** Both songs, with what's on each and what keeping it would do. */
    previewSongMerge: (songVersionId: string, otherId: string) => request<[SongToMerge, SongToMerge]>(`/song-versions/${songVersionId}/merge/${otherId}`),
    /** Everything on the song moves to `intoId`, then it's deleted: can't be undone. */
    mergeSong: (songVersionId: string, intoId: string) => request<{ id: string }>(`/song-versions/${songVersionId}/merge`, { method: "POST", body: JSON.stringify({ intoId }) }),
    listSongBin: () => request<BinnedSong[]>("/song-bin"),
    restoreSong: (songVersionId: string) => request<void>(`/song-bin/${songVersionId}/restore`, { method: "POST" }),
    deleteSongForGood: (songVersionId: string) => request<void>(`/song-bin/${songVersionId}`, { method: "DELETE" }),
    /** A change to a catalogue song, made as the song editor would save it, for a reviewer to accept (issue #74). */
    suggestChange: (songVersionId: string, data: UpdateSongVersionInput & { message?: string }) =>
      request<Suggestion>(`/song-versions/${songVersionId}/suggestions`, { method: "POST", body: JSON.stringify(data) }),
    /** Your own suggestions on a song. */
    listSongSuggestions: (songVersionId: string) => request<Suggestion[]>(`/song-versions/${songVersionId}/suggestions`),
    /** The open suggestions on a song you review (issue #754). */
    listSongSuggestionsToReview: (songVersionId: string) => request<Suggestion[]>(`/song-versions/${songVersionId}/suggestions/to-review`),
    /** SUGGESTIONS_PAGE at a time; the next page is `after` the last one's ID (issue #789). */
    listSuggestions: (state: "open" | "closed" = "open", after?: string) => request<Suggestion[]>(`/suggestions?state=${state}${after ? `&after=${encodeURIComponent(after)}` : ""}`),
    getSuggestion: (id: string) => request<SuggestionDetail>(`/suggestions/${id}`),
    acceptSuggestion: (id: string, notes?: string) =>
      request<Suggestion>(`/suggestions/${id}/accept`, { method: "POST", body: JSON.stringify({ notes }) }),
    declineSuggestion: (id: string, notes: string) =>
      request<Suggestion>(`/suggestions/${id}/decline`, { method: "POST", body: JSON.stringify({ notes }) }),
    withdrawSuggestion: (id: string) => request<Suggestion>(`/suggestions/${id}/withdraw`, { method: "POST" }),
    getSongShares: (songVersionId: string) => request<SongShare[]>(`/song-versions/${songVersionId}/shares`),
    shareSong: (songVersionId: string, userId: string, canEdit: boolean) =>
      request<SongShare[]>(`/song-versions/${songVersionId}/shares/${userId}`, { method: "PUT", body: JSON.stringify({ canEdit }) }),
    unshareSong: (songVersionId: string, userId: string) => request<void>(`/song-versions/${songVersionId}/shares/${userId}`, { method: "DELETE" }),
    /** The teams a song is shared with (issue #331). */
    getSongTeamShares: (songVersionId: string) => request<SongTeamShare[]>(`/song-versions/${songVersionId}/shares/teams`),
    shareSongWithTeam: (songVersionId: string, teamId: string, canEdit: boolean) =>
      request<SongTeamShare[]>(`/song-versions/${songVersionId}/shares/teams/${teamId}`, { method: "PUT", body: JSON.stringify({ canEdit }) }),
    unshareSongWithTeam: (songVersionId: string, teamId: string) => request<SongTeamShare[]>(`/song-versions/${songVersionId}/shares/teams/${teamId}`, { method: "DELETE" }),
    /** The organisations a song is shared with (issue #350), to view. */
    getSongOrganizationShares: (songVersionId: string) => request<SongOrganizationShare[]>(`/song-versions/${songVersionId}/shares/organizations`),
    shareSongWithOrganization: (songVersionId: string, organizationId: string) =>
      request<SongOrganizationShare[]>(`/song-versions/${songVersionId}/shares/organizations/${organizationId}`, { method: "PUT" }),
    unshareSongWithOrganization: (songVersionId: string, organizationId: string) =>
      request<SongOrganizationShare[]>(`/song-versions/${songVersionId}/shares/organizations/${organizationId}`, { method: "DELETE" }),
    /** Makes a personal song a team's (issue #331): at once for one of its admins, else offered to its admins. */
    moveSongToTeam: (songVersionId: string, teamId: string) => request<SongMoveResult>(`/song-versions/${songVersionId}/move-to-team`, { method: "POST", body: JSON.stringify({ teamId }) }),
    /** Takes a song shared with you out of your library. */
    leaveSharedSong: (songVersionId: string) => request<void>(`/song-versions/${songVersionId}/shares/me`, { method: "DELETE" }),
    getSongHistory: (songVersionId: string) => request<SongRevisionEntry[]>(`/song-versions/${songVersionId}/history`),
    /** Its sections that repeat an earlier one (issue #231), for its editors. */
    getSongRepeats: (songVersionId: string) => request<{ revision: number; repeats: SongRepeat[] }>(`/song-versions/${songVersionId}/repeats`),
    linkSongRepeats: (songVersionId: string, data: LinkRepeatsRequest) =>
      request<{ linked: number; revision: number }>(`/song-versions/${songVersionId}/repeats`, { method: "POST", body: JSON.stringify(data) }),
    getSongRevision: (songVersionId: string, revisionId: string) =>
      request<SongRevisionDetail>(`/song-versions/${songVersionId}/history/${revisionId}`),
    restoreSongRevision: (songVersionId: string, revisionId: string) =>
      request<SongVersionDetail>(`/song-versions/${songVersionId}/history/${revisionId}/restore`, { method: "POST" }),
    searchCredits: (query: string) => request<CreditSuggestion[]>(`/song-versions/credits?q=${encodeURIComponent(query)}`),
    findSongMatches: (title: string) => request<SongMatch[]>(`/song-versions/matches?title=${encodeURIComponent(title)}`),
    exportChordPro: (songVersionId: string) =>
      request<{ content: string }>(`/song-versions/${songVersionId}/chordpro`),
    setStreamingLink: (songVersionId: string, type: StreamingLinkType, url: string) =>
      request<SongVersionLink>(`/song-versions/${songVersionId}/links/${type}`, {
        method: "PUT",
        body: JSON.stringify({ url }),
      }),
    removeStreamingLink: (songVersionId: string, type: StreamingLinkType) =>
      request<void>(`/song-versions/${songVersionId}/links/${type}`, { method: "DELETE" }),
    /** The song's reference recordings the viewer sees (issue #346). */
    listSongLinks: (songVersionId: string) => request<SongLink[]>(`/song-versions/${songVersionId}/references`),
    addSongLink: (songVersionId: string, data: CreateSongLinkRequest) =>
      request<SongLink>(`/song-versions/${songVersionId}/references`, { method: "POST", body: JSON.stringify(data) }),
    removeSongLink: (songVersionId: string, linkId: string) => request<void>(`/song-versions/${songVersionId}/references/${linkId}`, { method: "DELETE" }),
    listTags: () => request<Tag[]>("/tags"),
    /** Auto detect's search across the metadata providers that are on, merged and ranked (issue #22). */
    searchMetadata: (title: string, artist?: string) => {
      const params = new URLSearchParams({ title });
      if (artist) params.set("artist", artist);
      return request<MetadataSearchResult>(`/metadata/search?${params}`);
    },
    /** Which services a song's links can be searched at (issue #169). */
    linkSearchServices: () => request<LinkSearchServices>("/metadata/links"),
    /** A song looked up at one service, for its link (issue #169). */
    searchLinks: (type: StreamingLinkType, title: string, artist?: string) => {
      const params = new URLSearchParams({ title });
      if (artist) params.set("artist", artist);
      return request<LinkCandidate[]>(`/metadata/links/${type}/search?${params}`);
    },
    searchMusicBrainzWorks: (title: string) =>
      request<MusicBrainzWorkMatch[]>(`/musicbrainz/works/search?${new URLSearchParams({ title })}`),
    getSongMetadata: (songVersionId: string) => request<MetadataMatch | null>(`/song-versions/${songVersionId}/metadata`),
    /** Links a match (looked up again from its sources): its streaming links and artwork come with it. */
    /** `artwork: false` keeps the song's own image (issue #352). */
    linkSongMetadata: (songVersionId: string, match: Pick<MetadataMatch, "sources">, options: { artwork?: boolean } = {}) =>
      request<MetadataMatch>(`/song-versions/${songVersionId}/metadata-link`, {
        method: "POST",
        body: JSON.stringify({ sources: match.sources.map(({ provider, id }) => ({ provider, id })), ...(options.artwork !== undefined && { artwork: options.artwork }) }),
      }),
    /** A match looked up again from its sources, with all they know, to review before it's used (issue #352). */
    lookupMetadata: (match: Pick<MetadataMatch, "sources">) =>
      request<MetadataMatch>("/metadata/lookup", { method: "POST", body: JSON.stringify({ sources: match.sources.map(({ provider, id }) => ({ provider, id })) }) }),
    unlinkSongMetadata: (songVersionId: string) => request<void>(`/song-versions/${songVersionId}/metadata-link`, { method: "DELETE" }),
    getWorkMusicBrainz: (workId: string) => request<MusicBrainzWorkMatch | null>(`/works/${workId}/musicbrainz`),
    linkWorkMusicBrainz: (workId: string, mbid: string) =>
      request<MusicBrainzWorkMatch>(`/works/${workId}/musicbrainz-link`, {
        method: "POST",
        body: JSON.stringify({ mbid }),
      }),
    unlinkWorkMusicBrainz: (workId: string) =>
      request<void>(`/works/${workId}/musicbrainz-link`, { method: "DELETE" }),
    getSongPublication: (songVersionId: string) => request<SongPublication>(`/song-versions/${songVersionId}/publication`),
    submitSong: (songVersionId: string, data: { message?: string; duplicateReason?: string }) =>
      request<Submission>(`/song-versions/${songVersionId}/submissions`, { method: "POST", body: JSON.stringify(data) }),
    /** Global admins: into the catalogue without a review. */
    publishSong: (songVersionId: string, data: { duplicateReason?: string; trustLabel?: string }) =>
      request<Submission>(`/song-versions/${songVersionId}/publish`, { method: "POST", body: JSON.stringify(data) }),
    /** The review queue (reviewers and global admins). */
    listSubmissions: (state: "open" | "closed" = "open") => request<Submission[]>(`/submissions?state=${state}`),
    getSubmission: (submissionId: string) => request<Submission>(`/submissions/${submissionId}`),
    withdrawSubmission: (submissionId: string) => request<Submission>(`/submissions/${submissionId}/withdraw`, { method: "POST" }),
    resubmitSubmission: (submissionId: string, data: { message?: string }) =>
      request<Submission>(`/submissions/${submissionId}/resubmit`, { method: "POST", body: JSON.stringify(data) }),
    startReview: (submissionId: string) => request<Submission>(`/submissions/${submissionId}/start-review`, { method: "POST" }),
    approveSubmission: (submissionId: string, data: { notes?: string; trustLabel?: string }) =>
      request<Submission>(`/submissions/${submissionId}/approve`, { method: "POST", body: JSON.stringify(data) }),
    mergeSubmission: (submissionId: string, data: { targetId: string; notes?: string }) =>
      request<Submission>(`/submissions/${submissionId}/merge`, { method: "POST", body: JSON.stringify(data) }),
    requestSubmissionChanges: (submissionId: string, notes: string) =>
      request<Submission>(`/submissions/${submissionId}/request-changes`, { method: "POST", body: JSON.stringify({ notes }) }),
    rejectSubmission: (submissionId: string, notes: string) =>
      request<Submission>(`/submissions/${submissionId}/reject`, { method: "POST", body: JSON.stringify({ notes }) }),
    listStemSeparations: (songVersionId: string) => request<StemSeparations>(`/song-versions/${songVersionId}/stem-separations`),
    separateStems: (songVersionId: string, attachmentId: string, parts: StemSeparationParts, replace = false) =>
      request<StemSeparation>(`/song-versions/${songVersionId}/attachments/${attachmentId}/separate`, { method: "POST", body: JSON.stringify({ parts, ...(replace && { replace }) }) }),
    /** A separation's stems analysed again (issue #452), told what you say of the recording. */
    analyseRecording: (songVersionId: string, attachmentId: string, hints: AnalyseRecordingRequest) =>
      request<StemSeparation>(`/song-versions/${songVersionId}/attachments/${attachmentId}/analyse`, { method: "POST", body: JSON.stringify(hints) }),
    retryStemSeparation: (separationId: string) => request<void>(`/stem-separations/${separationId}/retry`, { method: "POST" }),
    listSheetConversions: (songVersionId: string) => request<SheetConversions>(`/song-versions/${songVersionId}/sheet-conversions`),
    makeSheetMusic: (songVersionId: string, attachmentId: string) =>
      request<SheetConversions>(`/song-versions/${songVersionId}/attachments/${attachmentId}/sheet-conversion`, { method: "POST" }),
    /** The instruments an admin added (issue #166), for everyone's pickers and badges. */
    listCustomInstruments: () => request<CustomInstrument[]>("/instruments"),
    /** Find chords (issue #157): whether there's anywhere to look, the search, a chosen song's chart. */
    getChordSources: () => request<{ available: boolean; providers: string[] }>("/plugins/chords"),
    searchChords: (query: { title: string; artist?: string; language?: string }) =>
      request<{ songs: ChordSong[]; unavailable: string[] }>(
        `/plugins/chords/search?${new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => !!entry[1]))}`,
      ),
    getChordContent: (providerId: string, songId: string, versionId?: string | null) =>
      request<ChordContent>(`/plugins/chords/${encodeURIComponent(providerId)}/songs/${encodeURIComponent(songId)}${versionId ? `?${new URLSearchParams({ version: versionId })}` : ""}`),
  };
}

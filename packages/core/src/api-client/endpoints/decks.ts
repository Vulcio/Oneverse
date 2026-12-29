import type { CreateDeckRequest, DeckCalendarPreviewRequest, DeckLinkRequest, DeckPassageRequest, DecksQuery, DuplicateDeckRequest, FreePictureKeysRequest, FreePictureProvider, FreePictureSearchQuery, MoveDeckRequest, UpdateDeckRequest } from "../../requests/decks.js";
import type { DeckCalendarEvent, DeckCalendarLeftOut, DeckCalendarSources, DeckDetail, DeckFileView, DeckFreePictureAdded, DeckLink, DeckSave, DeckSaveDetail, DeckSummary, FreePictureProviders, FreePictureResults, FreePictureSettings, PublicDeck } from "../../slides/index.js";
import type { SetItemPassage } from "../../screens/index.js";
import type { ShareByName, ShareTarget } from "../types/song-sharing.js";
import { shareTargetPath, type EndpointContext } from "./context.js";

/** Decks of slides (Oneverse Slides, issue #646). */
export function decksEndpoints({ request }: EndpointContext) {
  const upload = <T>(path: string, file: Blob, filename: string) => {
    const form = new FormData();
    form.append("file", file, filename);
    return request<T>(path, { method: "POST", body: form });
  };
  return {
    listDecks: (query: DecksQuery = {}) => {
      const params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === null || value === false ? [] : [[key, String(value)]])));
      return request<DeckSummary[]>(`/decks${params.size ? `?${params}` : ""}`);
    },
    getDeck: (deckId: string) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}`),
    /** The calendars the user may put on a slide (issue #650), and one's events as it's set up. */
    getDeckCalendarSources: () => request<DeckCalendarSources>("/deck-calendars"),
    previewDeckCalendar: (calendar: DeckCalendarPreviewRequest) => request<{ events: DeckCalendarEvent[]; leftOut: DeckCalendarLeftOut[] }>("/deck-calendars/preview", { method: "POST", body: JSON.stringify(calendar) }),
    /** A Bible passage read to put in the deck (issue #648): its reference as the Bible names it, and its verses. */
    readDeckPassage: (deckId: string, passage: DeckPassageRequest) => request<SetItemPassage>(`/decks/${encodeURIComponent(deckId)}/passage`, { method: "POST", body: JSON.stringify(passage) }),
    createDeck: (data: CreateDeckRequest) => request<DeckDetail>("/decks", { method: "POST", body: JSON.stringify(data) }),
    /** Refused with DECK_CHANGED (409) when someone saved since the document's revision. */
    updateDeck: (deckId: string, data: UpdateDeckRequest) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteDeck: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}`, { method: "DELETE" }),
    /** A copy with its files: its owner's when one may change it, else one's own. */
    duplicateDeck: (deckId: string, data: DuplicateDeckRequest) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/duplicate`, { method: "POST", body: JSON.stringify(data) }),
    /** Another owner for it: a team or an organisation one runs, or oneself. */
    moveDeck: (deckId: string, to: MoveDeckRequest) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/owner`, { method: "PUT", body: JSON.stringify(to) }),
    /** Its public link (issue #905), for who manages it: whether there's one, turned on (or its last day changed), turned off for good. */
    getDeckLink: (deckId: string) => request<{ link: DeckLink | null }>(`/decks/${encodeURIComponent(deckId)}/link`),
    saveDeckLink: (deckId: string, data: DeckLinkRequest) => request<{ link: DeckLink }>(`/decks/${encodeURIComponent(deckId)}/link`, { method: "PUT", body: JSON.stringify(data) }),
    /** Who it's shared with by name (issue #921), for who manages it. */
    getDeckShares: (deckId: string) => request<ShareByName[]>(`/decks/${encodeURIComponent(deckId)}/shares`),
    shareDeck: (deckId: string, to: ShareTarget, canEdit: boolean) => request<ShareByName[]>(`/decks/${encodeURIComponent(deckId)}/shares/${shareTargetPath(to)}`, { method: "PUT", body: JSON.stringify({ canEdit }) }),
    unshareDeck: (deckId: string, to: ShareTarget) => request<ShareByName[]>(`/decks/${encodeURIComponent(deckId)}/shares/${shareTargetPath(to)}`, { method: "DELETE" }),
    /** Gives back one shared with oneself. */
    leaveDeck: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}/leave`, { method: "POST" }),
    removeDeckLink: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}/link`, { method: "DELETE" }),
    /** What a public link shows, without signing in; 404 once it's turned off or past its last day. */
    getPublicDeck: (token: string) => request<PublicDeck>(`/public/decks/${encodeURIComponent(token)}`),
    getDeckHistory: (deckId: string) => request<DeckSave[]>(`/decks/${encodeURIComponent(deckId)}/history`),
    /** One of them, "now" included: its slides as they were, and what it changed. */
    getDeckSave: (deckId: string, revisionId: string) => request<DeckSaveDetail>(`/decks/${encodeURIComponent(deckId)}/history/${encodeURIComponent(revisionId)}`),
    restoreDeckSave: (deckId: string, revisionId: string) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/history/${encodeURIComponent(revisionId)}/restore`, { method: "POST" }),
    uploadDeckFile: (deckId: string, kind: "picture" | "video" | "sound" | "shader" | "font" | "html", file: Blob, filename: string) => upload<DeckFileView>(`/decks/${encodeURIComponent(deckId)}/files?kind=${kind}`, file, filename),
    /** Something of Media (issue #910) with a file of its own in the deck, on the same stored object. */
    addDeckFileFromMedia: (deckId: string, mediaId: string) => request<DeckFileView>(`/decks/${encodeURIComponent(deckId)}/files/from-media`, { method: "POST", body: JSON.stringify({ mediaId }) }),
    /** Where to download the deck as a file of its own (issue #848), for an hour. */
    downloadDeck: (deckId: string) => request<{ url: string }>(`/decks/${encodeURIComponent(deckId)}/download`, { method: "POST" }),
    /** A deck's own file, a PDF or a PowerPoint made into slides by the server, added at the end; the deck's `importing` says how far it got, then what came in. */
    importIntoDeck: (deckId: string, file: Blob, filename: string) => upload<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/import`, file, filename),
    /** The finished (or failed) import's summary closed. */
    addDeckBrandLogo: (deckId: string, assetId: string) => request<DeckFileView>(`/decks/${encodeURIComponent(deckId)}/files/brand-logo`, { method: "POST", body: JSON.stringify({ assetId }) }),
    closeDeckImport: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}/import`, { method: "DELETE" }),
    /** Free pictures (issue #648): which providers can be searched, a search, and one kept with a deck. */
    freePictureProviders: () => request<FreePictureProviders>("/free-pictures"),
    searchFreePictures: (query: FreePictureSearchQuery) => {
      const params = new URLSearchParams({ q: query.q, provider: query.provider });
      if (query.page) params.set("page", String(query.page));
      if (query.orientation) params.set("orientation", query.orientation);
      return request<FreePictureResults>(`/free-pictures/search?${params}`);
    },
    addDeckFreePicture: (deckId: string, provider: FreePictureProvider, id: string) => request<DeckFreePictureAdded>(`/decks/${encodeURIComponent(deckId)}/files/free-picture`, { method: "POST", body: JSON.stringify({ provider, id }) }),
    /** Admin's keys for them. */
    getFreePictureSettings: () => request<FreePictureSettings>("/admin/free-pictures"),
    saveFreePictureKeys: (keys: FreePictureKeysRequest) => request<FreePictureSettings>("/admin/free-pictures", { method: "PUT", body: JSON.stringify(keys) }),
    testFreePictureKey: (provider: FreePictureProvider) => request<{ ok: boolean; message: string }>(`/admin/free-pictures/${provider}/test`, { method: "POST" }),
  };
}

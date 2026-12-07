import type { CreateDeckRequest, DecksQuery, UpdateDeckRequest } from "../../requests/decks.js";
import type { DeckDetail, DeckFileView, DeckSave, DeckSummary } from "../../slides/index.js";
import type { EndpointContext } from "./context.js";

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
    createDeck: (data: CreateDeckRequest) => request<DeckDetail>("/decks", { method: "POST", body: JSON.stringify(data) }),
    /** Refused with DECK_CHANGED (409) when someone saved since the document's revision. */
    updateDeck: (deckId: string, data: UpdateDeckRequest) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}`, { method: "PATCH", body: JSON.stringify(data) }),
    deleteDeck: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}`, { method: "DELETE" }),
    getDeckHistory: (deckId: string) => request<DeckSave[]>(`/decks/${encodeURIComponent(deckId)}/history`),
    restoreDeckSave: (deckId: string, revisionId: string) => request<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/history/${encodeURIComponent(revisionId)}/restore`, { method: "POST" }),
    uploadDeckFile: (deckId: string, kind: "picture" | "video", file: Blob, filename: string) => upload<DeckFileView>(`/decks/${encodeURIComponent(deckId)}/files?kind=${kind}`, file, filename),
    deleteDeckFile: (deckId: string, fileId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }),
    /** A PDF or a PowerPoint made into slides by the server, added at the end; the deck's `importing` says how far it got, then what came in. */
    importIntoDeck: (deckId: string, file: Blob, filename: string) => upload<DeckDetail>(`/decks/${encodeURIComponent(deckId)}/import`, file, filename),
    /** The finished (or failed) import's summary closed. */
    addDeckBrandLogo: (deckId: string, assetId: string) => request<DeckFileView>(`/decks/${encodeURIComponent(deckId)}/files/brand-logo`, { method: "POST", body: JSON.stringify({ assetId }) }),
    closeDeckImport: (deckId: string) => request<void>(`/decks/${encodeURIComponent(deckId)}/import`, { method: "DELETE" }),
  };
}

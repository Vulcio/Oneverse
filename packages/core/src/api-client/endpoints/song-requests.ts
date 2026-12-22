import type { CreateSongRequestRequest, DeclineSongRequestRequest, ListSongRequestsQuery, ReviewSongRequestRequest } from "../../requests/song-requests.js";
import type { SongRequestTarget, SongRequestView } from "../types/song-requests.js";
import type { EndpointContext } from "./context.js";

/** Library > Requests (issue #644). */
export function songRequestsEndpoints({ request }: EndpointContext) {
  const json = (method: string, body?: unknown) => ({ method, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return {
    listSongRequests: (query: ListSongRequestsQuery = {}) => {
      const params = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      return request<SongRequestView[]>(`/song-requests${params.size ? `?${params}` : ""}`);
    },
    /** How many open requests one can fulfil: the sidebar's count. */
    countSongRequests: () => request<{ open: number }>("/song-requests/count"),
    songRequestTargets: () => request<SongRequestTarget[]>("/song-requests/targets"),
    /** Asks for a song; the same song already asked for the same team gets one's vote instead (`joined`). */
    createSongRequest: (data: CreateSongRequestRequest) => request<{ request: SongRequestView; joined: boolean }>("/song-requests", json("POST", data)),
    voteSongRequest: (id: string) => request<SongRequestView>(`/song-requests/${id}/vote`, json("PUT")),
    unvoteSongRequest: (id: string) => request<SongRequestView>(`/song-requests/${id}/vote`, json("DELETE")),
    fulfilSongRequest: (id: string, songVersionId: string) => request<SongRequestView>(`/song-requests/${id}/fulfil`, json("POST", { songVersionId })),
    reviewSongRequest: (id: string, data: ReviewSongRequestRequest) => request<SongRequestView>(`/song-requests/${id}/review`, json("POST", data)),
    declineSongRequest: (id: string, data: DeclineSongRequestRequest) => request<SongRequestView>(`/song-requests/${id}/decline`, json("POST", data)),
    withdrawSongRequest: (id: string) => request<void>(`/song-requests/${id}`, json("DELETE")),
    getSongRequest: (id: string) => request<SongRequestView>(`/song-requests/${id}`),
  };
}

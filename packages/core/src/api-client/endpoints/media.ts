import type { AddSetMediaFromMediaRequest, AddYouTubeMediaRequest, CreateMediaCollectionRequest, FollowMediaCollectionRequest, KeepSetMediaRequest, MediaCollectionsQuery, MediaOwnerQuery, MediaQuery, MediaUploadQuery, UpdateMediaCollectionRequest, UpdateMediaRequest } from "../../requests/media.js";
import type { MediaCollection, MediaCollectionChanges, MediaCollectionDetail, MediaDetail, MediaItem, MediaLibrary, MediaLimits, MediaList } from "../types/media.js";
import type { SetlistDetail } from "../types/sets.js";
import type { EndpointContext } from "./context.js";

const query = (params: object) => {
  const said = new URLSearchParams(Object.entries(params).flatMap(([key, value]) => (value === undefined || value === null || value === false || value === "" ? [] : [[key, String(value)]])));
  return said.size ? `?${said}` : "";
};
const at = (mediaId: string) => `/media/${encodeURIComponent(mediaId)}`;

const collection = (id: string) => `/media/collections/${encodeURIComponent(id)}`;

/** Media (issue #910): pictures, videos and sounds kept to be used again. */
export function mediaEndpoints({ request }: EndpointContext) {
  return {
    listMedia: (asked: MediaQuery = {}) => request<MediaList>(`/media${query(asked)}`),
    /** Their own, their teams' and their organisations'. */
    listMediaLibraries: () => request<MediaLibrary[]>("/media/libraries"),
    getMediaLimits: (owner: MediaOwnerQuery = {}) => request<MediaLimits>(`/media/limits${query(owner)}`),
    /** One of it, and where it's shown. */
    getMedia: (mediaId: string) => request<MediaDetail>(at(mediaId)),
    uploadMedia: (file: Blob, filename: string, asked: MediaUploadQuery = {}) => {
      const form = new FormData();
      form.append("file", file, filename);
      return request<MediaItem>(`/media${query(asked)}`, { method: "POST", body: form });
    },
    addYouTubeMedia: (data: AddYouTubeMediaRequest) => request<MediaItem>("/media/youtube", { method: "POST", body: JSON.stringify(data) }),
    updateMedia: (mediaId: string, data: UpdateMediaRequest) => request<MediaItem>(at(mediaId), { method: "PATCH", body: JSON.stringify(data) }),
    /** Into the bin, for 30 days; where it's used keeps it. */
    deleteMedia: (mediaId: string) => request<void>(at(mediaId), { method: "DELETE" }),
    restoreMedia: (mediaId: string) => request<MediaItem>(`${at(mediaId)}/restore`, { method: "POST" }),
    deleteMediaForGood: (mediaId: string) => request<void>(`${at(mediaId)}/for-good`, { method: "DELETE" }),
    listMediaCollections: (asked: MediaCollectionsQuery = {}) => request<MediaCollection[]>(`/media/collections${query(asked)}`),
    /** What it holds, and the sets it was put in. */
    getMediaCollection: (id: string) => request<MediaCollectionDetail>(collection(id)),
    createMediaCollection: (data: CreateMediaCollectionRequest) => request<MediaCollectionDetail>("/media/collections", { method: "POST", body: JSON.stringify(data) }),
    updateMediaCollection: (id: string, data: UpdateMediaCollectionRequest) => request<MediaCollectionDetail>(collection(id), { method: "PATCH", body: JSON.stringify(data) }),
    /** What it held stays in Media, and in the sets. */
    deleteMediaCollection: (id: string) => request<void>(collection(id), { method: "DELETE" }),
    /** Some of it, or a collection, put in a set's own photos, video or audio. */
    addSetMediaFromMedia: (setlistId: string, itemId: string, data: AddSetMediaFromMediaRequest) => request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/media/from-media`, { method: "POST", body: JSON.stringify(data) }),
    /** What changed since in the collection a set's item was made from. */
    getSetMediaCollectionChanges: (setlistId: string, itemId: string) => request<{ changes: MediaCollectionChanges | null }>(`/setlists/${setlistId}/items/${itemId}/media/collection`),
    /** Those changes taken into the set, or left. */
    followSetMediaCollection: (setlistId: string, itemId: string, data: FollowMediaCollectionRequest) => request<SetlistDetail>(`/setlists/${setlistId}/items/${itemId}/media/collection`, { method: "POST", body: JSON.stringify(data) }),
    /** What a set's item shows, kept in Media: the set's team's, or its owner's. */
    keepSetMedia: (setlistId: string, itemId: string, data: KeepSetMediaRequest = {}) => request<{ kept: number }>(`/setlists/${setlistId}/items/${itemId}/media/keep`, { method: "POST", body: JSON.stringify(data) }),
  };
}

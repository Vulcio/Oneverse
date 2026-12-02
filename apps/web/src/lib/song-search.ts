import { useSongSearch as useSharedSongSearch, type SongSearchOptions } from "@oneverse/app/song-search";
import { apiClient } from "#/lib/api-client";
import { deviceStorage } from "#/lib/offline-data";

export type { FoundLyrics, FoundSong } from "@oneverse/app/song-search";

const source = { api: apiClient, kept: () => deviceStorage() };

/** Songverse's song search (issues #48, #213, #221, #328): the shared one, with the songs kept on the device offline. */
export function useSongSearch(query: string, options: SongSearchOptions) {
  return useSharedSongSearch(source, query, options);
}

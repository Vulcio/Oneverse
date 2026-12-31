import { songCredit, foldSearchWords, keptSongReferences, onlineOrKept, parseLyricsQuery, searchKeptEntries, searchKeptLyrics, searchKeptSongs, SONGBOOK_HIT_LIMITS, songbookReferences, type LyricsMatch, type SongbookEntryHit, type SongSung, type SongVersionSummary, type SungFilter } from "@oneverse/core";
import type { ApiClient, OfflineStorage } from "@oneverse/core";
import { useEffect, useState } from "react";

/** A song found: by the library's search online, among the kept sets offline. */
export interface FoundSong {
  id: string;
  title: string;
  versionName: string | null;
  /** Its artists, or who wrote it when it has none. */
  artists: string | null;
  /** Where it is in the player's songbooks, abbreviations first (issue #213). */
  references: string[];
  /** Among those that can go in a set (issue #1077): how often its team or organisation sang it. */
  sung?: SongSung;
}
/** A song found by its words (issue #221), with the line. */
export interface FoundLyrics {
  id: string;
  title: string;
  versionName: string | null;
  match: LyricsMatch;
  sung?: SongSung;
}

/** A song as the API lists it (with its references asked for), as the search shows it. */
export const foundSong = (song: SongVersionSummary): FoundSong => ({
  id: song.id,
  title: song.title,
  versionName: song.versionName,
  artists: songCredit(song),
  references: song.songbookReferences ?? [],
  sung: song.sung,
});

// Show more (issue #213): more of each group of numbers.
const MORE_LIMITS = { exact: 50, prefix: 100, contains: 100 };
const DEBOUNCE_MS = 200;

export interface SongSearchOptions {
  /** In the songs' words too (issue #221). */
  inLyrics: boolean;
  /** More of each group of songbook numbers (Show more). */
  moreEntries?: boolean;
  /** Only songs that can go in this set (issue #328: its Add songs); online only, as adding is. */
  addableTo?: string;
  /** With addableTo (issue #1077): only those sung most, not lately or never, listed with nothing typed too. */
  sung?: SungFilter;
  limit?: number;
}

/** What the search reaches: the app's API client, and the songs kept on the device where the app keeps any. */
export interface SongSearchSource {
  api: ApiClient;
  /** Offline, the songs and songbooks kept on this device; without it the search is online only (the Oneverse app). */
  kept?: () => OfflineStorage;
}

/**
 * Songs as the search box finds them (issues #48, #213, #221, #328): by the
 * library's search (title, subtitle, version, artist, CCLI - ignoring case,
 * accents and punctuation), by songbook number ("HY 42", "42") and, when
 * asked, by their words - a moment after typing stops; offline, among the
 * songs and songbooks kept on the device. The search box and a set's Add
 * songs both search with this, so they find the same songs, and so does
 * the running order in every app (issue #621): what the person can read -
 * their own songs, their teams', their organisation's songbooks, songbooks
 * shared with them and the catalogue - as the API decides.
 */
export function useSongSearch({ api, kept }: SongSearchSource, query: string, { inLyrics, moreEntries = false, addableTo, sung, limit = 8 }: SongSearchOptions) {
  const [songs, setSongs] = useState<FoundSong[]>([]);
  const [entries, setEntries] = useState<SongbookEntryHit[]>([]);
  const [lyrics, setLyrics] = useState<FoundLyrics[]>([]);
  const [searching, setSearching] = useState(false);
  const q = foldSearchWords(query);
  const lyricsQuery = inLyrics && !sung ? parseLyricsQuery(query) : null;
  const lyricsKey = lyricsQuery ? JSON.stringify(lyricsQuery) : "";
  // Offline, only where the songs found needn't go in a set.
  const orKept = <T,>(online: () => Promise<T>, offline: (storage: OfflineStorage) => Promise<T>) => (addableTo || !kept ? online() : onlineOrKept(online, () => offline(kept())));

  useEffect(() => {
    if (!lyricsKey) {
      setLyrics([]);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      orKept<FoundLyrics[]>(
        async () =>
          (await api.listSongVersions({ q: query.trim(), in: "lyrics", pageSize: limit, sort: "title", addableTo })).items.flatMap((song) =>
            song.lyricsMatch ? [{ id: song.id, title: song.title, versionName: song.versionName, match: song.lyricsMatch, sung: song.sung }] : [],
          ),
        // Offline: the kept songs' words, matched the same way.
        async (storage) =>
          (await searchKeptLyrics(storage, query, limit)).map((song) => ({ id: song.songVersionId, title: song.title, versionName: song.versionName, match: song.lyricsMatch })),
      )
        .then((found) => current && setLyrics(found))
        .catch(() => current && setLyrics([]));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [lyricsKey, addableTo]);

  useEffect(() => {
    if (!q && !sung) {
      setSongs([]);
      setEntries([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    let current = true;
    const timer = setTimeout(() => {
      orKept<FoundSong[]>(
        async () =>
          (await api.listSongVersions({ q: query.trim() || undefined, pageSize: limit, sort: "title", references: true, addableTo, sung })).items.map(foundSong),
        // Offline: the songs kept on the device, on their own or in kept sets (issues #50, #52).
        async (storage) =>
          Promise.all(
            (await searchKeptSongs(storage, query, limit)).map(async ({ songVersionId, title, versionName, artists }) => ({
              id: songVersionId,
              title,
              versionName,
              artists,
              references: await keptSongReferences(storage, songVersionId),
            })),
          ),
      )
        .then((found) => current && setSongs(found))
        .catch(() => current && setSongs([]))
        .finally(() => current && setSearching(false));
      // "HY 42", "42": songbook entries by reference (issue #48); offline, in kept songbooks.
      if (sung || songbookReferences(query).length === 0) setEntries([]);
      else
        orKept(
          () => api.searchSongbookEntries(query.trim(), moreEntries, addableTo),
          (storage) => searchKeptEntries(storage, query, moreEntries ? MORE_LIMITS : SONGBOOK_HIT_LIMITS),
        )
          .then((hits) => current && setEntries(hits))
          .catch(() => current && setEntries([]));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q, query, moreEntries, addableTo, sung]);

  return { q, lyricsQuery, songs, entries, lyrics, searching };
}

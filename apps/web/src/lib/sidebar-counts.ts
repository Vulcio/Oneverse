import { useEffect, useState } from "react";
import { apiClient } from "#/lib/api-client";
import { appDataVersion } from "#/lib/app-data-version";

/** How many requests wait for the user (issue #644): open ones to find, found ones to review; read again on each page. */
export function useSongRequestCount(pathname: string): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let cancelled = false;
    apiClient.countSongRequests().then(
      (answer) => !cancelled && setCount(answer.open),
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return count;
}

interface LibraryCounts {
  songs: number;
  artists: number;
  favorites?: number;
  bin?: number;
}

let countsCache: { counts: LibraryCounts; version: number; at: number } | null = null;

/**
 * How many songs the Songs page lists, artists the Artists page and songs
 * the bin, for their rows: read again on a page change once the app has
 * changed something through the API, or after a minute (as the sidebar's
 * lists, lib/app-data.ts). Kept when offline.
 */
export function useLibraryCounts(pathname: string): LibraryCounts | undefined {
  const [counts, setCounts] = useState(countsCache?.counts);
  useEffect(() => {
    if (countsCache && countsCache.version === appDataVersion && Date.now() - countsCache.at < 60_000) {
      setCounts(countsCache.counts);
      return;
    }
    let cancelled = false;
    const version = appDataVersion;
    apiClient.getSongStats().then(
      (stats) => {
        const next = { songs: stats.songCount, artists: stats.artistCount, favorites: stats.favoriteCount, bin: stats.binCount };
        countsCache = { counts: next, version, at: Date.now() };
        if (!cancelled) setCounts(next);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [pathname]);
  return counts;
}

import { useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

/** Let the song just opened settle first: its own requests, its drawing. */
const AFTER_MS = 600;

/**
 * The songs either side of a set's, loaded before they're asked for (issue
 * #980): a swipe or Next shows the song at once. One loaded a while ago shows
 * as it was, and is read again behind it.
 */
export function useNeighboursReady(to: "/sets/$setlistId/live/$itemId" | "/sets/$setlistId/songs/$itemId", setlistId: string, itemIds: (string | null | undefined)[]) {
  const router = useRouter();
  const wanted = itemIds.filter((id): id is string => !!id).join(" ");
  useEffect(() => {
    if (!wanted) return;
    const timer = setTimeout(() => {
      for (const itemId of wanted.split(" ")) void router.preloadRoute({ to, params: { setlistId, itemId } }).catch(() => {});
    }, AFTER_MS);
    return () => clearTimeout(timer);
  }, [router, to, setlistId, wanted]);
}

/** The app just opened comes first: its page, its first taps. */
const PAGES_AFTER_MS = 2500;
const PAGES = ["/_protected/library/$songVersionId", "/_protected/sets/$setlistId", "/_protected/sets/$setlistId_/songs/$itemId", "/_protected/sets/$setlistId_/live/$itemId"] as const;

/** The code of the pages a song or a set opens on, loaded once the app has settled, one page at a time: a tap waits only for the song (issue #982). Not from Live (`off`): it already has what it needs, and its first swipe comes first. */
export function usePagesReady(off: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (off) return;
    let over = false;
    const timer = setTimeout(async () => {
      for (const id of PAGES) {
        if (over) return;
        await Promise.resolve(router.loadRouteChunk(router.routesById[id])).catch(() => {});
        await new Promise((done) => setTimeout(done, 700));
      }
    }, PAGES_AFTER_MS);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [router, off]);
}

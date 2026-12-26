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

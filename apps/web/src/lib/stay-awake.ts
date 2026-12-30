import { useWakeLock } from "@oneverse/screen/lib/wake-lock";
import { useRouterState } from "@tanstack/react-router";
import { useMetronome } from "#/lib/metronome-engine";
import { useStemsValue } from "#/lib/stem-engine";

/** The library's own pages: everything else under /library is a song. */
const LIBRARY_PAGES = new Set(["artists", "bin", "new", "progressions", "requests", "songs", "statistics", "tags"]);

/** Whether a page is one read or played from with no hand on the device: a song, a set, a songbook, the Metronome, the Tuner, a Bible passage. */
function isReadFrom(path: string): boolean {
  const [area, id] = path.split("/").filter(Boolean);
  if (area === "metronome" || area === "tuner" || area === "bible" || area === "quick-selection") return true;
  if (area === "library") return !!id && !LIBRARY_PAGES.has(id);
  return (area === "sets" || area === "songbooks") && !!id;
}

/** Keeps the screen on where it's read from (issue #969), and while something plays, wherever that is. */
export function useStayAwake() {
  const reading = useRouterState({ select: (state) => isReadFrom(state.location.pathname) });
  const { playing: clicking } = useMetronome();
  const playing = useStemsValue((stems) => stems.playing);
  useWakeLock(reading || clicking || playing);
}

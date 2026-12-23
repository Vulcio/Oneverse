import type { SyncAuto } from "@oneverse/core";
import { useLive } from "../host";

/** The set's next move by itself (issue #895), once it's worked out for the slide presented; null when nothing moves on. */
export function useAutoHere(): SyncAuto | null {
  const { session } = useLive();
  const auto = session?.auto;
  const presenting = session?.presenting;
  return auto && presenting && auto.itemId === presenting.itemId && auto.slide === presenting.slide ? auto : null;
}

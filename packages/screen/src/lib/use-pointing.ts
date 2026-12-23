import type { SyncPoint, SyncPointed } from "@oneverse/core";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { DeckPointed } from "../components/deck-pointing.js";
import { createPointing, pointSender, type PointerTool } from "./pointing.js";

/** Pointing at slides under the hand of whoever presents (issue #890): drawn here at once, and sent to the screens when there's a way to (`send`). */
export function usePointing(send?: ((pointed: SyncPointed) => void) | null) {
  const [pointing] = useState(createPointing);
  const [tool, setTool] = useState<PointerTool | null>(null);
  const sender = useMemo(() => (send ? pointSender(send) : null), [send]);
  // The slide with highlights on it, to offer to wipe them.
  const [lined, setLined] = useState<string | null>(null);
  const onPoint = useCallback(
    (slide: string, point: SyncPoint) => {
      pointing.add({ slide, point });
      sender?.({ slide, point });
    },
    [pointing, sender],
  );
  useEffect(() => pointing.subscribe(() => setLined((was) => (was && pointing.of(was).lines.length ? was : pointing.lined()))), [pointing]);
  const wipe = useCallback(() => {
    if (lined) onPoint(lined, { kind: "wipe" });
  }, [lined, onPoint]);
  const here = useMemo<DeckPointed>(() => ({ pointing, tool, onPoint }), [pointing, tool, onPoint]);
  return { here, tool, pick: (next: PointerTool | null) => setTool((now) => (now === next ? null : next)), wipe: lined ? wipe : null };
}

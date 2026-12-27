import { ApiError, type SetlistOfflineCopy } from "@oneverse/core";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OperatorItem } from "../components/operator-rundown";
import { useOperatorHost, type NewSetItem } from "../host";
import type { OperatorMoves } from "./moves";

export type Unplanned = ReturnType<typeof useUnplanned>;

/**
 * Something shown that nobody planned (issue #1025): added after the item on
 * the screens (or the one looked at), only for now unless `planned`, then
 * looked at - or put up at once from `slide`, as soon as this device's copy
 * of the set has it.
 */
export function useUnplanned({ copy, items, moves, itemId, onLook }: { copy: SetlistOfflineCopy; items: OperatorItem[]; moves: OperatorMoves; itemId: string | null; onLook: (itemId: string) => void }) {
  const { t } = useTranslation();
  const { finding } = useOperatorHost();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coming, setComing] = useState<{ itemId: string; slide: number | null } | null>(null);
  const come = coming ? items.find((item) => item.itemId === coming.itemId) : undefined;
  useEffect(() => {
    if (!coming || !come) return;
    setComing(null);
    if (coming.slide !== null && come.slides[coming.slide]) moves.put({ itemId: come.itemId, slide: coming.slide });
    else onLook(come.itemId);
  }, [coming, come]);

  const failed = (err: unknown) => {
    const code = err instanceof ApiError ? err.code : null;
    setError(code === "SONG_NOT_SHARED" ? t("screens.operator.unplanned.songNotShared") : code === "DECK_NOT_SHARED" ? t("screens.operator.unplanned.deckNotShared") : err instanceof Error ? err.message : String(err));
  };
  return {
    /** Null where nothing can be added: only a set's editors change what's in it. */
    finding: finding && copy.set.canEdit ? finding : null,
    /** Being added, or on its way into this device's copy. */
    busy: busy || !!coming,
    error,
    forgetError: () => setError(null),
    /** `slide`: put up at once from there; null, only looked at. Answers whether it was added. */
    add: async (item: NewSetItem, { slide, planned = false }: { slide: number | null; planned?: boolean }): Promise<boolean> => {
      if (!finding || busy) return false;
      setBusy(true);
      setError(null);
      try {
        const before = new Set(copy.set.items.map((one) => one.id));
        const after = moves.presenting?.itemId ?? itemId;
        const set = await finding.add({ ...item, ...(after && before.has(after) && { afterItemId: after }), ...(!planned && { unplanned: true }) });
        const added = set.items.find((one) => !before.has(one.id));
        if (added && !planned) setComing({ itemId: added.id, slide });
        return true;
      } catch (err) {
        failed(err);
        return false;
      } finally {
        setBusy(false);
      }
    },
    keep: async (kept: string) => {
      setError(null);
      await finding?.keep(kept).catch(failed);
    },
  };
}

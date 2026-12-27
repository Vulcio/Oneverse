import { ApiError, type SetlistOfflineCopy } from "@oneverse/core";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OperatorItem } from "../components/operator-rundown";
import { useOperatorHost, type NewSetItem } from "../host";
import type { OperatorMoves } from "./moves";

export type Unplanned = ReturnType<typeof useUnplanned>;

/** One's own song or presentation going in a team's set: shared with the team, or moved to it (issues #331, #898)? */
export interface AccessAsked {
  name: string;
  deck: boolean;
  canMove: boolean;
  /** Asked over the search, or beside the slides. */
  search: boolean;
}

/** The refusal of one's own song or presentation in a team's set that says nothing about the team. */
const notShared = (err: unknown): ApiError | null => (err instanceof ApiError && (err.code === "SONG_NOT_SHARED" || err.code === "DECK_NOT_SHARED") ? err : null);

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
  // Asked, and what waits for the answer.
  const [asked, setAsked] = useState<AccessAsked | null>(null);
  const answered = useRef<((access: "share" | "move" | null) => void) | null>(null);
  const [coming, setComing] = useState<{ itemId: string; slide: number | null } | null>(null);
  const come = coming ? items.find((item) => item.itemId === coming.itemId) : undefined;
  useEffect(() => {
    if (!coming || !come) return;
    setComing(null);
    if (coming.slide !== null && come.slides[coming.slide]) moves.put({ itemId: come.itemId, slide: coming.slide });
    else onLook(come.itemId);
  }, [coming, come]);

  const failed = (err: unknown) => setError(err instanceof Error ? err.message : String(err));
  const ask = (asking: AccessAsked) =>
    new Promise<"share" | "move" | null>((resolve) => {
      answered.current = resolve;
      setAsked(asking);
    });
  return {
    /** Null where nothing can be added: only a set's editors change what's in it. */
    finding: finding && copy.set.canEdit ? finding : null,
    /** Being added, or on its way into this device's copy. */
    busy: busy || !!coming,
    error,
    forgetError: () => setError(null),
    /** The question open (operator-access.tsx), answered with null to leave it out. */
    asked,
    answer: (access: "share" | "move" | null) => {
      setAsked(null);
      answered.current?.(access);
      answered.current = null;
    },
    /** `slide`: put up at once from there; null, only looked at. Answers whether it was added. */
    add: async (item: NewSetItem, name: string, { slide, planned = false, search = false }: { slide: number | null; planned?: boolean; search?: boolean }): Promise<boolean> => {
      if (!finding || busy) return false;
      setBusy(true);
      setError(null);
      try {
        const before = new Set(copy.set.items.map((one) => one.id));
        const after = moves.presenting?.itemId ?? itemId;
        const wanted = { ...item, ...(after && before.has(after) && { afterItemId: after }), ...(!planned && { unplanned: true }) };
        const set = await finding.add(wanted).catch(async (err: unknown) => {
          const refused = notShared(err);
          if (!refused) throw err;
          const deck = refused.code === "DECK_NOT_SHARED";
          const teamAccess = await ask({ name, deck, canMove: !deck || refused.details?.canMove === true, search });
          return teamAccess && finding.add({ ...wanted, teamAccess });
        });
        if (!set) return false;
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

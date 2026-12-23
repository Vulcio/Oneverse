import type { DndContextProps, UniqueIdentifier } from "@dnd-kit/core";
import { moveSetRow, setRows, type SetlistDetail } from "@oneverse/core";
import { setInOrder } from "@oneverse/planning/components/set-segments";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { setItemTitle } from "#/lib/setlists";

/**
 * What a screen reader says while a set's items and segments are reordered
 * (issue #891): each one's title and place among the rows, in the reader's
 * language. On its own, dnd-kit says their ids, in English.
 */
export function useReorderSpeech(set: SetlistDetail | null): DndContextProps["accessibility"] {
  const { t } = useTranslation();
  /** Moved since it was picked up: dnd-kit also says it's over its own place at once, with nothing to tell yet. */
  const moved = useRef(false);
  const rows = set ? setRows(set) : [];
  const say = (key: "picked" | "moved" | "dropped" | "cancelled", id: UniqueIdentifier, order: readonly { id: string }[] = rows) => {
    const row = rows.find((one) => one.id === id);
    if (!row) return undefined;
    const title = row.kind === "segment" ? row.segment.name : setItemTitle(row.item, t);
    return t(`sets.reorder.${key}`, { title, place: order.findIndex((one) => one.id === id) + 1, count: rows.length });
  };
  /** The rows once it's put down over another, as the list does it; null where the viewer can't put it. */
  const after = (id: UniqueIdentifier, over: UniqueIdentifier) => {
    const order = moveSetRow(rows, String(id), String(over));
    return set && setInOrder(set, order) ? order : null;
  };
  return {
    screenReaderInstructions: { draggable: t("sets.reorder.how") },
    announcements: {
      onDragStart: ({ active }) => {
        moved.current = false;
        return say("picked", active.id);
      },
      onDragOver: ({ active, over }) => {
        if (!over || (over.id === active.id && !moved.current)) return undefined;
        moved.current = true;
        const order = after(active.id, over.id);
        return order ? say("moved", active.id, order) : t("sets.reorder.refused");
      },
      onDragEnd: ({ active, over }) => {
        const order = over ? after(active.id, over.id) : null;
        return order ? say("dropped", active.id, order) : say("cancelled", active.id);
      },
      onDragCancel: ({ active }) => say("cancelled", active.id),
    },
  };
}

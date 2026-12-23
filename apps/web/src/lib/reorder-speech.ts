import type { DndContextProps, UniqueIdentifier } from "@dnd-kit/core";
import { useRef } from "react";
import { useTranslation } from "react-i18next";

/**
 * What a screen reader says while a set's items are reordered (issue #891):
 * each one's title and place in the list, in the reader's language. On its own,
 * dnd-kit says their ids, in English. `rows` is the list as it's shown.
 */
export function useReorderSpeech(rows: { id: string; title: string }[]): DndContextProps["accessibility"] {
  const { t } = useTranslation();
  /** Moved since it was picked up: dnd-kit also says it's over its own place at once, with nothing to tell yet. */
  const moved = useRef(false);
  const say = (key: "picked" | "moved" | "dropped" | "cancelled", id: UniqueIdentifier, at: UniqueIdentifier) => {
    const row = rows.find((one) => one.id === id);
    const place = rows.findIndex((one) => one.id === at) + 1;
    return row && place > 0 ? t(`sets.reorder.${key}`, { title: row.title, place, count: rows.length }) : undefined;
  };
  return {
    screenReaderInstructions: { draggable: t("sets.reorder.how") },
    announcements: {
      onDragStart: ({ active }) => {
        moved.current = false;
        return say("picked", active.id, active.id);
      },
      onDragOver: ({ active, over }) => {
        if (!over || (over.id === active.id && !moved.current)) return undefined;
        moved.current = true;
        return say("moved", active.id, over.id);
      },
      onDragEnd: ({ active, over }) => (over ? say("dropped", active.id, over.id) : say("cancelled", active.id, active.id)),
      onDragCancel: ({ active }) => say("cancelled", active.id, active.id),
    },
  };
}

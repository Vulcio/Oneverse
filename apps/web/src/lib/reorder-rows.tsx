import { Accessibility, Feedback, KeyboardSensor, PointerActivationConstraints, PointerSensor, type DragEndEvent, type DragOverEvent, type DragStartEvent } from "@dnd-kit/dom";
import { isSortable } from "@dnd-kit/dom/sortable";
import { DragDropProvider } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { moveSetRow, setRows, type SetlistDetail, type SetlistItem, type SetRow } from "@oneverse/core";
import { setInOrder } from "@oneverse/planning/components/set-segments";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { setItemTitle } from "#/lib/setlists";

type Row = SetRow<SetlistItem>;
type Rowed = { row: Row; index: number };

/** 4 px before a press on a handle is a drag, whatever presses it: by default a finger would have to hold still first. */
const SENSORS = [PointerSensor.configure({ activationConstraints: [new PointerActivationConstraints.Distance({ value: 4 })] }), KeyboardSensor];

/** Put down at once: gliding to its place, the row would be in the page twice until it gets there. */
const FEEDBACK = Feedback.configure({ dropAnimation: null });

/** One row lifted out of the order and put at an index. */
function placed(rows: readonly Row[], id: string, index: number): Row[] {
  const row = rows.find((one) => one.id === id);
  const rest = rows.filter((one) => one.id !== id);
  if (row) rest.splice(index, 0, row);
  return rest;
}

/** The cells of a table's row keep their widths while it's lifted out of the table. */
function holdWidths(element: Element | undefined) {
  if (element?.tagName !== "TBODY") return;
  const cells = [...element.querySelectorAll<HTMLElement>(":scope > tr > td")];
  const widths = cells.map((cell) => cell.getBoundingClientRect().width);
  cells.forEach((cell, at) => (cell.style.width = `${widths[at]}px`));
}

type ReorderRowsProps = {
  /** Fixed, so the server and the browser give the same. */
  id: string;
  set: SetlistDetail;
  onReorder: (set: SetlistDetail, ids: string[]) => void;
  /** Draws the rows, in the order they have while one is moved. */
  children: (rows: Rowed[]) => ReactNode;
};

/**
 * A set's items and segments, reordered by their handles (useReorderRow): the
 * mouse, a finger or the keyboard. A screen reader says each one's title and
 * place in the reader's language (issue #891); on its own, dnd-kit says ids,
 * in English.
 */
export function ReorderRows(props: ReorderRowsProps) {
  const { i18n } = useTranslation();
  // What dnd-kit says is given to it once.
  return <Rows key={i18n.language} {...props} />;
}

function Rows({ id, set, onReorder, children }: ReorderRowsProps) {
  const { t } = useTranslation();
  const rows = setRows(set);
  /** The rows as they'd be put down now, while one is moved. */
  const [moving, setMoving] = useState<{ id: string; index: number } | null>(null);
  /** The rows once it's put down at an index, a segment with what's in it; null where the viewer can't put it. */
  const landing = (row: string, index: number) => {
    const over = rows[index];
    const order = over ? moveSetRow(rows, row, over.id) : null;
    return order && setInOrder(set, order) ? order : null;
  };
  const say = (key: "picked" | "moved" | "dropped" | "cancelled", moved: string, order: readonly { id: string }[] = rows) => {
    const row = rows.find((one) => one.id === moved);
    if (!row) return undefined;
    const title = row.kind === "segment" ? row.segment.name : setItemTitle(row.item, t);
    return t(`sets.reorder.${key}`, { title, place: order.findIndex((one) => one.id === moved) + 1, count: rows.length });
  };
  const latest = { landing, say, t };
  const speech = useRef(latest);
  useLayoutEffect(() => {
    speech.current = latest;
  });
  const [accessibility] = useState(() =>
    Accessibility.configure({
      id,
      debounce: 100,
      screenReaderInstructions: { draggable: t("sets.reorder.how") },
      announcements: {
        dragstart: ({ operation: { source } }: DragStartEvent) => (source ? speech.current.say("picked", String(source.id)) : undefined),
        dragover: ({ operation: { source, target } }: DragOverEvent) => {
          if (!source || !isSortable(target) || target.id === source.id) return undefined;
          const order = speech.current.landing(String(source.id), target.index);
          return order ? speech.current.say("moved", String(source.id), order) : speech.current.t("sets.reorder.refused");
        },
        dragend: ({ operation: { source }, canceled }: DragEndEvent) => {
          if (!isSortable(source)) return undefined;
          const order = canceled ? null : speech.current.landing(String(source.id), source.index);
          return order ? speech.current.say("dropped", String(source.id), order) : speech.current.say("cancelled", String(source.id));
        },
      },
    }),
  );
  const [plugins] = useState(() => (defaults: Parameters<Extract<Parameters<typeof DragDropProvider>[0]["plugins"], (...args: never[]) => unknown>>[0]) => [...defaults, accessibility, FEEDBACK]);
  const shown = moving ? placed(rows, moving.id, moving.index) : rows;
  return (
    <DragDropProvider
      plugins={plugins}
      sensors={SENSORS}
      onBeforeDragStart={({ operation }) => holdWidths(operation.source?.element)}
      onDragOver={(event) => {
        // React moves the rows, not dnd-kit in the page behind it: a move refused, or a segment's items, then land right.
        event.preventDefault();
        const { source, target } = event.operation;
        if (source && isSortable(target) && target.id !== source.id) setMoving({ id: String(source.id), index: target.index });
      }}
      onDragEnd={({ operation: { source }, canceled }) => {
        setMoving(null);
        if (canceled || !isSortable(source)) return;
        const order = landing(String(source.id), source.index);
        const moved = order && order.some((row, at) => row.id !== rows[at]?.id) ? setInOrder(set, order) : null;
        if (moved) onReorder(moved.set, moved.ids);
      }}
    >
      {children(shown.map((row, index) => ({ row, index })))}
    </DragDropProvider>
  );
}

/** A row of ReorderRows: `ref` for the row, `handle` for the button that moves it. `movable`: false, others still pass it. */
export function useReorderRow({ id, index, movable }: { id: string; index: number; movable: boolean }) {
  const { t } = useTranslation();
  const { ref, handleRef, isDragSource, sortable } = useSortable({ id, index, disabled: { draggable: !movable } });
  useEffect(() => {
    if (isDragSource) return;
    for (const cell of sortable.element?.tagName === "TBODY" ? sortable.element.querySelectorAll<HTMLElement>(":scope > tr > td") : []) cell.style.removeProperty("width");
  }, [isDragSource, sortable]);
  // Without a handle, dnd-kit makes the whole row a button for a screen reader, and a disabled one here: it's given one that isn't on the page.
  const row = useCallback(
    (element: HTMLElement | null) => {
      ref(element);
      if (element && !movable) handleRef(document.createElement("button"));
    },
    [ref, handleRef, movable],
  );
  return { ref: row, handle: { ref: handleRef, "aria-roledescription": t("sets.reorder.role") }, dragging: isDragSource };
}

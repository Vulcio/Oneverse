import { deckBounds, deckLineAngle, deckLineEnds, deckLineFromEnds, deckSnap, deckSnapMove, deckSnapTargets, deckTurnTowards, resizeDeckBox, type DeckBox, type DeckDocument, type DeckElement, type DeckHandle, type DeckSlide } from "@oneverse/core";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";

/**
 * The slide being edited (issue #648): drawn as screens draw it, with what
 * can be done to it on top - choose elements (a click, Shift for more, a
 * frame dragged round them), move them, resize and turn one by its handles,
 * drag a line's ends - lined up on the slide and one another by guides
 * (Ctrl or ⌘ held turns them off). The element being typed into is left out
 * of the drawing and given to `editor` instead.
 */
export function SlideCanvas({
  deck,
  slide,
  look,
  editable,
  selection,
  editing,
  onSelect,
  onEdit,
  onChange,
  editor,
}: {
  deck: Pick<DeckDocument, "size">;
  slide: DeckSlide;
  look: DeckLook;
  editable: boolean;
  selection: string[];
  editing: string | null;
  onSelect: (ids: string[]) => void;
  onEdit: (id: string | null) => void;
  /** A change to the slide; `gesture` names a drag, so its steps are undone as one. */
  onChange: (edit: (slide: DeckSlide) => DeckSlide, gesture?: string) => void;
  editor: (element: Extract<DeckElement, { kind: "text" }>) => ReactNode;
}) {
  const { t } = useTranslation();
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [marquee, setMarquee] = useState<DeckBox | null>(null);
  const gestures = useRef(0);
  const { width, height } = deck.size;

  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const fit = () => setScale(element.clientWidth / width || 0);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [width]);

  const chosen = slide.elements.filter((element) => selection.includes(element.id));
  const single = chosen.length === 1 ? chosen[0]! : null;
  const edited = editing ? slide.elements.find((element): element is Extract<DeckElement, { kind: "text" }> => element.id === editing && element.kind === "text") : undefined;
  const shown = edited ? { ...slide, elements: slide.elements.filter((element) => element.id !== edited.id) } : slide;
  // Handles keep their size on screen whatever the slide's scale.
  const px = (value: number) => (scale ? value / scale : value);

  /** Where a pointer is on the slide, in canvas units. */
  const at = (event: { clientX: number; clientY: number }): [number, number] => {
    const box = stage.current!.getBoundingClientRect();
    return [(event.clientX - box.left) / scale, (event.clientY - box.top) / scale];
  };

  /** Follows a drag until it's let go: `move` gets how far it's gone (canvas units) and the last event. */
  const drag = (event: ReactPointerEvent, move: (dx: number, dy: number, event: PointerEvent, gesture: string) => void, end?: (moved: boolean) => void) => {
    event.preventDefault();
    event.stopPropagation();
    const [sx, sy] = at(event);
    const gesture = `drag-${++gestures.current}`;
    let moved = false;
    const onMove = (next: PointerEvent) => {
      const [x, y] = at(next);
      // A click that wobbles a little isn't a drag.
      if (!moved && Math.hypot(x - sx, y - sy) < px(3)) return;
      moved = true;
      move(x - sx, y - sy, next, gesture);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setGuides({ x: [], y: [] });
      end?.(moved);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const place = (ids: ReadonlySet<string>, edit: (element: DeckElement) => DeckElement, gesture: string) => onChange((current) => ({ ...current, elements: current.elements.map((element) => (ids.has(element.id) ? edit(element) : element)) }), gesture);

  const startMove = (event: ReactPointerEvent, element: DeckElement) => {
    if (event.button !== 0) return;
    const shift = event.shiftKey;
    const wasChosen = selection.includes(element.id);
    const ids = shift ? (wasChosen ? selection : [...selection, element.id]) : wasChosen ? selection : [element.id];
    if (!wasChosen) onSelect(ids);
    if (editing && editing !== element.id) onEdit(null);
    if (!editable) return void event.stopPropagation();
    const moving = new Set(ids);
    const start = new Map(slide.elements.filter((one) => moving.has(one.id)).map((one) => [one.id, one]));
    const box = union([...start.values()].map(deckBounds));
    const targets = deckSnapTargets(slide.elements, deck.size, moving);
    drag(
      event,
      (dx, dy, next, gesture) => {
        const snapped = next.ctrlKey || next.metaKey ? { dx, dy, guides: { x: [], y: [] } } : deckSnapMove(box, dx, dy, targets, px(6));
        setGuides(snapped.guides);
        place(moving, (one) => ({ ...one, x: round(start.get(one.id)!.x + snapped.dx), y: round(start.get(one.id)!.y + snapped.dy) }), gesture);
      },
      (moved) => {
        // A click on one of several chosen (no Shift) chooses it alone; a click on a chosen text box types in it.
        if (moved) return;
        if (shift && wasChosen) onSelect(selection.filter((id) => id !== element.id));
        else if (!shift && wasChosen && selection.length > 1) onSelect([element.id]);
        else if (!shift && wasChosen && element.kind === "text" && editing !== element.id) onEdit(element.id);
      },
    );
  };

  const startResize = (event: ReactPointerEvent, element: DeckElement, handle: DeckHandle) => {
    const start = element;
    const corner = handle.x !== 0 && handle.y !== 0;
    const targets = deckSnapTargets(slide.elements, deck.size, new Set([element.id]));
    drag(event, (dx, dy, next, gesture) => {
      const keepRatio = next.shiftKey !== (corner && element.kind === "picture");
      const box = resizeDeckBox(start, handle, dx, dy, keepRatio);
      const lines: { x: number[]; y: number[] } = { x: [], y: [] };
      if (!start.rotate && !keepRatio && !(next.ctrlKey || next.metaKey)) {
        // The side being pulled snaps; the other stays.
        if (handle.x) {
          const snap = deckSnap([handle.x === 1 ? box.x + box.w : box.x], targets.x, px(6));
          if (snap) {
            if (handle.x === 1) box.w += snap.shift;
            else {
              box.x += snap.shift;
              box.w -= snap.shift;
            }
            lines.x.push(snap.at);
          }
        }
        if (handle.y) {
          const snap = deckSnap([handle.y === 1 ? box.y + box.h : box.y], targets.y, px(6));
          if (snap) {
            if (handle.y === 1) box.h += snap.shift;
            else {
              box.y += snap.shift;
              box.h -= snap.shift;
            }
            lines.y.push(snap.at);
          }
        }
      }
      setGuides(lines);
      place(new Set([element.id]), (one) => ({ ...one, x: round(box.x), y: round(box.y), w: round(Math.max(1, box.w)), h: round(Math.max(1, box.h)) }), gesture);
    });
  };

  const startTurn = (event: ReactPointerEvent, element: DeckElement) => {
    drag(event, (_dx, _dy, next, gesture) => {
      const [x, y] = at(next);
      let turn = deckTurnTowards(element, x, y, next.shiftKey ? 15 : undefined);
      // Close to straight is straight.
      const straight = Math.round(turn / 90) * 90;
      if (!next.shiftKey && Math.abs(turn - straight) < 3) turn = straight === 180 ? -180 : straight;
      place(new Set([element.id]), (one) => ({ ...one, rotate: turn || undefined }), gesture);
    });
  };

  const startEnd = (event: ReactPointerEvent, element: DeckElement, which: "start" | "end") => {
    const ends = deckLineEnds(element);
    const fixed = which === "start" ? ends.end : ends.start;
    const from = which === "start" ? ends.start : ends.end;
    const targets = deckSnapTargets(slide.elements, deck.size, new Set([element.id]));
    drag(event, (dx, dy, next, gesture) => {
      let point: [number, number] = [from[0] + dx, from[1] + dy];
      const lines: { x: number[]; y: number[] } = { x: [], y: [] };
      if (next.shiftKey) point = deckLineAngle(fixed, point);
      else if (!(next.ctrlKey || next.metaKey)) {
        const sx = deckSnap([point[0]], [...targets.x, fixed[0]], px(6));
        const sy = deckSnap([point[1]], [...targets.y, fixed[1]], px(6));
        if (sx) {
          point[0] += sx.shift;
          lines.x.push(sx.at);
        }
        if (sy) {
          point[1] += sy.shift;
          lines.y.push(sy.at);
        }
      }
      setGuides(lines);
      const line = which === "start" ? deckLineFromEnds(point, fixed) : deckLineFromEnds(fixed, point);
      place(new Set([element.id]), (one) => ({ ...one, ...line, flip: line.flip }), gesture);
    });
  };

  const startMarquee = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    if (editing) onEdit(null);
    const [sx, sy] = at(event);
    const before = event.shiftKey ? selection : [];
    if (!event.shiftKey) onSelect([]);
    drag(
      event,
      (dx, dy) => {
        const box = { x: Math.min(sx, sx + dx), y: Math.min(sy, sy + dy), w: Math.abs(dx), h: Math.abs(dy) };
        setMarquee(box);
        const inside = slide.elements.filter((element) => overlaps(deckBounds(element), box)).map((element) => element.id);
        onSelect([...new Set([...before, ...inside])]);
      },
      () => setMarquee(null),
    );
  };

  return (
    <div ref={stage} className="relative w-full max-w-5xl rounded-md bg-black shadow-lg select-none" style={{ aspectRatio: `${width} / ${height}` }} data-testid="deck-stage">
      <div className="absolute inset-0 overflow-hidden rounded-md">
        <DeckSlideView deck={deck} slide={shown} look={look} />
      </div>
      {scale ? (
        <div className="absolute top-0 left-0" style={{ width, height, transform: `scale(${scale})`, transformOrigin: "0 0" }} onPointerDown={startMarquee} data-testid="slide-canvas">
          {slide.elements.map((element) =>
            element.id === editing ? null : (
              <div
                key={element.id}
                style={hitBox(element, px(16))}
                className={editable ? "cursor-move" : "cursor-pointer"}
                onPointerDown={(event) => startMove(event, element)}
                onDoubleClick={() => editable && element.kind === "text" && onEdit(element.id)}
                data-testid="slide-element"
                data-element-id={element.id}
                data-kind={element.kind === "shape" ? element.shape : element.kind}
                data-selected={selection.includes(element.id) || undefined}
                aria-label={element.kind === "text" ? t("slidesApp.textBoxLabel") : t(`slidesApp.kind.${element.kind === "shape" ? element.shape : element.kind}`)}
              />
            ),
          )}
          {edited ? (
            <div style={{ position: "absolute", left: edited.x, top: edited.y, width: edited.w, height: edited.h, transform: edited.rotate ? `rotate(${edited.rotate}deg)` : undefined }} onPointerDown={(event) => event.stopPropagation()}>
              {editor(edited)}
            </div>
          ) : null}
          {/* What's chosen: a frame round each; one alone gets its handles. */}
          {chosen.map((element) =>
            element === single && editable && isLine(element) ? null : (
              <div key={element.id} className="pointer-events-none absolute" style={{ ...frame(element), outline: `${px(element.id === editing ? 1 : 1.5)}px ${element.id === editing ? "dashed" : "solid"} var(--color-primary)` }} />
            ),
          )}
          {single && editable && isLine(single) ? <LineHandles element={single} size={px(12)} onEnd={(event, which) => startEnd(event, single, which)} /> : null}
          {single && editable && !isLine(single) && single.id !== editing ? <BoxHandles element={single} size={px(10)} reach={px(28)} onResize={(event, handle) => startResize(event, single, handle)} onTurn={(event) => startTurn(event, single)} /> : null}
          {guides.x.map((x) => (
            <div key={`x${x}`} className="pointer-events-none absolute top-0 bg-pink-500" style={{ left: x - px(0.5), width: px(1), height }} data-testid="snap-guide" />
          ))}
          {guides.y.map((y) => (
            <div key={`y${y}`} className="pointer-events-none absolute left-0 bg-pink-500" style={{ top: y - px(0.5), height: px(1), width }} data-testid="snap-guide" />
          ))}
          {marquee ? <div className="pointer-events-none absolute border-primary bg-primary/10" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h, borderWidth: px(1) }} /> : null}
        </div>
      ) : null}
    </div>
  );
}

const HANDLES: DeckHandle[] = [
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
];

/** A box's eight resize handles and the turn handle above it, all turned with it. */
function BoxHandles({ element, size, reach, onResize, onTurn }: { element: DeckElement; size: number; reach: number; onResize: (event: ReactPointerEvent, handle: DeckHandle) => void; onTurn: (event: ReactPointerEvent) => void }) {
  const turn = element.rotate ?? 0;
  return (
    <div className="pointer-events-none absolute" style={frame(element)}>
      {HANDLES.map((handle) => (
        <div
          key={`${handle.x}${handle.y}`}
          className="pointer-events-auto absolute rounded-[2px] border-primary bg-white"
          style={{ left: `${(handle.x + 1) * 50}%`, top: `${(handle.y + 1) * 50}%`, width: size, height: size, margin: -size / 2, borderWidth: size / 7, cursor: resizeCursor(handle, turn) }}
          onPointerDown={(event) => onResize(event, handle)}
          data-testid="resize-handle"
          data-handle={`${handle.x},${handle.y}`}
        />
      ))}
      <div className="pointer-events-auto absolute rounded-full border-primary bg-white" style={{ left: "50%", top: -reach, width: size * 1.1, height: size * 1.1, margin: (-size * 1.1) / 2, borderWidth: size / 7, cursor: "grab" }} onPointerDown={onTurn} data-testid="turn-handle" />
    </div>
  );
}

/** A line's two ends, each dragged on its own. */
function LineHandles({ element, size, onEnd }: { element: DeckElement; size: number; onEnd: (event: ReactPointerEvent, which: "start" | "end") => void }) {
  const ends = deckLineEnds(element);
  return (
    <>
      {(["start", "end"] as const).map((which) => (
        <div key={which} className="absolute cursor-crosshair rounded-full border-primary bg-white" style={{ left: ends[which][0], top: ends[which][1], width: size, height: size, margin: -size / 2, borderWidth: size / 6 }} onPointerDown={(event) => onEnd(event, which)} data-testid="line-end" data-end={which} />
      ))}
    </>
  );
}

const CURSORS = ["ns-resize", "nesw-resize", "ew-resize", "nwse-resize"];
/** The arrows a handle shows, turned with its box. */
function resizeCursor(handle: DeckHandle, turn: number) {
  const angle = (Math.atan2(handle.y, handle.x) * 180) / Math.PI + 90 + turn;
  const step = ((Math.round(angle / 45) % 4) + 4) % 4;
  return CURSORS[step];
}

const round = (value: number) => Math.round(value * 100) / 100;
const isLine = (element: DeckElement) => element.kind === "shape" && element.shape === "line";

/** An element's box on the slide, turned as it's drawn. */
function frame(element: DeckElement) {
  return { left: element.x, top: element.y, width: element.w, height: element.h, transform: element.rotate ? `rotate(${element.rotate}deg)` : undefined };
}

/** Where an element can be grabbed: its box, or for a line a band along it (a flat line has no height). */
function hitBox(element: DeckElement, thickness: number) {
  if (isLine(element)) {
    const { start, end } = deckLineEnds(element);
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    const angle = (Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI;
    return { position: "absolute" as const, left: (start[0] + end[0]) / 2 - length / 2, top: (start[1] + end[1]) / 2 - thickness / 2, width: length, height: thickness, transform: `rotate(${angle}deg)` };
  }
  return { position: "absolute" as const, ...frame(element), minWidth: thickness, minHeight: thickness };
}

function union(boxes: DeckBox[]): DeckBox {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { x: left, y: top, w: right - left, h: bottom - top };
}

const overlaps = (a: DeckBox, b: DeckBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

import { useScale } from "@oneverse/ui/components/scaled";
import { NOTE_MARGIN_GAP, NOTE_MARGIN_WIDTH, noteMarginWidth, placeInRows, rowsRoom, stackInMargin, type NoteAnchor, type NotePlacement, type NoteRow } from "@oneverse/core";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

/**
 * Notes beside what they're on, or in the margin (issue #264): drawn over the
 * chart, each one placed by measuring where its word, chord, line or section
 * is. Beside: under the word or chord (lines move apart for them), at the end
 * of a line, beside a section's name. Margin: in the room kept on the chart's
 * right, level with what it's on, a thin line leading to it - narrower when
 * room is short, and beside what they're on when there's none (the Display
 * panel says so).
 */

export interface OverlayNote {
  id: string;
  passId: string;
  anchor: NoteAnchor;
  /** The note as drawn (its look, size and colour already). */
  node: ReactNode;
}

interface Placed {
  x: number;
  y: number;
  /** Where its line leads from (margin), in the chart's coordinates. */
  from?: { x: number; y: number };
  target?: { x: number; y: number; width: number; height: number };
  /** In the margin: its number, also shown on what it's on. */
  number?: number;
}

/** Room under each line for the notes beside its words (px, by `${passId}|${lineId}`), and the margin's width with the gap before it (0: it doesn't fit), as big as the text size makes them. */
export interface OverlayLayout {
  room: Record<string, number>;
  margin: number;
}

/** The charts whose margin doesn't fit right now, for the Display panel to say so. */
const crowded = new Set<symbol>();
const crowdedListeners = new Set<() => void>();
function setCrowded(id: symbol, on: boolean) {
  if (crowded.has(id) === on) return;
  if (on) crowded.add(id);
  else crowded.delete(id);
  for (const listener of crowdedListeners) listener();
}
/** Whether a chart on the page has no room for its notes' margin (they're beside what they're on instead). */
export function useMarginCrowded(): boolean {
  return useSyncExternalStore(
    (listener) => {
      crowdedListeners.add(listener);
      return () => crowdedListeners.delete(listener);
    },
    () => crowded.size > 0,
    () => false,
  );
}
/** A margin note's number, on it and on what it's on. */
const BADGE = 15;

export function NotesOverlay({
  notes,
  placement,
  color,
  onLayout,
}: {
  notes: OverlayNote[];
  placement: Exclude<NotePlacement, "below">;
  /** The connectors' colour (margin). */
  color: string;
  onLayout: (layout: OverlayLayout) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const noteRefs = useRef(new Map<string, HTMLDivElement>());
  const [placed, setPlaced] = useState<Record<string, Placed>>({});
  const [hovered, setHovered] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;
  const last = useRef("");
  // The room each line has now (measured lines include it).
  const lastRoom = useRef<Record<string, number>>({});
  const [margin, setMargin] = useState(0);
  const scale = useScale();
  const [crowdedId] = useState(() => Symbol("chart"));
  useLayoutEffect(() => () => setCrowded(crowdedId, false), [crowdedId]);

  // Measured again as the chart changes size (a window resized, fonts loaded, lines moved apart).
  useLayoutEffect(() => {
    const root = ref.current?.parentElement;
    if (!root) return;
    const observer = new ResizeObserver(() => setTick((n) => n + 1));
    observer.observe(root);
    void document.fonts?.ready.then(() => setTick((n) => n + 1));
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const root = ref.current?.parentElement;
    if (!root) return;
    const measured = measureNotes(root, notes, noteRefs.current, placement, scale, lastRoom.current);
    setCrowded(crowdedId, placement === "margin" && measured.margin === 0);
    setPlaced(measured.placed);
    setMargin(measured.margin);
    const reported = { room: Object.fromEntries(Object.entries(measured.room).map(([key, height]) => [key, height * scale])), margin: measured.margin ? (measured.margin + NOTE_MARGIN_GAP) * scale : 0 };
    const layout = JSON.stringify(reported);
    if (layout !== last.current) {
      last.current = layout;
      lastRoom.current = measured.room;
      onLayoutRef.current(reported);
    }
  }, [notes, placement, tick, crowdedId, scale]);

  return (
    <div ref={ref} className="pointer-events-none absolute inset-0" data-notes-overlay={margin ? "margin" : "beside"} aria-hidden={false}>
      <Connectors placed={placed} hovered={hovered} color={color} />
      <MarginNumbers placed={placed} hovered={hovered} color={color} />
      {notes.map((note) => {
        const place = placed[note.id];
        return (
          <div
            key={note.id}
            ref={(element) => {
              if (element) noteRefs.current.set(note.id, element);
              else noteRefs.current.delete(note.id);
            }}
            className="pointer-events-auto absolute"
            style={{
              left: (place?.x ?? 0) * scale,
              top: (place?.y ?? 0) * scale,
              visibility: place ? "visible" : "hidden",
              maxWidth: (margin ? margin - BADGE - 6 : NOTE_MARGIN_WIDTH) * scale,
            }}
            onPointerEnter={() => setHovered(note.id)}
            onPointerLeave={() => setHovered((current) => (current === note.id ? null : current))}
            onFocus={() => setHovered(note.id)}
            onBlur={() => setHovered((current) => (current === note.id ? null : current))}
            data-note-placed={note.id}
          >
            {note.node}
          </div>
        );
      })}
    </div>
  );
}

/** The lines from margin notes to what they're on, and what the note under the pointer is on. */
function Connectors({ placed, hovered, color }: { placed: Record<string, Placed>; hovered: string | null; color: string }) {
  const scale = useScale();
  const hoveredPlace = hovered ? placed[hovered] : undefined;
  return (
    <svg className="absolute inset-0 size-full overflow-visible" aria-hidden>
      <g transform={`scale(${scale})`}>
        {Object.entries(placed).map(([id, place]) =>
          place.from ? (
            <path
              key={id}
              d={connector(place.from, { x: place.x - BADGE - 8, y: place.y + 10 })}
              fill="none"
              stroke={color}
              strokeWidth={hovered === id ? 2 : 1}
              strokeOpacity={hovered === id ? 0.9 : 0.45}
              strokeDasharray={hovered === id ? undefined : "3 3"}
              data-note-connector={id}
            />
          ) : null,
        )}
        {hoveredPlace?.target ? (
          <rect x={hoveredPlace.target.x - 2} y={hoveredPlace.target.y - 1} width={hoveredPlace.target.width + 4} height={hoveredPlace.target.height + 2} rx={3} fill={color} fillOpacity={0.15} stroke={color} strokeOpacity={0.7} />
        ) : null}
      </g>
    </svg>
  );
}

/** In the margin, each note's number: beside it, and on what it's on. */
function MarginNumbers({ placed, hovered, color }: { placed: Record<string, Placed>; hovered: string | null; color: string }) {
  return Object.entries(placed).map(([id, place]) =>
    place.number && place.target ? (
      <span key={`${id}:numbers`}>
        <Badge x={place.target.x + place.target.width - 3} y={place.target.y - BADGE / 2 - 1} color={color} number={place.number} hovered={hovered === id} testId={`note-number-target-${place.number}`} />
        <Badge x={place.x - BADGE - 5} y={place.y + 10 - BADGE / 2} color={color} number={place.number} hovered={hovered === id} testId={`note-number-${place.number}`} />
      </span>
    ) : null,
  );
}

type Box = { x: number; y: number; width: number; height: number };

/**
 * Where each note goes, measured on the page: in the margin when it fits
 * (level with what it's on, a line from the end of its text), else beside
 * what it's on. Worked out at the usual size, whatever the text size
 * (Practice's and Live's): measured divided by `scale`, placed times it.
 * `lastRoom` is the room under each line now, which measured lines include.
 */
function measureNotes(root: HTMLElement, notes: OverlayNote[], elements: Map<string, HTMLDivElement>, placement: Exclude<NotePlacement, "below">, scale: number, lastRoom: Record<string, number>): { placed: Record<string, Placed>; room: Record<string, number>; margin: number } {
  const rootRect = root.getBoundingClientRect();
  const local = (rect: DOMRect): Box => ({ x: (rect.left - rootRect.left) / scale, y: (rect.top - rootRect.top) / scale, width: rect.width / scale, height: rect.height / scale });
  const width = root.offsetWidth / scale;
  const marginWidth = placement === "margin" ? noteMarginWidth(width) : null;
  const placed: Record<string, Placed> = {};
  // Beside: under each line, rows of notes that don't overlap.
  const rows = new Map<string, NoteRow[]>();
  const inMargin: { id: string; y: number; height: number; from: { x: number; y: number }; target: Box }[] = [];
  for (const note of notes) {
    const element = elements.get(note.id);
    const pass = element ? root.querySelector<HTMLElement>(`[data-pass="${CSS.escape(note.passId)}"]`) : null;
    if (!element || !pass) continue;
    const size = { width: element.offsetWidth / scale, height: element.offsetHeight / scale };
    const anchor = note.anchor;
    const lineEl = "lineId" in anchor ? pass.querySelector<HTMLElement>(`[data-line-id="${CSS.escape(anchor.lineId)}"]`) : null;
    const target = targetRect(pass, lineEl, anchor);
    if (!target) continue;
    const box = local(target);
    if (marginWidth !== null) {
      const midY = box.y + box.height / 2;
      inMargin.push({ id: note.id, y: midY - size.height / 2, height: size.height, from: { x: marginFrom(pass, lineEl, anchor, box, local), y: midY }, target: box });
    } else placed[note.id] = { ...beside(pass, lineEl, anchor, box, size, width, local, (key) => rows.get(key) ?? rows.set(key, []).get(key)!, lastRoom), target: box };
  }
  const room: Record<string, number> = {};
  for (const [key, lineRows] of rows) room[key] = rowsRoom(lineRows);
  if (marginWidth !== null)
    for (const item of stackInMargin(inMargin)) placed[item.id] = { x: width - marginWidth + BADGE + 6, y: item.top, from: item.from, target: item.target, number: item.number };
  return { placed, room, margin: marginWidth ?? 0 };
}

/** Where a margin note's line starts: after the end of the line's text, or of a section's whole heading (its name, "changed", a key change) - nothing crossed. */
function marginFrom(pass: HTMLElement, lineEl: HTMLElement | null, anchor: NoteAnchor, box: Box, local: (rect: DOMRect) => Box): number {
  const end = lineEl ? lineEnd(lineEl) : null;
  const heading = anchor.kind === "section" ? pass.querySelector<HTMLElement>("[data-pass-heading] p") : null;
  const endBox = end ? local(end.getBoundingClientRect()) : heading ? local(contentRect(heading)) : null;
  return endBox ? endBox.x + endBox.width + 6 : box.x + box.width + 6;
}

/** A note beside what it's on: under its word or chord (in the room under its line), at the end of its line, beside its section's name, else under what it's on. */
function beside(
  pass: HTMLElement,
  lineEl: HTMLElement | null,
  anchor: NoteAnchor,
  box: Box,
  size: { width: number; height: number },
  width: number,
  local: (rect: DOMRect) => Box,
  rowsOf: (key: string) => NoteRow[],
  lastRoom: Record<string, number>,
): { x: number; y: number } {
  if ((anchor.kind === "chord" || anchor.kind === "word") && lineEl) {
    const line = local(lineEl.getBoundingClientRect());
    const key = `${pass.dataset.pass}|${anchor.lineId}`;
    const { x, top } = placeInRows(rowsOf(key), box.x, size, width);
    // The room asked for is under the line as drawn without it.
    const lineBottom = line.y + line.height - (lastRoom[key] ?? 0);
    return { x, y: lineBottom + 2 + top };
  }
  if (anchor.kind === "line" && lineEl) {
    // At the end of the line, else under it.
    const end = lineEnd(lineEl);
    const at = end ? local(end.getBoundingClientRect()) : box;
    const x = at.x + at.width + 8;
    return x + size.width <= width ? { x, y: at.y + at.height - size.height } : { x: 0, y: box.y + box.height + 2 };
  }
  if (anchor.kind === "section") {
    const heading = pass.querySelector<HTMLElement>("[data-pass-heading] span") ?? pass;
    const at = local(heading.getBoundingClientRect());
    return { x: at.x + at.width + 8, y: at.y + (at.height - size.height) / 2 };
  }
  return { x: 0, y: box.y + box.height + 2 };
}

/** What a note is on, on the page: the chord, the word's first character to its last, the line, the section's name, the pass. */
function targetRect(pass: HTMLElement, lineEl: HTMLElement | null, anchor: NoteAnchor): DOMRect | null {
  switch (anchor.kind) {
    case "chord":
      return lineEl?.querySelector(`[data-chord-ref="${CSS.escape(anchor.chordId)}"]`)?.getBoundingClientRect() ?? lineEl?.getBoundingClientRect() ?? null;
    case "word": {
      if (!lineEl) return null;
      return wordRect(lineEl, anchor.at) ?? lineEl.getBoundingClientRect();
    }
    case "line":
      return (lineEl && (lineEnd(lineEl) ? textRect(lineEl) : lineEl.getBoundingClientRect())) ?? null;
    case "section":
      return (pass.querySelector("[data-pass-heading] span") ?? pass).getBoundingClientRect();
    default:
      return pass.getBoundingClientRect();
  }
}

/** The word starting at character `at` of a line, as drawn (it may run across pieces of the line, a chord in the middle). */
function wordRect(lineEl: HTMLElement, at: number): DOMRect | null {
  const pieces = [...lineEl.querySelectorAll<HTMLElement>("[data-at]")]
    .map((element) => ({ from: Number(element.dataset.at), node: element.firstChild }))
    .filter((piece): piece is { from: number; node: Text } => piece.node?.nodeType === Node.TEXT_NODE);
  const text = (index: number) => {
    const piece = pieces.find((one) => index >= one.from && index < one.from + one.node.length);
    return piece ? { piece, char: piece.node.data[index - piece.from]! } : null;
  };
  const first = text(at);
  if (!first) return null;
  // To the word's last character: the next space, or the line's end.
  let last = at;
  while (true) {
    const next = text(last + 1);
    if (!next || /\s/.test(next.char)) break;
    last++;
  }
  const end = text(last)!;
  const range = document.createRange();
  range.setStart(first.piece.node, at - first.piece.from);
  range.setEnd(end.piece.node, last - end.piece.from + 1);
  return range.getBoundingClientRect();
}

/** The last piece of a line's text: where the line ends. */
function lineEnd(lineEl: HTMLElement): HTMLElement | null {
  const pieces = [...lineEl.querySelectorAll<HTMLElement>("[data-at]")].filter((piece) => piece.textContent?.trim());
  return pieces.at(-1) ?? null;
}

/** A line's text, first character to last. */
function textRect(lineEl: HTMLElement): DOMRect {
  const pieces = [...lineEl.querySelectorAll<HTMLElement>("[data-at]")].filter((piece) => piece.textContent?.trim());
  if (pieces.length === 0) return lineEl.getBoundingClientRect();
  const range = document.createRange();
  range.setStartBefore(pieces[0]!);
  range.setEndAfter(pieces.at(-1)!);
  return range.getBoundingClientRect();
}

/** A line from the end of a line's text to its note: across, then down or up to it. */
function connector(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const bend = to.x - 14;
  if (Math.abs(to.y - from.y) < 2) return `M ${from.x} ${from.y} H ${to.x}`;
  return `M ${from.x} ${from.y} H ${bend} V ${to.y} H ${to.x}`;
}

/** A margin note's number (issue #264): in its colour, bolder while the note is pointed at. */
function Badge({ x, y, color, number, hovered, testId }: { x: number; y: number; color: string; number: number; hovered: boolean; testId: string }) {
  const scale = useScale();
  return (
    <span
      className="absolute flex items-center justify-center rounded-full font-sans text-[length:calc(9px*var(--scale,1))] leading-none font-bold text-white tabular-nums"
      style={{ left: x * scale, top: y * scale, width: BADGE * scale, height: BADGE * scale, backgroundColor: color, opacity: hovered ? 1 : 0.85, boxShadow: hovered ? `0 0 0 2px ${color}55` : undefined }}
      data-testid={testId}
    >
      {number}
    </span>
  );
}

/** What's written in an element, first character to last (not the element's full width). */
function contentRect(element: HTMLElement): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

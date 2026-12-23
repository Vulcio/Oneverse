import { deckOverview, deckPlaces, deckSlideName, type DeckDocument, type DeckPlace, type DeckSlide } from "@oneverse/core";
import type { DeckLook } from "@oneverse/screen/components/deck-slide";
import { Maximize, Minus, Plus, RotateCw, Route, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { cn } from "@oneverse/ui/lib/utils";
import { CanvasMap, mapZoom, useBoxSize } from "./canvas-map";

/** How close, in pixels, a slide dragged lines up with another. */
const SNAP_PX = 8;
/** How long the view flies to a slide coming in on the canvas, when nothing else was chosen. */
export const CANVAS_SECONDS = 1.6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 1000) / 1000;

/** What a pointer is doing: moving the view, or a slide's place, from where both were. */
type Drag = { id: number; kind: "pan" | "move" | "resize" | "turn"; slideId?: string; x: number; y: number; view: DeckPlace; place?: DeckPlace; middle?: { x: number; y: number }; moved: boolean };

/**
 * The deck's canvas (issue #831): its slides where they are on the map, to
 * drag, resize and turn. Dragging beside them moves the view, the wheel
 * zooms, a double click opens a slide. A slide moved gets its own place; the
 * others stay on the path of the slides' order.
 */
export function CanvasEditor({ document, look, selected, editable, onSelect, onOpen, onChange }: { document: DeckDocument; look: DeckLook; selected: string | null; editable: boolean; onSelect: (slideId: string) => void; onOpen: (slideId: string) => void; onChange: (edit: (document: DeckDocument) => DeckDocument, gesture?: string) => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const boxSize = useBoxSize(box);
  const places = useMemo(() => deckPlaces(document.slides), [document.slides]);
  const [view, setView] = useState(() => deckOverview(places.values(), document.size));
  const drag = useRef<Drag | null>(null);
  const drags = useRef(0);
  const ratio = document.size.height / document.size.width;
  const zoom = mapZoom(view, boxSize, document.size);
  const chosen = document.slides.find((slide) => slide.id === selected);
  const flown = document.slides.every((slide, index) => index === 0 || slide.transition?.effect === "canvas");

  const setPlace = (slideId: string, edit: (place: DeckPlace) => DeckPlace, gesture?: string) =>
    onChange((current) => {
      const now = deckPlaces(current.slides).get(slideId);
      if (!now) return current;
      const next = edit(now);
      const place = { x: round(clamp(next.x, -1000, 1000)), y: round(clamp(next.y, -1000, 1000)), scale: round(clamp(next.scale, 0.05, 20)), turn: round(((((next.turn + 180) % 360) + 360) % 360) - 180) };
      return { ...current, slides: current.slides.map((slide) => (slide.id === slideId ? { ...slide, place } : slide)) };
    }, gesture);

  const zoomBy = (factor: number, at = { x: boxSize.width / 2, y: boxSize.height / 2 }) =>
    setView((now) => {
      const scale = clamp(now.scale * factor, 0.1, 400);
      // What's under the pointer stays there.
      const [before, after] = [mapZoom(now, boxSize, document.size), mapZoom({ ...now, scale }, boxSize, document.size)];
      const [dx, dy] = [at.x - boxSize.width / 2, at.y - boxSize.height / 2];
      return { ...now, scale, x: now.x + dx / before - dx / after, y: now.y + (dy / before - dy / after) / ratio };
    });
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined);
  wheel.current = (event) => {
    event.preventDefault();
    const frame = box.current!.getBoundingClientRect();
    zoomBy(Math.exp(clamp(event.deltaY, -120, 120) * (event.ctrlKey ? 0.01 : 0.002)), { x: event.clientX - frame.left, y: event.clientY - frame.top });
  };
  useEffect(() => {
    const element = box.current;
    // Not React's: its wheel listener can't stop the page from scrolling or zooming.
    const listen = (event: WheelEvent) => wheel.current(event);
    element?.addEventListener("wheel", listen, { passive: false });
    return () => element?.removeEventListener("wheel", listen);
  }, []);

  const start = (event: PointerEvent, kind: Drag["kind"], slide?: DeckSlide) => {
    if (event.button !== 0 || drag.current) return;
    event.stopPropagation();
    box.current?.setPointerCapture(event.pointerId);
    drags.current += 1;
    const place = slide && places.get(slide.id);
    const frame = box.current!.getBoundingClientRect();
    const middle = place && { x: frame.left + boxSize.width / 2 + (place.x - view.x) * zoom, y: frame.top + boxSize.height / 2 + (place.y - view.y) * zoom * ratio };
    drag.current = { id: event.pointerId, kind, slideId: slide?.id, x: event.clientX, y: event.clientY, view, place, middle, moved: false };
    if (slide) onSelect(slide.id);
  };
  const move = (event: PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
    if (!now.moved && Math.hypot(dx, dy) < 4) return;
    now.moved = true;
    if (now.kind === "pan") return setView({ ...now.view, x: now.view.x - dx / zoom, y: now.view.y - dy / (zoom * ratio) });
    const { slideId, place, middle } = now;
    if (!editable || !slideId || !place || !middle) return;
    const gesture = `drag-canvas-${drags.current}`;
    if (now.kind === "move") {
      const others = [...places].filter(([id]) => id !== slideId).map(([, one]) => one);
      const near = (value: number, all: number[], unit: number) => all.find((one) => Math.abs(one - value) * unit < SNAP_PX) ?? value;
      const [x, y] = [near(place.x + dx / zoom, others.map((one) => one.x), zoom), near(place.y + dy / (zoom * ratio), others.map((one) => one.y), zoom * ratio)];
      return setPlace(slideId, (current) => ({ ...current, x, y }), gesture);
    }
    const [from, to] = [
      { x: now.x - middle.x, y: now.y - middle.y },
      { x: event.clientX - middle.x, y: event.clientY - middle.y },
    ];
    if (now.kind === "resize") return setPlace(slideId, (current) => ({ ...current, scale: place.scale * (Math.hypot(to.x, to.y) / Math.max(1, Math.hypot(from.x, from.y))) }), gesture);
    const turned = place.turn + ((Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x)) * 180) / Math.PI;
    // Level, upright and the angles between catch; Shift turns by 15.
    const catches = event.shiftKey ? 15 : 45;
    const caught = Math.round(turned / catches) * catches;
    setPlace(slideId, (current) => ({ ...current, turn: event.shiftKey || Math.abs(caught - turned) < 3 ? caught : turned }), gesture);
  };
  const end = (event: PointerEvent) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const keys = (event: KeyboardEvent, slide: DeckSlide) => {
    const by = event.shiftKey ? 0.25 : 0.05;
    const arrow = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] } as Record<string, [number, number]>)[event.key];
    if (event.key === "Enter") onOpen(slide.id);
    else if (arrow && editable) setPlace(slide.id, (place) => ({ ...place, x: place.x + arrow[0], y: place.y + arrow[1] }), `canvas-nudge-${slide.id}`);
    else return;
    event.preventDefault();
    // Not the editor's keys too: nothing on the slide moves.
    event.stopPropagation();
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-muted/40 text-foreground select-none active:cursor-grabbing" onPointerDown={(event) => start(event, "pan")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid="canvas-editor">
        <CanvasMap document={document} slides={document.slides} look={look} view={view} box={boxSize} path top={selected}>
          {(slide, place, scale) => {
            const on = slide.id === selected;
            // Drawn inside the zoomed map: lines and handles keep their size on the page.
            const px = (value: number) => value / scale;
            const n = document.slides.indexOf(slide) + 1;
            return (
              <>
                <button
                  type="button"
                  className={cn("absolute inset-0 outline-none", editable && "cursor-move", slide.hidden && "bg-background/60")}
                  style={{ boxShadow: `0 0 0 ${px(on ? 3 : 1)}px var(${on ? "--color-primary" : "--color-border"})` }}
                  aria-label={deckSlideName(slide, t("slidesApp.slide", { n }))}
                  aria-pressed={on}
                  onPointerDown={(event) => start(event, "move", slide)}
                  onFocus={() => onSelect(slide.id)}
                  onDoubleClick={() => onOpen(slide.id)}
                  onKeyDown={(event) => keys(event, slide)}
                  data-testid="canvas-slide"
                  data-slide-id={slide.id}
                  data-place={`${round(place.x)} ${round(place.y)} ${round(place.scale)} ${round(place.turn)}`}
                  data-own-place={slide.place ? "" : undefined}
                />
                <span className="pointer-events-none absolute left-0 origin-bottom-left rounded bg-background px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums shadow-sm" style={{ bottom: `calc(100% + ${px(6)}px)`, transform: `scale(${px(1)})` }}>
                  {n}
                </span>
                {on && editable ? (
                  <>
                    <span className="absolute cursor-nwse-resize rounded-sm border-2 border-primary bg-background" style={{ right: px(-8), bottom: px(-8), width: px(16), height: px(16), borderWidth: px(2) }} onPointerDown={(event) => start(event, "resize", slide)} title={t("slidesApp.canvas.resize")} data-testid="canvas-resize" />
                    <span className="absolute left-1/2 flex cursor-grab items-center justify-center rounded-full bg-primary text-primary-foreground" style={{ top: px(-34), width: px(24), height: px(24), marginLeft: px(-12) }} onPointerDown={(event) => start(event, "turn", slide)} title={t("slidesApp.canvas.turn")} data-testid="canvas-turn">
                      <RotateCw style={{ width: px(14), height: px(14) }} aria-hidden />
                    </span>
                  </>
                ) : null}
              </>
            );
          }}
        </CanvasMap>
        <div className="absolute right-4 bottom-4 flex items-center gap-0.5 rounded-xl border bg-background p-1 shadow-lg" onPointerDown={(event) => event.stopPropagation()}>
          <Button size="icon" variant="ghost" className="size-8" onClick={() => zoomBy(1.25)} aria-label={t("slidesApp.canvas.zoomOut")} title={t("slidesApp.canvas.zoomOut")} data-testid="canvas-zoom-out">
            <Minus />
          </Button>
          <Button size="icon" variant="ghost" className="size-8" onClick={() => zoomBy(0.8)} aria-label={t("slidesApp.canvas.zoomIn")} title={t("slidesApp.canvas.zoomIn")} data-testid="canvas-zoom-in">
            <Plus />
          </Button>
          <Button size="icon" variant="ghost" className="size-8" onClick={() => setView(deckOverview(places.values(), document.size))} aria-label={t("slidesApp.canvas.fit")} title={t("slidesApp.canvas.fit")} data-testid="canvas-fit">
            <Maximize />
          </Button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-background px-4 py-2">
        <p className="flex-1 basis-64 text-xs text-muted-foreground">{t(flown ? "slidesApp.canvas.hint" : "slidesApp.canvas.hintSome")}</p>
        {editable && chosen?.place ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onChange((current) => ({
                ...current,
                slides: current.slides.map((slide) => {
                  if (slide.id !== chosen.id) return slide;
                  const rest = { ...slide };
                  delete rest.place;
                  return rest;
                }),
              }))
            }
            data-testid="canvas-reset"
          >
            <Undo2 />
            {t("slidesApp.canvas.reset")}
          </Button>
        ) : null}
        {editable && !flown ? (
          <Button size="sm" onClick={() => onChange((current) => ({ ...current, slides: current.slides.map((slide) => (slide.transition?.effect === "canvas" ? slide : { ...slide, transition: { effect: "canvas", duration: CANVAS_SECONDS } })) }))} data-testid="canvas-fly-all">
            <Route />
            {t("slidesApp.canvas.flyAll")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

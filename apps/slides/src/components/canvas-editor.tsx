import { DECK_LIMITS, deckAddOverviews, deckCanvasView, deckLayOut, deckPlaces, deckPlaceTopic, deckSlideName, deckTidySections, deckTopics, newDeckSlide, readPlace, type DeckBackground, type DeckDocument, type DeckPlace, type DeckSection, type DeckSlide } from "@oneverse/core";
import type { DeckLook } from "@oneverse/screen/components/deck-slide";
import { ImagePlus, LayoutDashboard, Map as MapIcon, Maximize, Minus, Plus, RotateCw, Route, Trash2, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { ColorInput } from "@oneverse/ui/components/color-input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@oneverse/ui/components/popover";
import { cn } from "@oneverse/ui/lib/utils";
import { CanvasMap, mapBox, mapZoom, useBoxSize } from "./canvas-map";

/** How close, in pixels, a slide dragged lines up with another. */
const SNAP_PX = 8;
/** How long the view flies to a slide coming in on the canvas, when nothing else was chosen. */
export const CANVAS_SECONDS = 1.6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 1000) / 1000;

/** What has a place on the map: a slide, or a topic with its slides (issue #858). */
type Placed = { slide: string } | { topic: string };

/** An overview (issue #858): the whole canvas, on the first slide's colours, flown to when the others are. */
export function newOverview(document: DeckDocument, name: string): DeckSlide {
  const [first] = document.slides;
  const { color, fit, gradient } = first?.background ?? newDeckSlide().background;
  return newDeckSlide({ overview: true, name, background: { color, fit, ...(gradient ? { gradient } : {}) }, ...(document.slides.some((slide) => slide.transition?.effect === "canvas") ? { transition: { effect: "canvas", duration: CANVAS_SECONDS } } : {}) });
}

/** What a pointer is doing: moving the view, or a slide's or topic's place, from where both were. */
type Drag = { id: number; kind: "pan" | "move" | "resize" | "turn"; what?: Placed; x: number; y: number; view: DeckPlace; place?: DeckPlace; middle?: { x: number; y: number }; moved: boolean };

/**
 * The deck's canvas (issue #831): its slides where they are on the map, to
 * drag, resize and turn. Dragging beside them moves the view, the wheel
 * zooms, a double click opens a slide. A slide moved gets its own place; the
 * others stay on the path of the slides' order, or in their topic: laid out
 * by topics (issue #858), each section is a frame that moves with its slides.
 */
export function CanvasEditor({ document, look, selected, editable, onSelect, onOpen, onChange, onPicture }: { document: DeckDocument; look: DeckLook; selected: string | null; editable: boolean; onSelect: (slideId: string) => void; onOpen: (slideId: string) => void; onChange: (edit: (document: DeckDocument) => DeckDocument, gesture?: string) => void; /** Stores a picture with the deck, for a topic's cover: its file's id, or null when it can't. */ onPicture: (file: File) => Promise<string | null> }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const boxSize = useBoxSize(box);
  const places = useMemo(() => deckPlaces(document), [document]);
  const topics = useMemo(() => deckTopics(document), [document]);
  const onMap = document.slides.filter((slide) => !slide.overview);
  const [view, setView] = useState(() => deckCanvasView(document));
  const [topicId, setTopicId] = useState<string | null>(null);
  const drag = useRef<Drag | null>(null);
  const drags = useRef(0);
  const ratio = document.size.height / document.size.width;
  const zoom = mapZoom(view, boxSize, document.size);
  const topic = topics.find((one) => one.section && one.section.id === topicId);
  const chosen = topic ? undefined : document.slides.find((slide) => slide.id === selected);
  const flown = document.slides.every((slide, index) => index === 0 || slide.transition?.effect === "canvas");

  const placeOf = (deck: DeckDocument, what: Placed) => ("slide" in what ? deckPlaces(deck).get(what.slide) : deckTopics(deck).find((one) => one.section?.id === what.topic)?.place);
  const setPlace = (what: Placed, edit: (place: DeckPlace) => DeckPlace, gesture?: string) =>
    onChange((current) => {
      const now = placeOf(current, what);
      if (!now) return current;
      const place = readPlace(edit(now));
      return "topic" in what ? deckPlaceTopic(current, what.topic, place) : { ...current, slides: current.slides.map((slide) => (slide.id === what.slide ? { ...slide, place } : slide)) };
    }, gesture);
  const lay = (layout: "board" | null) => {
    onChange((current) => deckLayOut(current, layout));
    setTopicId(null);
    setView(deckCanvasView(deckLayOut(document, layout)));
  };
  const setCover = (sectionId: string, edit: (cover: DeckBackground | undefined) => DeckBackground | undefined, gesture?: string) =>
    onChange(
      (current) => ({
        ...current,
        sections: current.sections?.map((section) => {
          if (section.id !== sectionId) return section;
          const { cover, ...rest } = section;
          const next = edit(cover);
          return next ? { ...rest, cover: next } : rest;
        }),
      }),
      gesture,
    );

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

  const choose = (what: Placed) => {
    setTopicId("topic" in what ? what.topic : null);
    if ("slide" in what) onSelect(what.slide);
  };
  const start = (event: PointerEvent, kind: Drag["kind"], what?: Placed) => {
    if (event.button !== 0 || drag.current) return;
    event.stopPropagation();
    box.current?.setPointerCapture(event.pointerId);
    drags.current += 1;
    const place = what && placeOf(document, what);
    const frame = box.current!.getBoundingClientRect();
    const middle = place && { x: frame.left + boxSize.width / 2 + (place.x - view.x) * zoom, y: frame.top + boxSize.height / 2 + (place.y - view.y) * zoom * ratio };
    drag.current = { id: event.pointerId, kind, what, x: event.clientX, y: event.clientY, view, place, middle, moved: false };
    if (what) choose(what);
  };
  const move = (event: PointerEvent) => {
    const now = drag.current;
    if (!now || now.id !== event.pointerId) return;
    const [dx, dy] = [event.clientX - now.x, event.clientY - now.y];
    if (!now.moved && Math.hypot(dx, dy) < 4) return;
    now.moved = true;
    if (now.kind === "pan") return setView({ ...now.view, x: now.view.x - dx / zoom, y: now.view.y - dy / (zoom * ratio) });
    const { what, place, middle } = now;
    if (!editable || !what || !place || !middle) return;
    const gesture = `drag-canvas-${drags.current}`;
    if (now.kind === "move") {
      // A slide lines up with the slides, a topic with the topics.
      const others = "topic" in what ? topics.filter((one) => one.section?.id !== what.topic).map((one) => one.place) : onMap.filter((slide) => slide.id !== what.slide).map((slide) => places.get(slide.id)!);
      const near = (value: number, all: number[], unit: number) => all.find((one) => Math.abs(one - value) * unit < SNAP_PX) ?? value;
      const [x, y] = [near(place.x + dx / zoom, others.map((one) => one.x), zoom), near(place.y + dy / (zoom * ratio), others.map((one) => one.y), zoom * ratio)];
      return setPlace(what, (current) => ({ ...current, x, y }), gesture);
    }
    const [from, to] = [
      { x: now.x - middle.x, y: now.y - middle.y },
      { x: event.clientX - middle.x, y: event.clientY - middle.y },
    ];
    if (now.kind === "resize") return setPlace(what, (current) => ({ ...current, scale: place.scale * (Math.hypot(to.x, to.y) / Math.max(1, Math.hypot(from.x, from.y))) }), gesture);
    const turned = place.turn + ((Math.atan2(to.y, to.x) - Math.atan2(from.y, from.x)) * 180) / Math.PI;
    // Level, upright and the angles between catch; Shift turns by 15.
    const catches = event.shiftKey ? 15 : 45;
    const caught = Math.round(turned / catches) * catches;
    setPlace(what, (current) => ({ ...current, turn: event.shiftKey || Math.abs(caught - turned) < 3 ? caught : turned }), gesture);
  };
  const end = (event: PointerEvent) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
  };
  const keys = (event: KeyboardEvent, what: Placed) => {
    const by = event.shiftKey ? 0.25 : 0.05;
    const arrow = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] } as Record<string, [number, number]>)[event.key];
    if (event.key === "Enter" && "slide" in what) onOpen(what.slide);
    else if (arrow && editable) setPlace(what, (place) => ({ ...place, x: place.x + arrow[0], y: place.y + arrow[1] }), `canvas-nudge-${"slide" in what ? what.slide : what.topic}`);
    else return;
    event.preventDefault();
    // Not the editor's keys too: nothing on the slide moves.
    event.stopPropagation();
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={box} className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-muted/40 text-foreground select-none active:cursor-grabbing" onPointerDown={(event) => start(event, "pan")} onPointerMove={move} onPointerUp={end} onPointerCancel={end} data-testid="canvas-editor">
        <CanvasMap document={document} slides={onMap}
          look={look}
          view={view}
          box={boxSize}
          path
          top={topic ? null : selected}
          under={(scale) =>
            topics.map(({ section, place }) => {
              if (!section) return null;
              const on = section.id === topicId;
              const px = (value: number) => value / scale;
              return (
                <div key={section.id} className="absolute" style={mapBox(place, document.size)}>
                  <button
                    type="button"
                    className={cn("absolute inset-0 bg-foreground/5 outline-none", editable && "cursor-move")}
                    style={{ borderRadius: px(8), boxShadow: `0 0 0 ${px(on ? 3 : 1)}px var(${on ? "--color-primary" : "--color-border"})` }}
                    aria-label={t("slidesApp.canvas.topic", { name: section.name })}
                    aria-pressed={on}
                    onPointerDown={(event) => start(event, "move", { topic: section.id })}
                    onFocus={() => choose({ topic: section.id })}
                    onKeyDown={(event) => keys(event, { topic: section.id })}
                    data-testid="canvas-topic"
                    data-topic-id={section.id}
                    data-place={`${round(place.x)} ${round(place.y)} ${round(place.scale)} ${round(place.turn)}`}
                  />
                  <span className="pointer-events-none absolute left-0 max-w-64 origin-bottom-left truncate text-sm font-medium" style={{ bottom: `calc(100% + ${px(26)}px)`, transform: `scale(${px(1)})` }}>
                    {section.name}
                  </span>
                  {on && editable ? <Handles px={px} onResize={(event) => start(event, "resize", { topic: section.id })} onTurn={(event) => start(event, "turn", { topic: section.id })} /> : null}
                </div>
              );
            })
          }
        >
          {(slide, place, scale) => {
            const on = !topic && slide.id === selected;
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
                  onPointerDown={(event) => start(event, "move", { slide: slide.id })}
                  onFocus={() => choose({ slide: slide.id })}
                  onDoubleClick={() => onOpen(slide.id)}
                  onKeyDown={(event) => keys(event, { slide: slide.id })}
                  data-testid="canvas-slide"
                  data-slide-id={slide.id}
                  data-place={`${round(place.x)} ${round(place.y)} ${round(place.scale)} ${round(place.turn)}`}
                  data-own-place={slide.place ? "" : undefined}
                />
                <span className="pointer-events-none absolute left-0 origin-bottom-left rounded bg-background px-1.5 py-0.5 text-xs text-muted-foreground tabular-nums shadow-sm" style={{ bottom: `calc(100% + ${px(6)}px)`, transform: `scale(${px(1)})` }}>
                  {n}
                </span>
                {on && editable ? <Handles px={px} onResize={(event) => start(event, "resize", { slide: slide.id })} onTurn={(event) => start(event, "turn", { slide: slide.id })} /> : null}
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
          <Button size="icon" variant="ghost" className="size-8" onClick={() => setView(deckCanvasView(document, places))} aria-label={t("slidesApp.canvas.fit")} title={t("slidesApp.canvas.fit")} data-testid="canvas-fit">
            <Maximize />
          </Button>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-background px-4 py-2">
        <p className="flex-1 basis-64 text-xs text-muted-foreground">{t(topics.length ? "slidesApp.canvas.hintTopics" : flown ? "slidesApp.canvas.hint" : "slidesApp.canvas.hintSome")}</p>
        {editable && topic?.section ? <CoverButton name={topic.section.name} cover={topic.section.cover} onCover={(edit, gesture) => setCover(topic.section!.id, edit, gesture)} onPicture={onPicture} /> : null}
        {editable && (topic ? topic.section?.place : chosen?.place) ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onChange((current) => {
                const unplaced = <T extends DeckSlide | DeckSection>(one: T): T => {
                  if (one.id !== (topic?.section ?? chosen)?.id) return one;
                  const rest = { ...one };
                  delete rest.place;
                  return rest;
                };
                return { ...current, slides: current.slides.map(unplaced), ...(current.sections ? { sections: current.sections.map(unplaced) } : {}) };
              })
            }
            data-testid="canvas-reset"
          >
            <Undo2 />
            {t(topics.length ? "slidesApp.canvas.resetLayout" : "slidesApp.canvas.reset")}
          </Button>
        ) : null}
        {editable && onMap.length ? (
          <OverviewMenu
            topics={topics.length > 1}
            some={document.slides.some((slide) => slide.overview)}
            full={document.slides.length >= DECK_LIMITS.slides}
            onAdd={(where) => onChange((current) => ({ ...current, slides: deckAddOverviews(current, where, () => newOverview(current, t("slidesApp.canvas.overviewSlide"))).slides.slice(0, DECK_LIMITS.slides) }))}
            onRemove={() => onChange((current) => deckTidySections({ ...current, slides: current.slides.filter((slide) => !slide.overview) }))}
          />
        ) : null}
        {editable ? <LayoutButton byTopic={!!document.canvas} sections={!!document.sections?.length} placed={document.slides.some((slide) => slide.place) || !!document.sections?.some((section) => section.place)} onLay={lay} /> : null}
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

/** What's chosen on the map gets these: its corner resizes it, the round one turns it. */
function Handles({ px, onResize, onTurn }: { px: (value: number) => number; onResize: (event: PointerEvent) => void; onTurn: (event: PointerEvent) => void }) {
  const { t } = useTranslation();
  return (
    <>
      <span className="absolute cursor-nwse-resize rounded-sm border-2 border-primary bg-background" style={{ right: px(-8), bottom: px(-8), width: px(16), height: px(16), borderWidth: px(2) }} onPointerDown={onResize} title={t("slidesApp.canvas.resize")} data-testid="canvas-resize" />
      <span className="absolute left-1/2 flex cursor-grab items-center justify-center rounded-full bg-primary text-primary-foreground" style={{ top: px(-34), width: px(24), height: px(24), marginLeft: px(-12) }} onPointerDown={onTurn} title={t("slidesApp.canvas.turn")} data-testid="canvas-turn">
        <RotateCw style={{ width: px(14), height: px(14) }} aria-hidden />
      </span>
    </>
  );
}

/** By topic, or on one path. It asks first when something was placed by hand: those places go. */
function LayoutButton({ byTopic, sections, placed, onLay }: { byTopic: boolean; sections: boolean; placed: boolean; onLay: (layout: "board" | null) => void }) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const to = byTopic ? null : ("board" as const);
  const label = (
    <>
      <LayoutDashboard />
      {t(byTopic ? "slidesApp.canvas.onePath" : "slidesApp.canvas.byTopic")}
    </>
  );
  if (!byTopic && !sections) {
    return (
      <Popover>
        <PopoverTrigger render={<Button size="sm" variant="outline" data-testid="canvas-by-topic" />}>{label}</PopoverTrigger>
        <PopoverContent side="top" align="end" className="w-72 text-sm">
          {t("slidesApp.canvas.needsSections")}
        </PopoverContent>
      </Popover>
    );
  }
  if (!placed) {
    return (
      <Button size="sm" variant="outline" onClick={() => onLay(to)} data-testid="canvas-by-topic">
        {label}
      </Button>
    );
  }
  return (
    <Popover open={asking} onOpenChange={setAsking}>
      <PopoverTrigger render={<Button size="sm" variant="outline" data-testid="canvas-by-topic" />}>{label}</PopoverTrigger>
      <PopoverContent side="top" align="end" className="flex w-72 flex-col gap-3 text-sm">
        {t("slidesApp.canvas.placedGo")}
        <Button
          size="sm"
          className="self-end"
          onClick={() => {
            setAsking(false);
            onLay(to);
          }}
          data-testid="canvas-lay-out"
        >
          {t("slidesApp.canvas.layOut")}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/** Overviews put in the slides' order, where they're wanted; none by default (issue #858). */
function OverviewMenu({ topics, some, full, onAdd, onRemove }: { topics: boolean; some: boolean; full: boolean; onAdd: (where: "first" | "last" | "between") => void; onRemove: () => void }) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button size="sm" variant="outline" data-testid="canvas-overview-menu" />}>
        <MapIcon />
        {t("slidesApp.canvas.addOverview")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={full} onClick={() => onAdd("first")} data-testid="canvas-overview-first">
          {t("slidesApp.canvas.overviewFirst")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={full || !topics} onClick={() => onAdd("between")} data-testid="canvas-overview-between">
          {t("slidesApp.canvas.overviewBetween")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={full} onClick={() => onAdd("last")} data-testid="canvas-overview-last">
          {t("slidesApp.canvas.overviewLast")}
        </DropdownMenuItem>
        {some ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRemove} data-testid="canvas-overview-remove">
              <Trash2 />
              {t("slidesApp.canvas.overviewRemove")}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The chosen topic's cover: what overviews show in place of its slides, a colour or a picture with its name. */
function CoverButton({ name, cover, onCover, onPicture }: { name: string; cover: DeckBackground | undefined; onCover: (edit: (cover: DeckBackground | undefined) => DeckBackground | undefined, gesture?: string) => void; onPicture: (file: File) => Promise<string | null> }) {
  const { t } = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const plain = (color: string): DeckBackground => ({ color, fit: "cover" });
  return (
    <Popover>
      <PopoverTrigger render={<Button size="sm" variant="outline" data-testid="canvas-cover" />}>
        <ImagePlus />
        {t("slidesApp.canvas.cover")}
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="flex w-72 flex-col gap-3 text-sm">
        <p>
          <span className="font-medium">{t("slidesApp.canvas.coverOf", { name })}</span>
          <span className="block text-xs text-muted-foreground">{t("slidesApp.canvas.coverHint")}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5">
            <ColorInput value={cover && /^#/.test(cover.color) ? cover.color : COVER_COLOR} onChange={(color) => onCover((now) => (now ? { ...now, color } : plain(color)), "topic-cover")} testId="canvas-cover-color" />
            {t("slidesApp.canvas.coverColor")}
          </label>
          <Button size="sm" variant="outline" onClick={() => input.current?.click()} data-testid="canvas-cover-picture">
            {t("slidesApp.choosePicture")}
          </Button>
          {cover ? (
            <Button size="sm" variant="ghost" onClick={() => onCover(() => undefined)} data-testid="canvas-cover-none">
              {t("slidesApp.canvas.coverNone")}
            </Button>
          ) : null}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const [file] = event.target.files ?? [];
            event.target.value = "";
            if (file) void onPicture(file).then((id) => (id ? onCover((now) => ({ ...(now ?? plain(COVER_COLOR)), file: id, kind: "picture" })) : undefined));
          }}
          data-testid="canvas-cover-file"
        />
      </PopoverContent>
    </Popover>
  );
}

const COVER_COLOR = "#2f3a4a";

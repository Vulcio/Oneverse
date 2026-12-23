import { deckPlaces, deckSlidesOn, deckSlideFace, type DeckDocument, type DeckPlace, type DeckSlide } from "@oneverse/core";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from "react";

/** Where something is on the map, as CSS: a slide, a topic. */
export function mapBox(place: DeckPlace, size: DeckDocument["size"]): CSSProperties {
  const ratio = size.height / size.width;
  const [w, h] = [UNIT * place.scale, UNIT * ratio * place.scale];
  return { left: place.x * UNIT - w / 2, top: place.y * UNIT * ratio - h / 2, width: w, height: h, transform: place.turn ? `rotate(${place.turn}deg)` : undefined };
}

/** A slide's width on the map, unscaled, in pixels: the map is drawn at this size and its whole moved and zoomed. */
const UNIT = 640;

/** How big a map's box is on the page, as it changes; 0 by 0 until it's there. */
export function useBoxSize(box: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return size;
}

/** Page pixels to a slide's width on the map, seen from `view` in a box this big: what fits the view's own width and height. */
export function mapZoom(view: DeckPlace, box: { width: number; height: number }, size: DeckDocument["size"]): number {
  return Math.min(box.width, (box.height * size.width) / size.height) / view.scale;
}

/**
 * A deck's slides on its map (issue #831), seen from `view`: each at its
 * place, turned and as big as it is there. The editor's map and Play's
 * overview draw it; what goes with a slide (a button, handles) is `children`.
 */
export function CanvasMap({ document, slides, look, stepOf, view, box, moveMs = 0, path = false, top, under, children }: { document: DeckDocument; /** The ones drawn, of the deck's. */ slides: DeckSlide[]; look: DeckLook; /** The step each is drawn at; left out, the one with the most on it (issue #844). */ stepOf?: (slide: DeckSlide) => number | undefined; view: DeckPlace; box: { width: number; height: number }; /** Glides to a new view, in ms. */ moveMs?: number; /** A line from each slide to the next. */ path?: boolean; /** The one over the others, its handles with it; not over those lying on it. */ top?: string | null; /** What's on the map under the slides: its topics (issue #858). */ under?: (zoom: number) => ReactNode; children: (slide: DeckSlide, place: DeckPlace, zoom: number) => ReactNode }) {
  const { size } = document;
  const ratio = size.height / size.width;
  const places = deckPlaces(document);
  const zoom = mapZoom(view, box, size);
  if (!box.width || !box.height) return null;
  return (
    <div
      className="absolute top-0 left-0 size-0"
      style={{
        transform: `translate(${box.width / 2}px, ${box.height / 2}px) rotate(${-view.turn}deg) scale(${zoom / UNIT}) translate(${-view.x * UNIT}px, ${-view.y * UNIT * ratio}px)`,
        transition: moveMs ? `transform ${moveMs}ms cubic-bezier(0.65, 0, 0.35, 1)` : undefined,
      }}
      data-testid="canvas-map"
    >
      {path ? (
        <svg className="pointer-events-none absolute size-px overflow-visible" aria-hidden>
          <polyline points={slides.map((slide) => places.get(slide.id)!).map((place) => `${place.x * UNIT},${place.y * UNIT * ratio}`).join(" ")} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={2} strokeDasharray="6 6" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : null}
      {under?.(zoom / UNIT)}
      {slides.map((slide) => {
        const place = places.get(slide.id)!;
        return (
          <div key={slide.id} className="absolute" style={{ ...mapBox(place, size), zIndex: slide.id === top && !deckSlidesOn(document, slide, places).length ? 1 : undefined }}>
            <DeckSlideView deck={{ size }} slide={slide} look={look} step={stepOf ? stepOf(slide) : deckSlideFace(slide)} />
            {children(slide, place, zoom / UNIT)}
          </div>
        );
      })}
    </div>
  );
}

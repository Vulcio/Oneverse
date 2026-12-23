import { deckOverview, deckPlaces, deckSlideFace, deckSlideName, type DeckDocument } from "@oneverse/core";
import { DeckPlaysOnline, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CanvasMap, useBoxSize } from "./canvas-map";

const GLIDE_MS = 900;

/**
 * The whole canvas while playing (issue #831): the view backs off from the
 * slide shown until every slide is there; the one pressed is flown to.
 * `closing`: back to the slide it came from.
 */
export function CanvasOverview({ document, look, slideId, step, closing, onChosen }: { document: DeckDocument; look: DeckLook; slideId: string; /** The step of it that's shown. */ step: number; closing: boolean; onChosen: (slideId: string) => void }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const boxSize = useBoxSize(box);
  const slides = document.slides.filter((slide) => !slide.overview && (!slide.hidden || slide.id === slideId));
  const places = deckPlaces(document);
  // Where the view goes: a slide, or null for all of them.
  const [at, setAt] = useState<string | null>(slideId);
  const [ms] = useState(() => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : GLIDE_MS));
  const chosen = useRef(onChosen);
  chosen.current = onChosen;
  const ready = boxSize.width > 0;
  useEffect(() => {
    if (!ready) return;
    // Drawn from the slide first, for a frame, so there's something to back off from.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setAt((now) => (now === slideId ? null : now))));
    return () => cancelAnimationFrame(frame);
  }, [ready]);
  const [going, setGoing] = useState<string | null>(null);
  const target = going ?? (closing ? slideId : null);
  useEffect(() => {
    if (!target) return;
    setAt(target);
    const timer = setTimeout(() => chosen.current(target), ms);
    return () => clearTimeout(timer);
  }, [target, ms]);
  const view = (at && places.get(at)) || deckOverview(slides.map((slide) => places.get(slide.id)!), document.size);
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden bg-neutral-900" onClick={(event) => event.stopPropagation()} data-testid="deck-player-overview" data-at={at ?? "all"}>
      <DeckPlaysOnline.Provider value={false}>
        <CanvasMap document={document} slides={slides} look={look} stepOf={(slide) => (slide.id === slideId ? step : deckSlideFace(slide))} view={view} box={boxSize} moveMs={ms}>
          {(slide, _place, scale) => (
            <button
              type="button"
              className="absolute inset-0 outline-none hover:shadow-[0_0_0_var(--ring)_#fff] focus-visible:shadow-[0_0_0_var(--ring)_#fff]"
              style={{ "--ring": `${3 / scale}px` } as React.CSSProperties}
              aria-label={deckSlideName(slide, t("slidesApp.slide", { n: document.slides.indexOf(slide) + 1 }))}
              aria-current={slide.id === slideId || undefined}
              disabled={!!target}
              onClick={() => setGoing(slide.id)}
              data-testid="overview-slide"
              data-slide-id={slide.id}
            />
          )}
        </CanvasMap>
      </DeckPlaysOnline.Provider>
    </div>
  );
}

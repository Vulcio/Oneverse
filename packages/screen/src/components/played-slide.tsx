import { deckArrivalWait, type DeckDocument, type DeckSlide, type DeckTransition } from "@oneverse/core";
import { useLayoutEffect, useRef, useState } from "react";
import { DeckSlideView, type DeckLook } from "./deck-slide.js";

/**
 * The slide being played: at its step, its animations playing as they come,
 * and over the slide before it with its transition when it has one (issue
 * #652); otherwise a cut, as before.
 */
export function PlayedSlide({ document, slide, step, look }: { document: DeckDocument; slide: DeckSlide; step: number | undefined; look: DeckLook }) {
  const [leaving, setLeaving] = useState<{ slide: DeckSlide; step: number | undefined; transition: DeckTransition } | null>(null);
  const was = useRef({ slide, step });
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { slide, step };
    if (before.slide.id === slide.id) return;
    const transition = slide.transition;
    if (!transition || transition.effect === "none" || transition.duration === 0) return setLeaving(null);
    setLeaving({ slide: before.slide, step: before.step, transition });
    const timer = setTimeout(() => setLeaving(null), transition.duration * 1000 + 50);
    return () => clearTimeout(timer);
  }, [slide.id]);
  useLayoutEffect(() => {
    was.current.step = step;
  }, [step]);
  return (
    <>
      {leaving ? <DeckSlideView key={`${leaving.slide.id}-out`} deck={document} slide={leaving.slide} look={look} phase="out" step={leaving.step} transition={leaving.transition} morphWith={slide} /> : null}
      <DeckSlideView key={slide.id} deck={document} slide={slide} look={look} phase={leaving ? "in" : "still"} step={step} animate wait={deckArrivalWait(leaving?.transition) * 1000} transition={leaving?.transition} morphWith={leaving?.slide} />
    </>
  );
}

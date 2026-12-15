import type { ScreenSlide } from "@oneverse/core";
import { useEffect, useRef } from "react";

/**
 * A deck's slide that moves on by itself (PowerPoint's "After", a slide's
 * `seconds`): `advance` called once its time is up, while `active` (shown
 * on the screens, not blacked out, this device's to move). Every device
 * that may move the screens counts it; they all send the same next slide.
 * Started again when another slide is shown.
 */
export function useDeckAdvance(slide: ScreenSlide | undefined, active: boolean, advance: () => void) {
  const latest = useRef(advance);
  latest.current = advance;
  const after = active ? slide?.deck?.advance : undefined;
  const key = slide ? `${slide.deck?.slideId ?? slide.passId}:${slide.deck?.step ?? 0}` : null;
  useEffect(() => {
    if (after === undefined) return;
    const timer = setTimeout(() => latest.current(), Math.max(0, after) * 1000);
    return () => clearTimeout(timer);
  }, [after, key]);
}

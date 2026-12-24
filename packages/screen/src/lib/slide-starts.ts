import { useRef } from "react";

/**
 * When a presentation's slides came up (issue #911), by their ids, on the
 * device's clock: the one shown, and those before it as they were, so a
 * countdown on a slide that's leaving doesn't start again. One come back to
 * starts again. Its animations' steps are the same slide.
 */
export function useSlideStarts(slideId: string | null): Record<string, number> {
  const shown = useRef<{ slideId: string | null; starts: Record<string, number> }>({ slideId: null, starts: {} });
  if (shown.current.slideId !== slideId) shown.current = { slideId, starts: slideId ? { ...shown.current.starts, [slideId]: Date.now() } : shown.current.starts };
  return shown.current.starts;
}

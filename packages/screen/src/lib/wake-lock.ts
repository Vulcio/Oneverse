import { useEffect } from "react";

/**
 * Keeps the screen on while the page is shown (where the browser can), as
 * long as `enabled`. Safari gives it only within a moment of a tap (issue
 * #969), which a page that's just opened isn't: refused, or taken back by the
 * device, it's asked for again on the next tap or key.
 */
export function useWakeLock(enabled = true) {
  useEffect(() => {
    if (!enabled || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let active = true;
    const request = () => {
      if (document.visibilityState !== "visible" || asking || (lock && !lock.released)) return;
      asking = true;
      navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (active) lock = sentinel;
          else void sentinel.release();
        })
        .catch(() => {
          // Refused (no tap yet, battery saver): the next tap asks again.
        })
        .finally(() => {
          asking = false;
        });
    };
    request();
    // The browser drops the lock when the page is hidden; take it again on return.
    document.addEventListener("visibilitychange", request);
    // The end of a tap is what counts as one; captured, whatever the page does with it.
    const taps = ["pointerup", "click", "keydown"] as const;
    for (const tap of taps) document.addEventListener(tap, request, { capture: true, passive: true });
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", request);
      for (const tap of taps) document.removeEventListener(tap, request, { capture: true });
      void lock?.release();
    };
  }, [enabled]);
}

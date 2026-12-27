import { useEffect, useSyncExternalStore } from "react";
import { scrollerOf } from "#/lib/pinch-zoom";

/**
 * A PDF full screen (issue #1013): Songverse's own interface goes, only the
 * pages stay. The page is the same one underneath - what isn't marked
 * `data-full-screen-keep` is hidden (styles/app.css) - so scrolling,
 * autoscroll, swipes and pedals go on as they were.
 */
const ATTRIBUTE = "data-pdf-full-screen";

let on = false;
/** The browser's own bars were hidden for this, and come back with it. */
let hidBrowser = false;
const listeners = new Set<() => void>();

/** Safari on an iPhone has no full screen for a page, and on an iPad leaves it on a swipe down, the way a page is scrolled back up. */
function browserCanHide(): boolean {
  const appleTouch = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return document.fullscreenEnabled && !appleTouch;
}

function onFullscreenChange() {
  // Left the browser's way (Escape, F11): Songverse comes back too.
  if (!document.fullscreenElement && hidBrowser) {
    hidBrowser = false;
    setPdfFullScreen(false);
  }
}

function onKey(event: KeyboardEvent) {
  if (event.key !== "Escape" || event.defaultPrevented) return;
  event.preventDefault();
  setPdfFullScreen(false);
}

/** The page being read and how far down it, to come back to once the pages have another width. */
function placeRead(): () => void {
  const pages = [...document.querySelectorAll<HTMLElement>("[data-testid=pdf-page]")];
  const top = (page: HTMLElement) => {
    const scroller = scrollerOf(page);
    return page.getBoundingClientRect().top - (scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top);
  };
  const page = pages.find((one) => top(one) + one.offsetHeight > 0);
  // Not read into yet: from the start.
  if (!page || top(page) >= 0) return () => page && page === pages[0] && scrollerOf(page).scrollTo({ top: 0, behavior: "instant" });
  const through = -top(page) / page.offsetHeight;
  return () => scrollerOf(page).scrollBy({ top: top(page) + through * page.offsetHeight, behavior: "instant" });
}

export function setPdfFullScreen(next: boolean) {
  if (next === on) return;
  on = next;
  const keepPlace = placeRead();
  document.documentElement.toggleAttribute(ATTRIBUTE, next);
  keepPlace();
  if (next) {
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    if (browserCanHide() && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(
        () => {
          // Left again before it came.
          if (on) hidBrowser = true;
          else void document.exitFullscreen().catch(() => {});
        },
        () => {},
      );
    }
  } else {
    window.removeEventListener("keydown", onKey);
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    if (hidBrowser && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    hidBrowser = false;
  }
  for (const listener of listeners) listener();
}

export function usePdfFullScreen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => on,
    () => false,
  );
}

/** Songverse comes back when what `shown` says is over: the PDF closed in Practice, Live left. */
export function usePdfFullScreenWhile(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    return () => setPdfFullScreen(false);
  }, [shown]);
}

import { useEffect, useSyncExternalStore } from "react";
import { dialogOpen } from "@oneverse/ui/lib/open-dialog";
import { deviceChoice } from "@oneverse/ui/lib/device-store";
import { scrollerOf } from "#/lib/pinch-zoom";
import { keepSheetPlace } from "#/lib/sheet-pages";
import { useSheetOnScreen } from "#/lib/sheet-view";

/**
 * A PDF full screen (issue #1013), or sheet music (issue #1095): Songverse's own interface goes, only the
 * pages stay. The page is the same one underneath - what isn't marked
 * `data-full-screen-keep` is hidden (styles/app.css) - so scrolling,
 * autoscroll, swipes and pedals go on as they were. Read as one long scroll,
 * or a whole page at a time: each page then takes the screen, the scroll
 * stopping only at their tops, and a tap, a swipe or a key turns them. Sheet
 * music turns its own pages (lib/sheet-pages.ts), and a tap plays from a bar.
 */
const ATTRIBUTE = "data-pdf-full-screen";

/** How the pages are read, kept on the device. */
const reading = deviceChoice("songverse.pdfFullScreen", "scroll", ["scroll", "pages"]);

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

const TURNS: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 };

/** Before Live's own keys: past the last page, or before the first, they're Live's (the next song). */
function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || dialogOpen()) return;
  const turn = TURNS[event.key];
  if (event.key === "Escape") setPdfFullScreen(false);
  else if (!turn || !turnPage(turn)) return;
  event.preventDefault();
}

let touch: { x: number; y: number; at: number } | null = null;

function onTouchStart(event: TouchEvent) {
  const finger = event.touches[0];
  touch = event.touches.length === 1 && finger ? { x: finger.clientX, y: finger.clientY, at: Date.now() } : null;
}

/** A swipe sideways turns the page, as it changes song in Live; Live leaves alone one that did. */
function onTouchEnd(event: TouchEvent) {
  const start = touch;
  const finger = event.changedTouches[0];
  touch = null;
  if (!start || !finger || zoomedIn()) return;
  const dx = finger.clientX - start.x;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(finger.clientY - start.y) * 2 || Date.now() - start.at > 800) return;
  if (turnPage(dx < 0 ? 1 : -1) && event.cancelable) event.preventDefault();
}

/** A tap on the left third of a page goes back, elsewhere on. */
function onClick(event: MouseEvent) {
  if (zoomedIn() || !(event.target as Element | null)?.closest("[data-testid=pdf-page]")) return;
  turnPage(event.clientX < window.innerWidth / 3 ? -1 : 1);
}

/** Zoomed by the browser's own pinch: fingers move around the page. */
const zoomedIn = () => (window.visualViewport?.scale ?? 1) > 1.05;

/** Goes to the next or the previous page, of the next song's under it too; false when there's none, or no page is being read. */
function turnPage(by: 1 | -1): boolean {
  if (reading.get() !== "pages") return false;
  const stops = [...document.querySelectorAll<HTMLElement>("[data-testid=pdf-page], [data-testid=live-song][data-full-screen-keep]")];
  const at = stops.filter((stop) => topOf(stop) <= 5).length - 1;
  const next = stops[at + by];
  if (!next || !stops[at]?.matches("[data-testid=pdf-page]")) return false;
  scrollerOf(next).scrollBy({ top: topOf(next), behavior: "instant" });
  return true;
}

/** How far under the top of what scrolls it an element is. */
function topOf(element: HTMLElement): number {
  const scroller = scrollerOf(element);
  return element.getBoundingClientRect().top - (scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top);
}

/** The page being read and how far down it, to come back to once the pages have another width. */
function placeRead(): () => void {
  const pages = [...document.querySelectorAll<HTMLElement>("[data-testid=pdf-page]")];
  const page = pages.find((one) => topOf(one) + one.offsetHeight > 5);
  if (!page) return keepSheetPlace();
  // Not read into yet: from the start.
  if (page === pages[0] && topOf(page) >= 0) return () => scrollerOf(page).scrollTo({ top: 0, behavior: "instant" });
  const through = Math.max(0, -topOf(page) / page.offsetHeight);
  return () => scrollerOf(page).scrollBy({ top: topOf(page) + (on && reading.get() === "pages" ? 0 : through * page.offsetHeight), behavior: "instant" });
}

export function setPdfFullScreen(next: boolean) {
  if (next === on) return;
  on = next;
  const keepPlace = placeRead();
  if (next) document.documentElement.setAttribute(ATTRIBUTE, reading.get());
  else document.documentElement.removeAttribute(ATTRIBUTE);
  keepPlace();
  if (next) {
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("touchstart", onTouchStart, { capture: true, passive: true });
    window.addEventListener("touchend", onTouchEnd, { capture: true, passive: false });
    window.addEventListener("click", onClick);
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
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("touchstart", onTouchStart, true);
    window.removeEventListener("touchend", onTouchEnd, true);
    window.removeEventListener("click", onClick);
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

/** One long scroll, or a whole page at a time: from the page being read. */
export function setPdfReading(next: "scroll" | "pages") {
  const keepPlace = placeRead();
  reading.set(next);
  if (!on) return;
  document.documentElement.setAttribute(ATTRIBUTE, next);
  keepPlace();
}

export const usePdfReading = reading.use;

/** Whole pages of a PDF are being turned: autoscroll waits, as there's nothing to scroll. */
export function usePdfPageTurns(): boolean {
  const pages = reading.use() === "pages";
  const sheet = useSheetOnScreen();
  return usePdfFullScreen() && pages && !sheet;
}

/** Songverse comes back when what `shown` says is over: the PDF or the sheet closed in Practice, Live left. */
export function usePdfFullScreenWhile(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    return () => setPdfFullScreen(false);
  }, [shown]);
}

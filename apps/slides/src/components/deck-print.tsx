import { deckSlideFace, type DeckDocument } from "@oneverse/core";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { DeckLiveHere } from "@oneverse/screen/components/deck-widget";
import { useEffect } from "react";
import { createPortal } from "react-dom";

/** Canvas units in an inch, as in the PowerPoint export: a page is the slide's size. */
const UNITS_PER_INCH = 144;
/** CSS pixels in an inch, on screen and on paper. */
const CSS_PX_PER_INCH = 96;
/** How long pictures and fonts get to arrive before the print dialog opens, at most. */
const READY_MS = 8000;

/**
 * Every slide the deck shows, a page each, for the browser's print dialog
 * (issue #721): printed, or saved as a PDF. Drawn as screens draw them, as
 * made, or at the step with the most on it when something leaves (issue #844); hidden slides left out. Mounted to print, it
 * calls `onDone` once the dialog is closed.
 */
export function DeckPrint({ document: deck, look, onDone }: { document: DeckDocument; look: DeckLook; onDone: () => void }) {
  const width = deck.size.width / UNITS_PER_INCH;
  const height = deck.size.height / UNITS_PER_INCH;
  const slides = deck.slides.filter((slide) => !slide.hidden);
  useEffect(() => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onDone();
    };
    const pictures = () =>
      Promise.all(
        [...globalThis.document.querySelectorAll<HTMLImageElement>("[data-deck-print] img")].map((image) =>
          image.complete
            ? null
            : new Promise((resolve) => {
                image.addEventListener("load", resolve, { once: true });
                image.addEventListener("error", resolve, { once: true });
              }),
        ),
      );
    // Filters (issue #327) are drawn once their picture is read.
    const filters = async () => {
      while (!done && globalThis.document.querySelector('[data-deck-print] [data-testid="picture-filter"][data-state="waiting"]')) await new Promise((resolve) => setTimeout(resolve, 100));
    };
    const timer = setTimeout(() => {
      void Promise.race([Promise.all([globalThis.document.fonts.ready, pictures(), filters()]), new Promise((resolve) => setTimeout(resolve, READY_MS))]).then(() => {
        if (done) return;
        window.addEventListener("afterprint", finish, { once: true });
        // Some browsers' print() waits for the dialog, others' returns at once: either way, afterprint says it's closed.
        window.print();
      });
    }, 300);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
    };
    // Printed once, as it was when asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return createPortal(
    <div data-deck-print data-testid="deck-print" className="deck-print">
      <style>{`
        @page { size: ${width}in ${height}in; margin: 0; }
        .deck-print { position: fixed; left: 0; top: 0; z-index: -1; opacity: 0; pointer-events: none; }
        .deck-print-page { position: relative; width: ${width}in; height: ${height}in; overflow: hidden; break-after: page; }
        .deck-print-page:last-child { break-after: auto; }
        @media print {
          html, body { background: none !important; }
          body > *:not(.deck-print) { display: none !important; }
          .deck-print { position: static; opacity: 1; z-index: auto; }
          * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <DeckLiveHere.Provider value="print">
      {slides.map((slide) => (
        <div key={slide.id} className="deck-print-page" data-testid="deck-print-page">
          {/* Drawn at the deck's own size, then shrunk to the page: what's measured on the screen holds on paper. */}
          <div style={{ width: deck.size.width, height: deck.size.height, transform: `scale(${(width * CSS_PX_PER_INCH) / deck.size.width})`, transformOrigin: "0 0" }}>
            <DeckSlideView deck={deck} slide={slide} look={look} step={deckSlideFace(slide)} className="size-full" />
          </div>
        </div>
      ))}
      </DeckLiveHere.Provider>
    </div>,
    globalThis.document.body,
  );
}

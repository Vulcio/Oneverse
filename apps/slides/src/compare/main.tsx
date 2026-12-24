import "../styles/app.css";
import { deckSlideFace, type DeckDocument } from "@oneverse/core";
import { createI18n, loadLocale } from "@oneverse/app/i18n";
import { DeckSlideView, type DeckLook } from "@oneverse/screen/components/deck-slide";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

/** How wide a slide is drawn, in CSS pixels: twice what's compared, so small words are drawn as on a screen. */
const WIDTH = 960;
/** How long pictures, fonts and filters get to arrive, at most. */
const READY_MS = 8000;

declare global {
  interface Window {
    /** Draws some of a deck's slides, each in a `[data-slide]` of its own; done once their pictures and fonts are in. */
    showSlides?: (deck: DeckDocument, files: DeckLook["files"], from: number, to: number) => Promise<void>;
  }
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
const waiting = () => document.fonts.status === "loading" || [...document.images].some((image) => !image.complete) || document.querySelector('[data-testid="picture-filter"][data-state="waiting"]') !== null;

const root = createRoot(document.getElementById("root")!);
const i18n = createI18n(await loadLocale("en"));

window.showSlides = async (deck, files, from, to) => {
  const scale = WIDTH / deck.size.width;
  const look: DeckLook = { files };
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        {deck.slides.slice(from, to).map((slide, index) => (
          <div key={slide.id} data-slide={from + index} style={{ position: "relative", width: WIDTH, height: Math.round(deck.size.height * scale), overflow: "hidden", background: "white" }}>
            <div style={{ width: deck.size.width, height: deck.size.height, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
              <DeckSlideView deck={deck} slide={slide} look={look} step={deckSlideFace(slide)} className="size-full" />
            </div>
          </div>
        ))}
      </I18nextProvider>,
    ),
  );
  // Quiet for a few frames in a row: a font that arrives moves the words, which can ask for another.
  const until = performance.now() + READY_MS;
  for (let quiet = 0; quiet < 5 && performance.now() < until; quiet = waiting() ? 0 : quiet + 1) await frame();
};

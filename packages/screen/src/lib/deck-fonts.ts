import { deckFont, SCREEN_FONTS, type DeckFontSource, type DeckSlide, type DeckStandIn, type ScreenFont } from "@oneverse/core";
import { useEffect } from "react";
import { loadScreenFont } from "./screen-fonts.js";

/**
 * The fonts that stand in for a deck's (issue #647: Carlito for Calibri, Lato
 * for Lato…), bundled with the app like the screens' own and loaded the first
 * time a slide uses one: a screen never fetches a font from anywhere else.
 */
const LOADERS: Record<DeckStandIn, (() => Promise<unknown>)[]> = {
  carlito: [() => import("@fontsource/carlito/400.css"), () => import("@fontsource/carlito/700.css"), () => import("@fontsource/carlito/400-italic.css"), () => import("@fontsource/carlito/700-italic.css")],
  caladea: [() => import("@fontsource/caladea/400.css"), () => import("@fontsource/caladea/700.css"), () => import("@fontsource/caladea/400-italic.css"), () => import("@fontsource/caladea/700-italic.css")],
  arimo: [() => import("@fontsource-variable/arimo/wght.css"), () => import("@fontsource-variable/arimo/wght-italic.css")],
  tinos: [() => import("@fontsource/tinos/400.css"), () => import("@fontsource/tinos/700.css"), () => import("@fontsource/tinos/400-italic.css"), () => import("@fontsource/tinos/700-italic.css")],
  cousine: [() => import("@fontsource/cousine/400.css"), () => import("@fontsource/cousine/700.css"), () => import("@fontsource/cousine/400-italic.css"), () => import("@fontsource/cousine/700-italic.css")],
  gelasio: [() => import("@fontsource-variable/gelasio/wght.css"), () => import("@fontsource-variable/gelasio/wght-italic.css")],
  lato: [
    () => import("@fontsource/lato/100.css"),
    () => import("@fontsource/lato/300.css"),
    () => import("@fontsource/lato/400.css"),
    () => import("@fontsource/lato/700.css"),
    () => import("@fontsource/lato/900.css"),
    () => import("@fontsource/lato/300-italic.css"),
    () => import("@fontsource/lato/400-italic.css"),
    () => import("@fontsource/lato/700-italic.css"),
  ],
  roboto: [() => import("@fontsource-variable/roboto/wght.css"), () => import("@fontsource-variable/roboto/wght-italic.css")],
  "roboto-condensed": [() => import("@fontsource-variable/roboto-condensed/wght.css"), () => import("@fontsource-variable/roboto-condensed/wght-italic.css")],
  "roboto-slab": [() => import("@fontsource-variable/roboto-slab/wght.css")],
  "nunito-sans": [() => import("@fontsource-variable/nunito-sans/wght.css"), () => import("@fontsource-variable/nunito-sans/wght-italic.css")],
  "noto-sans": [() => import("@fontsource-variable/noto-sans/wdth.css"), () => import("@fontsource-variable/noto-sans/wdth-italic.css")],
  "noto-serif": [() => import("@fontsource-variable/noto-serif/wdth.css"), () => import("@fontsource-variable/noto-serif/wdth-italic.css")],
  "bodoni-moda": [() => import("@fontsource-variable/bodoni-moda/wght.css"), () => import("@fontsource-variable/bodoni-moda/wght-italic.css")],
  "libre-franklin": [() => import("@fontsource-variable/libre-franklin/wght.css"), () => import("@fontsource-variable/libre-franklin/wght-italic.css")],
  mulish: [() => import("@fontsource-variable/mulish/wght.css"), () => import("@fontsource-variable/mulish/wght-italic.css")],
  figtree: [() => import("@fontsource-variable/figtree/wght.css"), () => import("@fontsource-variable/figtree/wght-italic.css")],
  barlow: [() => import("@fontsource/barlow/300.css"), () => import("@fontsource/barlow/400.css"), () => import("@fontsource/barlow/600.css"), () => import("@fontsource/barlow/700.css"), () => import("@fontsource/barlow/400-italic.css")],
  "pt-sans": [() => import("@fontsource/pt-sans/400.css"), () => import("@fontsource/pt-sans/700.css"), () => import("@fontsource/pt-sans/400-italic.css"), () => import("@fontsource/pt-sans/700-italic.css")],
  ubuntu: [() => import("@fontsource/ubuntu/300.css"), () => import("@fontsource/ubuntu/400.css"), () => import("@fontsource/ubuntu/500.css"), () => import("@fontsource/ubuntu/700.css"), () => import("@fontsource/ubuntu/400-italic.css")],
  questrial: [() => import("@fontsource/questrial/400.css")],
  "fira-sans": [() => import("@fontsource/fira-sans/300.css"), () => import("@fontsource/fira-sans/400.css"), () => import("@fontsource/fira-sans/600.css"), () => import("@fontsource/fira-sans/700.css"), () => import("@fontsource/fira-sans/400-italic.css")],
  archivo: [() => import("@fontsource-variable/archivo/wght.css"), () => import("@fontsource-variable/archivo/wght-italic.css")],
  jost: [() => import("@fontsource-variable/jost/wght.css"), () => import("@fontsource-variable/jost/wght-italic.css")],
};

const loaded = new Map<DeckStandIn, Promise<void>>();

/** A stand-in's files, loaded once; a screen font through the screens' own loader. */
export function loadDeckFont(font: DeckFontSource): Promise<void> {
  if ((SCREEN_FONTS as readonly string[]).includes(font)) return loadScreenFont(font as ScreenFont);
  let done = loaded.get(font as DeckStandIn);
  if (!done) {
    done = Promise.all((LOADERS[font as DeckStandIn] ?? []).map((load) => load())).then(
      () => undefined,
      () => undefined,
    );
    loaded.set(font as DeckStandIn, done);
  }
  return done;
}

/** The stand-ins a slide's fonts need: its text boxes' and their runs'. */
export function deckSlideFonts(slide: DeckSlide): DeckFontSource[] {
  const names = slide.elements.flatMap((element) => (element.kind === "text" ? [element.font, ...element.paragraphs.flatMap((paragraph) => paragraph.runs.map((run) => run.font))] : element.kind === "passage" || element.kind === "question" || element.kind === "choices" || element.kind === "countdown" ? [element.font] : []));
  return [...new Set(names.filter((name): name is string => !!name && !name.startsWith("brand:")).map((name) => deckFont(name).standIn))];
}

/** A slide's fonts loaded as soon as it's shown. */
export function useDeckFonts(slide: DeckSlide): void {
  const fonts = deckSlideFonts(slide).join(" ");
  useEffect(() => {
    for (const font of fonts.split(" ")) if (font) void loadDeckFont(font as DeckFontSource);
  }, [fonts]);
}

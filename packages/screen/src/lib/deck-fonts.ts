import { DECK_FONT_WIDTHS, deckFont, deckWidthFamily, SCREEN_FONTS, type DeckEmbeddedFont, type DeckFileView, type DeckFontSource, type DeckSlide, type DeckStandIn, type ScreenFont } from "@oneverse/core";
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
  "comic-relief": [() => import("@fontsource/comic-relief/400.css"), () => import("@fontsource/comic-relief/700.css")],
  jost: [() => import("@fontsource-variable/jost/wght.css"), () => import("@fontsource-variable/jost/wght-italic.css")],
};

const loaded = new Map<DeckStandIn, Promise<void>>();

/** A stand-in's files, loaded once, a screen font through the screens' own loader; and the families as wide as the fonts it stands in for. */
export function loadDeckFont(font: DeckFontSource): Promise<void> {
  if ((SCREEN_FONTS as readonly string[]).includes(font)) return loadScreenFont(font as ScreenFont).then(() => addWidths(font));
  let done = loaded.get(font as DeckStandIn);
  if (!done) {
    done = Promise.all((LOADERS[font as DeckStandIn] ?? []).map((load) => load())).then(
      () => addWidths(font),
      () => undefined,
    );
    loaded.set(font as DeckStandIn, done);
  }
  return done;
}

const widened = new Set<string>();

/**
 * The fonts a stand-in is drawn wider or narrower for (issue #863, `DECK_FONT_WIDTHS`), each a family of its own
 * made of the stand-in's faces beside them, so its files are read from where they are and only when it's used.
 */
function addWidths(standIn: DeckFontSource): void {
  if (typeof document === "undefined") return;
  for (const [font, { regular, bold }] of Object.entries(DECK_FONT_WIDTHS)) {
    const family = deckWidthFamily(font);
    const read = deckFont(font);
    if (read.standIn !== standIn || widened.has(family)) continue;
    for (const sheet of document.styleSheets) {
      let faces: CSSFontFaceRule[];
      try {
        faces = [...sheet.cssRules].filter((rule): rule is CSSFontFaceRule => rule instanceof CSSFontFaceRule);
      } catch {
        // Another site's stylesheet can't be read.
        continue;
      }
      for (const face of faces) {
        const name = face.style.getPropertyValue("font-family").replace(/["']/g, "");
        if (name.replace(/ Variable$/, "") !== read.drawnWith) continue;
        const [from = 400, to = from] = (face.style.getPropertyValue("font-weight") || "400").split(" ").map((weight) => (weight === "bold" ? 700 : Number(weight) || 400));
        // A variable font is its regular's width up to semi-bold, its bold's from there.
        for (const [low, high, width] of [[from, Math.min(to, 549), regular], [Math.max(from, 550), to, bold]] as const) {
          if (low > high) continue;
          const own = Array.from(face.style).filter((property) => !["font-family", "font-weight", "size-adjust"].includes(property)).map((property) => `${property}:${face.style.getPropertyValue(property)};`);
          sheet.insertRule(`@font-face{font-family:"${family}";font-weight:${low === high ? low : `${low} ${high}`};size-adjust:${Math.round(width * 1000) / 10}%;${own.join("")}}`, sheet.cssRules.length);
          widened.add(family);
        }
      }
    }
  }
}

/** The stand-ins a slide's fonts need: its text boxes' and their runs'. */
export function deckSlideFonts(slide: DeckSlide): DeckFontSource[] {
  const names = slide.elements.flatMap((element) => (element.kind === "text" ? [element.font, ...element.paragraphs.flatMap((paragraph) => paragraph.runs.map((run) => run.font))] : element.kind === "passage" || element.kind === "question" || element.kind === "choices" || element.kind === "countdown" || element.kind === "widget" ? [element.font] : []));
  return [...new Set(names.filter((name): name is string => !!name && !name.startsWith("brand:")).map((name) => deckFont(name).standIn))];
}

/** A slide's fonts loaded as soon as it's shown. */
export function useDeckFonts(slide: DeckSlide): void {
  const fonts = deckSlideFonts(slide).join(" ");
  useEffect(() => {
    for (const font of fonts.split(" ")) if (font) void loadDeckFont(font as DeckFontSource);
  }, [fonts]);
}

const embedded = new Map<string, Promise<void>>();

/**
 * A font that came with the deck (a PowerPoint's embedded one, an HTML presentation's), handed to the
 * browser once as a face of the family its text names: the CSS a run gets
 * names that family first, so it's drawn with it before any stand-in. As a
 * FontFace from its bytes, because the page's CSP only takes fonts as files
 * from the app.
 */
export function loadEmbeddedFont(face: DeckEmbeddedFont, url: string): Promise<void> {
  const key = `${face.file} ${face.family} ${face.weight} ${face.italic}`;
  let done = embedded.get(key);
  if (!done) {
    done =
      typeof FontFace === "undefined"
        ? Promise.resolve()
        : fetch(url)
            .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
            .then((bytes) => new FontFace(face.family, bytes, { weight: face.weightTo ? `${face.weight} ${face.weightTo}` : String(face.weight), style: face.italic ? "italic" : "normal", ...(face.range ? { unicodeRange: face.range } : {}) }).load())
            .then((loaded) => void document.fonts.add(loaded))
            .catch(() => {
              // Tried again the next time it's shown.
              embedded.delete(key);
            });
    embedded.set(key, done);
  }
  return done;
}

/** A deck's own fonts loaded as soon as one of its slides is shown. */
export function useDeckEmbeddedFonts(fonts: DeckEmbeddedFont[] | undefined, files: Pick<DeckFileView, "id" | "url">[]): void {
  const wanted = (fonts ?? []).flatMap((face) => {
    const url = files.find((file) => file.id === face.file)?.url;
    return url ? [{ face, url }] : [];
  });
  const key = wanted.map((one) => `${one.face.file} ${one.face.family} ${one.face.weight}`).join(" ");
  useEffect(() => {
    for (const { face, url } of wanted) void loadEmbeddedFont(face, url);
    // The faces, not the lists holding them, decide what's loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

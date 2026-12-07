import { SCREEN_FONT_FAMILIES, SCREEN_FONTS, type DeckBrandView, type ScreenFont } from "@oneverse/core";
import { useEffect, useMemo, useState } from "react";
import type { DeckLook } from "../components/deck-slide.js";
import { loadScreenFont } from "./screen-fonts.js";

const uploaded = new Map<string, Promise<string | null>>();

/** An uploaded brand font, handed to the browser as a FontFace once (the page's CSP only takes fonts as files from the app). Its family's name, or null. */
function loadUploadedFont(font: { id: string; url: string }): Promise<string | null> {
  let done = uploaded.get(font.id);
  if (!done) {
    const name = `deck-brand-${font.id}`;
    done =
      typeof FontFace === "undefined"
        ? Promise.resolve(null)
        : fetch(font.url)
            .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(String(response.status)))))
            .then((bytes) => new FontFace(name, bytes).load())
            .then((face) => {
              document.fonts.add(face);
              return name;
            })
            .catch(() => null);
    uploaded.set(font.id, done);
  }
  return done;
}

/**
 * A look with its brand kit worked out (issue #648): `brand:<id>` colours
 * from the brand's (their dark side, as the screens draw a brand's colours)
 * and `brand:<role>` fonts loaded - a built-in one bundled with the app, an
 * uploaded one from the brand's file. A look that says its own colours and
 * fonts keeps them.
 */
export function useDeckLook(look: DeckLook): DeckLook {
  const brand = look.brand ?? null;
  const [loadedFonts, setLoadedFonts] = useState<Record<string, string>>({});
  const fontsKey = brand ? JSON.stringify(brand.fonts) : "";
  useEffect(() => {
    setLoadedFonts({});
    if (!brand) return;
    let current = true;
    for (const [role, font] of Object.entries(brand.fonts) as [string, DeckBrandView["fonts"][keyof DeckBrandView["fonts"]]][]) {
      if (!font) continue;
      if ("family" in font) {
        if ((SCREEN_FONTS as readonly string[]).includes(font.family)) void loadScreenFont(font.family as ScreenFont);
        continue;
      }
      void loadUploadedFont(font).then((name) => {
        if (current && name) setLoadedFonts((fonts) => ({ ...fonts, [role]: `"${name}"` }));
      });
    }
    return () => {
      current = false;
    };
    // The fonts, not the object holding them, decide what's loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontsKey]);
  return useMemo(() => {
    if (!brand) return look;
    const brandColors = Object.fromEntries(brand.colors.map((color) => [color.id, color.dark]));
    const brandFonts: Record<string, string> = { ...loadedFonts };
    for (const [role, font] of Object.entries(brand.fonts)) {
      if (font && "family" in font) brandFonts[role] = SCREEN_FONT_FAMILIES[font.family as ScreenFont] ?? `"${font.family}"`;
    }
    return { ...look, brandColors: look.brandColors ?? brandColors, brandFonts: look.brandFonts ?? brandFonts };
  }, [look, brand, loadedFonts]);
}

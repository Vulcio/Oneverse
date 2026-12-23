import { describe, expect, it } from "vite-plus/test";
import { DECK_SHADOWS, DeckElementSchema, deckFitSlides, deckShadowCss, newDeckSlide } from "../slides/index.js";

describe("shadows (issue #846)", () => {
  it("is a CSS filter, in a brand's colour too; none without one", () => {
    expect(deckShadowCss(DECK_SHADOWS.strong)).toBe("drop-shadow(8px 8px 8px #00000099)");
    expect(deckShadowCss({ ...DECK_SHADOWS.soft, color: "brand:main" }, { main: "#ff0000" })).toBe("drop-shadow(0px 6px 24px #ff00004d)");
    expect(deckShadowCss({ ...DECK_SHADOWS.soft, color: "brand:gone" })).toBeUndefined();
    expect(deckShadowCss(undefined)).toBeUndefined();
  });

  it("takes only what a shadow is made of, and grows with its slide", () => {
    const box = { id: "el_a", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10 } as const;
    expect(DeckElementSchema.safeParse({ ...box, shadow: { ...DECK_SHADOWS.soft, spread: 2 } }).success).toBe(false);
    const slide = newDeckSlide({ elements: [DeckElementSchema.parse({ ...box, shadow: { x: 4, y: 8, blur: 10 } })] });
    const [fitted] = deckFitSlides([slide], { width: 1920, height: 1080 }, { width: 960, height: 540 }, "scale");
    expect(fitted!.elements[0]!.shadow).toEqual({ color: "#000000", alpha: 0.4, blur: 5, x: 2, y: 4 });
  });
});

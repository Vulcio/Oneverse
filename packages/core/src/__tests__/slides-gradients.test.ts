import { describe, expect, it } from "vite-plus/test";
import { DeckGradientSchema, deckGradientCss } from "../index.js";

describe("gradient fills on slides (issue #652's scoring)", () => {
  it("draws a linear gradient at its angle, each stop with its transparency", () => {
    const gradient = DeckGradientSchema.parse({ angle: 90, stops: [{ at: 0, color: "#ff0000" }, { at: 1, color: "#0000ff", alpha: 0.5 }] });
    expect(deckGradientCss(gradient)).toBe("linear-gradient(90deg, #ff0000ff 0%, #0000ff80 100%)");
  });

  it("draws a radial one from its middle, and looks up brand colours", () => {
    const gradient = DeckGradientSchema.parse({ kind: "radial", stops: [{ at: 0, color: "brand:accent" }, { at: 0.5, color: "#000000", alpha: 0 }] });
    expect(deckGradientCss(gradient, { accent: "#336699" })).toBe("radial-gradient(closest-side, #336699ff 0%, #00000000 50%)");
  });

  it("draws nothing when fewer than two of its colours can be found, or there is none", () => {
    expect(deckGradientCss(DeckGradientSchema.parse({ stops: [{ at: 0, color: "brand:gone" }, { at: 1, color: "#000000" }] }))).toBeNull();
    expect(deckGradientCss(undefined)).toBeNull();
  });

  it("takes two to ten stops", () => {
    expect(DeckGradientSchema.safeParse({ stops: [{ at: 0, color: "#000000" }] }).success).toBe(false);
  });
});

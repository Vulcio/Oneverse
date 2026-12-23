import { describe, expect, it } from "vite-plus/test";
import { screenStepKey, stepPresenting } from "../screens/step.js";

const slides = (count: number) => Array.from({ length: count }, () => ({}));
const items = [
  { id: "a", slides: slides(2) },
  { id: "empty", slides: slides(0) },
  { id: "b", slides: slides(3) },
];
const at = (itemId: string, slide: number, black = false) => ({ itemId, slide, black });

describe("stepPresenting (issue #195)", () => {
  it("goes through an item's slides, then the next item's, skipping items with none", () => {
    expect(stepPresenting(items, at("a", 0), "next")).toEqual(at("a", 1));
    expect(stepPresenting(items, at("a", 1), "next")).toEqual(at("b", 0));
    expect(stepPresenting(items, at("b", 0), "previous")).toEqual(at("a", 1));
  });

  it("stays put at either end", () => {
    expect(stepPresenting(items, at("b", 2), "next")).toEqual(at("b", 2));
    expect(stepPresenting(items, at("a", 0), "previous")).toEqual(at("a", 0));
    expect(stepPresenting(items, at("b", 1), "next-item")).toEqual(at("b", 1));
  });

  it("jumps between items", () => {
    expect(stepPresenting(items, at("a", 1), "next-item")).toEqual(at("b", 0));
    expect(stepPresenting(items, at("b", 2), "previous-item")).toEqual(at("a", 0));
  });

  it("starts at the set's first slide when nothing, or an unknown item, is presented", () => {
    expect(stepPresenting(items, null, "next")).toEqual(at("a", 0));
    expect(stepPresenting(items, at("gone", 4), "previous")).toEqual(at("a", 0));
    expect(stepPresenting([{ id: "x", slides: [] }], null, "next")).toBeNull();
  });

  it("goes black and back; from black, next shows the slide that was black", () => {
    expect(stepPresenting(items, at("b", 1), "black")).toEqual(at("b", 1, true));
    expect(stepPresenting(items, at("b", 1, true), "black")).toEqual(at("b", 1));
    expect(stepPresenting(items, at("b", 1, true), "next")).toEqual(at("b", 1));
  });

  it("never lands on a deck's hidden slide, and goes from one back among the others (issue #844)", () => {
    const deck = [{ id: "deck", slides: [...slides(2), { aside: { before: 0, after: 1 } }] }, { id: "b", slides: slides(1) }];
    expect(stepPresenting(deck, at("deck", 1), "next")).toEqual(at("b", 0));
    expect(stepPresenting(deck, at("b", 0), "previous")).toEqual(at("deck", 1));
    expect(stepPresenting(deck, at("deck", 2), "next")).toEqual(at("deck", 1));
    expect(stepPresenting(deck, at("deck", 2), "previous")).toEqual(at("deck", 0));
  });

  it("keeps a slide past an item's end (the item shortened) inside it", () => {
    expect(stepPresenting(items, at("a", 9), "previous")).toEqual(at("a", 0));
  });
});

describe("screenStepKey", () => {
  it("reads remotes', keyboards' and clickers' keys", () => {
    expect(["ArrowRight", "ArrowDown", "PageDown"].map(screenStepKey)).toEqual(["next", "next", "next"]);
    expect(["ArrowLeft", "ArrowUp", "PageUp"].map(screenStepKey)).toEqual(["previous", "previous", "previous"]);
    expect(screenStepKey("ChannelUp")).toBe("next-item");
    expect(screenStepKey("ChannelDown")).toBe("previous-item");
    expect(screenStepKey("b")).toBe("black");
    expect(screenStepKey("GoBack")).toBe("black");
    expect(screenStepKey("x")).toBeNull();
  });
});

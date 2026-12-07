import { describe, expect, it } from "vite-plus/test";
import { DECK_FONT_CHOICES, deckFont, deckArrange, deckBounds, deckCopies, deckLineAngle, deckLineEnds, deckLineFromEnds, deckSnap, deckSnapMove, deckSnapTargets, deckTurnTowards, resizeDeckBox, type DeckElement } from "../index.js";

const rect = (id: string, x: number, y: number, w: number, h: number, rotate?: number): DeckElement => ({ id, kind: "shape", shape: "rect", x, y, w, h, ...(rotate ? { rotate } : {}) });

describe("slide editor geometry (issue #648)", () => {
  it("resizes from a corner, the opposite corner kept", () => {
    expect(resizeDeckBox({ x: 100, y: 100, w: 200, h: 100 }, { x: 1, y: 1 }, 50, 20)).toEqual({ x: 100, y: 100, w: 250, h: 120 });
    expect(resizeDeckBox({ x: 100, y: 100, w: 200, h: 100 }, { x: -1, y: -1 }, 50, 20)).toEqual({ x: 150, y: 120, w: 150, h: 80 });
  });

  it("keeps the shape with keepRatio, and never shrinks below one unit", () => {
    expect(resizeDeckBox({ x: 0, y: 0, w: 200, h: 100 }, { x: 1, y: 1 }, 100, 0, true)).toEqual({ x: 0, y: 0, w: 300, h: 150 });
    expect(resizeDeckBox({ x: 0, y: 0, w: 200, h: 100 }, { x: 1, y: 0 }, -500, 0).w).toBe(1);
  });

  it("reads a drag along a turned box's own sides", () => {
    // Turned a quarter: dragging the right side's handle down the slide widens it.
    const box = resizeDeckBox({ x: 0, y: 0, w: 100, h: 50, rotate: 90 }, { x: 1, y: 0 }, 0, 40);
    expect(box.w).toBe(140);
    expect(box.h).toBe(50);
    // Its left side stays put: the middle moved 20 down the slide.
    expect(box.x + box.w / 2).toBeCloseTo(50);
    expect(box.y + box.h / 2).toBeCloseTo(45);
  });

  it("turns towards the pointer, in steps when asked", () => {
    const box = { x: 0, y: 0, w: 100, h: 100 };
    expect(deckTurnTowards(box, 50, -100)).toBe(0);
    expect(deckTurnTowards(box, 200, 50)).toBe(90);
    expect(deckTurnTowards(box, 200, 40, 15)).toBe(90);
    expect(deckTurnTowards(box, -100, 50)).toBe(-90);
  });

  it("bounds a turned element", () => {
    const box = deckBounds({ x: 0, y: 0, w: 100, h: 50, rotate: 90 });
    expect(box.w).toBeCloseTo(50);
    expect(box.h).toBeCloseTo(100);
    expect(box.x).toBeCloseTo(25);
  });

  it("gives a line's ends and makes a line from them", () => {
    expect(deckLineEnds({ x: 10, y: 20, w: 100, h: 50, flip: "h" })).toEqual({ start: [110, 20], end: [10, 70] });
    expect(deckLineFromEnds([110, 20], [10, 70])).toEqual({ x: 10, y: 20, w: 100, h: 50, flip: "h" });
    expect(deckLineFromEnds([0, 0], [100, 0])).toEqual({ x: 0, y: 0, w: 100, h: 0 });
    expect(deckLineAngle([0, 0], [100, 10])).toEqual([100.5, 0]);
  });

  it("snaps to the slide's middle and other elements' edges", () => {
    const elements = [rect("a", 100, 100, 200, 100), rect("b", 600, 400, 100, 100)];
    const targets = deckSnapTargets(elements, { width: 1920, height: 1080 }, new Set(["b"]));
    expect(targets.x).toContain(960);
    expect(targets.x).toContain(300);
    expect(targets.x).not.toContain(700);
    expect(deckSnap([303], targets.x, 5)).toEqual({ shift: -3, at: 300 });
    expect(deckSnap([320], targets.x, 5)).toBeNull();
    // b's middle lands on the slide's middle.
    const moved = deckSnapMove({ x: 600, y: 400, w: 100, h: 100 }, 307, 0, targets, 8);
    expect(moved.dx).toBe(310);
    expect(moved.guides.x).toContain(960);
    expect(moved.guides.y).toEqual([]);
  });

  it("brings forward and sends back, keeping the chosen ones' order", () => {
    const elements = ["a", "b", "c", "d"].map((id) => rect(id, 0, 0, 1, 1));
    const order = (list: DeckElement[]) => list.map((element) => element.id).join("");
    expect(order(deckArrange(elements, new Set(["a", "b"]), "front"))).toBe("cdab");
    expect(order(deckArrange(elements, new Set(["c"]), "back"))).toBe("cabd");
    expect(order(deckArrange(elements, new Set(["b"]), "forward"))).toBe("acbd");
    expect(order(deckArrange(elements, new Set(["d"]), "forward"))).toBe("abcd");
    expect(order(deckArrange(elements, new Set(["c"]), "backward"))).toBe("acbd");
  });

  it("copies with new ids, beside the originals", () => {
    const [copy] = deckCopies([rect("se_1", 10, 10, 5, 5)], 20);
    expect(copy!.id).not.toBe("se_1");
    expect(copy!.x).toBe(30);
  });

  it("offers only fonts screens draw as themselves", () => {
    // Every one has a bundled font of its own: never the default standing in for it.
    for (const name of DECK_FONT_CHOICES) expect(name === "Inter" || deckFont(name).standIn !== "sans", name).toBe(true);
  });
});

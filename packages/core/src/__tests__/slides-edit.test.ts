import { describe, expect, it } from "vite-plus/test";
import { DECK_FONT_CHOICES, deckAlign, deckCropMove, deckCropResize, deckDistribute, deckGroup, deckPictureForCrop, deckUngroup, deckWithGroups, deckFont, deckArrange, deckBounds, deckCopies, deckLineAngle, deckLineEnds, deckLineFromEnds, deckSnap, deckSnapMove, deckSnapTargets, deckTurnTowards, resizeDeckBox, type DeckElement } from "../index.js";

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
    // A copied group is a new group.
    const copies = deckCopies([{ ...rect("el_a", 0, 0, 1, 1), group: "grp_1" }, { ...rect("el_b", 0, 0, 1, 1), group: "grp_1" }]);
    expect(copies[0]!.group).not.toBe("grp_1");
    expect(copies[0]!.group).toBe(copies[1]!.group);
  });

  it("offers only fonts screens draw as themselves", () => {
    // Every one has a bundled font of its own: never the default standing in for it.
    for (const name of DECK_FONT_CHOICES) expect(name === "Inter" || deckFont(name).standIn !== "sans", name).toBe(true);
  });

  it("groups elements into one, gathered in the stack, and undoes it", () => {
    const elements = ["a", "b", "c", "d"].map((id) => rect(id, 0, 0, 1, 1));
    const grouped = deckGroup(elements, new Set(["a", "c"]));
    expect(grouped.map((element) => element.id).join("")).toBe("bacd");
    const group = grouped.find((element) => element.id === "a")!.group;
    expect(group).toMatch(/^grp_/);
    expect(grouped.find((element) => element.id === "c")!.group).toBe(group);
    // Choosing one chooses its group.
    expect(deckWithGroups(grouped, ["c"]).sort()).toEqual(["a", "c"]);
    expect(deckWithGroups(grouped, ["d"])).toEqual(["d"]);
    const apart = deckUngroup(grouped, new Set(["a"]));
    expect(apart.some((element) => "group" in element)).toBe(false);
    // One element isn't a group.
    expect(deckGroup(elements, new Set(["a"]))).toBe(elements);
  });

  it("lines up several on the box round them, one alone on the slide", () => {
    const elements = [rect("a", 100, 100, 100, 50), rect("b", 300, 200, 50, 50)];
    const left = deckAlign(elements, new Set(["a", "b"]), "left", { width: 1920, height: 1080 });
    expect(left.map((element) => element.x)).toEqual([100, 100]);
    const middle = deckAlign(elements, new Set(["a", "b"]), "middle", { width: 1920, height: 1080 });
    // Round both: 100 to 250, middle 175.
    expect(middle.map((element) => element.y + element.h / 2)).toEqual([175, 175]);
    const centred = deckAlign(elements, new Set(["a"]), "center", { width: 1920, height: 1080 });
    expect(centred[0]!.x).toBe(910);
    expect(centred[1]).toBe(elements[1]);
  });

  it("lines up a group as one", () => {
    const elements = [{ ...rect("a", 0, 0, 10, 10), group: "grp_1" }, { ...rect("b", 20, 0, 10, 10), group: "grp_1" }, rect("c", 100, 0, 10, 10)] as DeckElement[];
    const right = deckAlign(elements, new Set(["a", "b", "c"]), "right", { width: 1920, height: 1080 });
    // The group's right side (30) goes to 110; its members keep their places in it.
    expect(right.map((element) => element.x)).toEqual([80, 100, 100]);
  });

  it("spreads three or more evenly, the outer ones kept", () => {
    const elements = [rect("a", 0, 0, 10, 10), rect("b", 15, 0, 20, 10), rect("c", 90, 0, 10, 10)];
    const spread = deckDistribute(elements, new Set(["a", "b", "c"]), "x");
    // 100 wide, 40 of boxes: gaps of 30.
    expect(spread.map((element) => element.x)).toEqual([0, 40, 90]);
    expect(deckDistribute(elements.slice(0, 2), new Set(["a", "b"]), "x")).toEqual(elements.slice(0, 2));
  });

  it("makes a picture ready to crop, looking as it did", () => {
    const picture = { id: "el_p", kind: "picture" as const, file: "f", x: 0, y: 0, w: 100, h: 100, fit: "cover" as const };
    // A 2:1 picture covering a square: a quarter cut off each side.
    expect(deckPictureForCrop(picture, { width: 200, height: 100 })).toMatchObject({ fit: "fill", crop: { l: 0.25, r: 0.25, t: 0, b: 0 }, w: 100, h: 100 });
    // Contained, it fills its box's width and the box shrinks to it.
    expect(deckPictureForCrop({ ...picture, fit: "contain" }, { width: 200, height: 100 })).toMatchObject({ fit: "fill", x: 0, y: 25, w: 100, h: 50 });
  });

  it("crops by a handle, the picture staying put, never past its edge", () => {
    const picture = { id: "el_p", kind: "picture" as const, file: "f", x: 0, y: 0, w: 100, h: 100, fit: "fill" as const };
    const cut = deckCropResize(picture, { x: -1, y: 0 }, 25, 0);
    expect(cut).toMatchObject({ x: 25, w: 75, crop: { l: 0.25, r: 0, t: 0, b: 0 } });
    // Pulled back out, it shows the whole of it and no more.
    expect(deckCropResize(cut, { x: -1, y: 0 }, -60, 0)).toMatchObject({ x: 0, w: 100, crop: { l: 0 } });
    // Moved inside its box: the box stays, another part shows.
    const moved = deckCropMove(cut, 10, 0);
    expect(moved).toMatchObject({ x: 25, w: 75, crop: { l: 0.15, r: 0.1 } });
    expect(deckCropMove(cut, -50, 0).crop).toMatchObject({ l: 0.25, r: 0 });
  });
});

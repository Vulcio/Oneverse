import { describe, expect, it } from "vite-plus/test";
import { contrastRatio, deckContrastFixes, deckFixContrast, deckTextContrast, newDeckSlide, type DeckElement, type DeckPictureSampler, type DeckSlide } from "../index.js";

const SIZE = { width: 1920, height: 1080 };
const text = (fields: Partial<Extract<DeckElement, { kind: "text" }>> = {}, runs: { text: string; color?: string; size?: number }[] = [{ text: "Welcome" }]): DeckElement => ({ id: "el_text", kind: "text", x: 100, y: 100, w: 800, h: 200, paragraphs: [{ runs }], size: 48, color: "#ffffff", valign: "top", ...fields });
const slide = (elements: DeckElement[], background: Partial<DeckSlide["background"]> = {}): DeckSlide => ({ ...newDeckSlide(), background: { color: "#000000", fit: "cover", ...background }, elements });
const ratio = (one: DeckSlide, id = "el_text", brand?: Record<string, string>, pictures?: DeckPictureSampler) => deckTextContrast(one, one.elements.find((element) => element.id === id)!, SIZE, brand, pictures);

describe("text contrast on slides (issue #686)", () => {
  it("measures words against the background, needing 4.5:1, or 3:1 for a title's size", () => {
    expect(ratio(slide([text()]))).toMatchObject({ ratio: 21, needs: 4.5, colors: ["#ffffff"], under: ["#000000"] });
    const grey = ratio(slide([text({ color: "#777777" })], { color: "#ffffff" }))!;
    expect(grey.ratio).toBeCloseTo(4.48, 2);
    expect(ratio(slide([text({ size: 80, color: "#777777" })], { color: "#ffffff" }))!.needs).toBe(3);
    // A small run makes it small words.
    expect(ratio(slide([text({ size: 80 }, [{ text: "Big" }, { text: "small", size: 30 }])]))!.needs).toBe(4.5);
  });

  it("takes each run's colour, and brand colours, and leaves empty runs out", () => {
    const result = ratio(slide([text({ color: "brand:ink" }, [{ text: "One" }, { text: "Two", color: "#ffff00" }, { text: "  ", color: "#000000" }])], { color: "brand:paper" }), "el_text", { ink: "#111111", paper: "#ffffff" })!;
    expect(result.colors.sort()).toEqual(["#111111", "#ffff00"]);
    expect(result.ratio).toBe(contrastRatio("#ffff00", "#ffffff"));
  });

  it("goes by what's under the words: a box covering them, a shape over part, its own fill", () => {
    const panel: DeckElement = { id: "el_panel", kind: "shape", shape: "rect", x: 0, y: 0, w: 1920, h: 600, fill: "#ffffff" };
    expect(ratio(slide([panel, text({ color: "#000000" })]))!.under).toEqual(["#ffffff"]);
    const spot: DeckElement = { id: "el_spot", kind: "shape", shape: "ellipse", x: 500, y: 150, w: 100, h: 100, fill: "#eeeeee" };
    const spotted = ratio(slide([spot, text()]))!;
    expect(spotted.under).toEqual(["#000000", "#eeeeee"]);
    expect(spotted.ratio).toBeLessThan(1.2);
    // Above the words, it doesn't count.
    expect(ratio(slide([text(), spot]))!.ratio).toBe(21);
    expect(ratio(slide([spot, text({ fill: "#202020" })]))!.under).toEqual(["#202020"]);
    // Half see-through: mixed with what's under it.
    expect(ratio(slide([{ ...panel, opacity: 0.5 }, text()]))!.under).toEqual(["#808080"]);
  });

  it("reads a picture's pixels under the words, through how it fits", () => {
    const seen: unknown[] = [];
    const pictures: DeckPictureSampler = {
      aspect: (id) => (id === "pic" ? 2 : null),
      colors: (_id, region) => {
        seen.push(region);
        return ["#f0f0f0", "#101010"];
      },
    };
    const picture: DeckElement = { id: "el_pic", kind: "picture", file: "pic", fit: "fill", x: 0, y: 0, w: 1000, h: 500 };
    const result = ratio(slide([picture, text()]), "el_text", {}, pictures)!;
    expect(result.under).toEqual(["#f0f0f0", "#101010"]);
    expect(seen[0]).toEqual({ x0: 0.1, y0: 0.2, x1: 0.9, y1: 0.6 });
    // Not loaded yet: can't be told.
    expect(ratio(slide([{ ...picture, file: "other" }, text()]), "el_text", {}, pictures)).toBeNull();
    // A background picture covering the slide (2:1 on 16:9: its sides cut).
    seen.length = 0;
    ratio(slide([text()], { file: "pic", kind: "picture" }), "el_text", {}, pictures);
    const region = seen[0] as { x0: number; x1: number };
    expect(region.x0).toBeCloseTo(0.0556 + (100 / 1920) * 0.8889, 3);
    // A video: can't be told, unless something covers it.
    expect(ratio(slide([text()], { file: "vid", kind: "video" }))).toBeNull();
    expect(ratio(slide([text({ fill: "#000000" })], { file: "vid", kind: "video" }))!.ratio).toBe(21);
  });

  it("covers what can't be told with something whole above it, and keeps the colour around a contained background", () => {
    const pictures: DeckPictureSampler = { aspect: (id) => (id === "tall" ? 0.25 : 1), colors: () => ["#ffffff"] };
    const filtered: DeckElement = { id: "el_filtered", kind: "picture", file: "pic", fit: "cover", filter: "blur", x: 0, y: 0, w: 1920, h: 1080 } as DeckElement;
    // A filtered picture under the words can't be told; a panel over all of them can.
    expect(ratio(slide([filtered, text()]), "el_text", {}, pictures)).toBeNull();
    const panel: DeckElement = { id: "el_panel", kind: "shape", shape: "rect", x: 0, y: 0, w: 1920, h: 600, fill: "#333333" };
    expect(ratio(slide([filtered, panel, text()]), "el_text", {}, pictures)!.under).toEqual(["#333333"]);
    // A see-through panel over what can't be told: still can't be told.
    expect(ratio(slide([filtered, { ...panel, opacity: 0.5 }, text()]), "el_text", {}, pictures)).toBeNull();
    // A tall picture contained in the middle of the slide doesn't reach the words at x 100: the colour around it.
    expect(ratio(slide([text({ w: 600 })], { file: "tall", kind: "picture", fit: "contain", color: "#222222" }), "el_text", {}, pictures)!.under).toEqual(["#222222"]);
    // A square one contained reaches them: its pixels and the colour around it.
    expect(ratio(slide([text({ x: 900, w: 100 })], { file: "square", kind: "picture", fit: "contain", color: "#222222" }), "el_text", {}, pictures)!.under).toEqual(["#ffffff", "#222222"]);
    // A line, or a shape with no fill, changes nothing.
    const line: DeckElement = { id: "el_line", kind: "shape", shape: "line", x: 0, y: 0, w: 1920, h: 600, fill: "#ffffff" };
    expect(ratio(slide([line, { ...panel, fill: undefined }, text()]))!.under).toEqual(["#000000"]);
  });

  it("offers colours that pass: the brand's first, then the words' own made lighter or darker, then white or black", () => {
    const fixes = deckContrastFixes("#777777", ["#ffffff"], 4.5, [
      { id: "ink", color: "#1a1a2e" },
      { id: "sun", color: "#ffd000" },
    ]);
    expect(fixes[0]).toBe("brand:ink");
    expect(fixes).not.toContain("brand:sun");
    expect(fixes).toContain("#000000");
    const shade = fixes[1]!;
    expect(contrastRatio(shade, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(shade, "#ffffff")).toBeLessThan(6);
  });
});

describe("fixing a text's contrast (issue #686)", () => {
  it("changes only the colours that fall short", () => {
    const box = text({ color: "#eeeeee" }, [{ text: "Pale" }, { text: "Dark", color: "#111111" }, { text: "Faint", color: "#dddddd" }]) as Extract<DeckElement, { kind: "text" }>;
    const fixed = deckFixContrast(box, "#222222", ["#ffffff"], 4.5);
    expect(fixed.color).toBe("#222222");
    expect(fixed.paragraphs[0]!.runs.map((run) => run.color)).toEqual([undefined, "#111111", "#222222"]);
  });
});

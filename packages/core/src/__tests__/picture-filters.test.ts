import { describe, expect, it } from "vite-plus/test";
import { DeckFilterSchema, deckFileIds, deckFilterFileIds, deckPictureRect, deckTextContrast, newDeckSlide, PICTURE_FILTERS, readPictureFilter, renameDeckFiles, SHADER_CONTROLS, type DeckElement } from "../index.js";
import en from "../i18n/locales/en.js";
import fr from "../i18n/locales/fr.js";

const FILE = "file_1";
const picture = (more: object = {}) => ({ id: "el_aaaaaaaaaaaa", kind: "picture" as const, file: FILE, fit: "cover" as const, x: 0, y: 0, w: 1920, h: 1080, ...more });

describe("the built-in filters", () => {
  it.each(PICTURE_FILTERS)("$id is a filter, credited and named in both languages", ({ id, source }) => {
    const shader = readPictureFilter(source);
    if ("error" in shader) throw new Error(shader.error);
    expect(shader.credit).toContain("Paper Shaders");
    for (const locale of [en, fr] as { slidesApp: { filters: { names: Record<string, string>; inputs: Record<string, string> } } }[]) {
      expect(locale.slidesApp.filters.names[id]).toBeTruthy();
      // Its own controls are named here, the standard ones by the shader spec.
      for (const input of shader.inputs) if (!input.songverse && !(input.name in SHADER_CONTROLS)) expect(locale.slidesApp.filters.inputs[input.name], input.name).toBeTruthy();
    }
  });
});

describe("readPictureFilter", () => {
  it("takes a shader with a picture to change, under either name", () => {
    for (const name of ["sv_image", "inputImage"]) expect(readPictureFilter(`/*{"INPUTS":[{"NAME":"${name}","TYPE":"image"}]}*/ void main() {}`)).not.toHaveProperty("error");
  });
  it("refuses a background, and what isn't a shader", () => {
    expect(readPictureFilter('/*{"INPUTS":[{"NAME":"speed","TYPE":"float"}]}*/ void main() {}')).toHaveProperty("error", expect.stringContaining("no picture to change"));
    expect(readPictureFilter("hello")).toHaveProperty("error");
  });
});

describe("a deck's filters", () => {
  it("are a built-in one or a file, never both or neither", () => {
    expect(DeckFilterSchema.parse({ builtIn: "halftone" })).toEqual({ builtIn: "halftone", values: {} });
    expect(DeckFilterSchema.safeParse({ file: FILE, values: { ink: [0, 0, 0, 1], original: false, sv_size: 0.4 } }).success).toBe(true);
    expect(DeckFilterSchema.safeParse({}).success).toBe(false);
    expect(DeckFilterSchema.safeParse({ builtIn: "halftone", file: FILE }).success).toBe(false);
    expect(DeckFilterSchema.safeParse({ builtIn: "halftone", values: { "not a name": 1 } }).success).toBe(false);
  });

  it("go with the deck's files, and come off alone when theirs is gone", () => {
    const slide = newDeckSlide({ background: { color: "#000000", fit: "cover", file: "back", kind: "picture", filter: { file: "shade", values: {} } }, elements: [picture({ filter: { file: "dots", values: { a: 1 } } })] });
    const document = { slides: [slide] };
    expect(deckFileIds(document).sort()).toEqual(["back", "dots", FILE, "shade"]);
    expect([...deckFilterFileIds(document)].sort()).toEqual(["dots", "shade"]);
    const copied = renameDeckFiles({ ...document } as never, (id) => (id === "shade" ? null : `new_${id}`));
    expect(copied.slides[0]!.background).toEqual({ color: "#000000", fit: "cover", file: "new_back", kind: "picture" });
    expect(copied.slides[0]!.elements[0]).toMatchObject({ file: `new_${FILE}`, filter: { file: "new_dots", values: { a: 1 } } });
  });

  it("leave the contrast of words over them unknown", () => {
    const words: DeckElement = { id: "el_bbbbbbbbbbbb", kind: "text", x: 100, y: 100, w: 800, h: 200, size: 48, color: "#ffffff", valign: "top", paragraphs: [{ runs: [{ text: "Hello" }] }] };
    const sampler = { aspect: () => 1.5, colors: () => ["#eeeeee"] };
    const over = (filter?: object) => deckTextContrast(newDeckSlide({ elements: [picture(filter ? { filter } : {}) as DeckElement, words] }), words as never, { width: 1920, height: 1080 }, undefined, sampler);
    expect(over()?.ratio).toBeLessThan(2);
    expect(over({ builtIn: "paper", values: {} })).toBeNull();
  });
});

describe("deckPictureRect", () => {
  const wide = { width: 2000, height: 1000 };
  it("fits the whole picture as a screen does", () => {
    const box = { w: 100, h: 100 };
    expect(deckPictureRect(box, wide, "cover")).toEqual({ x: -50, y: 0, w: 200, h: 100 });
    expect(deckPictureRect(box, wide, "contain")).toEqual({ x: 0, y: 25, w: 100, h: 50 });
    expect(deckPictureRect(box, wide, "fill")).toEqual({ x: 0, y: 0, w: 100, h: 100 });
  });
  it("puts what's cropped outside the box", () => {
    expect(deckPictureRect({ w: 100, h: 100 }, wide, "fill", { l: 0.25, t: 0, r: 0.25, b: 0.5 })).toEqual({ x: -50, y: 0, w: 200, h: 200 });
  });
});

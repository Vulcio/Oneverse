import { describe, expect, it } from "vite-plus/test";
import { DECK_FONT_CHOICES, DECK_FONT_SWAPS, deckFont, deckFontFamiliesUsed, deckFontFamily, deckFontsUsed, deckMarkLeftOut, deckReplaceFont, emptyDeckDocument, newDeckSlide, type DeckDocument, type DeckElement } from "../index.js";

const text = (id: string, font: string | undefined, runs: { text: string; font?: string }[]): DeckElement => ({ id, kind: "text", x: 0, y: 0, w: 100, h: 50, paragraphs: [{ runs }], ...(font ? { font } : {}), size: 40, color: "#ffffff", valign: "top" });

function deck(): DeckDocument {
  const one = { ...newDeckSlide(), id: "sld_one", elements: [text("el_a", "Calibri", [{ text: "Hello" }, { text: " there", font: "Georgia" }])] };
  const two = { ...newDeckSlide(), id: "sld_two", elements: [text("el_b", "calibri", [{ text: "Again", font: "brand:heading" }]), text("el_c", undefined, [{ text: "Plain" }])] };
  return { ...emptyDeckDocument(), slides: [one, two] };
}

describe("the import summary's fonts (issue #683)", () => {
  it("says how close each font's stand-in is, and its kind", () => {
    expect(deckFont("Calibri")).toMatchObject({ standIn: "carlito", drawnWith: "Carlito", match: "widths", kind: "sans" });
    expect(deckFont("Times New Roman")).toMatchObject({ match: "widths", kind: "serif" });
    expect(deckFont("Lato Light")).toMatchObject({ match: "itself", weight: 300 });
    expect(deckFont("Montserrat")).toMatchObject({ match: "itself" });
    expect(deckFont("Avenir Next LT Pro")).toMatchObject({ match: "look-alike", kind: "sans" });
    expect(deckFont("Brush Script MT")).toMatchObject({ match: "look-alike", kind: "script" });
    expect(deckFont("Consolas")).toMatchObject({ kind: "mono" });
    expect(deckFont("Bodoni MT Condensed")).toMatchObject({ match: "look-alike", kind: "serif" });
  });

  it("offers only the editor's fonts, each drawn as itself", () => {
    for (const names of Object.values(DECK_FONT_SWAPS)) {
      for (const name of names) {
        expect(DECK_FONT_CHOICES).toContain(name);
        expect(deckFont(name).match, name).toBe("itself");
      }
    }
  });

  it("lists the fonts a deck names, the most used first, without the brand's", () => {
    expect(deckFontsUsed(deck())).toEqual([
      { name: "Calibri", uses: 2, slideIds: ["sld_one", "sld_two"] },
      { name: "Georgia", uses: 1, slideIds: ["sld_one"] },
    ]);
  });

  it("replaces a font everywhere it's named, in any case", () => {
    const replaced = deckReplaceFont(deck(), "CALIBRI", "Lato");
    expect(deckFontsUsed(replaced).map((use) => [use.name, use.uses])).toEqual([
      ["Lato", 2],
      ["Georgia", 1],
    ]);
    const box = replaced.slides[1]!.elements[0] as Extract<DeckElement, { kind: "text" }>;
    expect(box.paragraphs[0]!.runs[0]!.font).toBe("brand:heading");
  });
});

describe("marking where things were left out (issue #683)", () => {
  it("puts a dashed box and its label, grouped, where each was", () => {
    const marked = deckMarkLeftOut(
      deck(),
      [
        { kind: "charts", slideId: "sld_two", x: 10, y: 20, w: 300, h: 120 },
        { kind: "animations", slideId: "sld_one" },
        { kind: "media", slideId: "sld_gone", x: 0, y: 0, w: 10, h: 10 },
      ],
      (kind) => (kind === "charts" ? "Chart" : kind),
    );
    expect(marked.slides[0]!.elements).toHaveLength(1);
    const added = marked.slides[1]!.elements.slice(2);
    expect(added).toMatchObject([
      { kind: "shape", shape: "rect", dash: "dash", x: 10, y: 20, w: 300, h: 120 },
      { kind: "text", paragraphs: [{ runs: [{ text: "Chart" }] }], x: 10, y: 20, w: 300, h: 120 },
    ]);
    expect(added[0]!.group).toBeTruthy();
    expect(added[0]!.group).toBe(added[1]!.group);
  });
});

describe("a font's family and weights (issue #685)", () => {
  const slides = [
    { ...newDeckSlide(), id: "sld_one", elements: [text("el_a", "Gotham Bold", [{ text: "Title" }, { text: " light", font: "Gotham Light" }, { text: " other", font: "Lora" }])] },
    { ...newDeckSlide(), id: "sld_two", elements: [text("el_b", "Gotham", [{ text: "Body" }])] },
  ];
  const runs = (one: DeckElement | undefined) => (one?.kind === "text" ? one.paragraphs[0]!.runs : []);

  it("splits a name into its family and what says its weight", () => {
    expect(["Gotham Bold", "Inter Extra Bold Italic", "Poppins-SemiBold", "Avenir Next LT Pro Demi", "Lato", "Roboto Regular", "Black", "Arial Narrow"].map((name) => Object.values(deckFontFamily(name)))).toEqual([["Gotham", "Bold"], ["Inter", "Extra Bold Italic"], ["Poppins", "SemiBold"], ["Avenir Next LT Pro", "Demi"], ["Lato", ""], ["Roboto", ""], ["Black", ""], ["Arial Narrow", ""]]);
  });

  it("lists a family once, whatever its weights", () => {
    expect(deckFontFamiliesUsed({ slides })).toEqual([
      { name: "Gotham", uses: 3, slideIds: ["sld_one", "sld_two"] },
      { name: "Lora", uses: 1, slideIds: ["sld_one"] },
    ]);
  });

  it("replaces the whole family, each keeping its weight", () => {
    const [one, two] = deckReplaceFont({ slides }, "Gotham", "Lato").slides;
    expect(one!.elements[0]).toMatchObject({ font: "Lato Bold" });
    expect(runs(one!.elements[0]).map((run) => run.font)).toEqual([undefined, "Lato Light", "Lora"]);
    expect(two!.elements[0]).toMatchObject({ font: "Lato" });
    expect(deckFont("Lato Bold")).toMatchObject({ match: "itself", weight: 700 });
  });

  it("keeps bold words bold in a brand's font, which names no weight", () => {
    const [one, two] = deckReplaceFont({ slides }, "Gotham", "brand:heading").slides;
    expect(one!.elements[0]).toMatchObject({ font: "brand:heading" });
    expect(runs(one!.elements[0])).toEqual([{ text: "Title", bold: true }, { text: " light", font: "brand:heading" }, { text: " other", font: "Lora" }]);
    expect(runs(two!.elements[0])).toEqual([{ text: "Body" }]);
  });
});

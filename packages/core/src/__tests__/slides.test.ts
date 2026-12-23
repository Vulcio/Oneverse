import { describe, expect, it } from "vite-plus/test";
import { copyDeckSlide, DECK_FONT_WIDTHS, deckFileIds, deckFirstLineLift, deckFont, deckSlideFromLayout, deckTextDoc, deckTextParagraphs, deckWidthFamily, emptyDeckDocument, newDeckSlide, paragraphsFromText, readDeckDocument, renameDeckFiles, setItemSlides, textBoxText, type DeckParagraph } from "../index.js";

// What conformance/slides.json doesn't cover: fresh decks and slides, and a deck in a set (#646).
describe("decks", () => {
  it("starts empty at 1920×1080 and reads back", () => {
    const deck = emptyDeckDocument();
    expect(deck.size).toEqual({ width: 1920, height: 1080 });
    expect(readDeckDocument(JSON.parse(JSON.stringify(deck)))).toEqual(deck);
  });

  it("gives a new slide its own id and defaults", () => {
    const a = newDeckSlide({ words: "Welcome" });
    const b = newDeckSlide();
    expect(a.id).toMatch(/^sld_/);
    expect(a.id).not.toBe(b.id);
    expect(a.background.color).toBe("#000000");
    expect(a.elements).toEqual([]);
  });

  it("cuts a deck in a set into its slides", () => {
    const shown = newDeckSlide({ words: "Coffee after" });
    const hidden = newDeckSlide({ hidden: true });
    const slides = setItemSlides({ deck: { slides: [shown, hidden] } });
    expect(slides).toHaveLength(1);
    expect(slides[0]).toMatchObject({ passId: shown.id, lines: ["Coffee after"], deck: { slideId: shown.id } });
  });

  it("moves a slide on by itself after its seconds, from its last step (PowerPoint's After)", () => {
    const timed = newDeckSlide({ seconds: 3, elements: [{ id: "el_a", kind: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs: [{ text: "Hi" }] }], size: 48, color: "#ffffff", valign: "top" }], animations: [{ id: "anm_a", target: "el_a", kind: "entrance", effect: "fade", start: "click", delay: 0, duration: 0.5 }] });
    const clicked = newDeckSlide({});
    const slides = setItemSlides({ deck: { slides: [timed, clicked] } });
    expect(slides.map((slide) => slide.deck?.advance)).toEqual([undefined, 3, undefined]);
    expect(setItemSlides({ deck: { slides: [newDeckSlide({ seconds: 0 })] } })[0]?.deck?.advance).toBe(0);
  });

  it("refuses a paragraph past its runs limit", () => {
    const deck = emptyDeckDocument();
    const runs = Array.from({ length: 201 }, () => ({ text: "a" }));
    const slide = { id: "sld_x", elements: [{ id: "el_x", kind: "text", x: 0, y: 0, w: 10, h: 10, paragraphs: [{ runs }] }] };
    expect(() => readDeckDocument({ ...deck, slides: [slide] })).toThrow();
  });

  it("copies a slide with fresh ids", () => {
    const slide = newDeckSlide({ elements: [{ id: "el_a", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10 }] });
    const copy = copyDeckSlide(slide);
    expect(copy.id).not.toBe(slide.id);
    expect(copy.elements[0]!.id).not.toBe("el_a");
    expect(copy.elements[0]).toMatchObject({ kind: "shape", w: 10 });
  });

  it("edits a text box as plain text, keeping its looks", () => {
    const before = [
      { runs: [{ text: "Welcome ", bold: true }, { text: "home", italic: true }], align: "center" as const },
      { runs: [{ text: "Sunday", color: "#ff0000" }], list: "bullet" as const },
    ];
    expect(textBoxText(before)).toBe("Welcome home\nSunday");
    const after = paragraphsFromText("Welcome home\nSunday 10am\nCoffee", before);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toEqual({ runs: [{ text: "Sunday 10am", color: "#ff0000" }], list: "bullet" });
    expect(after[2]).toEqual({ runs: [{ text: "Coffee", color: "#ff0000" }], list: "bullet" });
    expect(paragraphsFromText("")).toEqual([{ runs: [{ text: "" }] }]);
  });
});

describe("a deck's fonts on screens (#647)", () => {
  it("stands in a free font of the same widths, the same family when it's bundled, and reads the weight from the name", () => {
    expect(deckFont("Calibri")).toMatchObject({ standIn: "carlito" });
    expect(deckFont("Calibri Light")).toMatchObject({ standIn: "carlito", weight: 300 });
    expect(deckFont("Arial")).toMatchObject({ standIn: "arimo" });
    expect(deckFont("Times New Roman")).toMatchObject({ standIn: "tinos" });
    expect(deckFont("Times New Roman").weight).toBeUndefined();
    expect(deckFont("Lato Light")).toMatchObject({ standIn: "lato", weight: 300 });
    expect(deckFont("Montserrat SemiBold")).toMatchObject({ standIn: "geometric", weight: 600 });
    expect(deckFont("Avenir Next LT Pro Demi")).toMatchObject({ standIn: "nunito-sans", weight: 600 });
    // A narrow cut: a stand-in that narrows, narrower for a serif.
    expect(deckFont("Bodoni MT Condensed")).toMatchObject({ standIn: "noto-serif", stretch: "extra-condensed" });
    expect(deckFont("Arial Narrow")).toMatchObject({ standIn: "roboto-condensed" });
    // Nothing names it: what its name hints at, else Inter.
    expect(deckFont("Fancy Script Pro").standIn).toBe("dancing");
    expect(deckFont("Unknown Grotesk").standIn).toBe("sans");
    // Fonts that aren't free: a look-alike drawn as wide as they are, before the look-alike itself (issue #863).
    expect(deckFont("Verdana").css).toMatch(/^"Verdana", "Oneverse verdana", "Noto Sans Variable"/);
    expect(deckFont("Palatino Linotype")).toMatchObject({ standIn: "gelasio", css: expect.stringContaining('"Oneverse palatino"') });
    expect(deckFont("Trebuchet MS")).toMatchObject({ standIn: "fira-sans", css: expect.stringContaining('"Oneverse trebuchet"') });
    expect(deckFont("Arial Black")).toMatchObject({ standIn: "archivo", weight: 900, css: expect.stringContaining('"Oneverse arial black"') });
    expect(deckFont("Arial Narrow").css).toContain('"Oneverse arial narrow"');
    expect(deckFont("Comic Sans MS")).toMatchObject({ standIn: "comic-relief", match: "widths" });
    expect(deckFont("Arial").css).not.toContain("Oneverse");
    for (const name of Object.keys(DECK_FONT_WIDTHS)) expect(deckFont(name).css, name).toContain(deckWidthFamily(name));
  });

  it("names the font as written first, so a device that has it uses it", () => {
    expect(deckFont("Segoe UI").css).toMatch(/^"Segoe UI", "Open Sans Variable"/);
    expect(deckFont('Bad "name"').css.startsWith('"Bad name",')).toBe(true);
  });
});


describe("a text box's words in the editor and back (#648)", () => {
  const paragraphs: DeckParagraph[] = [
    { runs: [{ text: "Welcome ", bold: true, color: "#ffcc00" }, { text: "home", italic: true, size: 64, font: "Lato" }], align: "center", lineHeight: 1.1 },
    { runs: [{ text: "First\nline", link: "https://example.org", letterSpacing: 2 }], list: "bullet", level: 1, spaceBefore: 10 },
    { runs: [] },
  ];
  it("loses nothing on the way", () => {
    expect(deckTextParagraphs(deckTextDoc(paragraphs))).toEqual(paragraphs);
  });
  it("writes the editor's document: paragraphs with their look, runs as marked text, breaks", () => {
    const doc = deckTextDoc(paragraphs);
    expect(doc.content?.[0]).toMatchObject({ type: "paragraph", attrs: { align: "center", lineHeight: 1.1, list: null } });
    expect(doc.content?.[0]?.content?.[0]).toEqual({ type: "text", text: "Welcome ", marks: [{ type: "bold" }, { type: "textStyle", attrs: { color: "#ffcc00", size: null, font: null, letterSpacing: null, outline: null, script: null } }] });
    expect(doc.content?.[1]?.content?.map((node) => node.type)).toEqual(["text", "hardBreak", "text"]);
    expect(deckTextDoc([]).content).toEqual([{ type: "paragraph", attrs: { align: null, list: null, level: null, lineHeight: null, lineExact: null, spaceBefore: null, spaceAfter: null, marker: null, numbering: null, start: null, indent: null, firstLine: null, tabs: null, tabEvery: null } }]);
    // A break that doesn't look like the words before it says so: an empty line's own size.
    const breaks = [{ runs: [{ text: "Big\n", size: 80 }, { text: "\n", size: 24 }, { text: "\nplain" }], lineExact: 90 }];
    expect(deckTextDoc(breaks).content![0]!.content!.map((node) => [node.type, (node.marks?.[0]?.attrs?.size ?? null) as unknown])).toEqual([["text", 80], ["hardBreak", null], ["hardBreak", 24], ["hardBreak", null], ["text", null]]);
    expect(deckTextParagraphs(deckTextDoc(breaks))).toEqual(breaks);
  });
  it("joins text the editor split with the same look", () => {
    expect(deckTextParagraphs({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "bold" }] }, { type: "text", text: "b", marks: [{ type: "bold" }] }] }] })).toEqual([{ runs: [{ text: "ab", bold: true }] }]);
  });
});

describe("renameDeckFiles", () => {
  it("renames each file and takes off what has no new one", () => {
    const document = readDeckDocument({
      ...emptyDeckDocument(),
      slides: [
        {
          id: "sld_a",
          background: { color: "#112233", file: "old1", kind: "picture" },
          elements: [
            { id: "el_a", kind: "picture", file: "old2", x: 0, y: 0, w: 10, h: 10 },
            { id: "el_b", kind: "video", file: "gone", x: 0, y: 0, w: 10, h: 10 },
            { id: "el_c", kind: "shape", shape: "rect", x: 0, y: 0, w: 10, h: 10 },
          ],
        },
        { id: "sld_b", background: { color: "#000000", file: "gone" }, elements: [] },
      ],
    });
    const renamed = renameDeckFiles(document, (id) => ({ old1: "new1", old2: "new2" })[id]);
    expect(renamed.slides[0]!.background).toMatchObject({ color: "#112233", file: "new1", kind: "picture" });
    expect(renamed.slides[0]!.elements.map((element) => element.id)).toEqual(["el_a", "el_c"]);
    expect(renamed.slides[0]!.elements[0]).toMatchObject({ file: "new2" });
    expect(renamed.slides[1]!.background).toEqual({ color: "#000000", fit: "cover" });
    expect(document.slides[0]!.background.file).toBe("old1");
  });
});

describe("a deck's own layouts (issue #720)", () => {
  const layout = {
    id: "dlay_notices",
    name: "Notices",
    background: { color: "#1f3a5f", fit: "cover" as const, file: "bg1", kind: "picture" as const },
    elements: [
      { id: "el_band", kind: "shape" as const, shape: "rect" as const, x: 0, y: 900, w: 1920, h: 180, fill: "#ffcc00", group: "grp_a" },
      { id: "el_logo", kind: "picture" as const, file: "logo1", fit: "contain" as const, x: 40, y: 940, w: 100, h: 100, group: "grp_a" },
      { id: "el_text", kind: "text" as const, x: 100, y: 100, w: 1720, h: 600, paragraphs: [{ runs: [{ text: "" }] }], size: 64, color: "#ffffff", valign: "top" as const, placeholder: "Write the notice" },
    ],
  };

  it("makes a slide from one with fresh ids, its groups kept together", () => {
    const slide = deckSlideFromLayout(layout);
    expect(slide.background).toEqual(layout.background);
    expect(slide.elements.map((element) => element.id)).not.toContain("el_band");
    expect(slide.elements[0]!.group).toBe(slide.elements[1]!.group);
    expect(slide.elements[0]!.group).not.toBe("grp_a");
    expect(slide.elements[2]).toMatchObject({ kind: "text", placeholder: "Write the notice" });
  });

  it("keeps their files with the deck's, renamed with them, and checks their ids", () => {
    const document = { ...emptyDeckDocument(), layouts: [layout] };
    expect(deckFileIds(document).sort()).toEqual(["bg1", "logo1"]);
    const renamed = renameDeckFiles(readDeckDocument(document), (id) => ({ bg1: "bg2" })[id]);
    expect(renamed.layouts![0]!.background.file).toBe("bg2");
    expect(renamed.layouts![0]!.elements.map((element) => element.id)).toEqual(["el_band", "el_text"]);
    expect(() => readDeckDocument({ ...document, slides: [{ ...newDeckSlide(), elements: [layout.elements[0]] }] })).toThrow(/el_band is used twice/);
  });
});

describe("where a text box's first line sits (#723)", () => {
  const poppins = { ascent: 1.05, descent: 0.35, gap: 0.1 };
  const inter = { ascent: 0.9688, descent: 0.2415, gap: 0 };
  it("lifts a font with a line gap as PowerPoint places it", () => {
    // Measured on PowerPoint's PDF: Poppins at 276 sat 11 units too low under Inter's baseline.
    expect(deckFirstLineLift({ size: 276, runSize: 276, lineHeight: 1.2, box: inter, run: poppins })).toBeCloseTo(-12, 0);
    expect(deckFirstLineLift({ size: 276, runSize: 276, lineHeight: 1.2, box: poppins, run: poppins })).toBeCloseTo(-8.3, 0);
  });
  it("barely moves a font without one", () => {
    expect(Math.abs(deckFirstLineLift({ size: 64, runSize: 64, lineHeight: 1.2, box: inter, run: inter }))).toBeLessThan(0.5);
  });
  it("leaves the line alone when the font can't be measured", () => {
    expect(deckFirstLineLift({ size: 40, runSize: 40, lineHeight: 1.2, box: inter, run: { ascent: 0, descent: 0, gap: 0 } })).toBe(0);
    // An exact line height is the paragraph's: its words' size only moves where they stand in it.
    expect(deckFirstLineLift({ size: 40, runSize: 80, lineHeight: 1.2, lineExact: 100, box: inter, run: inter })).toBeCloseTo(100 * ((inter.ascent + inter.gap) / (inter.ascent + inter.descent + inter.gap)) - 50 - 20 * (inter.ascent - inter.descent), 0);
  });
});

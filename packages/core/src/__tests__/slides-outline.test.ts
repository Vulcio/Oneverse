import { describe, expect, it } from "vite-plus/test";
import { DECK_DOCUMENT_SCHEMA, DeckOutlineError, deckOutlineLayouts, deckOutlineSlides, deckSlideWithTexts, readDeckDocument, textBoxText, type DeckElement } from "../index.js";

const texts = (elements: DeckElement[]) => Object.fromEntries(elements.flatMap((element) => (element.kind === "text" && element.slot ? [[element.slot, textBoxText(element.paragraphs)]] : [])));

describe("deck outlines (issue #751)", () => {
  it("lists the one-slide layouts with their places", () => {
    const layouts = deckOutlineLayouts((key) => `<${key}>`);
    const titleText = layouts.find((one) => one.id === "title-text")!;
    expect(titleText.slots).toEqual([
      { slot: "title", says: "<title>" },
      { slot: "body", says: "<points>", list: true },
    ]);
    expect(layouts.find((one) => one.id === "picture-words")!.pictures).toBeGreaterThan(0);
    // Step by step adds several slides: not an outline's.
    expect(layouts.some((one) => one.id === "step-by-step")).toBe(false);
  });

  it("draws each slide from its layout with its words, keeping its look", () => {
    const slides = deckOutlineSlides([{ layout: "title", texts: { title: "Sunday", kicker: "21 December" }, notes: "Welcome everyone" }, { texts: { title: "This week", body: "Choir at 7\nPrayer at 8" } }]);
    expect(slides).toHaveLength(2);
    expect(slides[0]!.layout).toBe("title");
    expect(texts(slides[0]!.elements)).toMatchObject({ title: "Sunday", kicker: "21 December" });
    expect(slides[0]!.notes).toBe("Welcome everyone");
    expect(slides[1]!.layout).toBe("title-text");
    const body = slides[1]!.elements.find((element) => element.slot === "body") as Extract<DeckElement, { kind: "text" }>;
    expect(body.paragraphs.map((one) => [one.runs[0]?.text, one.list])).toEqual([
      ["Choir at 7", "bullet"],
      ["Prayer at 8", "bullet"],
    ]);
    // A valid deck document.
    expect(readDeckDocument({ $schema: DECK_DOCUMENT_SCHEMA, revision: 0, size: { width: 1920, height: 1080 }, slides }).slides).toHaveLength(2);
  });

  it("refuses an unknown layout or place, naming what there is", () => {
    expect(() => deckOutlineSlides([{ layout: "nope" }])).toThrow(DeckOutlineError);
    expect(() => deckOutlineSlides([{ layout: "quote", texts: { title: "x" } }])).toThrow(/no place "title".*quote, who/);
  });

  it("changes a slide's words by slot or element id, leaving the rest", () => {
    const [slide] = deckOutlineSlides([{ layout: "quote", texts: { quote: "Old", who: "Me" } }]);
    const who = slide!.elements.find((element) => element.slot === "who")!;
    const changed = deckSlideWithTexts(slide!, { quote: "New", [who.id]: "You" });
    expect(texts(changed.elements)).toMatchObject({ quote: "New", who: "You", mark: "“" });
  });
});

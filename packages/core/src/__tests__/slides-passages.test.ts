import { describe, expect, it } from "vite-plus/test";
import { deckFromText, deckPassageKey, deckPassagePieces, deckPassageRefs, deckPassageText, deckSlideLines, emptyDeckDocument, newDeckSlide, readDeckDocument, setItemSlides, type DeckElement, type SetItemPassage } from "../index.js";

// Bible passages on slides (issue #648): a reference, cut into slides as a template cuts a passage.
const words = (count: number, from = 1) => Array.from({ length: count }, (_, i) => `w${from + i}`).join(" ");
const passage: SetItemPassage = {
  bibleId: "bbl1",
  reference: "John 3:16-18",
  bookName: "John",
  bible: { name: "Test", abbreviation: "TST", copyright: null },
  projection: false,
  chapters: [
    {
      book: 43,
      chapter: 3,
      verses: [
        { number: 16, text: "For God so loved the world." },
        { number: 17, text: "For God sent not his Son." },
        { number: 18, text: words(60) },
      ],
    },
  ],
};

const element = (fields: Partial<Extract<DeckElement, { kind: "passage" }>>) =>
  readDeckDocument({ ...emptyDeckDocument(), slides: [newDeckSlide({ elements: [{ id: "el_p", kind: "passage", x: 0, y: 0, w: 100, h: 100, bible: { bibleId: "bbl1" }, reference: "John 3:16", ...fields } as DeckElement] })] }).slides[0]!.elements[0] as Extract<DeckElement, { kind: "passage" }>;

describe("passages in decks", () => {
  it("cuts a passage a verse a slide, a long verse over several, each piece naming its verses", () => {
    const { lines, pieces } = deckPassagePieces(passage, { split: "verses", versesPerSlide: 1, lines: null, lineLength: 44, verseLines: false, sentences: false, numbers: "several" });
    expect(lines).toBe(4);
    expect(pieces.map((piece) => [piece.reference, piece.part])).toEqual([
      ["John 3:16", 0],
      ["John 3:17", 0],
      ["John 3:18", 0],
      ["John 3:18", 1],
    ]);
    expect(pieces[1]!.passage.chapters[0]!.verses.map((verse) => verse.number)).toEqual([17]);
  });

  it("shows on each slide what the cut gave it, even where its Bible may not be projected", () => {
    const { lines, pieces } = deckPassagePieces(passage, { split: "verses", versesPerSlide: 2, lines: null, lineLength: 44, verseLines: false, sentences: false, numbers: "several" });
    expect(pieces[0]!.reference).toBe("John 3:16-17");
    const shown = deckPassageText(element({ reference: "John 3:16-17", lines }), pieces[0]!.passage);
    expect(shown?.lines.join(" ")).toBe("16 For God so loved the world. 17 For God sent not his Son.");
    expect(shown?.numbers?.length).toBe(2);
    // Each piece, read again on its own, shows what the whole passage's cut put there.
    const whole = deckPassagePieces(passage, { split: "verses", versesPerSlide: 1, lines: 2, lineLength: 30, verseLines: false, sentences: false, numbers: "always" });
    const all = setItemSlides({ passage: { ...passage, projection: true, template: { id: null, builtIn: null, name: null, versesPerSlide: 1, passages: { split: "verses", lines: 2, lineLength: 30, verseLines: false, sentences: false, numbers: "always" } } } });
    expect(whole.pieces.map((piece) => deckPassageText(element({ reference: piece.reference, part: piece.part, lines: whole.lines, lineLength: 30, numbers: "always" }), piece.passage)?.lines)).toEqual(all.map((slide) => slide.lines));
    expect(deckPassageText(element({ part: 5 }), pieces[0]!.passage)).toBeNull();
    expect(deckPassageText(element({}), null)).toBeNull();
    expect(deckPassageText(element({}), { ...passage, chapters: [] })).toBeNull();
  });

  it("fills slides with whole verses", () => {
    const { lines, pieces } = deckPassagePieces(passage, { split: "fill", versesPerSlide: 1, lines: null, lineLength: 44, verseLines: false, sentences: false, numbers: "never" });
    expect(lines).toBe(6);
    expect(pieces[0]!.reference).toBe("John 3:16-17");
    expect(deckPassageText(element({ reference: "John 3:16-17", lines, numbers: "never" }), pieces[0]!.passage)?.lines.join(" ")).toBe("For God so loved the world. For God sent not his Son.");
  });

  it("names a deck's passages once, and a slide by its reference", () => {
    const one = element({ reference: "John 3:16" });
    const deck = { slides: [newDeckSlide({ elements: [one] }), newDeckSlide({ elements: [one, { ...one, id: "el_q", bible: { youversionId: 111 } }] })] };
    expect(deckPassageRefs(deck).map((ref) => ref.key)).toEqual(["bible:bbl1:John 3:16", "youversion:111:John 3:16"]);
    expect(deckPassageKey(one)).toBe("bible:bbl1:John 3:16");
    expect(deckSlideLines(deck.slides[0]!)).toEqual(["John 3:16"]);
  });

  it("refuses a passage with two Bibles or none", () => {
    expect(() => element({ bible: { bibleId: "a", youversionId: 2 } as never })).toThrow();
    expect(() => element({ bible: {} as never })).toThrow();
  });
});

describe("a text made into slides", () => {
  it("makes a slide a paragraph, the title above, valid as a deck", () => {
    const deck = readDeckDocument(deckFromText({ title: "Welcome", body: "Coffee after\nin the hall\n\nKids: room 2" }));
    expect(deck.slides).toHaveLength(2);
    expect(deckSlideLines(deck.slides[0]!)).toEqual(["Welcome", "Coffee after", "in the hall"]);
    expect(deckSlideLines(deck.slides[1]!)).toEqual(["Welcome", "Kids: room 2"]);
  });

  it("an untitled, empty text is one empty slide", () => {
    const deck = deckFromText({ title: "", body: "" });
    expect(deck.slides).toHaveLength(1);
    expect(deck.slides[0]!.elements).toEqual([]);
  });
});

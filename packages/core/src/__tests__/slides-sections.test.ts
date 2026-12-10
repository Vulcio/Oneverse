import { describe, expect, it } from "vite-plus/test";
import { DECK_DOCUMENT_SCHEMA, deckAddSection, deckInsertSlides, deckMoveSection, deckMoveSlides, deckRemoveSection, deckRenameSection, deckSectionRuns, emptyDeckDocument, newDeckSlide, readDeckDocument, type DeckDocument } from "../index.js";

/** A deck of `n` slides, named 1 to n. */
function deck(n: number): DeckDocument {
  return { ...emptyDeckDocument(), slides: Array.from({ length: n }, (_, index) => newDeckSlide({ name: String(index + 1) })) };
}
const names = (document: DeckDocument) => deckSectionRuns(document).map((run) => `${run.section?.name ?? "-"}: ${run.slides.map(({ slide }) => slide.name).join(" ")}`);

describe("a deck's sections (issue #690)", () => {
  it("starts a section at a slide, taking the rest of its run", () => {
    let document = deck(6);
    document = deckAddSection(document, document.slides[0]!.id, "Welcome").document;
    expect(names(document)).toEqual(["Welcome: 1 2 3 4 5 6"]);
    document = deckAddSection(document, document.slides[3]!.id, "Message").document;
    expect(names(document)).toEqual(["Welcome: 1 2 3", "Message: 4 5 6"]);
    document = deckAddSection(document, document.slides[1]!.id, "Songs").document;
    expect(names(document)).toEqual(["Welcome: 1", "Songs: 2 3", "Message: 4 5 6"]);
    // Kept as a saved deck is.
    expect(readDeckDocument(JSON.parse(JSON.stringify(document))).sections).toHaveLength(3);
  });

  it("leaves slides before the first section in none", () => {
    let document = deck(3);
    document = deckAddSection(document, document.slides[1]!.id, "Later").document;
    expect(names(document)).toEqual(["-: 1", "Later: 2 3"]);
  });

  it("renames and removes a section, its slides joining the one before", () => {
    let document = deck(4);
    const first = deckAddSection(document, document.slides[0]!.id, "A");
    document = deckAddSection(first.document, first.document.slides[2]!.id, "B").document;
    document = deckRenameSection(document, first.sectionId, "Welcome");
    expect(names(document)).toEqual(["Welcome: 1 2", "B: 3 4"]);
    const b = document.sections!.find((one) => one.name === "B")!;
    document = deckRemoveSection(document, b.id);
    expect(names(document)).toEqual(["Welcome: 1 2 3 4"]);
    document = deckRemoveSection(document, first.sectionId);
    expect(names(document)).toEqual(["-: 1 2 3 4"]);
    expect(document.sections).toBeUndefined();
  });

  it("moves slides into the section they're put in, dropping an emptied one", () => {
    let document = deck(4);
    document = deckAddSection(document, document.slides[0]!.id, "A").document;
    document = deckAddSection(document, document.slides[2]!.id, "B").document;
    const [one, two, three] = document.slides;
    // Before slide 3, which is in B: into B.
    document = deckMoveSlides(document, [one!.id], three!.id);
    expect(names(document)).toEqual(["A: 2", "B: 1 3 4"]);
    // To the end of A, said by name.
    const a = document.sections!.find((section) => section.name === "A")!;
    document = deckMoveSlides(document, [three!.id], document.slides[1]!.id, a.id);
    expect(names(document)).toEqual(["A: 2 3", "B: 1 4"]);
    // A's slides all gone: A is too.
    document = deckMoveSlides(document, [two!.id, three!.id], null);
    expect(names(document)).toEqual(["B: 1 4 2 3"]);
    expect(document.sections?.map((section) => section.name)).toEqual(["B"]);
  });

  it("moves a whole section past the one beside it", () => {
    let document = deck(4);
    document = deckAddSection(document, document.slides[0]!.id, "A").document;
    document = deckAddSection(document, document.slides[2]!.id, "B").document;
    const b = document.sections!.find((section) => section.name === "B")!;
    document = deckMoveSection(document, b.id, "up");
    expect(names(document)).toEqual(["B: 3 4", "A: 1 2"]);
    expect(deckMoveSection(document, b.id, "up")).toBe(document);
  });

  it("puts new slides in the section of the slide before them", () => {
    let document = deck(3);
    document = deckAddSection(document, document.slides[1]!.id, "B").document;
    document = deckInsertSlides(document, document.slides[1]!.id, [newDeckSlide({ name: "new" })]);
    expect(names(document)).toEqual(["-: 1", "B: 2 new 3"]);
    document = deckInsertSlides(document, document.slides[0]!.id, [newDeckSlide({ name: "first" })]);
    expect(names(document)).toEqual(["-: 1 first", "B: 2 new 3"]);
  });

  it("treats a section the deck doesn't have as none, and refuses one named twice", () => {
    const document = deck(2);
    const stray = { ...document, slides: [{ ...document.slides[0]!, section: "dsec_gone" }, document.slides[1]!] };
    expect(names(stray)).toEqual(["-: 1 2"]);
    const twice = { $schema: DECK_DOCUMENT_SCHEMA, revision: 0, slides: [], sections: [{ id: "dsec_a", name: "A" }, { id: "dsec_a", name: "B" }] };
    expect(() => readDeckDocument(twice)).toThrow(/used twice/);
  });
});

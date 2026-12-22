import { describe, expect, it } from "vite-plus/test";
import { deckAddSection, deckDocumentProblem, deckFitSlides, deckSectionRuns, emptyDeckDocument, emptyQuizDocument, mergeDeckDocuments, mergeQuizDocuments, newDeckSlide, newQuizQuestion, readDeckDocument, readQuizDocument, sameContent, type ClashChoice, type DeckDocument, type DeckSlide, type QuizDocument } from "../index.js";

/** A deck of slides named A, B, C…, as the server gives it. */
function deck(names: string): DeckDocument {
  return readDeckDocument({ ...emptyDeckDocument(), revision: 3, slides: [...names].map((name) => newDeckSlide({ name })) });
}
const names = (document: DeckDocument) => document.slides.map((slide) => slide.name).join("");
const edit = (document: DeckDocument, name: string, change: Partial<DeckSlide>): DeckDocument => ({ ...document, slides: document.slides.map((slide) => (slide.name === name ? { ...slide, ...change } : slide)) });
const without = (document: DeckDocument, name: string): DeckDocument => ({ ...document, slides: document.slides.filter((slide) => slide.name !== name) });
const insert = (document: DeckDocument, at: number, name: string): DeckDocument => ({ ...document, slides: [...document.slides.slice(0, at), newDeckSlide({ name }), ...document.slides.slice(at)] });
const saved = (document: DeckDocument): DeckDocument => ({ ...document, revision: document.revision + 1 });
const notes = (document: DeckDocument, name: string) => document.slides.filter((slide) => slide.name === name).map((slide) => slide.notes);

describe("a deck two people changed (issue #776)", () => {
  it("puts changes to different slides together, from the revision saved", () => {
    const base = deck("ABC");
    const { document, clashes, whole } = mergeDeckDocuments({ base, mine: edit(base, "A", { notes: "mine" }), theirs: saved(edit(base, "C", { notes: "theirs" })) });
    expect([notes(document, "A"), notes(document, "C"), document.revision]).toEqual([["mine"], ["theirs"], 4]);
    expect([clashes, whole]).toEqual([[], false]);
  });

  it("keeps slides both added, each after the one it was put after, and leaves out those deleted", () => {
    const base = deck("ABCD");
    const mine = without(insert(base, 1, "M"), "D");
    const theirs = saved(without(insert(base, 3, "T"), "B"));
    expect(names(mergeDeckDocuments({ base, mine, theirs }).document)).toBe("AMCT");
  });

  it("keeps a slide one deleted and the other changed", () => {
    const base = deck("ABC");
    expect(names(mergeDeckDocuments({ base, mine: without(base, "B"), theirs: saved(edit(base, "B", { notes: "x" })) }).document)).toBe("ABC");
    expect(names(mergeDeckDocuments({ base, mine: edit(base, "B", { notes: "x" }), theirs: saved(without(base, "B")) }).document)).toBe("ABC");
  });

  it("keeps my order when I moved slides, with what they added", () => {
    const base = deck("ABC");
    const mine = { ...base, slides: [base.slides[2]!, base.slides[0]!, base.slides[1]!] };
    expect(names(mergeDeckDocuments({ base, mine, theirs: saved(insert(base, 3, "T")) }).document)).toBe("CTAB");
    expect(names(mergeDeckDocuments({ base, mine: insert(base, 3, "M"), theirs: saved(mine) }).document)).toBe("CMAB");
  });

  it("asks about a slide both changed: both, mine or theirs", () => {
    const base = deck("ABC");
    const sides = { base, mine: edit(base, "B", { notes: "mine" }), theirs: saved(edit(base, "B", { notes: "theirs" })) };
    expect(mergeDeckDocuments(sides).clashes).toEqual([base.slides[1]!.id]);
    const kept = (choice: ClashChoice) => mergeDeckDocuments(sides, choice).document;
    expect([names(kept("both")), notes(kept("both"), "B")]).toEqual(["ABBC", ["theirs", "mine"]]);
    expect(deckDocumentProblem(kept("both"))).toBeNull();
    expect([notes(kept("mine"), "B"), notes(kept("theirs"), "B")]).toEqual([["mine"], ["theirs"]]);
  });

  it("doesn't ask when both made the same change, or one only left a default out", () => {
    const base = deck("AB");
    const same = edit(base, "A", { notes: "same" });
    expect(mergeDeckDocuments({ base, mine: same, theirs: saved(same) }).clashes).toEqual([]);
    const text = { id: "el_one", kind: "text" as const, x: 0, y: 0, w: 10, h: 10, paragraphs: [] };
    const full = readDeckDocument({ ...base, slides: [{ ...base.slides[0], elements: [text] }, base.slides[1]] });
    const mine = { ...full, slides: [{ ...full.slides[0]!, elements: [text] }, full.slides[1]!] } as unknown as DeckDocument;
    const { document, clashes } = mergeDeckDocuments({ base: full, mine, theirs: saved(edit(full, "A", { notes: "theirs" })) });
    expect([clashes, notes(document, "A")]).toEqual([[], ["theirs"]]);
  });

  it("knows its own save when the answer to it was lost", () => {
    const base = deck("ABC");
    const sent = without(insert(edit(base, "A", { notes: "first" }), 1, "M"), "C");
    // Saved, unheard of; then someone changed B. Here A was changed again, and M deleted.
    const theirs = saved(saved(edit(sent, "B", { notes: "theirs" })));
    const { document, clashes } = mergeDeckDocuments({ base, sent, mine: without(edit(sent, "A", { notes: "second" }), "M"), theirs });
    expect([clashes, names(document), notes(document, "A"), notes(document, "B")]).toEqual([[], "AB", ["second"], ["theirs"]]);
  });

  it("puts sections together with the slides' changes", () => {
    const base = deck("ABCD");
    const mine = deckAddSection(base, base.slides[2]!.id, "Message").document;
    const { document, clashes } = mergeDeckDocuments({ base, mine, theirs: saved(edit(base, "C", { notes: "theirs" })) });
    expect(clashes).toEqual([]);
    expect(deckSectionRuns(document).map((run) => `${run.section?.name ?? "-"}: ${run.slides.map(({ slide }) => slide.name).join("")}`)).toEqual(["-: AB", "Message: CD"]);
    expect(notes(document, "C")).toEqual(["theirs"]);
  });

  it("lays their slides out for a size I changed, and asks when both changed it", () => {
    const base = readDeckDocument({ ...deck("AB"), slides: deck("AB").slides.map((slide, index) => ({ ...slide, elements: [{ id: `el_${index}`, kind: "shape", shape: "rect", x: 0, y: 0, w: 1920, h: 1080 }] })) });
    const resize = (document: DeckDocument, size: { width: number; height: number }) => ({ ...document, size, slides: deckFitSlides(document.slides, document.size, size, "layout") });
    const small = { width: 960, height: 540 };
    const { document, clashes, whole } = mergeDeckDocuments({ base, mine: resize(base, small), theirs: saved(edit(base, "B", { notes: "theirs" })) });
    expect([clashes, whole, document.size, document.slides[1]!.elements[0]!.w, notes(document, "B")]).toEqual([[], false, small, 960, ["theirs"]]);
    expect(mergeDeckDocuments({ base, mine: resize(base, small), theirs: saved(resize(base, { width: 1440, height: 1080 })) }).whole).toBe(true);
  });
});

describe("a quiz two people changed (issue #776)", () => {
  const quiz = (count: number): QuizDocument => readQuizDocument({ ...emptyQuizDocument(), questions: Array.from({ length: count }, (_, index) => ({ ...newQuizQuestion("single"), prompt: String(index) })) });
  const ask = (document: QuizDocument, index: number, prompt: string): QuizDocument => ({ ...document, questions: document.questions.map((one, at) => (at === index ? { ...one, prompt } : one)) });

  it("puts questions and settings together", () => {
    const base = quiz(2);
    const theirs = { ...ask(base, 1, "theirs"), revision: 1, settings: { ...base.settings, podium: false } };
    const { document, clashes, whole } = mergeQuizDocuments({ base, mine: { ...ask(base, 0, "mine"), settings: { ...base.settings, results: "end" } }, theirs });
    expect([document.questions.map((one) => one.prompt), document.settings, document.revision, clashes, whole]).toEqual([["mine", "theirs"], { results: "end", leaderboard: true, podium: false }, 1, [], false]);
  });

  it("keeps both of a question both changed, each with ids of its own", () => {
    const base = quiz(1);
    const sides = { base, mine: ask(base, 0, "mine"), theirs: { ...ask(base, 0, "theirs"), revision: 1 } };
    expect(mergeQuizDocuments(sides).clashes).toEqual([base.questions[0]!.id]);
    expect(readQuizDocument(mergeQuizDocuments(sides, "both").document).questions.map((one) => one.prompt)).toEqual(["theirs", "mine"]);
  });
});

describe("sameContent", () => {
  it("compares by content, in any order, a field left out being undefined", () => {
    expect(sameContent({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1, d: undefined })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(sameContent([1, 2], [2, 1])).toBe(false);
  });
});

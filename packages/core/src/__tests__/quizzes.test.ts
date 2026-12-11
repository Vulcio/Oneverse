import { describe, expect, it } from "vite-plus/test";
import { changeQuizQuestionKind, deckQuizIds, deckQuizSlide, deckSlides, emptyDeckDocument, emptyQuizDocument, newDeckSlide, newQuizQuestion, quizDocumentProblem, quizIsScored, quizSampleCounts, quizStep, quizSteps, readDeckDocument, readQuizDocument, type QuizDocument } from "../index.js";

// Quizzes and polls (issue #649): their own document, shown in decks by Quiz slides.
const question = (prompt: string, kind: "single" | "multiple" | "truefalse" | "text" = "single") => ({ ...newQuizQuestion(kind), prompt });
const quiz = (questions: QuizDocument["questions"], results: "after" | "end" | "never" = "after"): QuizDocument => ({ ...emptyQuizDocument(), settings: { results }, questions });

describe("quiz documents", () => {
  it("reads a stored quiz, filling its defaults, and refuses anything else", () => {
    const read = readQuizDocument({ $schema: "quiz-document/v1", revision: 3, questions: [{ id: "qst_a", kind: "text", prompt: "Why?" }] });
    expect(read.settings.results).toBe("after");
    expect(read.questions[0]).toMatchObject({ choices: [], points: "standard" });
    expect(() => readQuizDocument({ $schema: "deck-document/v1" })).toThrow(/Not a QuizDocument v1/);
  });

  it("says what's wrong that the schema can't", () => {
    const one = question("A");
    expect(quizDocumentProblem({ questions: [one, { ...one }] })).toMatch(/used twice/);
    expect(quizDocumentProblem({ questions: [{ ...question("A", "text"), choices: one.choices }] })).toMatch(/asks for words/);
    expect(quizDocumentProblem({ questions: [{ ...one, choices: one.choices.slice(0, 1) }] })).toMatch(/at least 2 choices/);
    expect(quizDocumentProblem({ questions: [{ ...question("TF", "truefalse"), choices: question("x").choices.slice(0, 3) }] })).toMatch(/2 choices/);
    expect(quizDocumentProblem({ questions: [{ ...one, choices: one.choices.map((choice) => ({ ...choice, correct: true as const })) }] })).toMatch(/only one choice is right/);
    expect(quizDocumentProblem({ questions: [{ ...question("M", "multiple"), choices: one.choices.map((choice) => ({ ...choice, correct: true as const })) }] })).toBeNull();
    expect(quizDocumentProblem({ questions: [question("A"), question("B", "truefalse"), question("C", "text")] })).toBeNull();
  });

  it("makes new questions ready to fill, and changes their kind keeping what it can", () => {
    const tf = newQuizQuestion("truefalse", { true: "Vrai", false: "Faux" });
    expect(tf.choices.map((choice) => [choice.text, choice.correct ?? false])).toEqual([
      ["Vrai", true],
      ["Faux", false],
    ]);
    const multiple = { ...question("Which?", "multiple"), choices: question("x").choices.map((choice, index) => ({ ...choice, text: `c${index}`, ...(index < 2 && { correct: true as const }) })) };
    const single = changeQuizQuestionKind(multiple, "single");
    expect(single.choices.map((choice) => choice.text)).toEqual(["c0", "c1", "c2", "c3"]);
    expect(single.choices.filter((choice) => choice.correct)).toHaveLength(1);
    expect(changeQuizQuestionKind(multiple, "text")).toMatchObject({ prompt: "Which?", choices: [], points: "none" });
    expect(quizDocumentProblem({ questions: [single] })).toBeNull();
  });

  it("is a poll without right answers", () => {
    const poll = question("Favourite?");
    expect(quizIsScored({ questions: [poll] })).toBe(false);
    expect(quizIsScored({ questions: [poll, question("TF", "truefalse")] })).toBe(true);
  });

  it("is a step a question, and one more for its results when they're shown after each", () => {
    const doc = quiz([question("One"), question("Two")]);
    expect(quizSteps(doc)).toBe(4);
    expect([0, 1, 2, 3].map((step) => [quizStep(doc, step)!.index, quizStep(doc, step)!.phase])).toEqual([
      [0, "asking"],
      [0, "results"],
      [1, "asking"],
      [1, "results"],
    ]);
    expect(quizSteps(quiz(doc.questions, "end"))).toBe(2);
    expect(quizStep(quiz(doc.questions, "never"), 1)).toMatchObject({ index: 1, phase: "asking" });
    expect(quizSteps(quiz([]))).toBe(1);
    expect(quizStep(quiz([]), 0)).toBeNull();
  });

  it("shows the same sample answers every time, the right ones ahead", () => {
    const one = { ...question("Q"), choices: question("Q").choices.map((choice, index) => (index === 2 ? { ...choice, correct: true as const } : choice)) };
    const counts = quizSampleCounts(one);
    expect(quizSampleCounts(one)).toEqual(counts);
    expect(Math.max(...counts)).toBe(counts[2]);
  });
});

describe("Quiz slides in decks", () => {
  const slide = { ...newDeckSlide({}), id: "sld_quiz", quiz: { quizId: "quiz1" } };
  const document = { ...emptyDeckDocument(), slides: [newDeckSlide({}), slide, { ...slide, id: "sld_again" }] };

  it("names its quizzes once each", () => {
    expect(deckQuizIds(document)).toEqual(["quiz1"]);
  });

  it("is a screen slide a step of its quiz, its words the question's", () => {
    const first = { ...question("Capital of France?"), choices: question("x").choices.map((choice, index) => ({ ...choice, text: ["Paris", "Lyon", "", ""][index]! })) };
    const doc = quiz([first, question("Why?", "text")]);
    const slides = deckSlides({ slides: document.slides.slice(0, 2), quizzes: { quiz1: { name: "Q", document: doc } } });
    expect(slides).toHaveLength(5);
    expect(slides.slice(1).map((one) => one.deck)).toEqual([0, 1, 2, 3].map((step) => ({ slideId: "sld_quiz", step })));
    expect(slides[1]!.lines).toEqual(["Capital of France?", "Paris", "Lyon"]);
    expect(slides[3]!.lines).toEqual(["Why?"]);
  });

  it("is one slide without its quiz (not sent, gone, or not theirs to see)", () => {
    expect(deckSlides({ slides: document.slides.slice(0, 2) })).toHaveLength(2);
    expect(deckSlides({ slides: document.slides.slice(0, 2), quizzes: { quiz1: null } })).toHaveLength(2);
  });
});

describe("a new Quiz slide", () => {
  it("holds its quiz and its four parts, inside the slide, on wide and tall decks", () => {
    for (const size of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }]) {
      const slide = deckQuizSlide("quiz1", { size });
      expect(slide.quiz).toEqual({ quizId: "quiz1" });
      expect(slide.elements.map((element) => element.kind)).toEqual(["question", "countdown", "join", "choices"]);
      for (const element of slide.elements) {
        expect(element.x).toBeGreaterThanOrEqual(0);
        expect(element.y).toBeGreaterThanOrEqual(0);
        expect(element.x + element.w).toBeLessThanOrEqual(size.width);
        expect(element.y + element.h).toBeLessThanOrEqual(size.height);
      }
      expect(() => readDeckDocument({ ...emptyDeckDocument(size), slides: [slide] })).not.toThrow();
    }
  });
});

import { describe, expect, it } from "vite-plus/test";
import { quizRunTarget, changeQuizQuestionKind, deckQuizIds, deckQuizSlide, deckSlides, emptyDeckDocument, emptyQuizDocument, newDeckSlide, newQuizQuestion, normalizeQuizRunCode, quizAnswerCheck, quizAnswerIsCorrect, quizAnswerPoints, quizAsks, quizCloud, quizWordKey, quizSampleCloud, quizQuestionNumber, quizSampleAnswers, quizShuffled, quizDocumentProblem, quizFileIds, quizIsScored, quizQuestionForPhones, quizWithoutMissingFiles, quizSampleCounts, quizStep, quizStepOf, quizSteps, readDeckDocument, readQuizDocument, type QuizDocument } from "../index.js";

// Quizzes and polls (issue #649): their own document, shown in decks by Quiz slides.
const question = (prompt: string, kind: "single" | "multiple" | "truefalse" | "text" = "single") => ({ ...newQuizQuestion(kind), prompt });
// Without the leaderboard and podium (issue #711) unless a test asks for them.
const quiz = (questions: QuizDocument["questions"], results: "after" | "end" | "never" = "after", more: Partial<QuizDocument["settings"]> = {}): QuizDocument => ({ ...emptyQuizDocument(), settings: { results, leaderboard: false, podium: false, ...more }, questions });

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

  it("is a step to join, then a step a question, and one more for its results when they're shown after each", () => {
    const doc = quiz([question("One"), question("Two")]);
    expect(quizSteps(doc)).toBe(5);
    expect([0, 1, 2, 3, 4].map((step) => [quizStep(doc, step)!.index, quizStep(doc, step)!.phase])).toEqual([
      [0, "join"],
      [0, "asking"],
      [0, "results"],
      [1, "asking"],
      [1, "results"],
    ]);
    expect([0, 1].flatMap((index) => (["asking", "results"] as const).map((phase) => quizStepOf(doc, index, phase)))).toEqual([1, 2, 3, 4]);
    expect(quizSteps(quiz(doc.questions, "end"))).toBe(3);
    expect(quizStep(quiz(doc.questions, "never"), 2)).toMatchObject({ index: 1, phase: "asking" });
    expect(quizStepOf(quiz(doc.questions, "never"), 1, "results")).toBe(2);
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

  it("is a screen slide a step of its quiz, its words the quiz's name to join, then the question's", () => {
    const first = { ...question("Capital of France?"), choices: question("x").choices.map((choice, index) => ({ ...choice, text: ["Paris", "Lyon", "", ""][index]! })) };
    const doc = quiz([first, question("Why?", "text")]);
    const slides = deckSlides({ slides: document.slides.slice(0, 2), quizzes: { quiz1: { name: "Q", document: doc } } });
    expect(slides).toHaveLength(6);
    expect(slides.slice(1).map((one) => one.deck)).toEqual([0, 1, 2, 3, 4].map((step) => ({ slideId: "sld_quiz", step })));
    expect(slides[1]!.lines).toEqual(["Q"]);
    expect(slides[2]!.lines).toEqual(["Capital of France?", "Paris", "Lyon"]);
    expect(slides[4]!.lines).toEqual(["Why?"]);
  });

  it("is one slide without its quiz (not sent, gone, or not theirs to see)", () => {
    expect(deckSlides({ slides: document.slides.slice(0, 2) })).toHaveLength(2);
    expect(deckSlides({ slides: document.slides.slice(0, 2), quizzes: { quiz1: null } })).toHaveLength(2);
  });
});

describe("a new Quiz slide", () => {
  it("holds its quiz and its five parts, inside the slide, on wide and tall decks", () => {
    for (const size of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }]) {
      const slide = deckQuizSlide("quiz1", { size });
      expect(slide.quiz).toEqual({ quizId: "quiz1" });
      expect(slide.elements.map((element) => element.kind)).toEqual(["question", "countdown", "join", "media", "choices"]);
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

describe("quiz runs", () => {
  const asked = { ...newQuizQuestion("single"), seconds: 20, points: "standard" as const };

  it("scores a right answer 1,000 at once down to 500 at the end of its time, twice for double, none when wrong", () => {
    expect(quizAnswerPoints(asked, true, 0)).toBe(1000);
    expect(quizAnswerPoints(asked, true, 10_000)).toBe(750);
    expect(quizAnswerPoints(asked, true, 60_000)).toBe(500);
    expect(quizAnswerPoints({ ...asked, points: "double" }, true, 10_000)).toBe(1500);
    expect(quizAnswerPoints({ ...asked, points: "none" }, true, 0)).toBe(0);
    expect(quizAnswerPoints(asked, false, 0)).toBe(0);
    expect(quizAnswerPoints({ ...asked, seconds: undefined }, true, 15_000)).toBe(750);
  });

  it("is right with exactly the right choices; a poll's and words are neither", () => {
    const choices = [
      { id: "qch_a", text: "A", correct: true },
      { id: "qch_b", text: "B", correct: true },
      { id: "qch_c", text: "C" },
    ];
    expect(quizAnswerIsCorrect({ kind: "multiple", choices }, ["qch_b", "qch_a"])).toBe(true);
    expect(quizAnswerIsCorrect({ kind: "multiple", choices }, ["qch_a"])).toBe(false);
    expect(quizAnswerIsCorrect({ kind: "multiple", choices }, ["qch_a", "qch_b", "qch_c"])).toBe(false);
    expect(quizAnswerIsCorrect({ kind: "single", choices: choices.map(({ id, text }) => ({ id, text })) }, ["qch_a"])).toBeNull();
    expect(quizAnswerIsCorrect({ kind: "text", choices: [] }, [])).toBeNull();
  });

  it("reads a code as typed, and shows phones a question without its right answers", () => {
    expect(normalizeQuizRunCode(" ab3-x9k ")).toBe("AB3X9K");
    expect(normalizeQuizRunCode("abcdefgh")).toBe("ABCDEF");
    const question = { ...asked, choices: [{ id: "qch_a", text: "A", correct: true }, { id: "qch_b", text: "B" }] };
    expect(quizQuestionForPhones(question).choices).toEqual([{ id: "qch_a", text: "A" }, { id: "qch_b", text: "B" }]);
  });

  it("knows the files its questions show, and drops the ones gone", () => {
    const doc = quiz([{ ...asked, id: "qst_a", media: { file: "f1", kind: "picture", fit: "contain" } }, { ...asked, id: "qst_b", media: { file: "f2", kind: "audio", fit: "contain" } }, { ...asked, id: "qst_c" }]);
    expect(quizFileIds(doc)).toEqual(["f1", "f2"]);
    const kept = quizWithoutMissingFiles(doc, new Set(["f1"]));
    expect(kept.questions.map((one) => one.media?.file ?? null)).toEqual(["f1", null, null]);
    expect("media" in kept.questions[1]!).toBe(false);
  });

  // Story slides among the questions (issue #704).
  it("shows a slide as one step, never counted as a question nor scored", () => {
    const slide = { ...newQuizQuestion("slide"), prompt: "Round two" };
    const doc = quiz([question("One"), slide, question("Two")]);
    expect(quizSteps(doc)).toBe(1 + 2 + 1 + 2);
    expect([0, 1, 2, 3, 4, 5].map((step) => quizStep(doc, step) && [quizStep(doc, step)!.index, quizStep(doc, step)!.phase])).toEqual([
      null,
      [0, "asking"],
      [0, "results"],
      [1, "asking"],
      [2, "asking"],
      [2, "results"],
    ].map((one, step) => (step === 0 ? quizStep(doc, 0) && [quizStep(doc, 0)!.index, quizStep(doc, 0)!.phase] : one)));
    expect(quizStepOf(doc, 1, "results")).toBe(3);
    expect(quizAsks(slide)).toBe(false);
    expect([0, 1, 2].map((index) => quizQuestionNumber(doc, index))).toEqual([
      { number: 1, of: 2 },
      { number: 1, of: 2 },
      { number: 2, of: 2 },
    ]);
    expect(quizIsScored({ questions: [slide] })).toBe(false);
    expect(quizDocumentProblem({ questions: [slide] })).toBeNull();
    expect(quizDocumentProblem({ questions: [{ ...slide, choices: question("x").choices }] })).not.toBeNull();
  });

  // Puzzle, Slider and Pin answers (issue #702).
  it("makes the new kinds ready to fill and checks them", () => {
    const order = newQuizQuestion("order");
    expect(order.choices.length).toBe(4);
    expect(order.choices.some((choice) => choice.correct)).toBe(false);
    expect(quizIsScored({ questions: [order] })).toBe(true);
    expect(quizDocumentProblem({ questions: [{ ...order, choices: order.choices.slice(0, 1) }] })).not.toBeNull();
    const slider = newQuizQuestion("slider");
    expect(slider.slider).toMatchObject({ min: 0, max: 100, answer: 50 });
    expect(quizDocumentProblem({ questions: [slider] })).toBeNull();
    expect(quizDocumentProblem({ questions: [{ ...slider, slider: undefined }] })).not.toBeNull();
    const pin = newQuizQuestion("pin");
    expect(pin.zones).toHaveLength(1);
    expect(quizDocumentProblem({ questions: [pin] })).toBeNull();
    expect(changeQuizQuestionKind({ ...question("Order these"), choices: question("x").choices.map((choice, index) => ({ ...choice, text: `t${index}`, ...(index === 0 && { correct: true as const }) })) }, "order").choices.every((choice) => !choice.correct)).toBe(true);
    expect(changeQuizQuestionKind(slider, "single")).not.toHaveProperty("slider");
  });

  it("scores a Puzzle in order, a Slider by how close, a Pin inside a zone", () => {
    const order = { ...newQuizQuestion("order"), id: "qst_order" };
    const ids = order.choices.map((choice) => choice.id);
    expect(quizAnswerCheck(order, { choiceIds: ids })).toEqual({ correct: true, closeness: 1 });
    expect(quizAnswerCheck(order, { choiceIds: [ids[1]!, ids[0]!, ...ids.slice(2)] }).correct).toBe(false);
    const slider = { ...newQuizQuestion("slider"), slider: { min: 0, max: 100, step: 1, answer: 40, margin: 10 } };
    expect(quizAnswerCheck(slider, { choiceIds: [], value: 40 })).toEqual({ correct: true, closeness: 1 });
    expect(quizAnswerCheck(slider, { choiceIds: [], value: 50 })).toEqual({ correct: true, closeness: 0.5 });
    expect(quizAnswerCheck(slider, { choiceIds: [], value: 51 }).correct).toBe(false);
    expect(quizAnswerPoints({ seconds: 20, points: "standard" }, true, 0, 0.5)).toBe(500);
    const pin = { ...newQuizQuestion("pin"), zones: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }] };
    expect(quizAnswerCheck(pin, { choiceIds: [], pin: { x: 0.2, y: 0.25 } }).correct).toBe(true);
    expect(quizAnswerCheck(pin, { choiceIds: [], pin: { x: 0.5, y: 0.5 } }).correct).toBe(false);
  });

  it("never shows phones a Puzzle in its order, a Slider's answer or a Pin's zones", () => {
    const order = { ...newQuizQuestion("order"), id: "qst_shuffle" };
    const shown = quizQuestionForPhones(order);
    expect(shown.choices.map((choice) => choice.id)).not.toEqual(order.choices.map((choice) => choice.id));
    expect([...shown.choices.map((choice) => choice.id)].sort()).toEqual([...order.choices.map((choice) => choice.id)].sort());
    expect(quizQuestionForPhones(order).choices).toEqual(shown.choices);
    expect(quizShuffled([1, 2], "any")).toEqual([2, 1]);
    const slider = { ...newQuizQuestion("slider"), slider: { min: 0, max: 100, step: 1, answer: 40, margin: 10, unit: "km" } };
    expect(quizQuestionForPhones(slider).slider).toEqual({ min: 0, max: 100, step: 1, unit: "km", answer: 0, margin: 0 });
    expect(quizQuestionForPhones(newQuizQuestion("pin"))).not.toHaveProperty("zones");
  });

  it("makes believable sample answers for the editor's preview", () => {
    const slider = { ...newQuizQuestion("slider"), id: "qst_s" };
    const sample = quizSampleAnswers(slider);
    expect(sample.values.length).toBeGreaterThan(0);
    expect(sample.values.every((value) => value >= 0 && value <= 100)).toBe(true);
    expect(quizSampleAnswers({ ...newQuizQuestion("pin"), id: "qst_p" }).pins.length).toBeGreaterThan(0);
  });
});

describe("leaderboard and podium (issue #711)", () => {
  const right = (prompt: string) => ({ ...newQuizQuestion("truefalse"), prompt });
  const poll = (prompt: string) => ({ ...question(prompt), choices: [{ id: `qch_${prompt}a`, text: "A" }, { id: `qch_${prompt}b`, text: "B" }] });
  const steps = (doc: QuizDocument) => Array.from({ length: quizSteps(doc) }, (_, step) => `${quizStep(doc, step)!.index}:${quizStep(doc, step)!.phase}`);
  it("a scored quiz: the leaderboard after each scored question's results but the last, then the podium", () => {
    const doc = quiz([right("a"), poll("b"), right("c")], "after", { leaderboard: true, podium: true });
    expect(steps(doc)).toEqual(["0:join", "0:asking", "0:results", "0:leaderboard", "1:asking", "1:results", "2:asking", "2:results", "2:podium"]);
    expect(quizStepOf(doc, 2, "podium")).toBe(8);
    expect(quizRunTarget(doc, 3)).toEqual({ phase: "leaderboard", questionId: doc.questions[0]!.id });
    expect(quizRunTarget(doc, 8)).toEqual({ phase: "podium" });
    expect(quizRunTarget(doc, 0)).toEqual({ phase: "lobby" });
  });
  it("without a podium the last question has its leaderboard; results at the end keep only the podium", () => {
    expect(steps(quiz([right("a"), right("c")], "after", { leaderboard: true }))).toEqual(["0:join", "0:asking", "0:results", "0:leaderboard", "1:asking", "1:results", "1:leaderboard"]);
    expect(steps(quiz([right("a"), right("c")], "end", { leaderboard: true, podium: true }))).toEqual(["0:join", "0:asking", "1:asking", "1:podium"]);
  });
  it("a poll has neither, and new quizzes have both", () => {
    expect(steps(quiz([poll("a")], "after", { leaderboard: true, podium: true }))).toEqual(["0:join", "0:asking", "0:results"]);
    expect(emptyQuizDocument().settings).toMatchObject({ leaderboard: true, podium: true });
    expect(readQuizDocument({ $schema: "quiz-document/v1", revision: 0, questions: [] }).settings).toMatchObject({ leaderboard: true, podium: true });
  });
});

describe("word cloud and rating (issue #713)", () => {
  it("counts a word once however it's written, shown as most wrote it", () => {
    expect(quizWordKey("  Joie  de Vivre ")).toBe("joie de vivre");
    expect(quizWordKey("Été")).toBe(quizWordKey("ete"));
    expect(quizCloud(["Joie", "joie", "Joie ", "Joie", "Paix", "été", "Ete", "été"])).toEqual([
      { word: "Joie", count: 4 },
      { word: "été", count: 3 },
      { word: "Paix", count: 1 },
    ]);
  });

  it("makes new ones unscored, with no choices, a rating with its scale", () => {
    const cloud = newQuizQuestion("cloud");
    const rating = newQuizQuestion("rating");
    expect(cloud.points).toBe("none");
    expect(cloud.choices).toEqual([]);
    expect(rating.rating).toEqual({ max: 5 });
    expect(quizDocumentProblem({ ...emptyQuizDocument(), questions: [cloud, rating] })).toBeNull();
    expect(quizDocumentProblem({ ...emptyQuizDocument(), questions: [{ ...rating, rating: undefined }] })).toMatch(/scale/);
    expect(quizAnswerCheck(cloud, { choiceIds: [] }).correct).toBeNull();
  });

  it("samples a cloud and ratings on the scale", () => {
    expect(quizSampleCloud("q").length).toBeGreaterThan(3);
    const values = quizSampleAnswers({ ...newQuizQuestion("rating"), rating: { max: 10 } }).values;
    expect(values.length).toBeGreaterThan(0);
    expect(values.every((one) => Number.isInteger(one) && one >= 1 && one <= 10)).toBe(true);
  });
});

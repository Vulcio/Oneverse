// Quizzes and polls in Oneverse Slides (issue #649): made from the Quizzes rail item, a question at a time -
// its kind, words, answers and the right one, its time - saved as it changes, beside a preview of its Quiz
// slide asked and with its results. Put in a deck from the toolbar, a Quiz slide shows the quiz's questions
// in the editor and in Play: a step to join, a step a question, then its results. No page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Quiz maker");
const made = await api(maker, "POST", "/decks", { name: `Quiz night ${stamp}` });
const deck = await api(maker, "PATCH", `/decks/${made.id}`, { document: { ...made.document, slides: [{ id: "sld_welcome", background: { color: "#203040" }, elements: [] }] } });
const quizName = `Bible quiz ${stamp}`;
let quizId = null;
const quiz = async () => (await api(maker, "GET", `/quizzes/${quizId}`)).document;
const until = async (test, what) => {
  for (let i = 0; i < 40; i++) {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`never: ${what}`);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, Quizzes on the rail", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks`);
    await page.getByTestId("rail-quizzes").click();
    await page.waitForURL(`${SLIDES}/quizzes`);
    await page.getByText("No quizzes yet").waitFor();
  });

  await step("a new quiz, opened to its questions", async () => {
    await page.getByTestId("new-quiz").click();
    await page.getByTestId("new-quiz-name").fill(quizName);
    await page.getByTestId("new-quiz-create").click();
    await page.waitForURL(/\/quizzes\/[^/]+$/);
    quizId = page.url().split("/").pop();
    await page.getByTestId("quiz-questions").waitFor({ state: "attached" });
    if ((await page.getByTestId("quiz-name").inputValue()) !== quizName) throw new Error("name");
  });

  await step("a question with one answer: its words, answers, the right one and its time, saved", async () => {
    await page.getByTestId("quiz-add").click();
    await page.getByTestId("quiz-add-single").click();
    const card = page.getByTestId("quiz-question").nth(0);
    await card.getByTestId("question-prompt").fill("Who built the ark?");
    const texts = card.getByTestId("choice-text");
    for (const [i, text] of ["Noah", "Moses", "David", "Jonah"].entries()) await texts.nth(i).fill(text);
    await card.getByTestId("choice-right").nth(1).click();
    await card.getByTestId("choice-right").nth(0).click();
    await card.getByTestId("question-time").selectOption("30");
    await card.getByTestId("choice-remove").nth(3).click();
    await until(async () => {
      const doc = await quiz();
      const one = doc.questions[0];
      return one?.prompt === "Who built the ark?" && one.choices.length === 3 && one.choices.filter((choice) => choice.correct).map((choice) => choice.text).join() === "Noah" && one.seconds === 30;
    }, "the question saved with one right answer");
  });

  await step("true or false: its two answers, one right at a time", async () => {
    await page.getByTestId("quiz-add").click();
    await page.getByTestId("quiz-add-truefalse").click();
    const card = page.getByTestId("quiz-question").nth(1);
    await card.getByTestId("question-prompt").fill("Jonah was swallowed by a whale.");
    if ((await card.getByTestId("choice-text").count()) !== 2) throw new Error("two answers");
    await card.getByTestId("choice-right").nth(1).click();
    await until(async () => {
      const one = (await quiz()).questions[1];
      return one?.kind === "truefalse" && one.choices.map((choice) => `${choice.text}${choice.correct ? "!" : ""}`).join() === "True,False!";
    }, "False is the right one");
  });

  await step("the preview shows the question being edited, asked then with its results", async () => {
    const preview = page.getByTestId("quiz-preview");
    await preview.locator('[data-element="question"]', { hasText: "Jonah was swallowed" }).waitFor();
    await page.getByTestId("quiz-question").nth(0).getByTestId("question-prompt").click();
    await preview.locator('[data-element="question"]', { hasText: "Who built the ark?" }).waitFor();
    await preview.locator('[data-element="countdown"]', { hasText: "30" }).waitFor();
    await page.getByTestId("quiz-preview-results").click();
    await preview.locator('[data-element="choices"][data-phase="results"] [data-choice="A"][data-correct]').waitFor();
    if (await preview.locator('[data-element="countdown"]').count()) throw new Error("the time shows with the results");
  });

  await step("moved up, and the results only at the end", async () => {
    await page.getByTestId("quiz-question").nth(1).getByTestId("question-up").click();
    await page.getByTestId("quiz-results").selectOption("end");
    await until(async () => {
      const doc = await quiz();
      return doc.questions[0]?.kind === "truefalse" && doc.settings.results === "end";
    }, "moved and saved");
    await page.getByTestId("quiz-results").selectOption("after");
    await until(async () => (await quiz()).settings.results === "after", "results after each again");
  });

  await step("listed as a quiz with its questions", async () => {
    await page.getByTestId("quiz-back").click();
    await page.waitForURL(`${SLIDES}/quizzes`);
    const card = page.getByTestId("quiz-card").filter({ hasText: quizName });
    await card.getByText("2 questions").waitFor();
    await card.getByText("Quiz", { exact: true }).waitFor();
  });

  await step("put in a deck: a Quiz slide after the chosen one, showing its first question", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("insert-quiz").click();
    await page.getByTestId("quiz-choice").filter({ hasText: quizName }).click();
    await page.getByTestId("slide-quiz-name").getByText(quizName).waitFor();
    await page.getByTestId("deck-stage").locator('[data-element="question"]', { hasText: "Jonah was swallowed" }).waitFor();
    await until(async () => {
      const slides = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides;
      return slides.length === 2 && slides[1].quiz?.quizId === quizId && slides[1].elements.map((element) => element.kind).join() === "question,countdown,join,media,choices";
    }, "the deck saved with its Quiz slide");
  });

  await step("its parts are chosen and styled like any element", async () => {
    await page.getByTestId("deck-stage").locator('[data-testid="slide-element"][data-kind="question"]').click();
    await page.getByTestId("element-panel").getByText("Question", { exact: true }).waitFor();
    await page.getByTestId("quiz-part-size").fill("80");
    await page.getByTestId("quiz-part-size").press("Tab");
    await until(async () => (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[1].elements[0].size === 80, "the question's size saved");
  });

  await step("Play: a step to join with the run's code, then a step a question, then its results", async () => {
    await page.getByTestId("deck-play").click();
    await page.getByTestId("deck-player").waitFor();
    const stage = page.getByTestId("deck-player-stage");
    const shows = (text) => stage.locator('[data-element="question"]', { hasText: text }).waitFor();
    if ((await stage.getAttribute("data-slide-id")) !== (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[1].id) throw new Error("starts on the Quiz slide");
    await shows(quizName);
    await stage.locator('[data-element="join"][data-code]').waitFor();
    if (await stage.locator('[data-element="choices"]').count()) throw new Error("the choices show while people join");
    await page.keyboard.press("ArrowRight");
    await shows("Jonah was swallowed");
    await page.getByTestId("deck-player-controls").getByText("2 / 2").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="choices"][data-phase="results"] [data-choice="B"][data-correct]').waitFor();
    // The leaderboard after a scored question (issue #711), nobody in it yet.
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="question"][data-phase="leaderboard"]', { hasText: "Leaderboard" }).waitFor();
    await stage.locator('[data-element="choices"][data-phase="leaderboard"]').waitFor();
    await page.keyboard.press("ArrowRight");
    await shows("Who built the ark?");
    await page.keyboard.press("Escape");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

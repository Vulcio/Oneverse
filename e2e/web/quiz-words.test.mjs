// Word cloud and Rating questions (issue #713): the editor's Rating scale and its preview with samples; played
// from Play with a phone, the cloud filling while it's asked without the bad word sent, the ratings' average
// and bars with the results; then the Results page, where a hidden word is shown again and another hidden.
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const host = await user("Words host");
const quiz = await api(host, "POST", "/quizzes", {
  name: `Words quiz ${stamp}`,
  document: {
    $schema: "quiz-document/v1",
    revision: 0,
    questions: [
      { id: "qst_ww_cloud", kind: "cloud", prompt: "One word for today", choices: [], points: "none", seconds: 60 },
      { id: "qst_ww_rating", kind: "rating", prompt: "How was it?", choices: [], points: "none", rating: { max: 5 } },
    ],
  },
});
const deck = await api(host, "POST", "/decks", { name: `Words deck ${stamp}` });
await api(host, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_quiz", quiz: { quizId: quiz.id }, elements: [{ id: "el_q", kind: "question", x: 80, y: 60, w: 1300, h: 200 }, { id: "el_j", kind: "join", x: 1620, y: 40, w: 260, h: 300 }, { id: "el_c", kind: "choices", x: 80, y: 360, w: 1760, h: 680 }] }] } });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true })).newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`host: ${error.message}`));
  phone.on("pageerror", (error) => errors.push(`phone: ${error.message}`));
  const preview = page.getByTestId("quiz-preview");

  await step("the editor: a sample cloud, then a Rating from 1 to 10 with its words", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", host.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/quizzes/${quiz.id}`);
    await preview.locator('[data-element="choices"][data-kind="cloud"] [data-word]').first().waitFor();
    await page.getByTestId("cloud-hint").waitFor();
    if (await page.getByTestId("quiz-leaderboard").count()) throw new Error("a quiz with no points has a leaderboard");
    await page.getByTestId("quiz-question").nth(1).click();
    await page.getByTestId("rating-max").selectOption("10");
    await page.getByTestId("rating-low").fill("Not at all");
    await page.getByTestId("rating-high").fill("Loved it");
    await preview.locator('[data-element="choices"][data-kind="rating"] [data-value="10"]').waitFor();
    await preview.locator('[data-element="choices"][data-kind="rating"]', { hasText: "Loved it" }).waitFor();
    await page.getByTestId("quiz-preview-results").click();
    await preview.locator('[data-element="choices"][data-kind="rating"] [data-average]').waitFor();
    // Saved before Play reads it.
    for (let tries = 0; tries < 30; tries += 1) {
      if ((await api(host, "GET", `/quizzes/${quiz.id}`)).document.questions[1].rating?.max === 10) return;
      await page.waitForTimeout(200);
    }
    throw new Error("the scale wasn't saved");
  });

  const stage = page.getByTestId("deck-player-stage");
  await step("played: the cloud fills while it's asked, without the bad word", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await stage.locator('[data-element="join"][data-code]').waitFor();
    const code = await stage.locator('[data-element="join"]').getAttribute("data-code");
    await phone.goto(`${SCREEN}/j/${code}`);
    await phone.getByTestId("quiz-phone-nickname").fill("Zoe");
    await phone.getByTestId("quiz-phone-join").click();
    await phone.getByTestId("quiz-phone-in").waitFor();
    await page.keyboard.press("ArrowRight");
    const entries = phone.getByTestId("quiz-phone-cloud-word");
    await entries.first().waitFor();
    if ((await entries.count()) !== 3) throw new Error("not 3 entries");
    await entries.nth(0).fill("Joie");
    await entries.nth(1).fill("merde");
    await phone.getByTestId("quiz-phone-send").click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await stage.locator('[data-kind="cloud"] [data-word="Joie"][data-count="1"]').waitFor();
    if (await stage.locator('[data-kind="cloud"] [data-word="merde"]').count()) throw new Error("the bad word is on the screen");
    await page.keyboard.press("ArrowRight");
    await phone.locator('[data-testid="quiz-phone-result"][data-result="poll"]').waitFor();
  });

  await step("a Rating: 10 numbers on the phone, then the average and a bar for each", async () => {
    await page.keyboard.press("ArrowRight");
    await phone.getByTestId("quiz-phone-rate").first().waitFor();
    if ((await phone.getByTestId("quiz-phone-rate").count()) !== 10) throw new Error("not 1 to 10");
    await phone.getByText("Loved it").waitFor();
    await phone.locator('[data-testid="quiz-phone-rate"][data-value="8"]').click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-kind="rating"] [data-value="8"][data-count="1"]').waitFor();
    await stage.locator('[data-kind="rating"] [data-average="8.0"]').waitFor();
    await page.keyboard.press("Escape");
    await phone.getByTestId("quiz-phone-over").waitFor({ timeout: 15_000 });
  });

  await step("its Results: the bad word struck through, shown again, another hidden", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}/results`);
    await page.getByTestId("quiz-results-run").first().click();
    const detail = page.getByTestId("quiz-results-detail");
    const merde = detail.locator('[data-testid="quiz-results-word"][data-word="merde"]');
    await merde.and(page.locator("[data-hidden]")).waitFor();
    await merde.getByTestId("quiz-results-word-show").click();
    await detail.locator('[data-testid="quiz-results-word"][data-word="merde"]:not([data-hidden])').waitFor();
    await detail.locator('[data-testid="quiz-results-word"][data-word="Joie"]').getByTestId("quiz-results-word-hide").click();
    await detail.locator('[data-testid="quiz-results-word"][data-word="Joie"][data-hidden]').waitFor();
    await detail.getByTestId("quiz-results-average").getByText("8").waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

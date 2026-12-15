// What a quiz leaves behind (issue #711): the editor's Leaderboard and Podium settings and their steps in
// the preview; played from Play with a phone, the podium on the screen and "Final scores" on the phone;
// then the quiz's Results page: the time it was played, its players ranked, each question counted, the
// spreadsheet downloaded, and the results deleted.
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const host = await user("Results host");
const quizName = `Results quiz ${stamp}`;
const quiz = await api(host, "POST", "/quizzes", {
  name: quizName,
  document: {
    $schema: "quiz-document/v1",
    revision: 0,
    questions: [
      { id: "qst_rw_one", kind: "single", prompt: "Which is a fruit?", choices: [{ id: "qch_rw_apple", text: "Apple", correct: true }, { id: "qch_rw_brick", text: "Brick" }], seconds: 60 },
      { id: "qst_rw_two", kind: "truefalse", prompt: "Fish can swim", choices: [{ id: "qch_rw_t", text: "True", correct: true }, { id: "qch_rw_f", text: "False" }], seconds: 60 },
    ],
  },
});
const deck = await api(host, "POST", "/decks", { name: `Results deck ${stamp}` });
await api(host, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_quiz", quiz: { quizId: quiz.id }, elements: [{ id: "el_q", kind: "question", x: 80, y: 60, w: 1300, h: 200 }, { id: "el_j", kind: "join", x: 1620, y: 40, w: 260, h: 300 }, { id: "el_c", kind: "choices", x: 80, y: 360, w: 1760, h: 680 }] }] } });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true })).newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`host: ${error.message}`));
  phone.on("pageerror", (error) => errors.push(`phone: ${error.message}`));

  await step("the editor: Leaderboard and Podium on, their steps in the preview with sample scores", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", host.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/quizzes/${quiz.id}`);
    if (!(await page.getByTestId("quiz-leaderboard").isChecked()) || !(await page.getByTestId("quiz-podium").isChecked())) throw new Error("not on by default");
    const preview = page.getByTestId("quiz-preview");
    await page.getByTestId("quiz-preview-leaderboard").click();
    await preview.locator('[data-element="choices"][data-phase="leaderboard"] [data-standing="1"]').waitFor();
    // The last question has the podium instead of a leaderboard.
    await page.getByTestId("quiz-question").nth(1).click();
    if (await page.getByTestId("quiz-preview-leaderboard").count()) throw new Error("the last question has a leaderboard before the podium");
    await page.getByTestId("quiz-preview-podium").click();
    await preview.locator('[data-element="choices"][data-phase="podium"] [data-podium="1"] [data-name]').waitFor();
  });

  const stage = page.getByTestId("deck-player-stage");
  await step("played to its podium: the winner on the screen, Final scores on the phone", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await stage.locator('[data-element="join"][data-code]').waitFor();
    const code = await stage.locator('[data-element="join"]').getAttribute("data-code");
    await phone.goto(`${SCREEN}/j/${code}`);
    await phone.getByTestId("quiz-phone-nickname").fill("Zoe");
    await phone.getByTestId("quiz-phone-join").click();
    await phone.getByTestId("quiz-phone-in").waitFor();
    for (const [answer, last] of [
      ["Apple", false],
      ["True", true],
    ]) {
      await page.keyboard.press("ArrowRight");
      await phone.getByTestId("quiz-phone-choice").filter({ hasText: answer }).click();
      await phone.getByTestId("quiz-phone-sent").waitFor();
      await page.keyboard.press("ArrowRight");
      await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor();
      if (!last) {
        await page.keyboard.press("ArrowRight");
        await stage.locator('[data-element="choices"][data-phase="leaderboard"] [data-standing="1"] [data-name]', { hasText: "Zoe" }).waitFor();
      }
    }
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="question"][data-phase="podium"]').waitFor();
    await stage.locator('[data-element="choices"][data-phase="podium"] [data-podium="1"] [data-name]', { hasText: "Zoe" }).waitFor();
    await phone.getByTestId("quiz-phone-final").waitFor();
    await phone.getByTestId("quiz-phone-place").getByText("Your place: 1").waitFor();
    await page.keyboard.press("Escape");
    await phone.getByTestId("quiz-phone-over").waitFor({ timeout: 15_000 });
  });

  await step("its Results: the time it was played, the player ranked, each question counted", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await page.getByTestId("quiz-results-open").click();
    await page.waitForURL(`${SLIDES}/quizzes/${quiz.id}/results**`);
    await page.getByTestId("quiz-results-run").first().waitFor();
    if ((await page.getByTestId("quiz-results-run").count()) !== 1) throw new Error("not one run");
    const detail = page.getByTestId("quiz-results-detail");
    await detail.locator('[data-testid="quiz-results-player"][data-place="1"]', { hasText: "Zoe" }).waitFor();
    await detail.locator('[data-testid="quiz-results-question"]').first().locator('[data-choice="A"][data-count="1"]').waitFor();
  });

  await step("Download CSV: a row for the player", async () => {
    const download = page.waitForEvent("download");
    await page.getByTestId("quiz-results-csv").click();
    const file = await download;
    const text = (await (await import("node:fs/promises")).readFile(await file.path(), "utf8")).trim().split(/\r\n/);
    if (!file.suggestedFilename().endsWith(".csv") || text.length !== 2 || !text[1].startsWith("1,Zoe,")) throw new Error(`${file.suggestedFilename()}: ${text.join(" | ")}`);
  });

  await step("Delete these results: asked first, then gone", async () => {
    await page.getByTestId("quiz-results-delete").getByRole("button", { name: "Delete these results" }).click();
    await page.getByTestId("quiz-results-delete").getByRole("button", { name: "Delete the answers" }).click();
    await page.getByTestId("quiz-results-none").waitFor();
    if ((await api(host, "GET", `/quizzes/${quiz.id}/runs`)).length !== 0) throw new Error("the run is still there");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

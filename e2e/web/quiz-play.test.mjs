// Quizzes played with phones (issue #700): a picture added to a question in the quiz editor, the
// quiz played from Slides' Play - its code and QR code while people join, then each question asked
// with its time running and its picture, then its results counted from the phones' answers - and
// the phones at the screen app's /j/<code>: a guest under a nickname, someone signed in at Oneverse
// in one tap under their first name, each answering once and told whether they were right.
import { chromium } from "playwright";
import { API, ONEVERSE, SCREEN, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const host = await user("Quiz host");
const player = await user("Grace Hopper");
const quizName = `Phone quiz ${stamp}`;
const choice = (id, text, correct) => ({ id, text, ...(correct ? { correct: true } : {}) });
const quiz = await api(host, "POST", "/quizzes", {
  name: quizName,
  document: {
    $schema: "quiz-document/v1",
    revision: 0,
    questions: [
      { id: "qst_flag", kind: "single", prompt: "Which flag is this?", choices: [choice("qch_fr", "France", true), choice("qch_it", "Italy"), choice("qch_be", "Belgium")], seconds: 60 },
      { id: "qst_mood", kind: "single", prompt: "How was today?", choices: [choice("qch_good", "Good"), choice("qch_great", "Great")], seconds: 60 },
    ],
  },
});
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const signIn = async (who, at, back) => {
  await at.goto(back.start);
  await at.waitForURL(`${ONEVERSE}/sign-in**`);
  await at.waitForLoadState("networkidle");
  await at.fill("#signin-email", who.email);
  await at.fill("#signin-password", "hunter2pass");
  await at.getByRole("button", { name: "Sign in", exact: true }).click();
  await at.waitForURL(back.end);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(`host: ${error.message}`));

  await step("a picture added to a question, shown in its preview", async () => {
    await signIn(host, page, { start: `${SLIDES}/quizzes/${quiz.id}`, end: `${SLIDES}/quizzes/${quiz.id}` });
    const card = page.getByTestId("quiz-question").nth(0);
    const chooser = page.waitForEvent("filechooser");
    await card.getByTestId("question-media-add-picture").click();
    await (await chooser).setFiles({ name: "flag.png", mimeType: "image/png", buffer: png });
    await card.getByTestId("question-media-fit").waitFor();
    await page.getByTestId("quiz-preview").locator('[data-element="media"][data-kind="picture"]').waitFor();
    for (let i = 0; i < 40 && !(await api(host, "GET", `/quizzes/${quiz.id}`)).document.questions[0].media; i++) await page.waitForTimeout(250);
    if (!(await api(host, "GET", `/quizzes/${quiz.id}`)).document.questions[0].media) throw new Error("the picture wasn't saved on the question");
  });

  await step("in a deck and played: its code and QR code while people join", async () => {
    const made = await api(host, "POST", "/decks", { name: `Phone deck ${stamp}` });
    await api(host, "PATCH", `/decks/${made.id}`, { document: { ...made.document, slides: [{ id: "sld_quiz", quiz: { quizId: quiz.id }, elements: [{ id: "el_q", kind: "question", x: 80, y: 60, w: 1300, h: 200 }, { id: "el_t", kind: "countdown", x: 1420, y: 80, w: 160, h: 160 }, { id: "el_j", kind: "join", x: 1620, y: 40, w: 260, h: 300 }, { id: "el_m", kind: "media", x: 400, y: 300, w: 1100, h: 330 }, { id: "el_c", kind: "choices", x: 80, y: 660, w: 1760, h: 380 }] }] } });
    await page.goto(`${SLIDES}/decks/${made.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    const stage = page.getByTestId("deck-player-stage");
    await stage.locator('[data-element="question"]', { hasText: quizName }).waitFor();
    await stage.locator('[data-element="join"][data-code]').waitFor();
  });
  const stage = page.getByTestId("deck-player-stage");
  const code = await stage.locator('[data-element="join"]').getAttribute("data-code");

  // A guest's phone, and a phone signed in at Oneverse.
  const guest = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true });
  const signed = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true });
  guest.on("pageerror", (error) => errors.push(`guest: ${error.message}`));
  signed.on("pageerror", (error) => errors.push(`signed: ${error.message}`));

  await step("a guest types the code, then joins under a nickname, and the screen counts them", async () => {
    await guest.goto(`${SCREEN}/j`);
    await guest.waitForLoadState("networkidle");
    await guest.getByTestId("quiz-phone-code").fill(code.toLowerCase());
    await guest.getByTestId("quiz-phone-open").click();
    await guest.waitForURL(`${SCREEN}/j/${code}`);
    await guest.getByTestId("quiz-phone-name").getByText(quizName).waitFor();
    await guest.getByTestId("quiz-phone-nickname").fill("Bob");
    await guest.getByTestId("quiz-phone-join").click();
    await guest.getByTestId("quiz-phone-in").getByText("You're in, Bob!").waitFor();
    await stage.locator('[data-element="join"] [data-joined="1"]').waitFor();
  });

  await step("someone signed in at Oneverse joins in one tap, under their first name only", async () => {
    await signIn(player, signed, { start: `${SCREEN}/auth/sign-in?next=${encodeURIComponent(`/j/${code}`)}`, end: `${SCREEN}/j/${code}` });
    await signed.getByTestId("quiz-phone-join-as").getByText("Join as Grace").click();
    await signed.getByTestId("quiz-phone-in").getByText("You're in, Grace!").waitFor();
    await stage.locator('[data-element="join"] [data-joined="2"]').waitFor();
  });

  await step("joining closed from Play's controls, and opened again", async () => {
    await page.mouse.move(400, 400);
    await page.getByTestId("deck-player-joining").click();
    await stage.locator('[data-element="join"][data-closed]').getByText("Joining is closed").waitFor();
    await page.mouse.move(420, 420);
    await page.getByRole("button", { name: "Open joining" }).click();
    await stage.locator('[data-element="join"]:not([data-closed])').waitFor();
  });

  await step("asked: the phones show it with its picture, and the screen's time runs", async () => {
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="question"]', { hasText: "Which flag is this?" }).waitFor();
    await stage.locator('[data-element="media"][data-kind="picture"]').waitFor();
    const before = Number(await stage.locator('[data-element="countdown"]').getAttribute("data-seconds"));
    await guest.getByTestId("quiz-phone-prompt").getByText("Which flag is this?").waitFor();
    await guest.getByTestId("quiz-phone-picture").waitFor();
    await page.waitForTimeout(1300);
    const after = Number(await stage.locator('[data-element="countdown"]').getAttribute("data-seconds"));
    if (!(before <= 60 && before >= 55 && after < before)) throw new Error(`the time didn't run: ${before} then ${after}`);
  });

  await step("each phone answers once; the screen counts the answers with the results", async () => {
    await guest.getByTestId("quiz-phone-choice").filter({ hasText: "France" }).click();
    await guest.getByTestId("quiz-phone-sent").waitFor();
    await signed.getByTestId("quiz-phone-choice").filter({ hasText: "Italy" }).click();
    await signed.getByTestId("quiz-phone-sent").waitFor();
    await page.keyboard.press("ArrowRight");
    const results = stage.locator('[data-element="choices"][data-phase="results"]');
    await results.locator('[data-choice="A"][data-correct] [data-count="1"]').waitFor();
    await results.locator('[data-choice="B"] [data-count="1"]').waitFor();
  });

  await step("the phones say whether they were right, the points and their place", async () => {
    await guest.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor();
    await guest.getByTestId("quiz-phone-place").getByText("Your place: 1").waitFor();
    await signed.locator('[data-testid="quiz-phone-result"][data-result="wrong"]').waitFor();
    if (!/Grace · 0/.test(await signed.getByTestId("quiz-phone-score").innerText())) throw new Error("a wrong answer scored");
  });

  await step("the leaderboard (issue #711): the best scores on the screen, each phone its place", async () => {
    await page.keyboard.press("ArrowRight");
    const board = stage.locator('[data-element="choices"][data-phase="leaderboard"]');
    await board.locator('[data-standing="1"] [data-name]', { hasText: "Bob" }).waitFor();
    await board.locator('[data-standing="2"] [data-name]', { hasText: "Grace" }).waitFor();
    await guest.getByTestId("quiz-phone-place").getByText("Your place: 1").waitFor();
    await signed.getByTestId("quiz-phone-place").getByText("Your place: 2").waitFor();
  });

  await step("a poll's results thank them; closing Play ends the quiz on the phones", async () => {
    await page.keyboard.press("ArrowRight");
    await signed.getByTestId("quiz-phone-choice").filter({ hasText: "Great" }).click();
    await page.keyboard.press("ArrowRight");
    await signed.locator('[data-testid="quiz-phone-result"][data-result="poll"]').waitFor();
    await page.keyboard.press("Escape");
    await guest.getByTestId("quiz-phone-over").waitFor({ timeout: 15_000 });
    const runs = await fetch(`${API}/quiz-runs/code/${code}`);
    if (runs.status !== 404) throw new Error("the run is still open");
  });

  await step("a code nobody runs says so", async () => {
    await guest.goto(`${SCREEN}/j/ZZZZZZ`);
    await guest.getByTestId("quiz-phone-missing").waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

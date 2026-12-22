// Quizzes in sets and Live (issue #709): a quiz added to a set on its own ("Add a quiz"), run from the
// operator's console - its join step starts the run, its code on the paired screen, a phone joining and
// answering, the console counting players and answers, the results on the screen - then "End the quiz",
// which tells the phones it's over. A word cloud's words are on the console as they come, a bad one
// already hidden; set to wait, they reach the screen on "Show all", the bad one left out, and one hidden by
// hand leaves it (issue #713).
import { chromium } from "playwright";
import { API, SCREEN, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const host = await user("Quiz leader");
const quizName = `Live quiz ${stamp}`;
const quiz = await api(host, "POST", "/quizzes", {
  name: quizName,
  document: {
    $schema: "quiz-document/v1",
    revision: 0,
    questions: [{ id: "qst_sea", kind: "single", prompt: "Which sea is saltiest?", choices: [{ id: "qch_dead", text: "The Dead Sea", correct: true }, { id: "qch_north", text: "The North Sea" }], seconds: 60 }, { id: "qst_words", kind: "cloud", prompt: "A word for the sea", choices: [], points: "none", seconds: 60, reveal: "approved" }],
  },
});
const set = await api(host, "POST", "/setlists", { name: `Quiz night ${stamp}` });

const browser = await chromium.launch();
try {
  const desk = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true })).newPage();
  page = desk;
  const errors = [];
  for (const [name, one] of [
    ["desk", desk],
    ["tv", tv],
    ["phone", phone],
  ])
    one.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));

  await step("Add a quiz: the set lists the quizzes its editor can open, and adds one", async () => {
    await signIn(desk, host);
    await desk.goto(`${WEB}/sets/${set.id}`);
    await desk.waitForLoadState("networkidle");
    await desk.getByTestId("set-add-quiz").click();
    const choices = desk.getByTestId("set-quiz-choices");
    await choices.getByText(quizName).waitFor();
    await choices.getByRole("button", { name: `Add ${quizName}` }).click();
    await desk.getByTestId("set-quiz-row").getByText(quizName).waitFor();
    const items = (await api(host, "GET", `/setlists/${set.id}`)).items;
    if (items.length !== 1 || items[0].kind !== "QUIZ" || items[0].quiz?.id !== quiz.id) throw new Error(`not a quiz item: ${JSON.stringify(items)}`);
  });

  await step("a screen paired to the set", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(host, "POST", `/screens/pairings/${code}/confirm`, { name: `Quiz TV ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.getByTestId("screen-code").waitFor({ state: "detached", timeout: 15000 });
  });

  const tiles = desk.getByTestId("operator-slide");
  await step("the console's join step starts the quiz: its code on the console and the screen", async () => {
    page = desk;
    await desk.getByTestId("set-operate").click();
    await desk.waitForURL(`${WEB}/sets/${set.id}/operate`);
    await desk.getByTestId("operator-tab-slides").click();
    await tiles.nth(2).waitFor();
    await desk.getByTestId("operator-take-shared").click();
    await desk.locator('[data-testid="operator-control"][data-control="shared"]').waitFor();
    await tiles.first().click();
    await desk.locator('[data-testid="operator-quiz-run"][data-phase="lobby"]').waitFor({ timeout: 10000 });
    page = tv;
    await tv.locator('[data-element="join"][data-code]').waitFor({ timeout: 10000 });
  });
  const code = await desk.getByTestId("operator-quiz-run").getAttribute("data-code");
  if ((await tv.locator('[data-element="join"]').getAttribute("data-code")) !== code) throw new Error("the screen shows another code");

  await step("a phone joins: the console counts the player", async () => {
    page = phone;
    await phone.goto(`${SCREEN}/j/${code}`);
    await phone.getByTestId("quiz-phone-nickname").fill("Ada");
    await phone.getByTestId("quiz-phone-join").click();
    await phone.getByTestId("quiz-phone-in").waitFor();
    page = desk;
    await desk.locator('[data-testid="operator-quiz-players"][data-count="1"]').waitFor({ timeout: 10000 });
  });

  await step("joining closed from the console: the screen and a new phone say so, the player gets back in; then open again", async () => {
    await desk.getByTestId("operator-quiz-joining").getByText("Close joining").click();
    page = tv;
    await tv.locator('[data-element="join"][data-closed]').getByText("Joining is closed").waitFor({ timeout: 10000 });
    const late = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true });
    page = late;
    await late.goto(`${SCREEN}/j/${code}`);
    await late.getByTestId("quiz-phone-closed").waitFor();
    page = phone;
    await phone.reload();
    await phone.getByTestId("quiz-phone-in").waitFor();
    page = desk;
    await desk.getByTestId("operator-quiz-joining").getByText("Open joining").click();
    page = tv;
    await tv.locator('[data-element="join"]:not([data-closed])').waitFor({ timeout: 10000 });
    page = late;
    await late.reload();
    await late.getByTestId("quiz-phone-nickname").waitFor();
    await late.close();
  });

  await step("the question asked from the console: on the screen and the phone, the answer counted", async () => {
    await tiles.nth(1).click();
    await desk.locator('[data-testid="operator-quiz-run"][data-phase="asking"]').waitFor({ timeout: 10000 });
    page = tv;
    await tv.locator('[data-element="question"]', { hasText: "Which sea is saltiest?" }).waitFor({ timeout: 10000 });
    page = desk;
    // Paused from the console (issue #714): the clock stands still everywhere, and answers wait.
    await desk.getByTestId("operator-quiz-pause").click();
    await desk.locator('[data-testid="operator-quiz-clock"][data-paused]').waitFor({ timeout: 10000 });
    page = phone;
    await phone.getByTestId("quiz-phone-paused").waitFor({ timeout: 10000 });
    page = desk;
    await desk.getByTestId("operator-quiz-resume").click();
    await desk.locator('[data-testid="operator-quiz-clock"]:not([data-paused])').waitFor({ timeout: 10000 });
    page = phone;
    await phone.getByTestId("quiz-phone-choice").filter({ hasText: "The Dead Sea" }).click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    page = desk;
    await desk.locator('[data-testid="operator-quiz-answered"][data-count="1"]').waitFor({ timeout: 10000 });
  });

  await step("its results on the screen, and the phone told it was right", async () => {
    await tiles.nth(2).click();
    page = tv;
    await tv.locator('[data-element="choices"][data-phase="results"] [data-choice="A"][data-correct] [data-count="1"]').waitFor({ timeout: 10000 });
    page = phone;
    await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor({ timeout: 10000 });
  });

  await step("a word cloud: the words on the console, the bad one hidden, another hidden by hand", async () => {
    page = desk;
    // After the first question's results, its leaderboard; then the cloud.
    await tiles.nth(4).click();
    page = phone;
    const entries = phone.getByTestId("quiz-phone-cloud-word");
    await entries.first().waitFor({ timeout: 10000 });
    await entries.nth(0).fill("Salty");
    await entries.nth(1).fill("Waves");
    await entries.nth(2).fill("shit");
    await phone.getByTestId("quiz-phone-send").click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    page = desk;
    const words = desk.getByTestId("operator-quiz-words");
    await words.locator('[data-testid="operator-quiz-word"][data-word="Waves"][data-hidden]').waitFor({ timeout: 10000 });
    page = tv;
    if (await tv.locator('[data-kind="cloud"] [data-word]').count()) throw new Error("words on the screen before they're shown");
    page = desk;
    await desk.getByTestId("operator-quiz-show-all").click();
    page = tv;
    await tv.locator('[data-kind="cloud"] [data-word="Waves"]').waitFor({ timeout: 10000 });
    page = desk;
    await words.locator('[data-testid="operator-quiz-word"][data-word="shit"][data-hidden]').waitFor({ timeout: 10000 });
    await words.locator('[data-testid="operator-quiz-word"][data-word="Waves"]').getByTestId("operator-quiz-word-hide").click();
    await words.locator('[data-testid="operator-quiz-word"][data-word="Waves"][data-hidden]').waitFor({ timeout: 10000 });
    page = tv;
    await tv.locator('[data-kind="cloud"] [data-word="Waves"]').waitFor({ state: "detached", timeout: 10000 });
    if (await tv.locator('[data-kind="cloud"] [data-word="shit"]').count()) throw new Error("the bad word is on the screen");
    await tv.locator('[data-kind="cloud"] [data-word="Salty"]').waitFor();
  });

  await step("the console names the quiz's steps, and takes out a player whose name can't be shown", async () => {
    page = desk;
    const labels = await desk.locator('[data-testid="operator-slide-step"][data-quiz-step]').allInnerTexts();
    if (labels[0] !== "Join" || labels[1] !== "1 · Asking" || labels[2] !== "1 · Results" || labels[3] !== "Leaderboard") throw new Error(`steps: ${labels.join(" | ")}`);
    const rude = await (await browser.newContext({ viewport: { width: 390, height: 800 }, isMobile: true })).newPage();
    await rude.goto(`${SCREEN}/j/${code}`);
    await rude.getByTestId("quiz-phone-nickname").fill("Rude name");
    await rude.getByTestId("quiz-phone-join").click();
    await rude.getByTestId("quiz-phone-sent").or(rude.getByTestId("quiz-phone-cloud-word").first()).waitFor({ timeout: 10000 });
    await desk.getByTestId("operator-quiz-player-list").locator("summary").click();
    const chip = desk.locator('[data-testid="operator-quiz-player"][data-name="Rude name"]');
    await chip.getByTestId("operator-quiz-remove").click();
    await chip.getByTestId("operator-quiz-remove-confirm").click();
    await chip.waitFor({ state: "detached", timeout: 10000 });
    await rude.getByTestId("quiz-phone-removed").waitFor({ timeout: 15000 });
  });

  await step("End the quiz asks first, then ends it on the phones", async () => {
    page = desk;
    await desk.getByTestId("operator-quiz-end").getByRole("button", { name: "End the quiz" }).click();
    await desk.getByTestId("operator-quiz-end").getByRole("button", { name: "Yes, end it" }).click();
    await desk.getByTestId("operator-quiz-run").waitFor({ state: "detached", timeout: 10000 });
    page = phone;
    await phone.getByTestId("quiz-phone-over").waitFor({ timeout: 15000 });
    if ((await fetch(`${API}/quiz-runs/code/${code}`)).status !== 404) throw new Error("the run is still open");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

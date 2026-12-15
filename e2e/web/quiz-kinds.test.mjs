// Slides among a quiz's questions (issue #704) and the Puzzle, Slider and Pin answers (issue #702),
// in the quiz editor (Add a slide, a Puzzle's tiles, a Slider's scale, a Pin's zone drawn on its
// picture), then played from Slides' Play with a phone: the slide shown with nothing to answer, the
// tiles put in order, a number picked on the scale, a pin put on the picture, each scored.
import { chromium } from "playwright";
import { SCREEN, SLIDES, ONEVERSE, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const host = await user("Kinds host");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const quiz = await api(host, "POST", "/quizzes", { name: `Kinds quiz ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [] } });
const saved = async (match) => {
  for (let i = 0; i < 40; i++) {
    const doc = (await api(host, "GET", `/quizzes/${quiz.id}`)).document;
    if (match(doc)) return doc;
    await page.waitForTimeout(250);
  }
  throw new Error(`not saved: ${JSON.stringify((await api(host, "GET", `/quizzes/${quiz.id}`)).document)}`);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(`host: ${error.message}`));
  const cards = page.getByTestId("quiz-question");

  await step("Add a slide: a title and words, no answers, not numbered", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", host.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/quizzes/${quiz.id}`);
    await page.getByTestId("quiz-add-slide").click();
    const card = cards.nth(0);
    await card.getByTestId("question-slide-badge").waitFor();
    await card.getByTestId("question-prompt").fill("Round one");
    await card.getByTestId("slide-text").fill("The books of Moses");
    if (await card.getByTestId("question-time").count()) throw new Error("a slide has a time");
    await page.getByTestId("quiz-preview").locator('[data-element="choices"][data-kind="slide"]', { hasText: "The books of Moses" }).waitFor();
    await saved((doc) => doc.questions[0]?.kind === "slide" && doc.questions[0].text === "The books of Moses");
  });

  await step("a Puzzle: its tiles written in the right order, moved and added", async () => {
    await page.getByTestId("quiz-add").click();
    await page.getByTestId("quiz-add-order").click();
    const card = cards.nth(1);
    await card.getByTestId("question-prompt").fill("Put them in order");
    const books = ["Exodus", "Genesis", "Leviticus", "Numbers"];
    for (const [index, book] of books.entries()) await card.getByTestId("tile-text").nth(index).fill(book);
    await card.getByTestId("question-tile").nth(1).getByTestId("tile-up").click();
    await card.getByTestId("tile-add").click();
    await card.getByTestId("tile-text").nth(4).fill("Deuteronomy");
    const doc = await saved((doc) => doc.questions[1]?.choices.map((one) => one.text).join() === "Genesis,Exodus,Leviticus,Numbers,Deuteronomy");
    if (doc.questions[1].choices.some((one) => one.correct)) throw new Error("a tile is marked right");
  });

  await step("a Slider: its scale, answer and margin", async () => {
    await page.getByTestId("quiz-add").click();
    await page.getByTestId("quiz-add-slider").click();
    const card = cards.nth(2);
    await card.getByTestId("question-prompt").fill("How many psalms?");
    await card.getByTestId("slider-max").fill("200");
    await card.getByTestId("slider-answer").fill("150");
    await card.getByTestId("slider-margin").fill("10");
    await saved((doc) => doc.questions[2]?.slider?.max === 200 && doc.questions[2].slider.answer === 150 && doc.questions[2].slider.margin === 10);
  });

  await step("a Pin answer: a picture first, then its right place drawn on it", async () => {
    await page.getByTestId("quiz-add").click();
    await page.getByTestId("quiz-add-pin").click();
    const card = cards.nth(3);
    await card.getByTestId("question-prompt").fill("Where is Jerusalem?");
    await card.getByTestId("pin-needs-picture").waitFor();
    const chooser = page.waitForEvent("filechooser");
    await card.getByTestId("question-media-add-picture").click();
    await (await chooser).setFiles({ name: "map.png", mimeType: "image/png", buffer: png });
    const area = card.getByTestId("pin-zones");
    await area.waitFor();
    await card.getByTestId("pin-zone-remove").click();
    await area.scrollIntoViewIfNeeded();
    const box = await area.boundingBox();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3, { steps: 5 });
    await page.mouse.up();
    const doc = await saved((doc) => doc.questions[3]?.media && doc.questions[3].zones?.length === 1);
    const zone = doc.questions[3].zones[0];
    if (Math.abs(zone.x - 0.1) > 0.03 || Math.abs(zone.w - 0.2) > 0.03) throw new Error(`zone drawn wrong: ${JSON.stringify(zone)}`);
  });

  // Played with a phone; this suite is about the kinds, so no leaderboard between them (issue #711).
  const kept = await api(host, "GET", `/quizzes/${quiz.id}`);
  await api(host, "PATCH", `/quizzes/${quiz.id}`, { document: { ...kept.document, settings: { ...kept.document.settings, leaderboard: false } } });
  const made = await api(host, "POST", "/decks", { name: `Kinds deck ${stamp}` });
  await api(host, "PATCH", `/decks/${made.id}`, { document: { ...made.document, slides: [{ id: "sld_quiz", quiz: { quizId: quiz.id }, elements: [{ id: "el_q", kind: "question", x: 80, y: 60, w: 1300, h: 200 }, { id: "el_t", kind: "countdown", x: 1420, y: 80, w: 160, h: 160 }, { id: "el_j", kind: "join", x: 1620, y: 40, w: 260, h: 300 }, { id: "el_m", kind: "media", x: 400, y: 300, w: 1100, h: 330 }, { id: "el_c", kind: "choices", x: 80, y: 660, w: 1760, h: 380 }] }] } });
  const stage = page.getByTestId("deck-player-stage");
  const phone = await browser.newPage({ viewport: { width: 390, height: 800 }, isMobile: true });
  phone.on("pageerror", (error) => errors.push(`phone: ${error.message}`));

  await step("played: a phone joins, then the slide shows on both, nothing to answer", async () => {
    await page.goto(`${SLIDES}/decks/${made.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await stage.locator('[data-element="join"][data-code]').waitFor();
    const code = await stage.locator('[data-element="join"]').getAttribute("data-code");
    await phone.goto(`${SCREEN}/j/${code}`);
    await phone.waitForLoadState("networkidle");
    await phone.getByTestId("quiz-phone-nickname").fill("Ann");
    await phone.getByTestId("quiz-phone-join").click();
    await phone.getByTestId("quiz-phone-in").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="choices"][data-kind="slide"]', { hasText: "The books of Moses" }).waitFor();
    await phone.getByTestId("quiz-phone-slide").getByText("Round one").waitFor();
    await phone.getByTestId("quiz-phone-look").waitFor();
  });

  await step("a Puzzle on the phone: shuffled tiles put in order, right", async () => {
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="choices"][data-kind="order"][data-phase="asking"]').waitFor();
    await phone.getByText("Question 1 of 3").waitFor();
    const right = ["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy"];
    const tiles = phone.getByTestId("quiz-phone-tile");
    await tiles.first().waitFor();
    if ((await tiles.allInnerTexts()).map((one) => one.replace(/^\d+\s*/, "").trim()).join() === right.join()) throw new Error("the tiles came in their order");
    for (const [at, book] of right.entries()) {
      for (let guard = 0; guard < 6; guard++) {
        const texts = (await tiles.allInnerTexts()).map((one) => one.replace(/^\d+\s*/, "").trim());
        const now = texts.indexOf(book);
        if (now === at) break;
        await tiles.nth(now).getByTestId("quiz-phone-tile-up").click();
      }
    }
    await phone.getByTestId("quiz-phone-send").click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="choices"][data-kind="order"][data-phase="results"] [data-right="1"]').waitFor();
    await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor();
  });

  await step("a Slider on the phone: a number picked, close enough, the answer told", async () => {
    await page.keyboard.press("ArrowRight");
    await phone.getByTestId("quiz-phone-slider").waitFor();
    await phone.getByTestId("quiz-phone-number").fill("145");
    await phone.getByTestId("quiz-phone-value").getByText("145").waitFor();
    await phone.getByTestId("quiz-phone-send").click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="choices"][data-kind="slider"][data-phase="results"] [data-right="1"]').waitFor();
    await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor();
    await phone.getByTestId("quiz-phone-answer-was").getByText("150").waitFor();
  });

  await step("a Pin answer on the phone: a pin put inside the place, shown on the screen with it", async () => {
    await page.keyboard.press("ArrowRight");
    const picture = phone.getByTestId("quiz-phone-pin-picture");
    await picture.waitFor();
    const box = await picture.boundingBox();
    await phone.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.2);
    await phone.getByTestId("quiz-phone-pin").waitFor();
    await phone.getByTestId("quiz-phone-send").click();
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-element="media"][data-pin] [data-zone="0"]').waitFor();
    await stage.locator('[data-element="media"][data-pin] [data-pin-dot]').waitFor();
    await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor();
    await page.keyboard.press("Escape");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

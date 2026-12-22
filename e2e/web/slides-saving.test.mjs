// Saving in Oneverse Slides' editors (issue #776): a save that fails says "Not saved", keeps the change and is
// tried again; the page asks before it's left while it isn't saved. Two people changing one deck: different
// slides are put together, undo keeps the other's; the same slide asks what to keep. A quiz's the same.
import { chromium } from "playwright";
import { API, ONEVERSE, SLIDES, api, call, check, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides saver");
const made = await api(maker, "POST", "/decks", { name: `Saving ${stamp}` });
const slides = ["one", "two", "three"].map((name) => ({ id: `sld_${name}`, name, background: { color: "#203040" }, elements: [] }));
await api(maker, "PATCH", `/decks/${made.id}`, { document: { ...made.document, slides } });
const quiz = await api(maker, "POST", "/quizzes", { name: `Saving ${stamp}` });
const question = (name) => ({ id: `qst_${name}`, kind: "text", prompt: name, choices: [], points: "none" });
await api(maker, "PATCH", `/quizzes/${quiz.id}`, { document: { ...quiz.document, questions: [question("first"), question("second")] } });

const kinds = { decks: made.id, quizzes: quiz.id };
const stored = async (kind) => (await api(maker, "GET", `/${kind}/${kinds[kind]}`)).document;
/** Someone else's save, straight to the API. */
async function theirs(kind, edit) {
  const answer = await call(maker, "PATCH", `/${kind}/${kinds[kind]}`, { document: edit(await stored(kind)) });
  if (answer.status !== 200) throw new Error(`their save: ${answer.status} ${JSON.stringify(answer.body)}`);
}
const noted = (id, notes) => (document) => ({ ...document, slides: document.slides.map((slide) => (slide.id === id ? { ...slide, notes } : slide)) });
const until = async (test, what) => {
  for (let i = 0; i < 40; i++) {
    if (await test()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`never: ${what}`);
};
const state = (testId, value) => page.locator(`[data-testid="${testId}"][data-state="${value}"]`).waitFor({ timeout: 15000 });

/** The next saves fail, as with no network, until `mended()`. */
async function broken(kind) {
  const url = `${API}/${kind}/${kinds[kind]}`;
  let tries = 0;
  await page.route(url, (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    tries += 1;
    return route.abort();
  });
  return { tries: () => tries, mended: () => page.unroute(url) };
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const notes = () => page.getByTestId("slide-notes");
  const choose = (n) => page.getByTestId("slide-list-item").nth(n).click();

  await step("signed in, the deck opened", async () => {
    await page.goto(`${SLIDES}/decks/${made.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${made.id}`);
    await state("deck-saved", "saved");
  });

  await step("a save that fails: Not saved, then tried again by itself", async () => {
    const network = await broken("decks");
    await notes().fill("kept");
    await state("deck-saved", "unsaved");
    await page.getByTestId("deck-saved").getByText("Not saved").waitFor();
    // Leaving asks; staying keeps the change.
    await page.getByTestId("rail-decks").click();
    await page.getByTestId("save-leave").waitFor();
    await page.getByTestId("leave-stay").click();
    await page.getByTestId("save-leave").waitFor({ state: "detached" });
    if ((await notes().inputValue()) !== "kept") throw new Error("the change is gone");
    if (network.tries() < 1) throw new Error("nothing was tried");
    await network.mended();
    await state("deck-saved", "saved");
    await until(async () => (await stored("decks")).slides[0].notes === "kept", "the change saved");
  });

  await step("someone else changes another slide: both kept, and undo only takes back mine", async () => {
    await theirs("decks", noted("sld_three", "theirs"));
    await notes().fill("mine");
    await state("deck-saved", "saved");
    let deck = await stored("decks");
    if (deck.slides.map((slide) => slide.notes ?? "").join() !== "mine,,theirs") throw new Error(JSON.stringify(deck.slides.map((slide) => slide.notes)));
    await choose(2);
    if ((await notes().inputValue()) !== "theirs") throw new Error("their change isn't shown");
    await page.getByTestId("undo").click();
    await until(async () => {
      deck = await stored("decks");
      return deck.slides.map((slide) => slide.notes ?? "").join() === "kept,,theirs";
    }, "undone, theirs kept");
    await state("deck-saved", "saved");
  });

  await step("someone else changes the same slide: asked, and both kept", async () => {
    await theirs("decks", noted("sld_two", "theirs"));
    await choose(1);
    await notes().fill("mine");
    await page.getByTestId("save-clash").getByText("Slide 2 (two)").waitFor();
    if ((await stored("decks")).slides[1].notes !== "theirs") throw new Error("saved before it was answered");
    await page.getByTestId("clash-both").click();
    await state("deck-saved", "saved");
    const deck = await stored("decks");
    if (deck.slides.map((slide) => slide.notes ?? "").join() !== "kept,theirs,mine,theirs") throw new Error(JSON.stringify(deck.slides.map((slide) => slide.notes)));
  });

  await step("the same slide again: mine kept", async () => {
    await theirs("decks", noted("sld_two", "theirs again"));
    await choose(1);
    await notes().fill("mine again");
    await page.getByTestId("clash-mine").click();
    await state("deck-saved", "saved");
    if ((await stored("decks")).slides[1].notes !== "mine again") throw new Error("mine wasn't kept");
  });

  await step("a change just made is saved after the page is left", async () => {
    await notes().fill("on the way out");
    await page.getByTestId("rail-decks").click();
    await page.waitForURL(`${SLIDES}/decks`);
    await until(async () => (await stored("decks")).slides[1].notes === "on the way out", "saved after leaving");
  });

  const prompt = (n) => page.getByTestId("quiz-question").nth(n).getByTestId("question-prompt");
  await step("a quiz: a failed save tried again, another question's change put together", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await state("quiz-save-state", "saved");
    await page.waitForLoadState("networkidle");
    const network = await broken("quizzes");
    await prompt(0).fill("mine");
    await state("quiz-save-state", "unsaved");
    await theirs("quizzes", (document) => ({ ...document, questions: document.questions.map((one) => (one.id === "qst_second" ? { ...one, prompt: "theirs" } : one)) }));
    await network.mended();
    await state("quiz-save-state", "saved");
    const asked = (await stored("quizzes")).questions.map((one) => one.prompt).join();
    if (asked !== "mine,theirs") throw new Error(asked);
  });

  await step("the same question: asked, theirs kept", async () => {
    await theirs("quizzes", (document) => ({ ...document, questions: document.questions.map((one, index) => (index ? one : { ...one, prompt: "theirs too" })) }));
    await prompt(0).fill("mine too");
    await page.getByTestId("save-clash").getByText("1 (theirs too)").waitFor();
    await page.getByTestId("clash-theirs").click();
    await state("quiz-save-state", "saved");
    if ((await prompt(0).inputValue()) !== "theirs too") throw new Error("theirs isn't shown");
  });

  await step("left without saving: the change is let go", async () => {
    const network = await broken("quizzes");
    await prompt(0).fill("never saved");
    await state("quiz-save-state", "unsaved");
    await page.getByTestId("quiz-back").click();
    await page.getByTestId("leave-anyway").click();
    await page.waitForURL(`${SLIDES}/quizzes`);
    await network.mended();
    if ((await stored("quizzes")).questions[0].prompt !== "theirs too") throw new Error("it was saved");
  });

  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}
finish();

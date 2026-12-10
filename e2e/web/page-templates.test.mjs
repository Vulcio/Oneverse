// Page templates and slide sizes in Oneverse Slides (issue #680): a new deck made 4:3; Add a slide
// shows the templates by group, drawn in the deck's size; one added says what goes where (faded,
// not on screens), typed into, a picture put in its place for one; Step by step adds a slide a
// step; the deck made a tall custom size, its slides laid out again (the picture above the words,
// what was typed kept); no page errors.
import { chromium } from "playwright";
import sharp from "sharp";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Page templates");

const tmp = `/tmp/page-templates-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
await sharp({ create: { width: 64, height: 48, channels: 3, background: "#3a7d44" } }).png().toFile(`${tmp}/camp.png`);
// Screenshots for the issue and the docs, when asked for.
const shots = process.env.TEMPLATE_SHOTS;

const saved = async (deckId) => {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  return api(maker, "GET", `/decks/${deckId}`);
};
// On the stage, what's drawn is under the editor's handles: pointed at where it is.
const at = async (locator, double = false) => {
  const box = await locator.boundingBox();
  await page.mouse[double ? "dblclick" : "click"](box.x + box.width / 2, box.y + box.height / 2);
};
const slot = (slide, name) => slide.elements.find((element) => element.slot === name);

const browser = await chromium.launch();
let deckId;
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("a new deck made Standard (4:3)", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("new-deck").click();
    await page.getByTestId("new-deck-name").fill(`Camp ${stamp}`);
    if (!(await page.getByTestId("slide-size-wide").isChecked())) throw new Error("16:9 isn't the default");
    await page.getByTestId("slide-size-standard").check();
    await page.getByTestId("new-deck-create").click();
    await page.waitForURL(`${SLIDES}/decks/**`);
    deckId = page.url().split("/decks/")[1];
    const deck = await api(maker, "GET", `/decks/${deckId}`);
    if (deck.document.size.width !== 1440 || deck.document.size.height !== 1080) throw new Error(JSON.stringify(deck.document.size));
  });

  await step("Add a slide: the templates by group, drawn in the deck's size", async () => {
    await page.getByTestId("add-slide").click();
    await page.getByTestId("template-picker").waitFor();
    await page.getByTestId("template-title").waitFor();
    const ratio = await page.getByTestId("template-title").locator("[style*=aspect-ratio]").evaluate((element) => element.style.aspectRatio);
    if (!ratio.startsWith("1440")) throw new Error(ratio);
    if (shots) await page.getByTestId("template-picker").screenshot({ path: `${shots}/picker-basics.png` });
    await page.getByTestId("template-group-steps").click();
    await page.getByTestId("template-process").waitFor();
    if (shots) await page.getByTestId("template-picker").screenshot({ path: `${shots}/picker-steps.png` });
    await page.getByTestId("template-group-pictures").click();
    await page.getByTestId("template-full-video").waitFor();
    await page.getByTestId("template-picture-words").click();
    await page.getByTestId("template-picker").waitFor({ state: "detached" });
  });

  await step("its empty boxes say what goes in them, faded; its picture's place waits for one", async () => {
    const stage = page.getByTestId("deck-stage");
    await stage.locator('[data-element="text"][data-empty]').filter({ hasText: "Title" }).waitFor();
    await stage.locator('[data-element="holder"][data-holds="picture"]').waitFor();
    const deck = await saved(deckId);
    const [slide] = deck.document.slides;
    if (slide.layout !== "picture-words" || slot(slide, "title")?.placeholder !== "Title" || slot(slide, "picture")?.holds !== "picture") throw new Error(JSON.stringify(slide));
  });

  await step("typed into, the words kept in the box's look", async () => {
    await at(page.getByTestId("deck-stage").locator('[data-element="text"][data-empty]').filter({ hasText: "Title" }), true);
    await page.getByTestId("text-editor").waitFor();
    await page.keyboard.type("Summer camp");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    const deck = await saved(deckId);
    const title = slot(deck.document.slides[0], "title");
    if (title.paragraphs[0].runs[0].text !== "Summer camp" || !title.bold || title.font !== "Montserrat") throw new Error(JSON.stringify(title));
  });

  await step("a picture put in its place, filling it", async () => {
    await at(page.getByTestId("deck-stage").locator('[data-element="holder"]'));
    await page.getByTestId("holder-fill").waitFor();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("holder-choose").click()]);
    await chooser.setFiles(`${tmp}/camp.png`);
    await page.getByTestId("deck-stage").locator('[data-element="holder"]').waitFor({ state: "detached" });
    const deck = await saved(deckId);
    const picture = slot(deck.document.slides[0], "picture");
    if (picture.kind !== "picture" || !deck.files.some((file) => file.id === picture.file) || picture.x !== 0 || picture.h !== 1080) throw new Error(JSON.stringify(picture));
    if (shots) await page.getByTestId("deck-stage").screenshot({ path: `${shots}/picture-words.png` });
  });

  await step("an empty box isn't drawn when the deck plays", async () => {
    await page.getByTestId("deck-play").click();
    const stage = page.getByTestId("deck-player-stage");
    await stage.getByText("Summer camp").waitFor();
    if ((await stage.locator('[data-element="text"]').count()) !== 1) throw new Error("an empty box was drawn");
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("Step by step adds a slide a step, the bar lit up to it", async () => {
    await page.getByTestId("add-slide").click();
    await page.getByTestId("template-group-steps").click();
    await page.getByTestId("template-step-by-step").getByText("4 slides").waitFor();
    await page.getByTestId("template-step-by-step").click();
    const deck = await saved(deckId);
    const steps = deck.document.slides.filter((slide) => slide.layout === "step-by-step");
    if (deck.document.slides.length !== 5 || steps.length !== 4) throw new Error(JSON.stringify(deck.document.slides.map((slide) => slide.layout)));
    const where = steps.map((slide) => slot(slide, "where").paragraphs[0].runs[0].text);
    if (where.join() !== "Step 1 of 4,Step 2 of 4,Step 3 of 4,Step 4 of 4") throw new Error(where.join());
  });

  await step("made a tall custom size, laid out again: the picture above the words, what was typed kept", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-size").click();
    await page.getByTestId("slide-size-dialog").waitFor();
    await page.getByTestId("slide-size-custom").check();
    await page.getByTestId("slide-ratio-9-16").click();
    if ((await page.getByTestId("slide-size-width").inputValue()) !== "1080") throw new Error("ratio");
    if (!(await page.getByTestId("slide-fit-layout").isChecked())) throw new Error("lay out again isn't the default");
    await page.getByTestId("slide-size-apply").click();
    const deck = await saved(deckId);
    const [slide] = deck.document.slides;
    const title = slot(slide, "title");
    const picture = slot(slide, "picture");
    if (deck.document.size.width !== 1080 || deck.document.size.height !== 1920) throw new Error(JSON.stringify(deck.document.size));
    if (title.paragraphs[0].runs[0].text !== "Summer camp" || picture.kind !== "picture" || picture.y + picture.h > title.y || picture.w !== 1080) throw new Error(JSON.stringify(slide.elements));
    if (shots) await page.getByTestId("deck-stage").screenshot({ path: `${shots}/picture-words-tall.png` });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

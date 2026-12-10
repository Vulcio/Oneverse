// Oneverse Slides' Animate tab (issue #652): beside Design, the slide's transition (effect, direction,
// speed, given to every slide) and its animations in order (dragged to reorder, removed, a click badge on
// each animated element and "N clicks" on its thumbnail); an element chosen, its animations added from the
// effects menu (pointing at one plays it on the stage), its effect, direction, start, speed (Simple) or
// delay and duration (Advanced), a text box a paragraph at a time; Preview plays the slide; an element
// deleted takes its animations; Play goes through the clicks; every change saved; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides animate");
const deck = await api(maker, "POST", "/decks", { name: `Animate ${stamp}` });
const text = (id, y, ...lines) => ({ id, kind: "text", x: 160, y, w: 1200, h: 260, size: 60, color: "#ffffff", paragraphs: lines.map((words) => ({ runs: [{ text: words }] })) });
await api(maker, "PATCH", `/decks/${deck.id}`, {
  document: {
    $schema: "deck-document/v1",
    revision: deck.document.revision,
    slides: [
      { id: "sld_one", background: { color: "#1d2b4f" }, elements: [text("el_title", 80, "Three gifts"), { id: "el_box", kind: "shape", shape: "rect", x: 1500, y: 80, w: 260, h: 200, fill: "#e8a33d" }, text("el_list", 420, "Hope", "Peace", "Joy")] },
      { id: "sld_two", background: { color: "#402030" }, elements: [text("el_two", 400, "Thank you")] },
    ],
  },
});

/** The first slide as saved, once `check` holds for it. */
async function savedWhen(check) {
  for (let i = 0; i < 40; i++) {
    const document = (await api(maker, "GET", `/decks/${deck.id}`)).document;
    if (check(document.slides[0], document)) return document;
    await new Promise((done) => setTimeout(done, 250));
  }
  const document = (await api(maker, "GET", `/decks/${deck.id}`)).document;
  throw new Error(`not saved as expected: ${JSON.stringify(document.slides[0].animations ?? null)} ${JSON.stringify(document.slides[0].transition ?? null)}`);
}
/** Nothing chosen: a click on the slide where nothing is. */
async function deselect() {
  const box = await page.getByTestId("deck-stage").boundingBox();
  await page.mouse.click(box.x + 12, box.y + box.height - 12);
  await page.getByTestId("transition-section").waitFor();
}
const element = (id) => page.locator(`[data-testid="slide-element"][data-element-id="${id}"]`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, the deck open, Animate beside Design: the slide's transition and animations", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("transition-section").waitFor();
    await page.getByTestId("animation-order").getByText("Nothing moves on this slide yet").waitFor();
    if (!(await page.getByTestId("transition-morph").isDisabled())) throw new Error("Morph isn't there yet");
  });

  await step("a transition: Push from the left, fast, then given to every slide", async () => {
    await page.getByTestId("transition-push").click();
    await page.getByTestId("transition-from-left").click();
    await page.getByTestId("transition-speed-fast").click();
    await savedWhen((slide) => slide.transition?.effect === "push" && slide.transition.direction === "left" && slide.transition.duration === 0.4);
    await page.getByTestId("transition-all").click();
    await savedWhen((_, document) => document.slides.every((one) => one.transition?.effect === "push"));
    if ((await page.getByTestId("slide-motion-transition").count()) !== 2) throw new Error("the thumbnails don't say so");
  });

  await step("an element chosen: an animation added from the menu, pointing at an effect plays it", async () => {
    await element("el_box").click();
    await page.getByTestId("element-animations").getByText("No animation yet.").waitFor();
    await page.getByTestId("animation-add").click();
    await page.getByTestId("animation-menu").waitFor();
    await page.getByTestId("animation-add-entrance-zoom").hover();
    await page.getByTestId("animate-preview-stage").waitFor();
    await page.getByTestId("animation-add-entrance-fly").click();
    await savedWhen((slide) => slide.animations?.length === 1 && slide.animations[0].target === "el_box" && slide.animations[0].effect === "fly" && slide.animations[0].start === "click");
    await page.getByTestId("animation-from-left").click();
    await page.getByTestId("animation-start-after").click();
    await page.getByTestId("animation-speed-slow").click();
    await savedWhen((slide) => slide.animations[0].direction === "left" && slide.animations[0].start === "after" && slide.animations[0].duration === 1);
  });

  await step("Advanced: delay and duration in seconds", async () => {
    await page.getByTestId("panel-advanced").click();
    await page.getByTestId("animation-duration").fill("0.8");
    await page.getByTestId("animation-delay").fill("0.3");
    await savedWhen((slide) => slide.animations[0].duration === 0.8 && slide.animations[0].delay === 0.3);
    await page.getByTestId("animation-start-click").click();
    await page.getByTestId("panel-simple").click();
  });

  await step("a text box a paragraph at a time", async () => {
    await deselect();
    await element("el_list").click();
    await page.getByTestId("animation-add").click();
    await page.getByTestId("animation-add-entrance-fade").click();
    await page.getByTestId("animation-by-paragraph").check();
    await savedWhen((slide) => slide.animations?.length === 2 && slide.animations[1].target === "el_list" && slide.animations[1].byParagraph === true);
  });

  await step("nothing chosen: the order, a badge a click on the stage, the clicks on the thumbnail; dragged to reorder", async () => {
    await deselect();
    const rows = page.getByTestId("animation-row");
    await rows.nth(1).waitFor();
    if ((await rows.count()) !== 2) throw new Error(`${await rows.count()} rows`);
    await page.getByTestId("animation-clicks").getByText("4 clicks").waitFor();
    const badges = await page.getByTestId("stage-anim-badge").allInnerTexts();
    if (badges.join() !== "1,2 · 3 · 4") throw new Error(`badges: ${badges}`);
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_one"]').getByTestId("slide-motion-clicks").getByText("4 clicks").waitFor();
    await rows.nth(1).dragTo(rows.nth(0));
    await savedWhen((slide) => slide.animations.map((one) => one.target).join() === "el_list,el_box");
  });

  await step("Preview plays the slide on the stage, a click stops it", async () => {
    await page.getByTestId("animate-preview").click();
    const stage = page.getByTestId("animate-preview-stage");
    await stage.waitFor();
    await page.waitForSelector('[data-testid="animate-preview-stage"]:not([data-step="0"])', { timeout: 5000 });
    await stage.click();
    await stage.waitFor({ state: "detached" });
  });

  await step("an animation removed, and an element deleted takes its own", async () => {
    await page.getByTestId("animation-row").nth(1).getByTestId("animation-row-remove").click();
    await savedWhen((slide) => slide.animations?.length === 1);
    await element("el_list").click();
    await page.keyboard.press("Delete");
    await savedWhen((slide) => !slide.animations && !slide.elements.some((one) => one.id === "el_list"));
  });

  await step("Play goes through the clicks", async () => {
    await deselect();
    await element("el_box").click();
    await page.getByTestId("animation-add").click();
    await page.getByTestId("animation-add-emphasis-pulse").click();
    await savedWhen((slide) => slide.animations?.length === 1);
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_one"]').click();
    await page.getByTestId("deck-play").click();
    await page.waitForSelector('[data-testid="deck-player-stage"][data-slide-id="sld_one"][data-step="0"]');
    await page.keyboard.press("ArrowRight");
    await page.waitForSelector('[data-testid="deck-player-stage"][data-slide-id="sld_one"][data-step="1"]');
    await page.keyboard.press("Escape");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

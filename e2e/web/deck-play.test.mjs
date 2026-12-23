// Playing a deck full screen from Oneverse Slides' editor (issue #679): from the chosen slide, hidden
// ones skipped; arrows, keys, a click and the controls move on and back; B blacks the screen; the
// presenter's view is the Presenter screen template (issue #682) - the slide, the next one, its notes,
// the clock, how far through; Escape stops, back on the slide it stopped at; a slide set to move on after a
// time does (PowerPoint's "After"); a hidden slide a button opens is shown by it alone, Next going back from it
// (issue #844), and drawn in the list at one of its steps; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck player");
const deck = await api(maker, "POST", "/decks", { name: `Play ${stamp}` });
const words = (id, text, goTo) => ({ id, kind: "text", x: 160, y: 400, w: 1600, h: 280, paragraphs: [{ runs: [{ text }] }], ...(goTo && { goTo }) });
const slides = [
  { id: "sld_first", background: { color: "#203040" }, elements: [words("el_first", "First slide")], notes: "Welcome everyone" },
  { id: "sld_hidden", hidden: true, elements: [words("el_hidden", "Hidden slide")] },
  { id: "sld_second", background: { color: "#402030" }, elements: [words("el_second", "Second slide")], notes: "" },
  { id: "sld_third", elements: [words("el_third", "Third slide", "sld_extra")], notes: "The end" },
  {
    id: "sld_extra",
    hidden: true,
    elements: [words("el_before", "Hall before"), words("el_after", "Hall after")],
    animations: [
      { id: "anm_out", target: "el_before", kind: "exit", effect: "fade", start: "click" },
      { id: "anm_in", target: "el_after", kind: "entrance", effect: "fade", start: "with" },
    ],
  },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = page.getByTestId("deck-player-stage");
  const at = async (slideId) => {
    await page.waitForFunction((id) => document.querySelector('[data-testid="deck-player-stage"]')?.getAttribute("data-slide-id") === id, slideId, { timeout: 5000 });
  };

  await step("signed in, the deck open in the editor", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
  });

  await step("Play from the hidden slide: starts on the next one shown, full screen", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_hidden"]').click();
    await page.getByTestId("deck-play").click();
    await page.getByTestId("deck-player").waitFor();
    await at("sld_second");
    await stage.getByText("Second slide").waitFor();
    if (!(await page.getByTestId("deck-player-controls").getByText("2 / 3").isVisible())) throw new Error("count");
  });

  await step("the keys move on and back, skipping the hidden slide; the editor's keys don't fire", async () => {
    await page.keyboard.press("ArrowLeft");
    await at("sld_first");
    await page.keyboard.press("Space");
    await at("sld_second");
    await page.keyboard.press("End");
    await at("sld_third");
    await page.keyboard.press("ArrowRight");
    await at("sld_third");
    await page.keyboard.press("Home");
    await at("sld_first");
    await page.keyboard.press("Delete");
    const now = await api(maker, "GET", `/decks/${deck.id}`);
    if (now.document.slides.length !== 5) throw new Error("a slide was deleted while playing");
  });

  await step("a click moves on; the controls go back", async () => {
    await stage.click({ position: { x: 200, y: 200 } });
    await at("sld_second");
    await page.getByTestId("deck-player-previous").click();
    await at("sld_first");
    await page.getByTestId("deck-player-next-slide").click();
    await at("sld_second");
  });

  await step("B blacks the screen, and back", async () => {
    await page.keyboard.press("b");
    await page.waitForSelector('[data-testid="deck-player-stage"][data-black]');
    if ((await stage.getByText("Second slide").count()) !== 0) throw new Error("still showing");
    await page.keyboard.press("b");
    await stage.getByText("Second slide").waitFor();
  });

  await step("the presenter's view, the Presenter template: the slide, the next one, the notes, the clock", async () => {
    await page.mouse.move(700, 800);
    await page.getByTestId("deck-player-presenter-toggle").click();
    const presenter = page.getByTestId("deck-player-presenter");
    await presenter.waitFor();
    await presenter.locator('[data-testid="widget-current-slide"][data-slide-id="sld_second"]').getByText("Second slide").waitFor();
    await presenter.locator('[data-testid="widget-next-slide"][data-slide-id="sld_third"]').getByText("Third slide").waitFor();
    if ((await presenter.getByTestId("widget-notes").count()) !== 0) throw new Error("notes shown for a slide without");
    await page.keyboard.press("ArrowRight");
    await presenter.getByTestId("widget-notes").getByText("The end").waitFor();
    await presenter.getByTestId("widget-next-slide").getByText("End of the presentation").waitFor();
    const clock = await presenter.getByTestId("widget-clock").textContent();
    if (!/\d:\d\d/.test(clock ?? "")) throw new Error(`clock ${clock}`);
    const count = presenter.getByTestId("widget-slide-count");
    if ((await count.getAttribute("data-position")) !== "3" || (await count.getAttribute("data-count")) !== "3") throw new Error("slide count");
    await page.keyboard.press("ArrowLeft");
    await presenter.locator('[data-testid="widget-current-slide"][data-slide-id="sld_second"]').waitFor();
    await page.keyboard.press("ArrowRight");
  });

  await step("Escape stops, back in the editor on the slide it stopped at", async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
    await page.waitForSelector('[data-testid="slide-list-item"][data-slide-id="sld_third"][aria-current="true"]');
  });

  await step("a hidden slide opened by a button: its steps, then Next goes back among the others (issue #844)", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_third"]').click();
    await page.getByTestId("deck-play").click();
    await at("sld_third");
    await page.keyboard.press("ArrowRight");
    await at("sld_third");
    await stage.getByTestId("deck-go-to").click();
    await at("sld_extra");
    await stage.getByText("Hall before").waitFor();
    await page.getByTestId("deck-player-controls").getByText("Hidden slide").waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.getByText("Hall after").waitFor();
    await at("sld_extra");
    await page.keyboard.press("ArrowRight");
    await at("sld_third");
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("the list draws what takes turns on a slide at one of its steps, not on top of each other", async () => {
    const thumb = page.locator('[data-testid="slide-list-item"][data-slide-id="sld_extra"]');
    const seen = (text) => thumb.getByText(text).evaluate((node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (!(await seen("Hall after"))) throw new Error("its last step isn't drawn");
    if (await seen("Hall before")) throw new Error("both drawn");
  });

  await step("the stop button too", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_first"]').click();
    await page.getByTestId("deck-play").click();
    await at("sld_first");
    await page.getByTestId("deck-player-close").click();
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("a slide set in Animate to move on after a time moves on by itself as it plays", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_first"]').click();
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("advance-mode-after").click();
    await page.getByTestId("advance-seconds").fill("1");
    for (let tries = 0; ; tries++) {
      const now = await api(maker, "GET", `/decks/${deck.id}`);
      if (now.document.slides[0].seconds === 1) break;
      if (tries > 40) throw new Error(`not saved: ${now.document.slides[0].seconds}`);
      await page.waitForTimeout(250);
    }
    await page.getByTestId("deck-play").click();
    await at("sld_first");
    await at("sld_second");
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

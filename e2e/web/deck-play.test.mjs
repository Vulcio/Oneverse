// Playing a deck full screen from Oneverse Slides' editor (issue #679): from the chosen slide, hidden
// ones skipped; arrows, keys, a click and the controls move on and back; B blacks the screen; the
// presenter's view shows the next slide, the notes and a clock; Escape stops, back on the slide it
// stopped at; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck player");
const deck = await api(maker, "POST", "/decks", { name: `Play ${stamp}` });
const words = (id, text) => ({ id, kind: "text", x: 160, y: 400, w: 1600, h: 280, paragraphs: [{ runs: [{ text }] }] });
const slides = [
  { id: "sld_first", background: { color: "#203040" }, elements: [words("el_first", "First slide")], notes: "Welcome everyone" },
  { id: "sld_hidden", hidden: true, elements: [words("el_hidden", "Hidden slide")] },
  { id: "sld_second", background: { color: "#402030" }, elements: [words("el_second", "Second slide")], notes: "" },
  { id: "sld_third", elements: [words("el_third", "Third slide")], notes: "The end" },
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
    if (now.document.slides.length !== 4) throw new Error("a slide was deleted while playing");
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

  await step("the presenter's view: the slide, the next one, the notes, the clock", async () => {
    await page.mouse.move(700, 800);
    await page.getByTestId("deck-player-presenter-toggle").click();
    await page.getByTestId("deck-player-presenter").waitFor();
    await page.getByTestId("deck-player-next").getByText("Third slide").waitFor();
    await page.getByTestId("deck-player-notes").getByText("No notes", { exact: false }).waitFor();
    await page.keyboard.press("ArrowRight");
    await page.getByTestId("deck-player-notes").getByText("The end").waitFor();
    await page.getByTestId("deck-player-next").getByText("End of the deck").waitFor();
    const clock = await page.getByTestId("deck-player-clock").textContent();
    if (!/^\d+:\d\d$/.test(clock ?? "")) throw new Error(`clock ${clock}`);
  });

  await step("Escape stops, back in the editor on the slide it stopped at", async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
    await page.waitForSelector('[data-testid="slide-list-item"][data-slide-id="sld_third"][aria-current="true"]');
  });

  await step("the stop button too", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_first"]').click();
    await page.getByTestId("deck-play").click();
    await at("sld_first");
    await page.getByTestId("deck-player-close").click();
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

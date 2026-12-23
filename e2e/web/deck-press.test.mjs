// Pressing what's on a slide (issue #832): in the editor, an animation on a click made to wait for a button; in Play,
// the button opens a card and closes it again, without moving to the next step, which keeps it open; on the operator's
// console, the same button does it on a screen in a set; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, SLIDES, WEB, api, call, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck press");
const deck = await api(maker, "POST", "/decks", { name: `Press ${stamp}` });
const words = (id, x, y, text) => ({ id, kind: "text", x, y, w: 600, h: 120, paragraphs: [{ runs: [{ text }] }] });
const slides = [
  {
    id: "sld_demo",
    background: { color: "#203040" },
    elements: [words("el_button", 160, 80, "Who's coming?"), words("el_card", 160, 400, "Nine people"), words("el_later", 160, 700, "And you?")],
    animations: [
      { id: "anm_open", target: "el_card", kind: "entrance", effect: "fade", duration: 0.2 },
      { id: "anm_later", target: "el_later", kind: "entrance", effect: "fade", duration: 0.2 },
      { id: "anm_shut", target: "el_card", kind: "exit", effect: "fade", duration: 0.2, press: "el_button" },
    ],
  },
  { id: "sld_end", background: { color: "#402030" }, elements: [words("el_end", 160, 400, "The end")] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

async function until(read, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** An animated element's opacity, once nothing moves it. */
const settled = (target, selector, wanted) =>
  target.waitForFunction(
    ([selector, wanted]) => {
      const node = document.querySelector(selector);
      return !!node && node.getAnimations().every((one) => one.playState !== "running") && getComputedStyle(node).opacity === wanted;
    },
    [selector, wanted],
    { timeout: 5000 },
  );

const browser = await chromium.launch();
let leading;
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = '[data-testid="deck-player-stage"]';

  await step("in the editor: an animation on a click waits for the button instead", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("animation-row-choose").first().click();
    await page.getByTestId("animation-press").selectOption({ label: "Who's coming?" });
    const first = await until(async () => (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].animations.find((one) => one.press === "el_button" && one.id === "anm_open"));
    if (!first) throw new Error("it isn't saved");
  });

  const inPlay = `${stage} [data-anim="el_card"]`;
  await step("in Play: the button opens the card and closes it, the slide staying at its step", async () => {
    await page.getByTestId("deck-play").click();
    await page.locator(`${stage}[data-step="0"]`).waitFor();
    await settled(page, inPlay, "0");
    const button = page.locator(stage).getByRole("button", { name: "Who's coming?" });
    await button.click();
    await settled(page, inPlay, "1");
    await button.click();
    await settled(page, inPlay, "0");
    await button.click();
    await settled(page, inPlay, "1");
    await page.locator(`${stage}[data-step="0"]`).waitFor({ timeout: 1000 });
  });

  await step("the next step keeps it open; the slide come back to starts afresh", async () => {
    await page.keyboard.press("ArrowRight");
    await settled(page, `${stage}[data-step="1"] [data-anim="el_later"]`, "1");
    await settled(page, inPlay, "1");
    await page.keyboard.press("ArrowRight");
    await page.locator(`${stage}[data-slide-id="sld_end"]`).waitFor();
    await page.keyboard.press("ArrowLeft");
    await settled(page, `${stage}[data-slide-id="sld_demo"] [data-anim="el_later"]`, "1");
    await settled(page, inPlay, "0");
    await page.keyboard.press("Escape");
  });

  const set = await api(maker, "POST", "/setlists", { name: `Press ${stamp}` });
  await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items.find((one) => one.kind === "DECK")?.id;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  tv.on("pageerror", (error) => errors.push(error.message));
  const onTv = '[data-testid="deck-slide"][data-slide-id="sld_demo"] [data-anim="el_card"]';

  await step("a screen in a set, with nothing to press on it", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    leading = await syncDevice(maker);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    leading.send({ type: "update", presenting: { itemId, slide: 0, black: false } });
    await settled(tv, onTv, "0");
    if (await tv.getByTestId("deck-press").count()) throw new Error("the screen can be pressed");
  });

  await step("the operator's console: pressed there, opened and closed on the screen, still open after Next", async () => {
    const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    desk.on("pageerror", (error) => errors.push(error.message));
    page = desk;
    await signIn(desk, maker);
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    const button = desk.getByTestId("operator-links").getByRole("button", { name: "Who's coming?" });
    await button.click();
    await settled(tv, onTv, "1");
    // Quicker than the answers come back.
    await button.click();
    await button.click();
    await button.click();
    await settled(tv, onTv, "0");
    await button.click();
    await settled(tv, onTv, "1");
    await desk.getByTestId("operator-next").click();
    await settled(tv, '[data-testid="deck-slide"][data-step="1"] [data-anim="el_later"]', "1");
    await settled(tv, onTv, "1");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
}
finish();

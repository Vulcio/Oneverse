// Morph (issue #652, PowerPoint's): a slide coming in with it moves what's on both slides from its old
// place to its new one - the same words, here - while the rest fades, and what an animation brings in
// waits for the Morph to end. Chosen in the Animate tab, it says what it does, and Preview plays it from
// the slide before; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck morph");
const deck = await api(maker, "POST", "/decks", { name: `Morph ${stamp}` });
const words = (id, x, y, text) => ({ id, kind: "text", x, y, w: 600, h: 200, paragraphs: [{ runs: [{ text }] }] });
const slides = [
  { id: "sld_from", background: { color: "#203040" }, elements: [words("el_old", 100, 100, "Grace"), { id: "el_gone", kind: "shape", shape: "rect", x: 1500, y: 100, w: 200, h: 200, fill: "#ff8800" }] },
  {
    id: "sld_to",
    background: { color: "#402030" },
    transition: { effect: "morph", duration: 1.6 },
    elements: [words("el_new", 1100, 700, "grace"), words("el_later", 100, 400, "Later")],
    animations: [{ id: "anm_later", target: "el_later", kind: "entrance", effect: "fade", start: "with", duration: 0.2 }],
  },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = '[data-testid="deck-player-stage"]';
  /** Where an element's box is on the screen, as a share of the stage's width and height. */
  const placeOf = (selector) =>
    page.evaluate(([stage, selector]) => {
      const frame = document.querySelector(stage)?.getBoundingClientRect();
      const node = document.querySelector(selector)?.getBoundingClientRect();
      return frame && node ? { x: (node.x - frame.x) / frame.width, y: (node.y - frame.y) / frame.height } : null;
    }, [stage, selector]);

  await step("signed in, the deck playing from its first slide", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await page.waitForFunction((stage) => document.querySelector(stage)?.getAttribute("data-slide-id") === "sld_from", stage);
  });

  await step("Next: the same words move from their place to the new one, over the slide going", async () => {
    await page.keyboard.press("ArrowRight");
    await page.locator(`${stage} [data-phase="out"]`).waitFor({ state: "attached", timeout: 3000 });
    await page.waitForTimeout(700);
    const moving = await placeOf(`${stage} [data-phase="in"] [data-morph="el_new"] p`);
    const later = await page.evaluate((stage) => getComputedStyle(document.querySelector(`${stage} [data-phase="in"] [data-anim="el_later"]`)).opacity, stage);
    // Half way between 100 / 1920 and 1100 / 1920 across, give or take the easing.
    if (!moving || moving.x < 0.12 || moving.x > 0.5) throw new Error(`the words aren't on their way: ${JSON.stringify(moving)}`);
    if (later !== "0") throw new Error(`what an animation brings in came with the Morph: ${later}`);
  });

  await step("…the Morph over, the words in their place and the animation played after it", async () => {
    await page.locator(`${stage} [data-phase="out"]`).waitFor({ state: "detached", timeout: 4000 });
    await page.waitForTimeout(500);
    const settled = await placeOf(`${stage} [data-slide-id="sld_to"] p`);
    if (!settled || Math.abs(settled.x - 1100 / 1920) > 0.03) throw new Error(`the words aren't in their place: ${JSON.stringify(settled)}`);
    if (!(await page.locator(stage).getByText("Later").isVisible())) throw new Error("the animation didn't play");
    await page.keyboard.press("Escape");
  });

  await step("Animate: Morph chosen says what it does, and Preview plays it from the slide before", async () => {
    await page.locator('[data-testid="slide-list-item"]').nth(1).click();
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("transition-fade").click();
    await page.getByTestId("transition-morph").click();
    await page.getByTestId("morph-hint").waitFor();
    await page.getByTestId("animate-preview").click();
    await page.getByTestId("animate-preview-stage").locator('[data-phase="out"][data-slide-id="sld_from"]').waitFor({ state: "attached", timeout: 3000 });
    await page.getByTestId("animate-preview-stage").locator('[data-morph="el_new"]').waitFor({ state: "attached" });
    await page.getByTestId("animate-preview-stage").waitFor({ state: "detached", timeout: 8000 });
    let document = null;
    for (let tries = 0; tries < 20 && document?.slides[1].transition?.effect !== "morph"; tries++) {
      await page.waitForTimeout(300);
      document = (await api(maker, "GET", `/decks/${deck.id}`)).document;
    }
    if (document?.slides[1].transition?.effect !== "morph") throw new Error(JSON.stringify(document?.slides[1].transition));
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

// A deck's animations and transitions (issue #652): a slide's clicks are its steps. Played from Oneverse
// Slides, Next shows the next animation before the next slide, a text box by paragraph a paragraph a
// click, and a slide with a transition of its own comes in over the one before; going back shows a step
// as it ends. In Live, a screen keeps the slide while its steps play, and the operator has a tile a
// click; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, SLIDES, WEB, api, call, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck animations");
const deck = await api(maker, "POST", "/decks", { name: `Builds ${stamp}` });
const words = (id, y, ...lines) => ({ id, kind: "text", x: 160, y, w: 1600, h: 300, paragraphs: lines.map((text) => ({ runs: [{ text }] })) });
const slides = [
  {
    id: "sld_build",
    background: { color: "#203040" },
    elements: [words("el_title", 80, "Three things"), { id: "el_box", kind: "shape", shape: "rect", x: 1500, y: 80, w: 200, h: 200, fill: "#ff8800" }, words("el_list", 400, "Pray", "Give")],
    animations: [
      { id: "anm_box", target: "el_box", kind: "entrance", effect: "fade", duration: 0.2 },
      { id: "anm_list", target: "el_list", kind: "entrance", effect: "fly", direction: "left", byParagraph: true, duration: 0.2 },
    ],
  },
  {
    id: "sld_next",
    background: { color: "#402030" },
    transition: { effect: "push", direction: "right", duration: 0.6 },
    elements: [words("el_hello", 400, "Welcome")],
    // Plays by itself once the slide is in.
    animations: [{ id: "anm_hello", target: "el_hello", kind: "entrance", effect: "zoom", start: "after", duration: 0.2 }],
  },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

/** An animated element's (or its paragraph's) opacity on `scope`'s deck slide, once nothing moves it. */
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
  const at = (slideId, step) => page.waitForFunction(([stage, slideId, step]) => {
    const node = document.querySelector(stage);
    return node?.getAttribute("data-slide-id") === slideId && (node.getAttribute("data-step") ?? "") === step;
  }, [stage, slideId, step], { timeout: 5000 });

  await step("signed in, the deck playing from its first slide: what comes in on a click isn't there yet", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await at("sld_build", "0");
    await settled(page, `${stage} [data-anim="el_box"]`, "0");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(1)`, "0");
    if (!(await page.locator(stage).getByText("Three things").isVisible())) throw new Error("the title isn't shown");
  });

  await step("Next plays the next animation, then the list a paragraph a click", async () => {
    await page.keyboard.press("ArrowRight");
    await at("sld_build", "1");
    await settled(page, `${stage} [data-anim="el_box"]`, "1");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(1)`, "0");
    await page.keyboard.press("ArrowRight");
    await at("sld_build", "2");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(1)`, "1");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(2)`, "0");
    await page.keyboard.press("ArrowRight");
    await at("sld_build", "3");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(2)`, "1");
    if (!(await page.getByTestId("deck-player-controls").getByText("1 / 2").isVisible())) throw new Error("the count counts steps");
  });

  await step("the next slide pushes in over it, then its own animation plays by itself", async () => {
    await page.keyboard.press("ArrowRight");
    await at("sld_next", "");
    // Both on the stage while it pushes in.
    await page.locator(`${stage} [data-testid="deck-slide"][data-phase="out"][data-slide-id="sld_build"]`).waitFor({ timeout: 2000 });
    await page.locator(`${stage} [data-testid="deck-slide"][data-own-transition="push"][data-slide-id="sld_next"]`).waitFor();
    await page.locator(`${stage} [data-phase="out"]`).waitFor({ state: "detached", timeout: 3000 });
    await settled(page, `${stage} [data-anim="el_hello"]`, "1");
  });

  await step("back: the slide before at its last step, as it ended", async () => {
    await page.keyboard.press("ArrowLeft");
    await at("sld_build", "3");
    await settled(page, `${stage} [data-anim="el_box"]`, "1");
    await settled(page, `${stage} [data-anim="el_list"] p:nth-child(2)`, "1");
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  const set = await api(maker, "POST", "/setlists", { name: `Builds ${stamp}` });
  await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items.find((one) => one.kind === "DECK")?.id;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  tv.on("pageerror", (error) => errors.push(error.message));

  await step("in Live, a screen keeps the slide while its steps play", async () => {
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
    const slide = '[data-testid="deck-slide"][data-slide-id="sld_build"]';
    await tv.locator(slide).getByText("Three things").waitFor({ timeout: 10000 });
    await settled(tv, `${slide} [data-anim="el_box"]`, "0");
    // Marked, to see it's the same slide after the step.
    await tv.locator(slide).evaluate((node) => node.setAttribute("data-kept", ""));
    leading.send({ type: "update", presenting: { itemId, slide: 1, black: false } });
    await settled(tv, `${slide}[data-step="1"] [data-anim="el_box"]`, "1");
    if ((await tv.locator(`${slide}[data-kept]`).count()) !== 1) throw new Error("the slide was drawn again for its step");
    if ((await tv.locator('[data-testid="deck-slide"][data-phase="out"]').count()) !== 0) throw new Error("a step went out as a slide does");
    // A step past the slide's: the next slide pushes in.
    leading.send({ type: "update", presenting: { itemId, slide: 4, black: false } });
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_next"]').getByText("Welcome").waitFor({ timeout: 10000 });
    await settled(tv, '[data-testid="deck-slide"][data-slide-id="sld_next"] [data-anim="el_hello"]', "1");
  });

  await step("the operator's page: a tile a click, each as it ends", async () => {
    const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    desk.on("pageerror", (error) => errors.push(error.message));
    page = desk;
    await signIn(desk, maker);
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    const tiles = desk.getByTestId("operator-slides").getByTestId("operator-slide");
    await tiles.nth(0).getByTestId("operator-deck-slide").getByText("Three things").waitFor({ timeout: 10000 });
    if ((await tiles.count()) !== 5) throw new Error(`${await tiles.count()} tiles`);
    const badges = (await desk.getByTestId("operator-slide-step").allInnerTexts()).join();
    if (badges !== "Click 1,Click 2,Click 3") throw new Error(`badges: ${badges}`);
    await settled(desk, '[data-slide="0"] [data-anim="el_box"]', "0");
    await settled(desk, '[data-slide="1"] [data-anim="el_box"]', "1");
    await tiles.nth(2).click();
    await settled(tv, '[data-testid="deck-slide"][data-slide-id="sld_build"][data-step="2"] [data-anim="el_list"] p:nth-child(1)', "1");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
}
finish();

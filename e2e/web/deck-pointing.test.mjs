// Pointing at a presentation's slide (issue #890). In Play: the laser follows the mouse and a click with it doesn't
// move on, the highlighter draws and is wiped, L, H and Escape hold and put down the tools, something pressed shows a
// circle unless turned off. On the operator's console, a slide with nothing to press is opened to point at: the laser
// is on the screen where it is on the console, a highlighter's line stays for the slide's next step and goes with the
// slide; with a finger too; someone who only follows the set can't; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, SLIDES, WEB, api, call, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const [maker, follower] = [await user("Deck pointer"), await user("Deck follower")];
const deck = await api(maker, "POST", "/decks", { name: `Pointing ${stamp}` });
const words = (id, y, text, more = {}) => ({ id, kind: "text", x: 160, y, w: 600, h: 120, paragraphs: [{ runs: [{ text }] }], ...more });
const slides = [
  { id: "sld_map", background: { color: "#203040" }, elements: [words("el_map", 100, "The map"), words("el_later", 700, "And here")], animations: [{ id: "anm_later", target: "el_later", kind: "entrance", effect: "fade", duration: 0.2 }] },
  { id: "sld_end", background: { color: "#f0f0f0" }, elements: [words("el_back", 400, "Back to the map", { goTo: "sld_map" })] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

const SHOWN = '[data-testid="deck-slide"]:not([data-phase="out"])';
/** Where the laser is on the slide in `selector`, as fractions of it, once it's been there for a moment; null when it isn't. */
async function laserIn(target, selector) {
  await target.waitForTimeout(400);
  return target.evaluate((selector) => {
    const slide = document.querySelector(selector);
    const dot = slide?.querySelector('[data-testid="deck-laser"]');
    if (!dot || dot.style.visibility !== "visible") return null;
    const [box, at] = [slide.getBoundingClientRect(), dot.getBoundingClientRect()];
    return [(at.left + at.width / 2 - box.left) / box.width, (at.top + at.height / 2 - box.top) / box.height];
  }, selector);
}
const near = (at, wanted) => {
  if (!at || Math.hypot(at[0] - wanted[0], at[1] - wanted[1]) > 0.02) throw new Error(`the laser is at ${JSON.stringify(at)}, not ${JSON.stringify(wanted)}`);
};
const spot = async (locator, [x, y]) => {
  const box = await locator.boundingBox();
  return [box.x + box.width * x, box.y + box.height * y];
};
async function draw(target, locator, from, to) {
  await target.mouse.move(...(await spot(locator, from)));
  await target.mouse.down();
  await target.mouse.move(...(await spot(locator, to)), { steps: 12 });
  await target.mouse.up();
}

const browser = await chromium.launch();
const devices = [];
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = '[data-testid="deck-player-stage"]';
  const slide = page.locator(`${stage} ${SHOWN}`);
  const onMap = page.locator(`${stage}[data-step="0"][data-slide-id="sld_map"]`);

  await step("in Play: L holds the laser, which follows the mouse; a click with it doesn't move on", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("deck-play").click();
    await onMap.waitFor();
    await page.keyboard.press("l");
    await page.locator(`${stage} [data-tool="laser"]`).waitFor();
    await page.mouse.move(...(await spot(slide, [0.3, 0.4])));
    await page.mouse.move(...(await spot(slide, [0.6, 0.7])), { steps: 8 });
    near(await laserIn(page, `${stage} ${SHOWN}`), [0.6, 0.7]);
    await page.mouse.down();
    await page.mouse.up();
    await onMap.waitFor({ timeout: 1000 });
  });

  await step("H holds the highlighter: a line drawn, wiped; Escape puts it down, and a click moves on again", async () => {
    await page.keyboard.press("h");
    await draw(page, slide, [0.1, 0.2], [0.5, 0.25]);
    await slide.getByTestId("deck-highlight").waitFor();
    await onMap.waitFor({ timeout: 1000 });
    await page.mouse.move(700, 880);
    await page.getByTestId("deck-player-wipe").click();
    await slide.getByTestId("deck-highlight").waitFor({ state: "detached" });
    await page.keyboard.press("Escape");
    await page.locator(`${stage} [data-tool]`).waitFor({ state: "detached" });
    await page.mouse.click(...(await spot(slide, [0.8, 0.5])));
    await page.locator(`${stage}[data-step="1"]`).waitFor();
  });

  await step("something pressed shows a circle, unless they'd rather not", async () => {
    const circles = () => page.evaluate(() => window.circles);
    await page.evaluate(() => {
      window.circles = 0;
      new MutationObserver((changes) => {
        for (const change of changes) for (const node of change.addedNodes) if (node.dataset?.testid === "deck-pressed") window.circles += 1;
      }).observe(document.body, { childList: true, subtree: true });
    });
    const back = page.locator(stage).getByTestId("deck-go-to");
    await page.keyboard.press("ArrowRight");
    await back.click();
    await onMap.waitFor();
    if (!(await circles())) throw new Error("no circle");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await back.waitFor();
    await page.waitForTimeout(800);
    if (await page.getByTestId("deck-pressed").count()) throw new Error("it stays");
    const before = await circles();
    await page.mouse.move(700, 880);
    await page.getByTestId("deck-player-presses").click();
    await back.click();
    await onMap.waitFor();
    if ((await circles()) !== before) throw new Error("shown though turned off");
    await page.mouse.move(700, 880);
    await page.getByTestId("deck-player-presses").click();
    await page.keyboard.press("Escape");
  });

  const set = await api(maker, "POST", "/setlists", { name: `Pointing ${stamp}` });
  await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
  const { token } = (await api(maker, "POST", `/setlists/${set.id}/share-link`)).link;
  await api(follower, "POST", `/set-invites/${token}/join`);
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items.find((one) => one.kind === "DECK")?.id;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  tv.on("pageerror", (error) => errors.push(error.message));
  const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 }, hasTouch: true })).newPage();
  desk.on("pageerror", (error) => errors.push(error.message));
  const panel = desk.getByTestId("operator-links").locator(SHOWN);

  await step("on the console: the slide opened to point at, its laser on the screen at the same place", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    const leading = await syncDevice(maker);
    devices.push(leading);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    leading.send({ type: "update", presenting: { itemId, slide: 0, black: false } });
    await tv.locator(SHOWN).first().waitFor();
    page = desk;
    await signIn(desk, maker);
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    // Under the picture of what's on the screens: opened with the laser in hand (issue #1025).
    await desk.getByTestId("operator-point").click();
    await desk.locator('[data-testid="operator-laser"][aria-pressed="true"]').waitFor();
    await panel.scrollIntoViewIfNeeded();
    await desk.mouse.move(...(await spot(panel, [0.2, 0.3])));
    await desk.mouse.move(...(await spot(panel, [0.75, 0.6])), { steps: 20 });
    near(await laserIn(tv, SHOWN), [0.75, 0.6]);
    await desk.mouse.move(5, 5);
    if (await laserIn(tv, SHOWN)) throw new Error("still there once it's gone");
  });

  await step("a line highlighted stays on the screen for the next step, and goes with the slide", async () => {
    await desk.getByTestId("operator-highlighter").click();
    await draw(desk, panel, [0.1, 0.15], [0.4, 0.2]);
    const line = tv.locator(SHOWN).getByTestId("deck-highlight");
    await line.waitFor();
    await desk.getByTestId("operator-next").click();
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_map"][data-step="1"]').first().waitFor();
    await line.waitFor({ timeout: 2000 });
    await desk.getByTestId("operator-next").click();
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_end"]').first().waitFor();
    await line.waitFor({ state: "detached" });
  });

  await step("a finger highlights too, and scrolls nothing", async () => {
    const [x, y] = await spot(panel, [0.3, 0.8]);
    const [to] = await spot(panel, [0.6, 0.8]);
    const touch = await desk.context().newCDPSession(desk);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 10; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + ((to - x) * i) / 10, y: y - i }] });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const points = await tv.locator(SHOWN).getByTestId("deck-highlight").getAttribute("points");
    await tv.waitForTimeout(300);
    const all = (await tv.locator(SHOWN).getByTestId("deck-highlight").getAttribute("points")) ?? points;
    const xs = all.split(" ").map((one) => Number(one.split(",")[0]) / 1920);
    if (Math.abs(xs[0] - 0.3) > 0.02 || Math.abs(xs.at(-1) - 0.6) > 0.02) throw new Error(all);
    await desk.getByTestId("operator-wipe").click();
    await tv.locator(SHOWN).getByTestId("deck-highlight").waitFor({ state: "detached" });
  });

  await step("someone who only follows the set can't point on the screens; whoever presents can", async () => {
    const pointed = (y) => ({ type: "point", slide: "sld_end", point: { kind: "line", line: `line-${y}`, places: [[0.1, y], [0.9, y + 0.05]] } });
    const watching = await syncDevice(follower);
    devices.push(watching);
    watching.send({ type: "join", setId: set.id });
    await watching.next((m) => m.type === "session");
    watching.send(pointed(0.5));
    await tv.waitForTimeout(700);
    if (await tv.locator(SHOWN).getByTestId("deck-highlight").count()) throw new Error("drawn");
    devices[0].send({ ...pointed(0.5), slide: "sld_map" });
    devices[0].send(pointed(0.6));
    await tv.locator(SHOWN).getByTestId("deck-highlight").waitFor();
    if ((await tv.locator(SHOWN).getByTestId("deck-highlight").count()) !== 1) throw new Error("another slide's line is drawn");
  });

  await step("what's pressed on the console shows a circle on the screen", async () => {
    await desk.getByTestId("operator-highlighter").click();
    const circle = tv.getByTestId("deck-pressed").first().waitFor({ state: "attached", timeout: 3000 });
    await panel.getByTestId("deck-go-to").click();
    await circle;
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_map"]').first().waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  for (const device of devices) device.close();
  await browser.close();
}
finish();

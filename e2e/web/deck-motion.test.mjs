// A deck's livelier motion (issue #862). In Animate: a text counts up, a box keeps swaying and bounces in, confetti
// thrown, an element nearer than its slide, a slide the view swoops to. Played: the numbers run up to what's written,
// what keeps moving never rests, the paper is gone once it has fallen, and what's near trails the view in a flight and
// is in its place at the end. With reduced motion nothing moves; a thumbnail is always still; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, check, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck motion");
const deck = await api(maker, "POST", "/decks", { name: `Motion ${stamp}` });
const words = (id, y, text) => ({ id, kind: "text", x: 160, y, w: 1200, h: 200, size: 100, color: "#ffffff", paragraphs: [{ runs: [{ text }] }] });
const box = (id, x) => ({ id, kind: "shape", shape: "rect", x, y: 700, w: 240, h: 200, fill: "#e8a33d" });
const slides = [
  { id: "sld_one", background: { color: "#1d2b4f" }, elements: [words("el_total", 100, "1,250 meals"), words("el_plain", 400, "Thank you"), box("el_box", 300)] },
  { id: "sld_two", background: { color: "#402030" }, transition: { effect: "canvas", duration: 1.6 }, elements: [words("el_two", 100, "Sunday"), box("el_near", 300)] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
const savedWhen = async (test) => {
  let document;
  for (let tries = 0; tries < 40; tries++) {
    document = (await api(maker, "GET", `/decks/${deck.id}`)).document;
    if (test(...document.slides)) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`not saved as expected: ${JSON.stringify(document.slides.map(({ elements: _, ...slide }) => slide))}`);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const element = (id) => page.locator(`[data-testid="slide-element"][data-element-id="${id}"]`);
  const add = async (which) => {
    await page.getByTestId("animation-add").click();
    await page.getByTestId(`animation-add-${which}`).click();
  };
  const stage = '[data-testid="deck-player-stage"]';
  const at = (slideId, step) => page.waitForFunction(([stage, slideId, step]) => {
    const node = document.querySelector(stage);
    return node?.getAttribute("data-slide-id") === slideId && (step === null || node.getAttribute("data-step") === step);
  }, [stage, slideId, step], { timeout: 5000 });
  const place = (id) => page.evaluate(([stage, id]) => document.querySelector(`${stage} [data-phase="in"] [data-depth="${id}"], ${stage} [data-phase="still"] [data-depth="${id}"]`)?.getBoundingClientRect().x, [stage, id]);
  const swayed = () => page.evaluate((stage) => getComputedStyle(document.querySelector(`${stage} [data-anim="el_box"] > [data-loop]`)).transform, stage);

  await step("signed in, the deck open on Animate", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("transition-section").waitFor();
  });

  await step("Count up, for a text with a number in it, from a number of one's choice", async () => {
    await element("el_plain").click();
    await page.getByTestId("animation-add").click();
    await page.getByTestId("animation-menu").waitFor();
    check("not offered without a number", (await page.getByTestId("animation-add-entrance-count").count()) === 0);
    await page.keyboard.press("Escape");
    await element("el_total").click();
    await add("entrance-count");
    await page.getByTestId("animation-count-from").fill("250");
    await savedWhen((one) => one.animations?.[0]?.effect === "count" && one.animations[0].amount === 250 && one.animations[0].duration === 1.6);
  });

  await step("a box that bounces in, then keeps swaying a lot: it takes no click", async () => {
    await element("el_box").click();
    await add("entrance-grow");
    await page.getByTestId("animation-bounce").check();
    await page.getByTestId("animation-start-with").click();
    await savedWhen((one) => one.animations?.[1]?.bounce === true && one.animations[1].duration === 0.9 && one.animations[1].start === "with");
    await add("loop-sway");
    await page.getByTestId("animation-strength-strong").click();
    await savedWhen((one) => one.animations?.[2]?.kind === "loop" && one.animations[2].amount === 2 && one.animations[2].start === "with");
    await add("emphasis-confetti");
    await savedWhen((one) => one.animations?.map((x) => x.effect).join() === "count,grow,sway,confetti");
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_one"]').getByTestId("slide-motion-clicks").getByText("2 clicks").waitFor();
  });

  await step("the next slide: the view swoops there, a box nearer than the rest", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_two"]').click();
    await page.getByTestId("transition-flight-swoop").click();
    await element("el_near").click();
    await page.getByTestId("depth-near").click();
    await savedWhen((_, two) => two.transition.flight === "swoop" && two.elements.find((one) => one.id === "el_near").depth === 0.6);
  });

  await step("played: the number runs up to what's written, the box keeps moving", async () => {
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_one"]').click();
    await page.getByTestId("deck-play").click();
    await at("sld_one", "0");
    await page.evaluate((stage) => {
      window.counted = [];
      const node = document.querySelector(`${stage} [data-anim="el_total"]`);
      new MutationObserver(() => window.counted.push(node.innerText.trim())).observe(node, { characterData: true, subtree: true });
    }, stage);
    await page.keyboard.press("ArrowRight");
    await at("sld_one", "1");
    await page.waitForFunction(() => window.counted.length > 3 && window.counted.at(-1) === "1,250 meals", null, { timeout: 6000 });
    const numbers = (await page.evaluate(() => window.counted)).map((one) => Number(one.replace(/\D/g, "")));
    check("from 250, only up", numbers[0] >= 250 && numbers[0] < 1250 && numbers.every((one, index) => index === 0 || one >= numbers[index - 1]), numbers.join());
    const first = await swayed();
    await page.waitForTimeout(500);
    check("still swaying", first !== (await swayed()), first);
  });

  await step("confetti falls, then is gone", async () => {
    await page.keyboard.press("ArrowRight");
    await at("sld_one", "2");
    await page.waitForFunction((stage) => document.querySelectorAll(`${stage} [data-confetti] > i`).length > 40, stage, { timeout: 3000 });
    await page.waitForFunction((stage) => !document.querySelector(`${stage} [data-confetti]`), stage, { timeout: 6000 });
  });

  await step("the flight: what's near is away from its place on the way, and in it once there", async () => {
    await page.keyboard.press("ArrowRight");
    await page.locator(`${stage} [data-phase="in"]`).waitFor({ state: "attached", timeout: 3000 });
    // Held a third of the way, whatever the machine's speed.
    const [away, turned] = await page.evaluate((stage) => {
      for (const animation of document.getAnimations()) {
        if (animation.effect.getTiming().iterations === Infinity) continue;
        animation.pause();
        animation.currentTime = 700;
      }
      const slide = document.querySelector(`${stage} [data-phase="in"]`);
      return [new DOMMatrix(getComputedStyle(slide.querySelector('[data-depth="el_near"]')).transform).e, new DOMMatrix(getComputedStyle(slide.querySelector("[data-canvas-world]")).transform).b];
    }, stage);
    check("farther along the way than its slide", away > 40, String(away));
    check("the view leans into its turn", Math.abs(turned) > 0.03, String(turned));
    await page.evaluate(() => document.getAnimations().forEach((animation) => animation.effect.getTiming().iterations !== Infinity && animation.finish()));
    await page.locator(`${stage} [data-phase="out"]`).waitFor({ state: "detached", timeout: 4000 });
    const [near, plain] = [await place("el_near"), await page.evaluate((stage) => document.querySelector(`${stage} [data-canvas-world]`).getBoundingClientRect().x, stage)];
    check("in its place", Math.abs(near - plain) < 1, `${near} ${plain}`);
    await page.keyboard.press("Escape");
  });

  await step("a thumbnail is still, and so is everything with reduced motion", async () => {
    const list = await page.evaluate(() => [...document.querySelectorAll('[data-testid="slide-list"] [data-loop]')].flatMap((node) => node.getAnimations()).length);
    check("nothing plays in the list", list === 0, String(list));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByTestId("slide-list-item").first().click();
    await page.getByTestId("deck-play").click();
    await at("sld_one", "0");
    await page.keyboard.press("ArrowRight");
    await at("sld_one", "1");
    await page.locator(stage).getByText("1,250 meals").waitFor();
    check("the box is there, still", (await swayed()) === "none", await swayed());
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

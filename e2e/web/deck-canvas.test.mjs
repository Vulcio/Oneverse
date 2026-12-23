// The canvas (issue #831): a deck's slides on one map, the view flying from one to the next. Next flies there,
// the going slide's background fading into the coming one's; with reduced motion it's a cut. In the editor,
// slides are moved, resized and turned on the map, and put back on the path; in Play, the whole canvas shows,
// and pressing a slide flies to it. On a screen's stage it plays as in Play (the same slide, DeckSlideView).
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, check, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck canvas");
const deck = await api(maker, "POST", "/decks", { name: `Canvas ${stamp}` });
const words = (id, text, color = "#ffffff") => ({ id, kind: "text", x: 460, y: 400, w: 1000, h: 280, size: 140, color, paragraphs: [{ align: "center", runs: [{ text }] }] });
const transition = { effect: "canvas", duration: 1.6 };
const slides = [
  { id: "sld_one", background: { color: "#ffffff" }, elements: [words("el_one", "Morning", "#101010")] },
  { id: "sld_two", background: { color: "#000000" }, transition, elements: [words("el_two", "Evening")] },
  { id: "sld_three", background: { color: "#203050" }, transition, elements: [words("el_three", "Night")], place: { x: 1.35, y: 0.3, scale: 0.2, turn: 90 } },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
const stored = async (slideId, until) => {
  for (let tries = 0; ; tries++) {
    const slide = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides.find((one) => one.id === slideId);
    if (until(slide) || tries === 20) return slide;
    await page.waitForTimeout(300);
  }
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = page.getByTestId("deck-player-stage");
  const on = (slideId) => page.waitForFunction((id) => document.querySelector('[data-testid="deck-player-stage"]')?.getAttribute("data-slide-id") === id, slideId);
  /** Where a slide's words are on the page: their middle, how wide, and how opaque their slide is. */
  const seen = (id) =>
    page.evaluate((id) => {
      const slide = document.querySelector(`[data-testid="deck-player-stage"] [data-slide-id="${id}"]`);
      const world = slide?.querySelector("[data-canvas-world]");
      const box = world?.firstElementChild?.getBoundingClientRect();
      return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, width: box.width, height: box.height, opacity: Number(getComputedStyle(world).opacity) } : null;
    }, id);

  await step("signed in, the deck playing", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-play").click();
    await on("sld_one");
  });

  await step("Next: the view backs off and flies to the next slide, the light blending", async () => {
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-phase="out"]').waitFor({ state: "attached", timeout: 3000 });
    // Held half way, whatever the machine's speed.
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = 800;
      }
    });
    const [going, coming] = [await seen("sld_one"), await seen("sld_two")];
    check("both slides seen from further away, one to the left, the other to the right", going.width < 700 && coming.width < 700 && going.x < 600 && coming.x > 800, JSON.stringify({ going, coming }));
    check("both there at once", going.opacity > 0.9 && coming.opacity > 0.9, JSON.stringify({ going, coming }));
    const ground = await page.evaluate(() => Number(getComputedStyle(document.querySelector("[data-canvas-ground]")).opacity));
    check("the old background half gone", ground > 0.3 && ground < 0.7, String(ground));
    await page.evaluate(() => document.getAnimations().forEach((animation) => animation.finish()));
    await stage.locator('[data-phase="out"]').waitFor({ state: "detached", timeout: 4000 });
    const there = await seen("sld_two");
    check("arrived: the slide as it's made", Math.abs(there.x - 700) < 2 && there.opacity === 1, JSON.stringify(there));
  });

  await step("a small, turned slide fills the screen, upright", async () => {
    await page.keyboard.press("ArrowRight");
    await on("sld_three");
    await stage.locator('[data-phase="out"]').waitFor({ state: "detached", timeout: 4000 });
    const there = await seen("sld_three");
    check("as big and level as the others", Math.abs(there.width - (1000 * 1400) / 1920) < 2 && there.width > there.height, JSON.stringify(there));
  });

  await step("O shows the whole canvas; a slide pressed is flown to", async () => {
    await page.keyboard.press("o");
    await page.locator('[data-testid="deck-player-overview"][data-at="all"]').waitFor();
    await page.waitForTimeout(1000);
    check("every slide is there", (await page.getByTestId("overview-slide").count()) === 3);
    await page.locator('[data-testid="overview-slide"][data-slide-id="sld_one"]').click();
    await on("sld_one");
    await page.getByTestId("deck-player-overview").waitFor({ state: "detached" });
    await page.keyboard.press("o");
    await page.locator('[data-testid="deck-player-overview"][data-at="all"]').waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player-overview").waitFor({ state: "detached" });
    check("Escape goes back to the slide, still playing", (await stage.getAttribute("data-slide-id")) === "sld_one");
  });

  await step("reduced motion: a cut", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("ArrowRight");
    await on("sld_two");
    const out = stage.locator('[data-phase="out"] [data-canvas-world]');
    check("the slide going isn't seen", (await out.count()) === 0 || !(await out.isVisible()));
    check("the coming one is in place at once", Math.abs((await seen("sld_two")).x - 700) < 2);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  const card = (id) => page.locator(`[data-testid="canvas-slide"][data-slide-id="${id}"]`);
  const dragBy = async (locator, dx, dy) => {
    const box = await locator.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 3 });
    await page.mouse.move(x + dx, y + dy, { steps: 3 });
    await page.mouse.up();
  };

  await step("the editor's map, opened from the transition: a slide dragged gets its own place", async () => {
    await page.locator('[data-testid="slide-list-item"]').nth(1).click();
    await page.getByTestId("panel-tab-animate").click();
    await page.getByTestId("canvas-open").click();
    await card("sld_two").waitFor();
    await dragBy(card("sld_two"), 60, 170);
    const slide = await stored("sld_two", (one) => !!one.place);
    check("saved where it was dropped", slide.place?.x > 1.4 && slide.place.y > 0.3 && slide.place.scale === 1, JSON.stringify(slide.place));
    check("the first stays on the path", !(await stored("sld_one", () => true)).place);
  });

  await step("resized by its corner, turned by its handle, all in one undo each", async () => {
    await page.getByTestId("canvas-fit").click();
    await dragBy(page.getByTestId("canvas-resize"), 60, 34);
    let slide = await stored("sld_two", (one) => one.place?.scale > 1);
    check("bigger", slide.place.scale > 1.1, JSON.stringify(slide.place));
    await dragBy(page.getByTestId("canvas-turn"), 120, 60);
    slide = await stored("sld_two", (one) => one.place?.turn > 5);
    check("turned", slide.place.turn > 5 && slide.place.turn < 90, JSON.stringify(slide.place));
    await page.getByTestId("undo").click();
    slide = await stored("sld_two", (one) => one.place?.turn === 0);
    check("undone at once, its size kept", slide.place.turn === 0 && slide.place.scale > 1.1, JSON.stringify(slide.place));
  });

  await step("the arrows move it, Back on the path puts it back, Enter opens it", async () => {
    const x = (await stored("sld_two", () => true)).place.x;
    await card("sld_two").focus();
    await page.keyboard.press("Shift+ArrowRight");
    const slide = await stored("sld_two", (one) => one.place.x > x);
    check("a quarter of a slide", Math.abs(slide.place.x - x - 0.25) < 0.002, JSON.stringify(slide.place));
    await page.getByTestId("canvas-reset").click();
    check("no place of its own", !(await stored("sld_two", (one) => !one.place)).place);
    await card("sld_three").focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("stage-caption").filter({ hasText: "3" }).waitFor();
  });

  await step("Fly to every slide gives them the transition, and Preview plays it", async () => {
    await page.getByTestId("transition-fade").click();
    await page.getByTestId("view-canvas").click();
    await page.getByTestId("canvas-fly-all").click();
    await page.getByTestId("canvas-fly-all").waitFor({ state: "detached" });
    check("the third too", (await stored("sld_three", (one) => one.transition?.effect === "canvas")).transition.duration === 1.6);
    await page.getByTestId("view-single").click();
    await page.getByTestId("animate-preview").click();
    await page.getByTestId("animate-preview-stage").locator('[data-phase="out"][data-slide-id="sld_two"]').waitFor({ state: "attached", timeout: 3000 });
    await page.getByTestId("animate-preview-stage").waitFor({ state: "detached", timeout: 8000 });
  });

  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}
finish();

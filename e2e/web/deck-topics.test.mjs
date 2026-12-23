// Topics on the canvas (issue #858). Laid out by topic, a deck's sections are frames on the editor's map:
// dragged, their slides go with them; a cover stands for a topic's slides on the overview, a slide of its own
// that shows the whole canvas. In Play and on the operator's console a topic pressed there is flown to, and
// a flight passes the slides near its way; a small slide on a big one is seen on it. No page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, WEB, api, call, check, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck topics");
const deck = await api(maker, "POST", "/decks", { name: `Topics ${stamp}` });
const words = (id, text, color) => ({ id: `el_${id}`, kind: "text", x: 300, y: 380, w: 1320, h: 300, size: 150, color, paragraphs: [{ align: "center", runs: [{ text }] }] });
const slide = (id, text, section, background, color = "#ffffff") => ({ id: `sld_${id}`, section: `dsec_${section}`, background: { color: background }, transition: { effect: "canvas", duration: 1.6 }, elements: [words(id, text, color)] });
const slides = [
  slide("welcome", "Welcome", "sunday", "#f4f4f1", "#23262d"),
  slide("songs", "The songs", "sunday", "#dfe5e6", "#23262d"),
  slide("detail", "Verse two", "sunday", "#ffffff", "#23262d"),
  slide("kids", "Children", "week", "#48606b"),
  slide("youth", "Youth night", "week", "#3b4f5c"),
  slide("camp", "Summer camp", "ahead", "#272c3a"),
  slide("thanks", "Thank you", "ahead", "#181b24"),
];
const sections = [
  { id: "dsec_sunday", name: "This Sunday" },
  { id: "dsec_week", name: "This week" },
  { id: "dsec_ahead", name: "Coming up" },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides, sections } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
const stored = async (until) => {
  for (let tries = 0; ; tries++) {
    const { document } = await api(maker, "GET", `/decks/${deck.id}`);
    if (until(document) || tries === 25) return document;
    await page.waitForTimeout(300);
  }
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const topic = (id) => page.locator(`[data-testid="canvas-topic"][data-topic-id="dsec_${id}"]`);
  const card = (id) => page.locator(`[data-testid="canvas-slide"][data-slide-id="sld_${id}"]`);
  const stage = page.getByTestId("deck-player-stage");
  const on = (id) => page.waitForFunction((id) => document.querySelector('[data-testid="deck-player-stage"]')?.getAttribute("data-slide-id") === id, id);
  const settled = () => stage.locator('[data-phase="out"]').waitFor({ state: "detached", timeout: 5000 });

  await step("signed in, the canvas: one path, then laid out by topic", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("view-canvas").click();
    await card("welcome").waitFor();
    check("no topics on one path", (await page.getByTestId("canvas-topic").count()) === 0);
    await page.getByTestId("canvas-layout").click();
    await page.getByTestId("layout-board").click();
    await page.keyboard.press("Escape");
    await topic("ahead").waitFor();
    check("a frame a section", (await page.getByTestId("canvas-topic").count()) === 3);
    check("saved", (await stored((one) => one.canvas)).canvas?.layout === "board");
  });

  await step("a topic dragged takes its slides with it, in one undo", async () => {
    const before = await card("kids").getAttribute("data-place");
    const frame = await topic("week").boundingBox();
    // Its corner: the slides cover its middle.
    await page.mouse.move(frame.x + 3, frame.y + 3);
    await page.mouse.down();
    await page.mouse.move(frame.x + 30, frame.y + 60, { steps: 4 });
    await page.mouse.move(frame.x + 43, frame.y + 93, { steps: 4 });
    await page.mouse.up();
    const document = await stored((one) => one.sections[1].place);
    check("the topic's place is kept", !!document.sections[1].place, JSON.stringify(document.sections));
    check("its slides have none of their own", document.slides.every((one) => !one.place));
    const after = await card("kids").getAttribute("data-place");
    check("and they moved", after !== before, `${before} -> ${after}`);
    await page.getByTestId("canvas-reset").click();
    check("back in the layout", !(await stored((one) => !one.sections[1].place)).sections[1].place);
    await page.getByTestId("undo").click();
    await page.getByTestId("undo").click();
    await page.waitForFunction((place) => document.querySelector('[data-testid="canvas-slide"][data-slide-id="sld_kids"]')?.getAttribute("data-place") === place, before);
  });

  await step("a cover for a topic, and overviews at the start and between topics", async () => {
    await topic("week").focus();
    await page.getByTestId("canvas-cover").click();
    await page.getByTestId("canvas-cover-color").evaluate((input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "#7a5c49");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.keyboard.press("Escape");
    await page.getByTestId("canvas-overview-menu").click();
    await page.getByTestId("canvas-overview-between").click();
    await page.getByTestId("canvas-overview-menu").click();
    await page.getByTestId("canvas-overview-first").click();
    const document = await stored((one) => one.slides.filter((slide) => slide.overview).length === 3);
    check("in the order", document.slides.map((one) => (one.overview ? "o" : one.id.slice(4, 6))).join(" ") === "o we so de o ki yo o ca th", document.slides.map((one) => one.id).join(" "));
    check("the cover is kept", document.sections[1].cover?.color === "#7a5c49", JSON.stringify(document.sections[1]));
    check("overviews aren't on the map", (await page.getByTestId("canvas-slide").count()) === 7);
  });

  await step("a slide made small on another is a detail of it", async () => {
    const { document } = await api(maker, "GET", `/decks/${deck.id}`);
    const place = (await card("songs").getAttribute("data-place")).split(" ").map(Number);
    document.slides.find((one) => one.id === "sld_detail").place = { x: place[0], y: place[1] + place[2] * 0.3, scale: place[2] * 0.12, turn: 0 };
    const answer = await call(maker, "PATCH", `/decks/${deck.id}`, { document });
    check("saved", answer.status === 200, JSON.stringify(answer.body).slice(0, 200));
    await page.reload();
    await page.getByTestId("slide-list").waitFor();
  });

  await step("Play: the overview shows the topics, one pressed is flown to", async () => {
    await page.getByTestId("deck-play").click();
    await stage.getByTestId("topic-cover").waitFor();
    check("one topic is covered, its name on it", (await stage.getByTestId("topic-cover").allInnerTexts()).join() === "This week");
    check("the others are named", (await stage.getByTestId("topic-name").allInnerTexts()).sort().join() === "Coming up,This Sunday", (await stage.getByTestId("topic-name").allInnerTexts()).join());
    await stage.locator('[data-testid="overview-topic"][data-slide-id="sld_kids"]').click();
    await on("sld_kids");
    await settled();
  });

  await step("a flight passes the slides near its way, gone once there", async () => {
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await on("sld_welcome");
    await settled();
    await page.keyboard.press("ArrowRight");
    await on("sld_songs");
    await settled();
    check("the detail is seen on the slide", (await stage.locator('[data-canvas-around="on"]').count()) > 0);
    await page.keyboard.press("ArrowRight");
    await stage.locator('[data-phase="out"]').waitFor({ state: "attached", timeout: 3000 });
    await page.evaluate(() => document.getAnimations().forEach((one) => (one.pause(), (one.currentTime = 700))));
    await page.evaluate(() => document.getAnimations().forEach((one) => one.finish()));
    await on("sld_detail");
    await settled();
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("the console: Canvas shows it all, a topic pressed is presented", async () => {
    const set = await api(maker, "POST", "/setlists", { name: `Topics night ${stamp}` });
    await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
    await page.goto(`${WEB}/sets/${set.id}/operate`);
    await page.waitForURL(`${WEB}/sets/${set.id}/operate`);
    await page.getByTestId("operator-tab-slides").click();
    const tiles = page.getByTestId("operator-slide");
    await tiles.nth(9).waitFor();
    await page.getByTestId("operator-take-shared").click();
    await page.locator('[data-testid="operator-control"][data-control="shared"]').waitFor();
    await tiles.nth(1).click();
    await tiles.nth(1).and(page.locator('[aria-current="true"]')).waitFor();
    await page.getByTestId("operator-canvas").click();
    const links = page.getByTestId("operator-links");
    await links.locator('[data-testid="overview-topic"][data-slide-id="sld_kids"]').click();
    await tiles.nth(5).and(page.locator('[aria-current="true"]')).waitFor({ timeout: 10000 });
  });

  await step("back to one path: what was placed by hand goes, after a question", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("view-canvas").click();
    await topic("week").waitFor();
    await page.getByTestId("canvas-layout").click();
    await page.getByTestId("layout-path").click();
    await page.getByTestId("canvas-lay-out").click();
    await topic("week").waitFor({ state: "detached" });
    const document = await stored((one) => !one.canvas);
    check("no topics, no places", !document.canvas && document.slides.every((one) => !one.place));
  });

  await step("a new presentation from a layout: a topic a line, on its light", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.getByTestId("new-deck").click();
    await page.getByTestId("new-deck-name").fill(`Fly ${stamp}`);
    await page.getByTestId("layout-center").click();
    check("not without topics", await page.getByTestId("new-deck-create").isDisabled());
    await page.getByTestId("new-deck-topics").fill("Grace\nGiven\nReceived\nShared\nKept");
    await page.getByTestId("new-deck-create").click();
    await page.waitForURL(/decks\/(?!$)[^/]+$/);
    await page.getByTestId("slide-list").waitFor();
    const id = new URL(page.url()).pathname.split("/").at(-1);
    const read = async () => (await api(maker, "GET", `/decks/${id}`)).document;
    const made = await read();
    check("five topics around a centre", made.canvas?.layout === "center" && made.sections.length === 5 && made.slides.length === 5, JSON.stringify(made.canvas));
    check("from bright to dark and back", made.slides[0].background.color === made.slides[4].background.color && made.slides[2].background.color !== made.slides[0].background.color);
    await page.getByTestId("view-canvas").click();
    await page.getByTestId("canvas-topic").nth(4).waitFor();
    // Swapped as many times as one likes: nothing on the slides changes, and nothing asks.
    for (const layout of ["journey", "dive", "timeline", "branches", "board"]) {
      await page.getByTestId("canvas-layout").click();
      await page.getByTestId(`layout-${layout}`).click();
      await page.locator(`[data-testid="layout-${layout}"][aria-pressed="true"]`).waitFor();
      await page.keyboard.press("Escape");
    }
    await page.getByTestId("canvas-light").click();
    await page.getByTestId("light-dark").click();
    let document;
    for (let tries = 0; tries < 25; tries++) {
      document = await read();
      if (document.canvas.layout === "board" && new Set(document.slides.map((one) => one.background.color)).size === 1) break;
      await page.waitForTimeout(300);
    }
    check("one dark light behind them all", new Set(document.slides.map((one) => one.background.color)).size === 1 && document.canvas.layout === "board");
    check("their words now light", document.slides.every((one) => parseInt(one.elements[0].color.slice(1, 3), 16) > 150), document.slides.map((one) => one.elements[0].color).join());
  });

  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}
finish();

// Oneverse Slides' editor (issue #648): things put on a slide (text, a rectangle, an arrow, a picture),
// moved onto the slide's middle by a guide, resized and turned by their handles, a line's end dragged,
// words typed on the slide and made bold, a shape's look changed in the panel, undone and redone, the
// keys (duplicate, copy and paste, nudge, delete, select all), the stacking order, a frame dragged round
// several; a picture cropped by hand; two fingers on a touch screen; grouping and lining up; the bar on one line; a team's deck in its brand kit (its colours in the pickers, its headings' font, its logo); every
// change saved; no page errors.
import { chromium } from "playwright";
import sharp from "sharp";
import { API, ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides editor");
const deck = await api(maker, "POST", "/decks", { name: `Editor ${stamp}` });
// A team with a brand kit: a colour, a headings font and a logo.
const team = await api(maker, "POST", "/teams", { name: `Editor team ${stamp}` });
const brand = await api(maker, "POST", "/brands", { name: `Editor brand ${stamp}`, teamId: team.id });
await api(maker, "PATCH", `/brands/${brand.id}`, { colors: [{ id: "primary", name: "Primary", light: "#112233", dark: "#ff0055" }], fonts: { heading: { family: "elegant" } } });
{
  const form = new FormData();
  form.append("file", new Blob([await sharp({ create: { width: 60, height: 20, channels: 3, background: "#ff0055" } }).png().toBuffer()], { type: "image/png" }), "logo.png");
  const res = await fetch(`${API}/brands/${brand.id}/assets?kind=logo`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  if (res.status !== 201) throw new Error(`logo: ${res.status}`);
}
const teamDeck = await api(maker, "POST", "/decks", { name: `Team editor ${stamp}`, teamId: team.id });

const tmp = `/tmp/slides-editor-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
await sharp({ create: { width: 40, height: 20, channels: 3, background: "#ff8800" } }).png().toFile(`${tmp}/orange.png`);

/** The slide as saved, once the page says it's saved. */
async function saved() {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  const current = await api(maker, "GET", `/decks/${deck.id}`);
  return current.document.slides[0];
}
const element = (id) => page.locator(`[data-testid="slide-element"][data-element-id="${id}"]`);
/** Where a canvas point is on the page: the stage is 1920 canvas units wide. */
async function screenAt(x, y) {
  const box = await page.getByTestId("deck-stage").boundingBox();
  const scale = box.width / 1920;
  return [box.x + x * scale, box.y + y * scale];
}
async function dragBy(locator, dx, dy, { shift = false } = {}) {
  const box = await locator.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  if (shift) await page.keyboard.down("Shift");
  // In steps, as a hand would.
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  if (shift) await page.keyboard.up("Shift");
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  // The panel in Advanced mode, every value shown (issue #690).
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let rect;

  await step("signed in, a blank slide to work on", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-blank-slide").click();
    await page.getByTestId("insert-bar").waitFor();
  });

  await step("a rectangle put on the slide, chosen, its look in the panel", async () => {
    await page.getByTestId("insert-rect").click();
    const slide = await saved();
    rect = slide.elements[0];
    if (slide.elements.length !== 1 || rect.kind !== "shape" || rect.shape !== "rect" || !rect.fill) throw new Error(JSON.stringify(slide.elements));
    if ((await element(rect.id).getAttribute("data-selected")) !== "true") throw new Error("not chosen");
    await page.getByTestId("element-panel").getByText("Rectangle", { exact: true }).waitFor();
  });

  await step("dragged near the slide's middle: a guide shows, and it lands on the middle", async () => {
    const box = await element(rect.id).boundingBox();
    const scale = (await page.getByTestId("deck-stage").boundingBox()).width / 1920;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    // It starts on the middle: dragged away, then back to a few units off it, it snaps onto it.
    await page.mouse.move(x + 120 * scale, y, { steps: 5 });
    await page.mouse.move(x + 3 * scale, y + 2 * scale, { steps: 5 });
    await page.getByTestId("snap-guide").first().waitFor();
    await page.mouse.up();
    await page.getByTestId("snap-guide").first().waitFor({ state: "detached" });
    const moved = (await saved()).elements[0];
    if (moved.x + moved.w / 2 !== 960 || moved.y + moved.h / 2 !== 540) throw new Error(JSON.stringify(moved));
  });

  await step("resized by its corner, then turned by its handle", async () => {
    const scale = (await page.getByTestId("deck-stage").boundingBox()).width / 1920;
    await dragBy(page.locator('[data-testid="resize-handle"][data-handle="1,1"]'), 100 * scale, 50 * scale);
    let shape = (await saved()).elements[0];
    if (Math.round(shape.w) !== rect.w + 100 || Math.round(shape.h) !== rect.h + 50 || shape.x !== 960 - rect.w / 2) throw new Error(JSON.stringify(shape));
    // The turn handle dragged round to the right of the middle: a quarter turn.
    const [cx, cy] = await screenAt(shape.x + shape.w / 2, shape.y + shape.h / 2);
    const handle = await page.getByTestId("turn-handle").boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(cx + 100, cy - 100, { steps: 5 });
    await page.mouse.move(cx + 200, cy + 1, { steps: 5 });
    await page.mouse.up();
    shape = (await saved()).elements[0];
    if (shape.rotate !== 90) throw new Error(JSON.stringify(shape));
    rect = shape;
  });

  await step("undone, the turn goes; redone, it's back", async () => {
    await page.getByTestId("undo").click();
    let shape = (await saved()).elements[0];
    if (shape.rotate) throw new Error(JSON.stringify(shape));
    await page.getByTestId("redo").click();
    shape = (await saved()).elements[0];
    if (shape.rotate !== 90) throw new Error(JSON.stringify(shape));
    // The keys do the same.
    await page.keyboard.press("ControlOrMeta+z");
    if ((await saved()).elements[0].rotate) throw new Error("Ctrl Z");
    await page.keyboard.press("ControlOrMeta+Shift+z");
    if ((await saved()).elements[0].rotate !== 90) throw new Error("Ctrl Shift Z");
  });

  await step("its look changed in the panel: no fill, a dotted line", async () => {
    await page.getByTestId("shape-fill-none").click();
    await page.getByTestId("shape-stroke").fill("#00ff00");
    await page.getByTestId("shape-stroke-width").fill("8");
    await page.getByTestId("shape-dash").selectOption("dot");
    const shape = (await saved()).elements[0];
    if (shape.fill || shape.stroke !== "#00ff00" || shape.strokeWidth !== 8 || shape.dash !== "dot") throw new Error(JSON.stringify(shape));
  });

  await step("given a shadow, drawn on the slide; then its own strength; then none (issue #846)", async () => {
    await page.getByTestId("element-shadow").selectOption("lifted");
    if (JSON.stringify((await saved()).elements[0].shadow) !== '{"color":"#000000","alpha":0.35,"blur":48,"x":0,"y":24}') throw new Error(JSON.stringify((await saved()).elements[0].shadow));
    const drawn = await page.getByTestId("deck-stage").locator("[data-shadow]").first().evaluate((node) => getComputedStyle(node).filter);
    if (!/drop-shadow\(rgba\(0, 0, 0, 0\.3\d*\) 0px 24px 48px\)/.test(drawn)) throw new Error(drawn);
    await page.getByTestId("shadow-alpha").fill("80");
    if ((await saved()).elements[0].shadow.alpha !== 0.8 || (await page.getByTestId("element-shadow").inputValue()) !== "own") throw new Error("its own strength");
    await page.getByTestId("element-shadow").selectOption("none");
    if ((await saved()).elements[0].shadow) throw new Error("still has one");
  });

  await step("words typed on the slide, one made bold", async () => {
    await page.getByTestId("insert-text").click();
    const editor = page.getByTestId("text-editor");
    await editor.waitFor();
    // Typed into at once, the caret in it.
    await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "text-editor");
    await page.keyboard.type("Hello ");
    // Bold from the panel's button for the next word, then off again by its key.
    await page.getByTestId("text-bold").click();
    await page.locator('[data-testid="text-bold"][aria-pressed="true"]').waitFor();
    await page.keyboard.type("world");
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Second line");
    await page.keyboard.press("Escape");
    await editor.waitFor({ state: "detached" });
    const text = (await saved()).elements.find((one) => one.kind === "text");
    const [first, second] = text.paragraphs;
    if (first.runs.map((run) => `${run.text}${run.bold ? "*" : ""}`).join("|") !== "Hello |world*" || second.runs[0].text !== "Second line") throw new Error(JSON.stringify(text.paragraphs));
    await page.getByTestId("deck-stage").getByText("Second line").waitFor();
    // Up out of the rectangle's way.
    await page.getByTestId("element-y").fill("80");
    if ((await saved()).elements.find((one) => one.kind === "text").y !== 80) throw new Error("not moved up");
  });

  await step("an arrow: its end dragged, its start given a dot", async () => {
    await page.getByTestId("insert-arrow").click();
    let line = (await saved()).elements.at(-1);
    if (line.shape !== "line" || line.end?.kind !== "triangle") throw new Error(JSON.stringify(line));
    const scale = (await page.getByTestId("deck-stage").boundingBox()).width / 1920;
    await dragBy(page.locator('[data-testid="line-end"][data-end="end"]'), 0, 200 * scale);
    line = (await saved()).elements.at(-1);
    if (Math.round(line.h) !== 200 || line.flip) throw new Error(JSON.stringify(line));
    await page.getByTestId("line-start").selectOption("oval");
    line = (await saved()).elements.at(-1);
    if (line.start?.kind !== "oval") throw new Error(JSON.stringify(line));
  });

  await step("the keys: duplicate, nudge, copy and paste, delete", async () => {
    await element(rect.id).click();
    await page.keyboard.press("ControlOrMeta+d");
    let slide = await saved();
    if (slide.elements.length !== 4) throw new Error(JSON.stringify(slide.elements));
    const copy = slide.elements.at(-1);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    slide = await saved();
    const nudged = slide.elements.find((one) => one.id === copy.id);
    if (nudged.x !== copy.x + 1 || nudged.y !== copy.y + 10) throw new Error(JSON.stringify(nudged));
    await page.keyboard.press("ControlOrMeta+c");
    await page.keyboard.press("ControlOrMeta+v");
    slide = await saved();
    if (slide.elements.length !== 5) throw new Error(JSON.stringify(slide.elements));
    await page.keyboard.press("Delete");
    slide = await saved();
    if (slide.elements.length !== 4) throw new Error(JSON.stringify(slide.elements));
    await page.keyboard.press("Escape");
    await page.getByTestId("slide-panel").waitFor();
  });

  await step("sent to the back: first in the stack", async () => {
    // By its corner: its copy, nudged, lies over the rest of it.
    await element(rect.id).click({ position: { x: 4, y: 4 } });
    await page.getByTestId("arrange-back").click();
    let slide = await saved();
    if (slide.elements[0].id !== rect.id) throw new Error(slide.elements.map((one) => one.id).join());
    await page.keyboard.press("ControlOrMeta+Shift+BracketRight");
    slide = await saved();
    if (slide.elements.at(-1).id !== rect.id) throw new Error(slide.elements.map((one) => one.id).join());
  });

  await step("a frame dragged round everything chooses it all; so does Ctrl A", async () => {
    await page.keyboard.press("Escape");
    const [x1, y1] = await screenAt(5, 5);
    const [x2, y2] = await screenAt(1915, 1075);
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps: 8 });
    await page.mouse.up();
    await page.getByTestId("element-panel").getByText("4 elements chosen").waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.getByTestId("element-panel").getByText("4 elements chosen").waitFor();
    await page.keyboard.press("Escape");
  });

  await step("a picture put on the slide, its own shape kept", async () => {
    await page.getByTestId("insert-picture-file").setInputFiles(`${tmp}/orange.png`);
    await page.getByTestId("deck-stage").locator("img").waitFor();
    const picture = (await saved()).elements.at(-1);
    if (picture.kind !== "picture" || Math.round(picture.w / picture.h) !== 2) throw new Error(JSON.stringify(picture));
  });

  await step("the picture cropped by hand: its left quarter cut off, the rest where it was", async () => {
    const before = (await saved()).elements.at(-1);
    await element(before.id).dblclick();
    await page.getByTestId("crop-view").waitFor();
    if ((await page.getByTestId("picture-crop").getAttribute("data-state")) !== "on") throw new Error("not cropping");
    const scale = (await page.getByTestId("deck-stage").boundingBox()).width / 1920;
    await dragBy(page.locator('[data-testid="crop-handle"][data-handle="-1,0"]'), (before.w / 4) * scale, 0);
    await page.keyboard.press("Enter");
    await page.getByTestId("crop-view").waitFor({ state: "detached" });
    const after = (await saved()).elements.at(-1);
    if (after.fit !== "fill" || Math.abs(after.crop.l - 0.25) > 0.02 || after.crop.r !== 0 || Math.abs(after.x - (before.x + before.w / 4)) > 3 || Math.abs(after.x + after.w - (before.x + before.w)) > 1) throw new Error(JSON.stringify(after));
    // Drawn wider than its box, its left quarter outside it: not squeezed into the box by the app's base styles.
    const drawn = await page.getByTestId("deck-stage").evaluate((stage) => [...stage.querySelectorAll("img")].filter((img) => img.style.left.startsWith("-")).map((img) => img.getBoundingClientRect().width / img.parentElement.getBoundingClientRect().width));
    if (!drawn.length || drawn.some((ratio) => Math.abs(ratio - 4 / 3) > 0.05)) throw new Error(`drawn ${JSON.stringify(drawn)}`);
  });

  await step("everything grouped: a click chooses the whole group, lined up on the slide as one, then ungrouped", async () => {
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.getByTestId("element-group").click();
    let slide = await saved();
    const group = slide.elements[0].group;
    if (!group || slide.elements.some((one) => one.group !== group)) throw new Error(JSON.stringify(slide.elements));
    await page.keyboard.press("Escape");
    await element(slide.elements.at(-1).id).click();
    await page.getByTestId("element-panel").getByText(`${slide.elements.length} elements chosen`).waitFor();
    await page.getByTestId("group-frame").waitFor();
    await page.getByTestId("align-top").click();
    await saved();
    const stage = await page.getByTestId("deck-stage").boundingBox();
    const frame = await page.getByTestId("group-frame").boundingBox();
    // The frame stands 4 pixels off what it frames.
    if (Math.abs(frame.y + 4 - stage.y) > 2) throw new Error(`group top ${frame.y} vs ${stage.y}`);
    await page.keyboard.press("ControlOrMeta+Shift+g");
    slide = await saved();
    if (slide.elements.some((one) => one.group)) throw new Error(JSON.stringify(slide.elements));
    await page.keyboard.press("Escape");
  });

  await step("on a touch screen: a tap chooses, two fingers spread grow it", async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, hasTouch: true, storageState: await page.context().storageState() });
    const touch = await context.newPage();
    touch.on("pageerror", (error) => errors.push(error.message));
    try {
      await touch.goto(`${SLIDES}/decks/${deck.id}`);
      const before = (await saved()).elements.find((one) => one.kind === "picture");
      const target = touch.locator(`[data-testid="slide-element"][data-element-id="${before.id}"]`);
      await target.tap();
      await touch.waitForFunction((id) => document.querySelector(`[data-element-id="${id}"]`)?.dataset.selected === "true", before.id);
      const box = await target.boundingBox();
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const cdp = await context.newCDPSession(touch);
      const fingers = (spread) => [
        { x: cx - spread, y: cy, id: 1 },
        { x: cx + spread, y: cy, id: 2 },
      ];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: fingers(20) });
      for (const spread of [25, 30, 35, 40]) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: fingers(spread) });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await touch.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
      await touch.waitForTimeout(800);
      await touch.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
      const after = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements.find((one) => one.id === before.id);
      // Twice as far apart: twice the size, round the same middle.
      if (Math.abs(after.w / before.w - 2) > 0.05 || Math.abs(after.x + after.w / 2 - (before.x + before.w / 2)) > 2) throw new Error(JSON.stringify({ before, after }));
    } finally {
      await context.close();
    }
    await page.reload();
    await page.getByTestId("insert-bar").waitFor();
  });

  await step("the deck's bar on one line, the toolbar at the foot of the stage; Import and Delete are under More", async () => {
    const name = await page.getByTestId("deck-name").boundingBox();
    const play = await page.getByTestId("deck-play").boundingBox();
    if (Math.abs(name.y + name.height / 2 - (play.y + play.height / 2)) > 4) throw new Error(`name at ${name.y}, Play at ${play.y}`);
    const stage = await page.getByTestId("deck-stage").boundingBox();
    const bar = await page.getByTestId("insert-bar").boundingBox();
    if (bar.y < stage.y + stage.height) throw new Error(`toolbar at ${bar.y}, over the stage ending at ${stage.y + stage.height}`);
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-import").waitFor();
    await page.getByTestId("deck-delete").waitFor();
    await page.keyboard.press("Escape");
  });

  await step("a team's deck takes the team's brand; one's own has none", async () => {
    if (teamDeck.brand?.id !== brand.id || teamDeck.brand.colors[0]?.dark !== "#ff0055" || teamDeck.brand.fonts.heading?.family !== "elegant" || teamDeck.brand.logos.length !== 1) throw new Error(JSON.stringify(teamDeck.brand));
    if (deck.brand !== null) throw new Error(JSON.stringify(deck.brand));
  });

  await step("in the brand kit: a title in its headings' font, a shape in its colour, its logo", async () => {
    await page.goto(`${SLIDES}/decks/${teamDeck.id}`);
    await page.getByTestId("rail-brand").click();
    if ((await page.getByTestId("deck-brand").inputValue()) !== brand.id) throw new Error("brand not chosen");
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-title-slide").click();
    await page.getByTestId("insert-rect").click();
    await page.getByTestId("shape-fill-brand-primary").click();
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="deck-stage"] [data-testid="deck-slide"] *')].some((element) => getComputedStyle(element).backgroundColor === "rgb(255, 0, 85)"));
    await page.getByTestId("insert-logo").click();
    await page.getByTestId("insert-logo-item").click();
    await page.locator('[data-testid="deck-stage"] img').waitFor();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const saved = await api(maker, "GET", `/decks/${teamDeck.id}`);
    const [title, shape, logo] = saved.document.slides[0].elements;
    if (title.font !== "brand:heading" || shape.fill !== "brand:primary" || logo.kind !== "picture" || !saved.files.some((file) => file.id === logo.file)) throw new Error(JSON.stringify(saved.document.slides[0].elements));
    // The title drawn in the brand's headings font (Playfair Display).
    const family = await page.getByTestId("deck-stage").getByText("Title").evaluate((element) => getComputedStyle(element.closest("[data-element]")).fontFamily);
    if (!family.includes("Playfair")) throw new Error(family);
  });

  await step("no brand: its colours fall back, the deck says none", async () => {
    // The logo is picked: away from it, the shape's look is no longer needed.
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-brand").selectOption("");
    await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid="deck-stage"] [data-testid="deck-slide"] *')].some((element) => getComputedStyle(element).backgroundColor === "rgb(255, 0, 85)"));
    const saved = await api(maker, "GET", `/decks/${teamDeck.id}`);
    if (saved.brand !== null) throw new Error(JSON.stringify(saved.brand));
  });

  await step("with something chosen on a slide, another slide opens from the list", async () => {
    await page.getByTestId("rail-slides").click();
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-title-slide").click();
    await page.getByTestId("slide-list-item").nth(1).waitFor();
    await page.getByTestId("slide-list-item").nth(0).click();
    await page.locator('[data-testid="slide-element"]').last().click();
    await page.getByTestId("element-panel").waitFor();
    await page.getByTestId("slide-list-item").nth(1).click();
    await page.getByTestId("element-panel").waitFor({ state: "detached" });
    await page.getByTestId("slide-background-color").waitFor();
  });

  await step("lines of smaller words are as high as their own words, shown and while typed in (issue #841)", async () => {
    const small = await api(maker, "POST", "/decks", { name: `Small words ${stamp}` });
    const lines = [{ runs: [{ text: "Big" }] }, { runs: [{ text: "Small", size: 20 }] }, { runs: [{ text: "Point", size: 20 }], list: "bullet" }];
    await api(maker, "PATCH", `/decks/${small.id}`, { document: { ...small.document, slides: [{ id: "sld_small", background: { color: "#ffffff" }, elements: [{ id: "el_words", kind: "text", x: 100, y: 100, w: 1200, h: 600, size: 100, paragraphs: lines }] }] } });
    await page.goto(`${SLIDES}/decks/${small.id}`);
    const heights = (box) => box.locator("p").evaluateAll((all) => all.map((one) => one.offsetHeight));
    const words = page.getByTestId("deck-stage").locator('[data-element="text"]').first();
    await words.waitFor();
    const shown = await heights(words);
    if (JSON.stringify(shown) !== "[120,24,24]") throw new Error(`shown ${shown}`);
    await page.locator('[data-element-id="el_words"]').dblclick();
    await page.getByTestId("text-editor").waitFor();
    const typed = await heights(page.getByTestId("text-editor"));
    if (JSON.stringify(typed) !== JSON.stringify(shown)) throw new Error(`typed ${typed}`);
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

// Oneverse Slides' editor (issue #648): things put on a slide (text, a rectangle, an arrow, a picture),
// moved onto the slide's middle by a guide, resized and turned by their handles, a line's end dragged,
// words typed on the slide and made bold, a shape's look changed in the panel, undone and redone, the
// keys (duplicate, copy and paste, nudge, delete, select all), the stacking order, a frame dragged round
// several; every change saved; no page errors.
import { chromium } from "playwright";
import sharp from "sharp";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides editor");
const deck = await api(maker, "POST", "/decks", { name: `Editor ${stamp}` });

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

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

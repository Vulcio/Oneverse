// Checking a PowerPoint import in Oneverse Slides (issues #683, #685): a line says how many slides came in
// and how many things there are to check, dots mark their slides; the panel beside the slide lists them. A
// font (its weights together) is tried on the slide itself, nothing saved until it's used everywhere, each
// weight kept; another kept, and not asked again; what wasn't brought in (charts) with the slides it was on,
// a picture put in one's place, the other marked; the deck's fonts from the "…" menu; no page errors.
import { unzipSync, zipSync } from "fflate";
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";
import { radarsAsSurfaces } from "../lib/pptx-charts.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Import summary");
const deck = await api(maker, "POST", "/decks", { name: `Summary ${stamp}` });

const tmp = `/tmp/import-summary-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
const first = pptx.addSlide();
first.addText("Welcome home", { x: 1, y: 1, w: 11, h: 1.5, fontSize: 54, fontFace: "Calibri" });
first.addText("Notices", { x: 1, y: 3, w: 11, h: 1, fontSize: 32, fontFace: "Avenir Next LT Pro" });
const second = pptx.addSlide();
second.addText("Giving", { x: 1, y: 0.5, w: 6, h: 1, fontSize: 40, fontFace: "Calibri" });
// A surface chart (made from a radar, below): a kind that isn't drawn, so left out.
second.addText("Bold", { x: 1, y: 2, w: 4, h: 1, fontSize: 40, fontFace: "Calibri Light" });
second.addChart(pptx.ChartType.radar, [{ name: "Gifts", labels: ["Jan", "Feb", "Mar"], values: [3, 5, 4] }], { x: 7, y: 3, w: 4, h: 3 });
const third = pptx.addSlide();
third.addText("Plans", { x: 1, y: 0.5, w: 6, h: 1, fontSize: 40, fontFace: "Lato" });
third.addChart(pptx.ChartType.radar, [{ name: "Plans", labels: ["Jan", "Feb", "Mar"], values: [1, 2, 3] }], { x: 1, y: 3, w: 4, h: 3 });
const files = unzipSync(new Uint8Array(await pptx.write({ outputType: "nodebuffer" })));
radarsAsSurfaces(files);
fs.writeFileSync(`${tmp}/notices.pptx`, zipSync(files));

const fontsOf = (document) => [...new Set(document.slides.flatMap((slide) => slide.elements.flatMap((element) => (element.kind === "text" ? [element.font, ...element.paragraphs.flatMap((paragraph) => paragraph.runs.map((run) => run.font))] : [])).filter(Boolean)))].sort();

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, a PowerPoint imported into the deck", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/notices.pptx`);
    await page.locator('[data-testid="deck-importing"][data-state="done"]').waitFor({ timeout: 60000 });
  });
  const item = (key) => page.locator(`[data-testid="check-item"][data-check="${key}"]`);
  const saved = async () => {
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    return (await api(maker, "GET", `/decks/${deck.id}`)).document;
  };
  const showing = (n) => page.getByTestId("slide-list-item").nth(n - 1).and(page.locator('[aria-current="true"]')).waitFor();

  await step("the line says what came in and how much to check, the slides are marked", async () => {
    await page.getByTestId("deck-importing").getByText("3 things to check").waitFor();
    if ((await page.getByTestId("slide-to-check").count()) !== 3) throw new Error(`${await page.getByTestId("slide-to-check").count()} marked`);
    await page.getByTestId("deck-import-review").click();
    await page.getByTestId("deck-importing").waitFor({ state: "detached" });
    if ((await page.getByTestId("check-count").innerText()) !== "3 to check") throw new Error(await page.getByTestId("check-count").innerText());
    await item("font:calibri").getByText("Font, on 2 slides").waitFor();
    await item("charts").getByText("Not brought in, on 2 slides").waitFor();
    if (await item("font:calibri light").count()) throw new Error("a weight listed as a font of its own");
  });

  const stage = page.getByTestId("deck-stage");
  const drawnIn = (words) => stage.getByText(words).first().evaluate((node) => getComputedStyle(node).fontFamily);
  await step("a font tried on the slide itself, nothing saved", async () => {
    await page.getByTestId("check-font").getByText("Screens draw Calibri with Carlito, made to the same widths").waitFor();
    await page.locator('[data-testid="check-font-choice"][data-font="Lato"]').click();
    await page.getByTestId("check-trying").getByText("Trying Lato, not saved yet").waitFor();
    if (!(await drawnIn("Welcome home")).startsWith("Lato")) throw new Error(await drawnIn("Welcome home"));
    await page.getByTestId("check-go-to").nth(1).click();
    await showing(2);
    if (!(await drawnIn("Bold")).startsWith('"Lato Light"')) throw new Error(await drawnIn("Bold"));
    if (!fontsOf(await saved()).includes("Calibri")) throw new Error("saved while tried");
  });

  await step("tried again, it's let go; used, it's everywhere, each weight kept", async () => {
    await page.locator('[data-testid="check-font-choice"][data-font="Lato"]').click();
    await page.getByTestId("check-trying").waitFor({ state: "detached" });
    if (!(await drawnIn("Giving")).startsWith("Calibri")) throw new Error(await drawnIn("Giving"));
    await page.locator('[data-testid="check-font-choice"][data-font="Lato"]').click();
    await page.getByTestId("check-font-use").getByText("Use Lato on 2 slides").click();
    await item("font:calibri").waitFor({ state: "detached" });
    const fonts = fontsOf(await saved());
    if (fonts.some((font) => /calibri/i.test(font)) || !fonts.includes("Lato") || !fonts.includes("Lato Light")) throw new Error(JSON.stringify(fonts));
  });

  await step("the next one shows on its slide; kept, it's off the list and stays off", async () => {
    await page.locator('[data-testid="check-font"][data-font="Avenir Next LT Pro"]').waitFor();
    await showing(1);
    await page.getByTestId("check-font-keep").getByText("Keep Nunito Sans").click();
    await item("font:avenir next lt pro").waitFor({ state: "detached" });
    await page.reload();
    await page.getByTestId("deck-importing").getByText("1 thing to check").waitFor();
    await page.getByTestId("deck-import-close").click();
    await page.getByTestId("deck-to-check").getByText("1 to check").click();
  });

  await step("a chart: a picture put in its place", async () => {
    await page.getByTestId("check-left-out").waitFor();
    await showing(2);
    await page.getByTestId("check-picture-file").waitFor({ state: "attached" });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("check-picture").click();
    await (await chooser).setFiles({ name: "chart.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64") });
    await item("charts").getByText("Not brought in, slide 3").waitFor({ timeout: 10000 });
    const last = (await saved()).slides[1].elements.at(-1);
    if (last?.kind !== "picture" || last.x < 960) throw new Error(JSON.stringify(last));
  });

  await step("the other: gone to, its place marked with a dashed box, undone like any change", async () => {
    await page.getByTestId("check-go-to").click();
    await showing(3);
    await page.getByTestId("check-mark").getByText("Mark the spot").click();
    await stage.getByText("A chart was here").waitFor();
    const added = (await saved()).slides[2].elements.slice(-2);
    if (added[0]?.kind !== "shape" || added[0].dash !== "dash" || added[1]?.kind !== "text" || !added[0].group || added[0].group !== added[1].group) throw new Error(JSON.stringify(added));
    await page.keyboard.press("Control+z");
    await stage.getByText("A chart was here").waitFor({ state: "detached" });
    await page.keyboard.press("Control+Shift+z");
    await stage.getByText("A chart was here").waitFor();
  });

  await step("nothing left: the import is over", async () => {
    await page.getByTestId("check-none").getByRole("button", { name: "Done" }).click();
    await page.getByTestId("check-panel").waitFor({ state: "detached" });
    await page.getByTestId("design-panel").waitFor();
    let over;
    for (let i = 0; i < 20 && !over; i++) {
      over = !(await api(maker, "GET", `/decks/${deck.id}`)).importing;
      if (!over) await page.waitForTimeout(200);
    }
    if (!over) throw new Error("the import wasn't closed");
  });

  await step("the deck's fonts from the menu, any time, the one kept too", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-fonts").click();
    await item("font:avenir next lt pro").waitFor();
    await page.getByTestId("check-close").click();
    await page.getByTestId("check-panel").waitFor({ state: "detached" });
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

// A PowerPoint import's summary in Oneverse Slides (issue #683): fonts screens draw with a stand-in
// listed with what draws them, one replaced everywhere from a short list by kind, one kept; what
// wasn't brought in (a chart) with the slide it was on, gone to, its place marked with a dashed box;
// a row dismissed; the deck's fonts from the "…" menu once the import is closed; no page errors.
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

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
// A radar chart: not drawn (columns, bars, lines and pies are), so left out.
second.addChart(pptx.ChartType.radar, [{ name: "Gifts", labels: ["Jan", "Feb", "Mar"], values: [3, 5, 4] }], { x: 7, y: 3, w: 4, h: 3 });
fs.writeFileSync(`${tmp}/notices.pptx`, await pptx.write({ outputType: "nodebuffer" }));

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
    await page.getByTestId("deck-import-summary").waitFor();
  });

  await step("the fonts drawn with another are listed with what draws them", async () => {
    const calibri = page.locator('[data-testid="import-font"][data-font="Calibri"]');
    await calibri.getByText("Drawn with Carlito, made to the same widths").waitFor();
    await calibri.getByTestId("import-go-to").nth(1).waitFor();
    await page.locator('[data-testid="import-font"][data-font="Avenir Next LT Pro"]').getByText("Drawn with Nunito Sans, which looks like it").waitFor();
    if (!(await page.getByTestId("deck-import-review").textContent()).includes("3 things to check")) throw new Error(await page.getByTestId("deck-import-review").textContent());
  });

  await step("a font replaced everywhere from the list, its own kind first", async () => {
    await page.locator('[data-testid="import-font"][data-font="Calibri"]').getByTestId("import-font-replace").click();
    const choices = page.getByTestId("import-font-choice");
    if ((await choices.first().getAttribute("data-font")) !== "Inter") throw new Error(await choices.first().getAttribute("data-font"));
    await page.locator('[data-testid="import-font-choice"][data-font="Lato"]').click();
    await page.locator('[data-testid="import-font"][data-font="Calibri"]').waitFor({ state: "detached" });
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const saved = await api(maker, "GET", `/decks/${deck.id}`);
    const fonts = fontsOf(saved.document);
    if (fonts.includes("Calibri") || !fonts.includes("Lato")) throw new Error(JSON.stringify(fonts));
  });

  await step("another kept: off the list, the deck as it was", async () => {
    await page.locator('[data-testid="import-font"][data-font="Avenir Next LT Pro"]').getByTestId("import-font-keep").click();
    await page.getByTestId("import-fonts").waitFor({ state: "detached" });
  });

  await step("the chart: its slide gone to, its place marked with a dashed box", async () => {
    const chart = page.getByTestId("import-left-charts");
    await chart.getByText("1 chart").waitFor();
    await chart.getByTestId("import-go-to").click();
    const deckNow = await api(maker, "GET", `/decks/${deck.id}`);
    const secondId = deckNow.document.slides[1].id;
    await page.locator(`[data-testid="slide-list-item"][data-slide-id="${secondId}"][aria-current="true"]`).waitFor();
    await chart.getByTestId("import-mark").click();
    await chart.getByTestId("import-marked").waitFor();
    await page.getByTestId("deck-stage").getByText("A chart was here").waitFor();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const saved = await api(maker, "GET", `/decks/${deck.id}`);
    const added = saved.document.slides[1].elements.slice(-2);
    if (added[0]?.kind !== "shape" || added[0].dash !== "dash" || added[1]?.kind !== "text" || !added[0].group || added[0].group !== added[1].group || added[0].x < 960) throw new Error(JSON.stringify(added));
  });

  await step("undone like any change", async () => {
    await page.keyboard.press("Control+z");
    await page.getByTestId("deck-stage").getByText("A chart was here").waitFor({ state: "detached" });
    await page.keyboard.press("Control+Shift+z");
    await page.getByTestId("deck-stage").getByText("A chart was here").waitFor();
  });

  await step("a row dismissed; the summary closed", async () => {
    await page.getByTestId("import-left-charts").getByTestId("import-dismiss").click();
    await page.getByTestId("deck-import-summary").waitFor({ state: "detached" });
    await page.getByTestId("deck-import-close").click();
    await page.getByTestId("deck-importing").waitFor({ state: "detached" });
  });

  await step("the deck's fonts from the menu, any time", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-fonts").click();
    await page.locator('[data-testid="import-font"][data-font="Avenir Next LT Pro"]').waitFor();
    await page.getByTestId("deck-import-close").click();
    await page.getByTestId("deck-importing").waitFor({ state: "detached" });
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

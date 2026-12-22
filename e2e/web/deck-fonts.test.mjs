// A PowerPoint's embedded fonts in Oneverse Slides (issue #718): a deck carrying a font (a real one, Silkscreen,
// SIL OFL, in an Embedded OpenType) brought in; its text drawn with that font in the editor, before any stand-in;
// the import summary lists only the font drawn with a stand-in (Calibri), not the one the deck carries; no page errors.
import { readFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";
import { embedFonts, eot } from "../lib/pptx-fonts.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck fonts");
const deck = await api(maker, "POST", "/decks", { name: `Fonts ${stamp}` });

const tmp = `/tmp/deck-fonts-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
const slide = pptx.addSlide();
slide.addText("Pixel words", { x: 1, y: 1, w: 11, h: 1.5, fontSize: 54, fontFace: "Silkscreen" });
slide.addText("Plain words", { x: 1, y: 3, w: 11, h: 1, fontSize: 32, fontFace: "Calibri" });
const files = unzipSync(new Uint8Array(await pptx.write({ outputType: "nodebuffer" })));
const silkscreen = readFileSync(new URL("../fixtures/fonts/Silkscreen-Regular.ttf", import.meta.url));
embedFonts(files, [{ family: "Silkscreen", data: eot(silkscreen, { xor: true }) }]);
fs.writeFileSync(`${tmp}/fonts.pptx`, zipSync(files));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, a PowerPoint carrying a font imported", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/fonts.pptx`);
    await page.locator('[data-testid="deck-importing"][data-state="done"]').waitFor({ timeout: 60000 });
  });

  await step("its text drawn with the font it carries", async () => {
    await page.getByTestId("deck-stage").getByText("Pixel words").waitFor();
    await page.waitForFunction(() => [...document.fonts].some((face) => face.family.replace(/"/g, "") === "Silkscreen" && face.status === "loaded"), null, { timeout: 15000 });
    // Silkscreen's capitals are far wider than any stand-in's: the words take the room only it gives them.
    const widths = await page.evaluate(() => {
      const canvas = document.createElement("canvas").getContext("2d");
      canvas.font = '54px "Silkscreen"';
      const own = canvas.measureText("Pixel words").width;
      canvas.font = "54px sans-serif";
      return { own, other: canvas.measureText("Pixel words").width };
    });
    if (!(widths.own > widths.other * 1.2)) throw new Error(JSON.stringify(widths));
  });

  await step("the summary lists only the font drawn with a stand-in", async () => {
    await page.getByTestId("deck-import-review").click();
    await page.locator('[data-testid="check-item"][data-check="font:calibri"]').waitFor();
    if (await page.locator('[data-testid="check-item"][data-check="font:silkscreen"]').count()) throw new Error("Silkscreen listed");
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

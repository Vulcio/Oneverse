// The height and width of a slide's lines (issue #863): in a paragraph of several sizes, each line as high as its own
// words, an empty one its break's; an exact height whatever the words' size; the same while typed in; a font that
// isn't free drawn as wide as it is; the exact height in the PowerPoint downloaded; no page errors.
import fs from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

const { strFromU8, unzipSync } = createRequire(new URL("../../apps/slides/package.json", import.meta.url))("fflate");

let page;
const step = stepper(() => page);
const maker = await user("Lines maker");
const deck = await api(maker, "POST", "/decks", { name: `Lines ${stamp}` });
const runs = [{ text: "Big\n", size: 80 }, { text: "\n", size: 24 }, { text: "usual" }];
const place = { x: 200, w: 1400, color: "#000000", size: 48 };
const slides = [
  {
    id: "sld_a",
    elements: [
      { id: "el_lines", kind: "text", ...place, y: 60, h: 700, paragraphs: [{ runs }, { runs, lineExact: 90 }, { runs: [{ text: "" }] }] },
      { id: "el_wide", kind: "text", ...place, y: 800, h: 100, font: "Verdana", paragraphs: [{ runs: [{ text: "As wide as Verdana" }] }] },
    ],
  },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const heights = (box) => box.locator("p").evaluateAll((all) => all.map((one) => one.offsetHeight));
  // 1.2 times 80, 24 and 48; three times 90; an empty paragraph's one line.
  const right = (found) => [182.4, 270, 57.6].every((height, index) => Math.abs(found[index] - height) <= 1.5);

  await step("signed in: each line as high as its own words, or exactly what its paragraph says", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    const box = page.getByTestId("deck-stage").locator('[data-element="text"]').first();
    await box.waitFor();
    const found = await heights(box);
    if (!right(found)) throw new Error(found.join());
  });

  await step("a font that isn't free is drawn as wide as it is", async () => {
    await page.waitForFunction(() => [...document.fonts].some((face) => face.family.replace(/"/g, "") === "Oneverse verdana" && face.status === "loaded"), null, { timeout: 15000 });
    const ratio = await page.evaluate(async () => {
      await document.fonts.load('100px "Noto Sans Variable"');
      const context = document.createElement("canvas").getContext("2d");
      const width = (family) => ((context.font = `100px "${family}"`), context.measureText("As wide as Verdana").width);
      return width("Oneverse verdana") / width("Noto Sans Variable");
    });
    if (Math.abs(ratio - 1.082) > 0.01) throw new Error(String(ratio));
  });

  await step("the same while typed in, and kept", async () => {
    await page.locator('[data-element-id="el_lines"]').dblclick({ position: { x: 20, y: 20 } });
    const editor = page.getByTestId("text-editor");
    await editor.waitFor();
    const found = await heights(editor);
    if (!right(found)) throw new Error(found.join());
    await editor.locator("p").nth(1).click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type("End");
    for (let tries = 0; ; tries++) {
      const [first, second, last] = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements[0].paragraphs;
      if (last.runs[0].text === "End") {
        if (JSON.stringify(first.runs) !== JSON.stringify(runs) || second.lineExact !== 90) throw new Error(JSON.stringify([first, second]));
        break;
      }
      if (tries > 40) throw new Error(JSON.stringify(last));
      await page.waitForTimeout(250);
    }
    await page.keyboard.press("Escape");
  });

  await step("downloaded as PowerPoint: the exact height in points", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    const xml = strFromU8(unzipSync(new Uint8Array(fs.readFileSync(await download.path())))["ppt/slides/slide1.xml"]);
    if (!xml.includes('<a:lnSpc><a:spcPts val="4500"/></a:lnSpc>')) throw new Error(xml.slice(0, 2000));
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

// Lists and tabs on a slide (issue #845): bullets and numbers of their own, from the number a list starts at, their
// words where the paragraph says; tabs stopping at their places; changed in the panel while typing, for the whole
// list; a picture as a bullet (issue #865); the same while typed in and on the slide; all of it in the PowerPoint
// downloaded, which comes back with its picture bullet; no page errors.
import fs from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import sharp from "sharp";
import { API, ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

const { strFromU8, unzipSync } = createRequire(new URL("../../apps/slides/package.json", import.meta.url))("fflate");

let page;
const step = stepper(() => page);
const maker = await user("Lists maker");
const deck = await api(maker, "POST", "/decks", { name: `Lists ${stamp}` });
const item = (text, look) => ({ runs: [{ text }], ...look });
const own = { list: "number", start: 4, indent: 120, firstLine: -60 };
const paragraphs = [
  item("Fourth", own),
  item("Under it", { list: "bullet", level: 1, indent: 200, firstLine: -50, marker: { char: "–", color: "#ff0000" } }),
  item("Fifth", own),
  { runs: [{ text: "Tea\t2" }, { text: "nd", script: "super" }, { text: "\tEnd" }], tabs: [{ at: 500 }, { at: 1000, align: "right" }], tabEvery: 144 },
];
const send = async (path, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const response = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  if (response.status !== 201) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return response.json();
};
const star = await send(`/decks/${deck.id}/files?kind=picture`, await sharp({ create: { width: 40, height: 40, channels: 3, background: "#ff8800" } }).png().toBuffer(), "image/png", "star.png");
const starred = { id: "el_star", kind: "text", x: 200, y: 850, w: 1400, h: 120, size: 48, color: "#000000", paragraphs: [item("Starred", { list: "bullet", indent: 60, firstLine: -60, marker: { file: star.id } })] };
const slides = [{ id: "sld_a", elements: [{ id: "el_list", kind: "text", x: 200, y: 200, w: 1400, h: 600, size: 48, color: "#000000", paragraphs }, starred] }];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
/** The box as saved, once `ready` says so. */
async function kept(ready) {
  for (let tries = 0; ; tries++) {
    const { document } = await api(maker, "GET", `/decks/${deck.id}`);
    const now = document.slides[0].elements[0].paragraphs;
    if (ready(now)) return now;
    if (tries > 40) throw new Error(`saved ${JSON.stringify(now)}`);
    await page.waitForTimeout(250);
  }
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const box = page.getByTestId("deck-stage").locator('[data-element="text"]').first();
  const lines = () => box.locator("p").allTextContents();

  await step("signed in: the numbers go on from 4 through the item under the first, with its own bullet", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await box.waitFor();
    const said = await lines();
    if (said.slice(0, 3).join("|") !== "4.Fourth|–Under it|5.Fifth") throw new Error(said.join("|"));
  });

  await step("words start where their paragraph says, and tabs stop at their places", async () => {
    await page.evaluate(() => document.fonts.ready);
    const at = await box.evaluate((node) => {
      const [first, , , tabbed] = node.querySelectorAll("p");
      const words = first.querySelectorAll(":scope > span")[1];
      const tabs = [...tabbed.querySelectorAll("[data-tab]")];
      return { words: words.offsetLeft, stops: [tabs[0].offsetLeft + tabs[0].offsetWidth, tabbed.lastElementChild.offsetLeft] };
    });
    if (Math.abs(at.words - 120) > 1 || Math.abs(at.stops[0] - 500) > 1 || Math.abs(at.stops[1] - 1000) > 2) throw new Error(JSON.stringify(at));
  });

  await step("typing in the list, its numbering and first number change for the whole list, and its markers stay as on the slide", async () => {
    await page.locator('[data-element-id="el_list"]').dblclick();
    const editor = page.getByTestId("text-editor");
    await editor.waitFor();
    await editor.locator("p").first().click();
    const markers = () => editor.locator("p").evaluateAll((all) => all.map((one) => one.getAttribute("data-marker")));
    if ((await markers()).join("|") !== "4.|–|5.|") throw new Error(`typing: ${await markers()}`);
    // Its tabs stop where they do on the slide, and still do as words before them grow.
    const stops = () => editor.locator("p").nth(3).evaluate((line) => [...line.querySelectorAll("[data-tab]")].map((tab) => tab.offsetLeft - line.offsetLeft + tab.offsetWidth));
    const right = async () => { const [first, second] = await stops(); return Math.abs(first - 500) <= 1 && second > 850 && second < 1000; };
    if (!(await right())) throw new Error(`tabs: ${await stops()}`);
    await editor.locator("p").nth(3).click({ position: { x: 5, y: 10 } });
    await page.keyboard.press("Home");
    await page.keyboard.type("Hot ");
    if (!(await right())) throw new Error(`tabs after typing: ${await stops()}`);
    const saying = await kept((all) => all[3].runs[0].text.startsWith("Hot "));
    if (saying[3].runs[0].text !== "Hot Tea\t2") throw new Error(JSON.stringify(saying[3]));
    await editor.locator("p").first().click();
    await page.getByTestId("list-numbering").selectOption("a)");
    await page.getByTestId("list-start").fill("2");
    if ((await markers()).join("|") !== "b)|–|c)|") throw new Error(`changed: ${await markers()}`);
    await editor.locator("p").nth(1).click();
    await page.getByTestId("list-bullet").selectOption("➢");
    const now = await kept((all) => all[1].marker?.char === "➢");
    if (now[0].numbering !== "a)" || now[2].start !== 2 || now[1].marker.color !== "#ff0000") throw new Error(JSON.stringify(now));
    await page.keyboard.press("Escape");
    if ((await lines()).slice(0, 3).join("|") !== "b)Fourth|➢Under it|c)Fifth") throw new Error((await lines()).join("|"));
  });

  await step("a picture as a bullet, on the slide and typed in, the picture chosen in the panel", async () => {
    const picture = page.getByTestId("deck-stage").locator('[data-element="text"]').nth(1).locator("p img");
    const drawn = await picture.evaluate((img) => ({ loaded: img.complete && img.naturalWidth, height: img.offsetHeight }));
    if (drawn.loaded !== 40 || drawn.height !== 36) throw new Error(JSON.stringify(drawn));
    await page.locator('[data-element-id="el_star"]').dblclick();
    const typed = page.getByTestId("text-editor").locator("p");
    const before = await typed.evaluate((one) => { const { content, height, backgroundImage } = getComputedStyle(one, "::before"); return { content, height, backgroundImage }; });
    if (before.content !== '""' || before.height !== "36px" || !before.backgroundImage.includes(star.id)) throw new Error(JSON.stringify(before));
    await typed.click();
    if ((await page.getByTestId("list-bullet").inputValue()) !== "picture") throw new Error("not shown in the panel");
    await page.keyboard.press("Escape");
  });

  let downloaded;
  await step("downloaded as PowerPoint: its indents, bullets, numbering, tabs and raised words", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    downloaded = fs.readFileSync(await download.path());
    const xml = strFromU8(unzipSync(new Uint8Array(downloaded))["ppt/slides/slide1.xml"]);
    for (const part of ['marL="762000" indent="-381000"', '<a:buAutoNum type="alphaLcParenR" startAt="2"/>', '<a:buClr><a:srgbClr val="FF0000"/></a:buClr>', '<a:buChar char="➢"/>', '<a:tab pos="3175000" algn="l"/><a:tab pos="6350000" algn="r"/>', 'baseline="30000"']) if (!xml.includes(part)) throw new Error(`no ${part}`);
    if (/[\ue0f0\ue0f1]/.test(xml)) throw new Error("a mark left in the words");
  });

  await step("brought back in, that PowerPoint keeps its picture bullet", async () => {
    const back = await api(maker, "POST", "/decks", { name: `Back ${stamp}` });
    await send(`/decks/${back.id}/import`, downloaded, "application/vnd.openxmlformats-officedocument.presentationml.presentation", "Lists.pptx");
    for (let tries = 0; ; tries++) {
      const now = await api(maker, "GET", `/decks/${back.id}`);
      const marker = now.document.slides[0]?.elements.find((one) => one.paragraphs?.[0].runs[0].text === "Starred")?.paragraphs[0].marker;
      if (now.files.some((file) => file.id === marker?.file && file.width === 40)) break;
      if (tries > 60) throw new Error(JSON.stringify([marker, now.importing, now.files]));
      await page.waitForTimeout(500);
    }
  });

  await step("another bullet chosen takes the picture off", async () => {
    await page.locator('[data-element-id="el_star"]').click();
    await page.getByTestId("list-bullet").selectOption("➢");
    for (let tries = 0; ; tries++) {
      const { marker } = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements[1].paragraphs[0];
      if (marker?.char === "➢" && !marker.file) break;
      if (tries > 40) throw new Error(JSON.stringify(marker));
      await page.waitForTimeout(250);
    }
    await page.keyboard.press("Escape");
  });

  await step("off the list, a paragraph is plain words again", async () => {
    await page.locator('[data-element-id="el_list"]').dblclick();
    await page.getByTestId("text-editor").locator("p").first().click();
    await page.getByTestId("text-numbers").click();
    const now = await kept((all) => !all[0].list);
    if (Object.keys(now[0]).join() !== "runs") throw new Error(JSON.stringify(now[0]));
    if (await page.getByTestId("list-look").count()) throw new Error("the list's settings still shown");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

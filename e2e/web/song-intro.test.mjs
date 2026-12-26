// A song's intro picked on its chart in Practice (issue #968), by selecting the words it's played over as text (#974):
// by touch, a finger across them, the handles at both ends, a tap; with a mouse, dragged. Played twice; saved, it's a section of chords at the top of the song, that can be changed or removed the
// same way. Not offered to those who can't edit the song, nor when it has an intro. Screenshots go to e2e/.artifacts.
import { chromium } from "playwright";
import { SP, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Intro");
const create = (title, content) => api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, timeSignature: "4/4", content, contentFormat: "CHORDPRO" });
const song = await create("Without intro", "{start_of_verse}\n[G]Morning has [C]broken\n[Em]Like the first [D]morning\n{end_of_verse}\n{start_of_chorus}\n[Am]Praise for the [F]singing\n{end_of_chorus}\n");
const written = await create("With intro", "{start_of_intro}\n[G] [C]\n{end_of_intro}\n{start_of_verse}\n[G]Morning\n{end_of_verse}\n");
const saved = async () => (await api(me, "GET", `/song-versions/${song.id}`)).documentJson;
const before = await saved();

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await signIn(page, me);
const open = async (id) => {
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  await page.goto(`${WEB}/library/${id}`);
  await page.waitForLoadState("networkidle");
};
const chart = page.getByTestId("practice-chart");
const chord = (name) => chart.locator("[data-chord-ref]").filter({ hasText: new RegExp(`^${name}$`) }).first();
const picked = async (names) => {
  await page.waitForFunction((text) => document.querySelector('[data-testid="intro-chords"]')?.textContent.replace(/\s+/g, " ").trim() === text, names, { timeout: 5000 }).catch(async () => {
    throw new Error(`picked ${await page.getByTestId("intro-chords").innerText()}, not ${names}`);
  });
  const lit = (await chart.locator("[data-chord-ref][data-chosen]").allTextContents()).join(" ");
  if (lit !== names.replace(/ ?×\d+$/, "")) throw new Error(`lit: ${lit}`);
};

await step("the first line proposed; a tap on a chord, then another: the chords between", async () => {
  await open(song.id);
  await page.getByTestId("intro-add").tap();
  await picked("G C");
  await chord("C").tap();
  await picked("C");
  await chord("D").tap();
  await picked("C Em D");
  await page.screenshot({ path: `${SP}/song-intro-picking.png` });
});
// A finger put down at a place, moved in steps to another, and lifted.
const touch = await page.context().newCDPSession(page);
const swipe = async (from, to) => {
  const at = (x, y) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from.x, from.y) });
  for (let i = 1; i <= 8; i++) {
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8) });
    await page.waitForTimeout(16);
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
// The middle of a word, or of a handle's dot.
const middle = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const word = (text) => middle(chart.locator("[data-cell] [data-at]").filter({ hasText: new RegExp(`^${text}$`) }).first());
// A handle, taken by its dot, brought to a word: the finger stays as far from the word as the dot is.
const bring = async (end, text) => {
  const handle = page.getByTestId(`intro-handle-${end}`);
  const [dot, bar, to] = [await middle(handle.locator("span")), await middle(handle), await word(text)];
  await swipe(dot, { x: to.x + dot.x - bar.x, y: to.y - 8 + dot.y - bar.y });
};

await step("a finger across the words selects them, by the chord sounding on each, on into the next line (#974)", async () => {
  await swipe(await word("Morning"), await word("broken"));
  await picked("G C");
  const from = await word("broken");
  await swipe({ x: from.x - 10, y: from.y }, { x: from.x + 12, y: from.y });
  await picked("C");
  const lit = (await chart.locator("[data-cell][data-chosen] [data-at]").allTextContents()).join("");
  if (lit.trim() !== "broken") throw new Error(`highlighted: ${lit}`);
});
await step("up and down, the finger scrolls: nothing selected", async () => {
  const from = await word("broken");
  await swipe(from, { x: from.x + 3, y: from.y - 120 });
  await page.waitForTimeout(400);
  await picked("C");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
});
await step("its handles move its ends, past each other too", async () => {
  await bring("to", "singing");
  await picked("C Em D Am F");
  await bring("to", "morning");
  await picked("C Em D");
  await bring("from", "Morning");
  await picked("G C Em D");
  await bring("from", "singing");
  await picked("D Am F");
  await page.screenshot({ path: `${SP}/song-intro-selected.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (wide > 0) throw new Error(`the handles make the page ${wide}px wider`);
});
await step("a finger held still doesn't write a note", async () => {
  const at = await word("broken");
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...at, id: 1 }] });
  await page.waitForTimeout(900);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  if (await page.getByRole("dialog").count()) throw new Error("a note's dialog");
});
await step("a tap on a word, and the arrow keys on a handle", async () => {
  await chart.getByText("Morning", { exact: true }).first().tap();
  await picked("G C Em D Am F");
  await page.getByTestId("intro-handle-to").focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await picked("G C Em D");
});
await step("played twice and saved: at the top, chords alone, the rest of the song as it was", async () => {
  await page.getByTestId("intro-times-more").tap();
  await page.getByTestId("intro-save").tap();
  await page.getByTestId("intro-change").waitFor();
  const now = await saved();
  const [intro, ...rest] = now.sections;
  const raws = intro.lines.map((line) => line.chords.map((one) => one.raw).join(" ")).join(" / ");
  if (intro.type !== "intro" || raws !== "G C / Em D" || intro.lines.some((line) => line.text.trim())) throw new Error(JSON.stringify(intro));
  if (JSON.stringify(rest) !== JSON.stringify(before.sections)) throw new Error("the song changed");
  if (now.flow.length !== before.flow.length + 2 || now.flow[0].sectionId !== intro.id || now.flow[1].sectionId !== intro.id) throw new Error(JSON.stringify(now.flow));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${SP}/song-intro-saved.png` });
});
await step("changed: its ends and times as they were, moved, no second intro", async () => {
  await page.getByTestId("intro-change").tap();
  await picked("G C Em D×2");
  await chord("C").tap();
  await picked("C Em D×2");
  await page.getByTestId("intro-save").tap();
  await page.getByTestId("intro-change").waitFor();
  const now = await saved();
  if (now.sections.filter((section) => section.type === "intro").length !== 1 || now.sections[0].lines[0].chords[0].raw !== "C") throw new Error(JSON.stringify(now.sections[0]));
});
await step("removed: the song as it was", async () => {
  await page.getByTestId("intro-change").tap();
  await page.getByTestId("intro-remove").tap();
  await page.getByTestId("intro-add").waitFor();
  const now = await saved();
  if (JSON.stringify([now.sections, now.flow]) !== JSON.stringify([before.sections, before.flow])) throw new Error(JSON.stringify(now));
});
await step("left without saving: nothing changes, and taps are the chart's again", async () => {
  await page.getByTestId("intro-add").tap();
  await page.getByTestId("intro-cancel").tap();
  await page.getByTestId("intro-add").waitFor();
  if (await chart.locator("[data-chosen]").count()) throw new Error("still lit");
});
await step("with a mouse, dragged across as text", async () => {
  const phone = page;
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signIn(page, me);
  await open(song.id);
  await page.getByTestId("intro-add").click();
  const place = async (text) => {
    const box = await page.getByTestId("practice-chart").locator("[data-cell] [data-at]").filter({ hasText: new RegExp(`^${text}$`) }).first().boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  await page.mouse.move(...(await place("broken")));
  await page.mouse.down();
  await page.mouse.move(...(await place("Praise")), { steps: 6 });
  await page.mouse.up();
  const names = (await page.getByTestId("intro-chords").innerText()).replace(/\s+/g, " ").trim();
  if (names !== "C Em D Am") throw new Error(names);
  await page.screenshot({ path: `${SP}/song-intro-mouse.png` });
  await page.close();
  page = phone;
});
await step("not offered on a song with an intro", async () => {
  await open(written.id);
  await chart.waitFor();
  if ((await page.getByTestId("intro-add").count()) + (await page.getByTestId("intro-change").count())) throw new Error("offered");
});
await step("no page errors", async () => {
  if (errors.length) throw new Error(errors.join("\n"));
});
await browser.close();
finish();

// A song's intro picked on its chart in Practice (issue #968), by touch: a tap on its first chord, one on its last, an
// end nudged, played twice; saved, it's a section of chords at the top of the song, that can be changed or removed the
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
  await page.waitForFunction((text) => document.querySelector('[data-testid="intro-chords"]')?.textContent.replace(/\s+/g, " ").trim() === text, names, { timeout: 5000 });
  const lit = (await chart.locator("[data-intro]").allTextContents()).join(" ");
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
await step("a line's words take the whole line in; an end nudged a chord", async () => {
  await chart.getByText("singing").tap();
  await picked("C Em D Am F");
  await page.getByTestId("intro-end-less").tap();
  await page.getByTestId("intro-end-less").tap();
  await page.getByTestId("intro-start-less").tap();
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
  if (await chart.locator("[data-intro]").count()) throw new Error("still lit");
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

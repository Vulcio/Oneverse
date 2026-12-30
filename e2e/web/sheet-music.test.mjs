// The Sheet music view (issue #1043): a song's MusicXML file read by core and drawn on its page - four voices on two
// staves, in the key it's played in, for the voices, the instrument and the verse someone chose - with the bar the
// metronome has reached lit, once per verse. Live shows it too, and only where the feature is open. The score is the
// shared cases' home-made hymn (packages/core/conformance/sheet-music.json). Screenshots go to e2e/.artifacts.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { API, SP, WEB, api, chooseView, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const cases = JSON.parse(readFileSync(new URL("../../packages/core/conformance/sheet-music.json", import.meta.url), "utf8")).functions;
const hymn = cases.readSheetMusic.cases[0].args[0];

const admin = await user("Sheet admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const me = await user("Sheet reader");
const makeSong = (title) => api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], content: "[G]Happy [D]day\n", contentFormat: "CHORDPRO", key: "G", tempo: 200, timeSignature: "3/4" });
const attach = async (songId, name, text) => {
  const form = new FormData();
  form.append("type", "MUSICXML");
  form.append("file", new Blob([text]), name);
  const response = await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form });
  if (!response.ok) throw new Error(`attach: ${response.status} ${await response.text()}`);
};
const song = await makeSong("Sheet hymn");
await attach(song.id, "Hymn.musicxml", hymn);
const plain = await makeSong("Sheet none");
const broken = await makeSong("Sheet broken");
await attach(broken.id, "Broken.musicxml", "<html>not a score</html>");

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, me);
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  const sheet = page.getByTestId("sheet-page");
  const drawn = () => page.locator('[data-testid="sheet-page"][data-state="drawn"]').waitFor();
  /** The words and chord symbols on the sheet: what's text in the drawing. */
  const has = (words, there = true) =>
    page.waitForFunction(([words, there]) => [...document.querySelectorAll('[data-testid="sheet-page"] svg text')].some((text) => text.textContent.trim() === words) === there, [words, there], { timeout: 10_000 });
  const staves = () => page.evaluate(() => document.querySelectorAll('[data-testid="sheet-page"] svg .vf-stave').length);
  const options = async (choose) => {
    await page.getByTestId("sheet-options").click();
    await choose();
    await page.keyboard.press("Escape");
  };

  await step("a song without a MusicXML file has no Sheet music view", async () => {
    await page.goto(`${WEB}/library/${plain.id}`);
    await page.getByTestId("song-chart").waitFor();
    if (await page.getByTestId("chart-view-sheet").count()) throw new Error("the view is offered");
  });

  await step("four voices on two staves, with their words and chords, inside a phone's width", async () => {
    await page.goto(`${WEB}/library/${song.id}`);
    await chooseView(page, "sheet");
    await drawn();
    await has("G");
    await has("days");
    if ((await sheet.getAttribute("data-bars")) !== "3") throw new Error(`${await sheet.getAttribute("data-bars")} bars`);
    // Three bars, on two staves.
    if ((await staves()) !== 6) throw new Error(`${await staves()} bars of a staff`);
    if (JSON.stringify(await page.getByTestId("sheet-voice").allInnerTexts()) !== JSON.stringify(["Soprano", "Alto", "Ténor", "Basse"])) throw new Error("the voices aren't named");
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("the page scrolls sideways");
    if (await page.getByTestId("bars-row").count()) throw new Error("the bars row shows over it");
    await page.screenshot({ path: `${SP}/sheet-music.png` });
  });

  await step("in the key it's practised in", async () => {
    await page.getByTestId("practice-key-up").click();
    await page.getByTestId("practice-key-up").click();
    await has("A");
    await page.getByTestId("practice-key-down").click();
    await page.getByTestId("practice-key-down").click();
    await has("A", false);
  });

  await step("the tenor for a clarinet: its key, the words with it, kept for the next visit", async () => {
    for (const voice of ["Soprano", "Alto", "Basse"]) await page.getByTestId("sheet-voice").filter({ hasText: voice }).click();
    if (!(await page.getByTestId("sheet-voice").filter({ hasText: "Ténor" }).isDisabled())) throw new Error("the last voice can be hidden");
    await options(() => page.getByTestId("sheet-instrument").selectOption("CLARINET"));
    await has("A");
    await has("days");
    if ((await staves()) !== 3) throw new Error(`${await staves()} bars of a staff`);
    if (!/same key as everyone/.test(await page.getByTestId("sheet-notice").innerText())) throw new Error(await page.getByTestId("sheet-notice").innerText());
    await page.reload();
    await drawn();
    await has("A");
    if ((await page.locator('[data-testid="sheet-voice"][aria-pressed="true"]').allInnerTexts()).join() !== "Ténor") throw new Error("the voice isn't kept");
    await page.screenshot({ path: `${SP}/sheet-music-clarinet.png` });
  });

  await step("the bass for a flute goes up, and says so", async () => {
    await page.getByTestId("sheet-voice").filter({ hasText: "Basse" }).click();
    await page.getByTestId("sheet-voice").filter({ hasText: "Ténor" }).click();
    await options(() => page.getByTestId("sheet-instrument").selectOption("FLUTE"));
    await page.getByText("Basse is 2 octaves higher.").waitFor();
    await options(() => page.getByTestId("sheet-instrument").selectOption(""));
    await page.getByTestId("sheet-notice").waitFor({ state: "detached" });
    for (const voice of ["Soprano", "Alto", "Ténor"]) await page.getByTestId("sheet-voice").filter({ hasText: voice }).click();
  });

  await step("one verse at a time", async () => {
    await options(() => page.getByTestId("sheet-verse").selectOption("2"));
    await has("day", false);
    await has("days");
    await options(() => page.getByTestId("sheet-verse").selectOption("sung"));
    await has("day");
    await has("days", false);
  });

  await step("with the metronome, the bar being played is lit, and the second time through shows the second verse", async () => {
    await page.getByTestId("practice-metronome").click();
    const now = page.getByTestId("sheet-now");
    await now.waitFor();
    await page.locator('[data-testid="sheet-now"][data-pass="2"]').waitFor({ timeout: 10_000 });
    await has("days");
    await has("day", false);
    // After the third time through, nothing's lit.
    await now.waitFor({ state: "hidden", timeout: 15_000 });
    await page.getByTestId("practice-metronome").click();
    await options(() => page.getByTestId("sheet-verse").selectOption(""));
  });

  await step("Live shows it too", async () => {
    await page.goto(`${WEB}/library/${song.id}/live`);
    await drawn();
    await has("days");
    await page.screenshot({ path: `${SP}/sheet-music-live.png` });
  });

  await step("a file that isn't a score says so", async () => {
    await page.goto(`${WEB}/library/${broken.id}`);
    await chooseView(page, "sheet");
    await page.getByText("Broken.musicxml couldn't be read as sheet music.").waitFor();
  });

  await step("for admins only, the song shows its chart", async () => {
    await api(admin, "PUT", "/admin/features", { sheetMusic: "admins" });
    await page.goto(`${WEB}/library/${song.id}`);
    await page.getByTestId("song-chart").waitFor();
    if (await page.getByTestId("chart-view-sheet").count()) throw new Error("the view is offered");
  });

  await step("no errors on the page", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await api(admin, "PUT", "/admin/features", { sheetMusic: null });
  await browser.close();
}
finish();

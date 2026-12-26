// More of Live in Practice (issue #967), on a library song and on a set's alike: A− and A+ and a pinch change the
// chart's size; autoscroll goes in the song's time, set with a slider, slower to the left and faster to the right; and
// a song without a tempo has one picked, with its time signature, as its metronome is pressed. Screenshots go to
// e2e/.artifacts.
import { chromium } from "playwright";
import { SP, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Tools");
const verse = Array.from({ length: 16 }, (_, i) => `[G]Line ${i + 1} goes [C]on and on`).join("\n");
const content = `{start_of_verse}\n${verse}\n{end_of_verse}\n`;
const song = await api(me, "POST", "/song-versions", { title: `Tools ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, timeSignature: "4/4", durationSeconds: 200, content, contentFormat: "CHORDPRO" });
const still = await api(me, "POST", "/song-versions", { title: `No tempo ${stamp}`, language: "en", artists: ["Band"], key: "G", content, contentFormat: "CHORDPRO" });
const set = await api(me, "POST", "/setlists", { name: `Tools ${stamp}` });
await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
const { items } = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: still.id });
const inSet = (id) => `/sets/${set.id}/songs/${items.find((item) => item.song?.id === id).id}`;

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
page = await browser.newPage({ viewport: { width: 1024, height: 768 }, hasTouch: true });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
await signIn(page, me);
const open = async (path) => {
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  await page.goto(`${WEB}${path}`);
  await page.waitForLoadState("networkidle");
};
/** How big a chord is drawn, in pixels. */
const chordHeight = () => page.locator("[data-chord-ref]").first().evaluate((chord) => chord.getBoundingClientRect().height);
const until = async (what, test) => {
  for (let i = 0; i < 40; i++) {
    if (await test()) return;
    await page.waitForTimeout(100);
  }
  throw new Error(what);
};

for (const [name, path] of [["a library song", `/library/${song.id}`], ["a set's song", inSet(song.id)]]) {
  await step(`${name}: A+ and A− change the chart's size`, async () => {
    await open(path);
    const before = await chordHeight();
    await page.getByTestId("chart-bigger").click();
    await until("not bigger", async () => (await chordHeight()) > before * 1.05);
    await page.getByTestId("chart-smaller").click();
    await until("not back", async () => Math.abs((await chordHeight()) - before) < 0.5);
  });
  await step(`${name}: so does a pinch`, async () => {
    const before = await chordHeight();
    const box = await page.locator("[data-line-id]").nth(3).boundingBox();
    await page.mouse.move(box.x + 40, box.y + 10);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -80);
    await page.keyboard.up("Control");
    await until("not bigger", async () => (await chordHeight()) > before * 1.05);
    await page.getByTestId("chart-smaller").click();
    await until("not back", async () => Math.abs((await chordHeight()) - before) < 0.5);
  });
  await step(`${name}: autoscroll, its time on a slider: slower to the left, faster to the right`, async () => {
    await page.getByTestId("practice-autoscroll-time").click();
    const slider = page.getByTestId("song-time-slider");
    const shown = async () => {
      const [minutes, seconds] = (await page.getByTestId("song-time-input").inputValue()).split(":").map(Number);
      return minutes * 60 + seconds;
    };
    if ((await shown()) !== 200) throw new Error(`starts at ${await shown()}`);
    const { x, y, width, height } = await slider.boundingBox();
    await page.mouse.click(x + width * 0.9, y + height / 2);
    const right = await shown();
    await page.mouse.click(x + width * 0.1, y + height / 2);
    const left = await shown();
    if (!(right < 200 && left > 200)) throw new Error(`right ${right}, left ${left}`);
    await page.screenshot({ path: `${SP}/practice-tools-slider.png` });
    await page.mouse.click(x + width * 0.98, y + height / 2);
    await page.keyboard.press("Escape");
    await page.getByTestId("practice-autoscroll").getByRole("button").first().click();
    await until("the page doesn't scroll", async () => (await page.evaluate(() => window.scrollY)) > 60);
    await page.getByTestId("practice-autoscroll").getByRole("button").first().click();
    await page.evaluate(() => localStorage.removeItem("songverse.songTimes"));
  });
}

await step("no tempo: pressing the metronome picks a speed and a time signature, and starts it", async () => {
  await open(`/library/${still.id}`);
  await page.getByTestId("practice-metronome").click();
  await page.getByTestId("song-beat-input").fill("72");
  await page.getByTestId("song-beat-6-8").click();
  await page.screenshot({ path: `${SP}/practice-tools-beat.png` });
  await page.getByTestId("song-beat-start").click();
  await page.locator('[data-testid="practice-metronome"][aria-pressed="true"]').waitFor();
  const label = await page.getByTestId("practice-beat").textContent();
  // Said to be only here (#978): it isn't the song's yet.
  if (label !== "72 BPM · 6/8not saved") throw new Error(label);
});
await step("…changed while it clicks, it goes on; one press stops and starts it from then on", async () => {
  await page.getByTestId("practice-beat").click();
  await page.getByTestId("song-beat-slider").fill("90");
  await page.locator('[data-testid="practice-metronome"][aria-pressed="true"]').waitFor();
  await page.keyboard.press("Escape");
  if (!(await page.getByTestId("practice-beat").textContent()).startsWith("90 BPM")) throw new Error("not 90");
  await page.getByTestId("practice-metronome").click();
  await page.locator('[data-testid="practice-metronome"][aria-pressed="false"]').waitFor();
  await page.getByTestId("practice-metronome").click();
  await page.locator('[data-testid="practice-metronome"][aria-pressed="true"]').waitFor();
  await page.getByTestId("practice-metronome").click();
});
await step("…the same in a set and in Live, the song itself unchanged", async () => {
  await open(inSet(still.id));
  // The metronome is what plays with it by default now: its Play is in the dock, its beat still there to change.
  if ((await page.getByTestId("set-beat").textContent()) !== "90 BPM · 6/8") throw new Error(await page.getByTestId("set-beat").textContent());
  await page.getByTestId("metronome-dock-play").click();
  await page.locator('[data-testid="metronome-dock"][data-state="playing"]').waitFor();
  await page.getByTestId("metronome-dock-play").click();
  await open(`/library/${still.id}/live`);
  await page.getByTestId("metronome-song").click();
  if ((await page.getByTestId("song-beat-input").inputValue()) !== "90") throw new Error("Live has another");
  await page.getByTestId("song-beat-start").click();
  await page.locator('[data-testid="metronome-song"][aria-pressed="true"]').waitFor();
  await page.getByTestId("metronome-song").click();
  const { tempo } = await api(me, "GET", `/song-versions/${still.id}`).then((version) => version.documentJson.defaults);
  if (tempo) throw new Error(`the song has ${tempo}`);
});
await step("…until it's saved to the song", async () => {
  await open(`/library/${still.id}`);
  await page.getByTestId("practice-beat").click();
  await page.getByTestId("song-beat-save").click();
  await page.locator('[data-testid="practice-tempo"][data-tempo="90"]').waitFor();
  const { tempo, timeSignature } = (await api(me, "GET", `/song-versions/${still.id}`)).documentJson.defaults;
  if (tempo !== 90 || timeSignature?.numerator !== 6 || timeSignature?.denominator !== 8) throw new Error(JSON.stringify({ tempo, timeSignature }));
  if (await page.evaluate(() => localStorage.getItem("songverse.songBeats"))) throw new Error("still kept on the device");
});
await step("no page errors", async () => {
  if (errors.length) throw new Error(errors.join("\n"));
});
await browser.close();
finish();

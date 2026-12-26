// A song's tempo where it's played (issue #382): in Practice, one's own for
// practising, a tap away and back to the song's whenever; in a set, the
// set's own, set by its editors. The song keeps its tempo either way. The
// suites can't hear the metronome: they read the clicks it scheduled
// (window.songverseMetronome).
import { chromium } from "playwright";
import { WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Tempo");
const song = await api(me, "POST", "/song-versions", { title: `Steady ${stamp}`, language: "en", artists: ["Band"], tempo: 100, timeSignature: "4/4", content: "[G]One two [C]three four\n", contentFormat: "CHORDPRO" });
const set = await api(me, "POST", "/setlists", { name: `Sunday ${stamp}` });
const { items } = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
const item = items.find((one) => one.song?.id === song.id);
const songTempo = async () => (await api(me, "GET", `/song-versions/${song.id}`)).documentJson.defaults.tempo;

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, me);
await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));

/** Seconds between the clicks scheduled from a moment on, once there are a few. */
async function gaps() {
  const from = await page.evaluate(() => (window.songverseMetronome?.now() ?? 0) + 0.3);
  await page.waitForFunction((at) => (window.songverseMetronome?.clicks ?? []).filter((c) => c.time >= at).length >= 4, from, { timeout: 15000 });
  const list = await page.evaluate((at) => window.songverseMetronome.clicks.filter((c) => c.time >= at), from);
  return list.slice(1).map((c, i) => Math.round((c.time - list[i].time) * 1000) / 1000);
}
const every = (list, value) => list.length > 0 && list.every((gap) => Math.abs(gap - value) < 0.002);
/** Waits for the control to show a tempo. */
const shows = (id, tempo) => page.locator(`[data-testid="${id}"][data-tempo="${tempo}"]`).waitFor({ timeout: 10000 });

await step("Practice: the BPM, tapped, goes faster for me; the metronome plays it; it's kept", async () => {
  await page.goto(`${WEB}/library/${song.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("practice-tempo").click();
  const panel = page.getByTestId("practice-tempo-panel");
  for (let i = 0; i < 20; i++) await panel.getByTestId("practice-tempo-faster").click();
  await shows("practice-tempo", 120);
  await page.keyboard.press("Escape");
  // Saved with my chart preferences, a moment after the last tap.
  for (let i = 0; i < 30 && (await api(me, "GET", `/chart-preferences?songVersionId=${song.id}`)).tempo !== 120; i++) await page.waitForTimeout(200);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await shows("practice-tempo", 120);
  await page.locator('[data-testid="practice-tempo"][data-changed]').waitFor();
  await page.getByTestId("practice-metronome").click();
  const list = await gaps();
  if (!every(list, 0.5)) throw new Error(`not 120 BPM: ${list}`);
  await page.getByTestId("practice-metronome").click();
  if ((await songTempo()) !== 100) throw new Error("the song's tempo changed");
});

await step("back to the song's tempo, from the same place", async () => {
  await page.getByTestId("practice-tempo").click();
  await page.getByTestId("practice-tempo-reset").click();
  await shows("practice-tempo", 100);
  for (let i = 0; i < 30 && (await api(me, "GET", `/chart-preferences?songVersionId=${song.id}`)).tempo != null; i++) await page.waitForTimeout(200);
  if ((await api(me, "GET", `/chart-preferences?songVersionId=${song.id}`)).tempo != null) throw new Error("still mine");
  await page.keyboard.press("Escape");
});

await step("a set: its own tempo for the song, typed in; the song keeps its own", async () => {
  await page.goto(`${WEB}/sets/${set.id}/songs/${item.id}`);
  await page.waitForLoadState("networkidle");
  await shows("set-tempo", 100);
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-input").fill("75");
  await page.getByTestId("set-tempo-input").press("Enter");
  await shows("set-tempo", 75);
  for (let i = 0; i < 30 && (await api(me, "GET", `/setlists/${set.id}`)).items[0].tempoOverride !== 75; i++) await page.waitForTimeout(200);
  if ((await api(me, "GET", `/setlists/${set.id}`)).items[0].tempoOverride !== 75) throw new Error("not saved on the set");
  if ((await songTempo()) !== 100) throw new Error("the song's tempo changed");
  await page.keyboard.press("Escape");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await shows("set-tempo", 75);
  // The set's song page plays it at the set's tempo.
  await page.getByTestId("metronome-dock-play").click();
  const list = await gaps();
  if (!every(list, 0.8)) throw new Error(`not 75 BPM: ${list}`);
  await page.getByTestId("metronome-dock-play").click();
});

await step("the set's tempo cleared: the song's again", async () => {
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-reset").click();
  await shows("set-tempo", 100);
  for (let i = 0; i < 30 && (await api(me, "GET", `/setlists/${set.id}`)).items[0].tempoOverride !== null; i++) await page.waitForTimeout(200);
  if ((await api(me, "GET", `/setlists/${set.id}`)).items[0].tempoOverride !== null) throw new Error("still the set's");
});

// Its own version, just for this set (issue #978).
const plain = await api(me, "POST", "/song-versions", { title: `Plain ${stamp}`, language: "en", artists: ["Band"], content: "[G]One two [C]three four\n", contentFormat: "CHORDPRO" });
const plainItem = (await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: plain.id })).items.find((one) => one.song?.id === plain.id);
const { arrangementId } = await api(me, "POST", `/setlists/${set.id}/items/${plainItem.id}/set-arrangement`, { name: "Just for this set" });
const inSet = async () => (await api(me, "GET", `/setlists/${set.id}`)).items.find((one) => one.id === plainItem.id);
const until = async (what, done) => {
  for (let i = 0; i < 40; i++) {
    if (await done()) return;
    await page.waitForTimeout(200);
  }
  throw new Error(what);
};
const openSet = async () => {
  await page.goto(`${WEB}/sets/${set.id}/songs/${plainItem.id}`);
  await page.waitForLoadState("networkidle");
};

await step("a song without a tempo, given one in the set: the way back is there, to none", async () => {
  await api(me, "PATCH", `/setlists/${set.id}/items/${plainItem.id}`, { tempoOverride: 104 });
  await openSet();
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-reset").click();
  await until("still the set's", async () => (await inSet()).tempoOverride === null);
  await api(me, "PATCH", `/setlists/${set.id}/items/${plainItem.id}`, { tempoOverride: 104 });
});

await step("the picker stays put while a tempo goes from two digits to three (#979), on a phone too", async () => {
  const other = await api(me, "POST", "/song-versions", { title: `Still ${stamp}`, language: "en", artists: ["Band"], content: "[G]One two\n", contentFormat: "CHORDPRO" });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [path, open, id] of [[`/library/${other.id}`, "practice-beat", "song-beat"], [`/library/${song.id}`, "practice-tempo", "practice-tempo"], [`/sets/${set.id}/songs/${item.id}`, "set-tempo", "set-tempo"]]) {
      await page.goto(`${WEB}${path}`);
      await page.waitForLoadState("networkidle");
      await page.getByTestId(open).click();
      const tap = page.getByTestId(`${id}-tap`);
      await tap.waitFor();
      await page.waitForTimeout(400);
      const place = async () => JSON.stringify(await tap.evaluate((one) => { const { x, y } = one.getBoundingClientRect(); return { x: Math.round(x), y: Math.round(y) }; }));
      const before = await place();
      for (const tempo of ["98", "102", "77", "140"]) {
        await page.getByTestId(`${id}-slider`).fill(tempo);
        await page.waitForTimeout(120);
        if ((await place()) !== before) throw new Error(`${open} at ${width}: ${before} -> ${await place()} at ${tempo}`);
      }
      // Once saved too, the page behind it read again.
      await page.waitForTimeout(900);
      if ((await place()) !== before) throw new Error(`${open} at ${width}, saved: ${before} -> ${await place()}`);
      await page.screenshot({ path: `${process.env.SP ?? "/tmp"}/tempo-still-${id}-${width}.png` });
      if (await page.getByTestId(`${id}-reset`).count()) await page.getByTestId(`${id}-reset`).click();
      await page.waitForTimeout(500);
    }
    await page.evaluate(() => localStorage.removeItem("songverse.songBeats"));
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});

await step("…and one picked in the Library since, only on this device: said so, saved to the song and used in one press", async () => {
  await page.goto(`${WEB}/library/${plain.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("practice-beat").click();
  await page.getByTestId("song-beat-input").fill("98");
  await page.getByTestId("song-beat-input").press("Enter");
  await page.keyboard.press("Escape");
  await page.getByTestId("practice-beat-unsaved").waitFor();
  await openSet();
  await shows("set-tempo", 104);
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-here").getByText("98 BPM").first().waitFor();
  await page.screenshot({ path: `${process.env.SP ?? "/tmp"}/tempo-set-here.png` });
  await page.getByTestId("set-tempo-use-here").click();
  await shows("set-tempo", 98);
  await until("still the set's", async () => (await inSet()).tempoOverride === null);
  if ((await inSet()).song.tempo !== 98) throw new Error("not saved to the song");
});

await step("the same picker as the Library's: slid, tapped, and the click follows", async () => {
  await page.keyboard.press("Escape");
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-start").click();
  await page.getByTestId("set-tempo-slider").fill("75");
  await shows("set-tempo", 75);
  const list = await gaps();
  if (!every(list, 0.8)) throw new Error(`not 75 BPM: ${list}`);
  await page.getByTestId("set-tempo-tap").waitFor();
  await page.getByTestId("set-tempo-start").click();
  await until("not the set's", async () => (await inSet()).tempoOverride === 75);
  await page.getByTestId("set-tempo-reset").click();
  await until("still the set's", async () => (await inSet()).tempoOverride === null);
});

await step("the version's own tempo: what the set's list shows, and back to the song's", async () => {
  const { document } = await api(me, "GET", `/arrangements/${arrangementId}`);
  await api(me, "PATCH", `/arrangements/${arrangementId}`, { document: { ...document, defaults: { ...document.defaults, tempo: 120 } } });
  await page.goto(`${WEB}/sets/${set.id}`);
  await page.getByTestId("set-song-row").filter({ hasText: `Plain ${stamp}` }).locator('[data-testid="set-song-tempo"]').first().waitFor();
  const listed = await page.getByTestId("set-song-row").filter({ hasText: `Plain ${stamp}` }).getByTestId("set-song-tempo").first().inputValue();
  if (listed !== "120") throw new Error(`the list says ${listed}`);
  await openSet();
  await shows("set-tempo", 120);
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-song").click();
  await shows("set-tempo", 98);
  await until("the version keeps it", async () => (await api(me, "GET", `/arrangements/${arrangementId}`)).document.defaults.tempo == null);
});

await step("the set's tempo kept for the song: saved to it, and the set follows it", async () => {
  await page.keyboard.press("Escape");
  await page.getByTestId("set-tempo").click();
  await page.getByTestId("set-tempo-input").fill("90");
  await page.getByTestId("set-tempo-input").press("Enter");
  await page.getByTestId("set-tempo-save").click();
  await until("not the song's", async () => (await inSet()).song.tempo === 90 && (await inSet()).tempoOverride === null);
  await shows("set-tempo", 90);
});

await step("the API refuses a tempo out of range", async () => {
  const answer = await api(me, "PATCH", `/setlists/${set.id}/items/${item.id}`, { tempoOverride: 500 }).catch((error) => error);
  if (!String(answer?.message ?? answer).includes("tempoOverride")) throw new Error(JSON.stringify(answer));
});

await browser.close();
finish();

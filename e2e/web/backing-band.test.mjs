// The backing band (issues #738, #739): in Practice, Display > Metronome turns on a pad, a piano and a bass that play the
// song's chords with the metronome, on its clock - the pad holding each chord, the sampled piano on 1 and 3 with the root
// in its left hand on a change, the sampled bass on the chord's root on 1 and 3 (no groove here) - with a volume of its
// own and each part turned on or off. Not in Live; nothing after it's turned off. Screenshots go to e2e/.artifacts.
import { chromium } from "playwright";
import { SP, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Band");
const content = "{start_of_verse}\n[G]Morning has [C]broken\n[G]Like the first [D]morning\n{end_of_verse}\n";
const song = await api(me, "POST", "/song-versions", { title: `Band ${stamp}`, language: "en", artists: ["Someone"], key: "G", tempo: 120, timeSignature: "4/4", content, contentFormat: "CHORDPRO" });

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const errors = [];
const samples = new Set();
const piano = new Set();
const band = () => page.evaluate(() => window.songverseMetronome?.band ?? []);
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfinished", (request) => {
    const sample = /finger-(\d+)[^/]*\.mp3$/.exec(request.url());
    if (sample) samples.add(sample[1]);
    const key = /piano-(\d+-\d)[^/]*\.mp3$/.exec(request.url());
    if (key) piano.add(key[1]);
  });
  await signIn(page, me);
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));

  await step("Practice: Display > Metronome turns the band on, with its volume", async () => {
    await page.goto(`${WEB}/library/${song.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("display-open").first().click();
    await page.getByTestId("display-bandPlay-off").click();
    if (await page.getByTestId("band-volume").count()) throw new Error("a volume with the band off");
    await page.getByTestId("display-bandPlay-on").click();
    await page.getByTestId("band-volume").fill("50");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("songverse.band")));
    if (!stored.play || stored.volume !== 0.5) throw new Error(JSON.stringify(stored));
    for (const part of ["pad", "keys", "bass"]) {
      if ((await page.getByTestId(`band-part-${part}`).getAttribute("aria-pressed")) !== "true") throw new Error(`${part} not on`);
    }
    await page.screenshot({ path: `${SP}/backing-band-display.png` });
    await page.keyboard.press("Escape");
  });

  await step("the metronome plays the band: the pad holds G, the piano plays it on 1 and 3, the bass G on 1 and 3, then C a bar later", async () => {
    await page.getByTestId("practice-metronome").click();
    await page.waitForFunction(() => (window.songverseMetronome?.band ?? []).filter((note) => note.part === "bass").length >= 3, null, { timeout: 10000 });
    const notes = await band();
    const first = Math.min(...notes.map((note) => note.time));
    const opening = notes.filter((note) => Math.abs(note.time - first) < 0.001);
    const pad = opening.filter((note) => note.part === "pad").map((note) => note.midi % 12).sort((a, b) => a - b);
    if (pad.join() !== "2,7,11") throw new Error(`pad: ${pad}`);
    if (opening.find((note) => note.part === "bass")?.midi !== 31 || opening[0].bar !== 0) throw new Error(`opening: ${JSON.stringify(opening)}`);
    const bass = notes.filter((note) => note.part === "bass").map((note) => [Math.round((note.time - first) * 1000) / 1000, note.midi]);
    // At 120: beat 3 a second in, C (MIDI 36) on the next bar's 1.
    if (JSON.stringify(bass.slice(0, 3)) !== JSON.stringify([[0, 31], [1, 31], [2, 36]])) throw new Error(`bass: ${JSON.stringify(bass)}`);
    // The bass's samples (FreePats, bundled with the app) are fetched for it.
    if (samples.size !== 10) throw new Error(`${samples.size} bass samples fetched`);
    // The piano: G in the right hand (G4 up) and G2 in the left on 1, the right hand again on 3; its samples
    // (Accurate-Salamander) fetched.
    const keys = notes.filter((note) => note.part === "keys");
    const right = keys.filter((note) => Math.abs(note.time - first) < 0.001 && note.midi >= 60).map((note) => note.midi % 12).sort((a, b) => a - b);
    if (right.join() !== "2,7,11") throw new Error(`piano: ${right}`);
    if (!keys.some((note) => Math.abs(note.time - first) < 0.001 && note.midi === 43)) throw new Error(`piano's left hand: ${JSON.stringify(keys.slice(0, 6))}`);
    if (!keys.some((note) => Math.abs(note.time - first - 1) < 0.001)) throw new Error(`piano on 3: ${JSON.stringify(keys.slice(0, 8))}`);
    if (piano.size !== 42) throw new Error(`${piano.size} piano samples fetched`);
    await page.getByTestId("practice-metronome").click();
  });

  await step("the piano turned off: the pad and the bass go on without it", async () => {
    await page.getByTestId("display-open").first().click();
    await page.getByTestId("band-part-keys").click();
    await page.keyboard.press("Escape");
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("songverse.band")));
    if (stored.parts?.keys !== false) throw new Error(JSON.stringify(stored));
    const from = await page.evaluate(() => window.songverseMetronome.now());
    await page.getByTestId("practice-metronome").click();
    await page.waitForFunction((at) => (window.songverseMetronome?.band ?? []).filter((note) => note.time > at && note.part === "bass").length >= 3, from, { timeout: 10000 });
    const later = (await band()).filter((note) => note.time > from);
    if (later.some((note) => note.part === "keys")) throw new Error("the piano plays while off");
    if (!later.some((note) => note.part === "pad")) throw new Error("no pad");
    await page.getByTestId("practice-metronome").click();
  });

  await step("turned off: nothing more", async () => {
    await page.getByTestId("display-open").first().click();
    await page.getByTestId("display-bandPlay-off").click();
    await page.keyboard.press("Escape");
    const from = await page.evaluate(() => window.songverseMetronome.now());
    await page.getByTestId("practice-metronome").click();
    await page.waitForFunction((at) => window.songverseMetronome.clicks.filter((click) => click.time > at).length >= 6, from, { timeout: 10000 });
    if ((await band()).some((note) => note.time > from)) throw new Error("the band plays while off");
    await page.getByTestId("practice-metronome").click();
  });

  await step("Live: no band, even turned on", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.band", JSON.stringify({ play: true, volume: 0.5 })));
    await page.goto(`${WEB}/library/${song.id}/live`);
    await page.waitForLoadState("networkidle");
    const from = await page.evaluate(() => window.songverseMetronome?.now() ?? 0);
    await page.getByTestId("metronome-song").click();
    await page.waitForFunction((at) => (window.songverseMetronome?.clicks ?? []).filter((click) => click.time > at).length >= 6, from, { timeout: 10000 });
    if ((await band()).some((note) => note.time > from)) throw new Error("the band plays in Live");
    await page.getByRole("button", { name: "Stop the metronome" }).click();
  });
  if (errors.length) throw new Error(`page errors: ${errors.join("; ")}`);
} finally {
  await browser.close();
}
finish();

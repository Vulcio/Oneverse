// The stem player and the metronome when they're pressed quickly or the page is busy (issue #817): the place kept
// through changes of speed, no beat lost or doubled, loops round on time, no click cut. What's checked is what the
// page schedules on the audio clock: each source's start and stop, kept by a script put in before the app's.
import { chromium } from "playwright";
import { API, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

/** A quiet tone, as a WAV (8 kHz, 16-bit, mono). */
function wav(frequency, seconds = 60, rate = 8000) {
  const samples = seconds * rate;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * frequency * i) / rate) * 2000), 44 + i * 2);
  return buffer;
}

let page;
const step = stepper(() => page);
const me = await user("Audio timing");
const song = await api(me, "POST", "/song-versions", {
  title: `Timing ${stamp}`,
  language: "en",
  artists: ["Band"],
  tempo: 97,
  content: "{start_of_verse}\n[G]Hello\n{end_of_verse}\n{start_of_chorus}\n[C]World\n{end_of_chorus}\n{start_of_bridge}\n[D]Again\n{end_of_bridge}\n",
  contentFormat: "CHORDPRO",
});
const [verse, chorus, bridge] = (await api(me, "GET", `/song-versions/${song.id}`)).documentJson.sections.map((section) => section.id);
// 97 BPM from 0:00: the chorus is one bar, its 13th (a length the player's 0.1 s timer doesn't fall in step with).
const bar = (60 / 97) * 4;
const loop = { start: 12 * bar, end: 13 * bar };
for (const [name, part, frequency] of [["Drums.wav", "DRUMS", 220], ["Bass.wav", "BASS", 110]]) {
  const form = new FormData();
  form.append("type", "AUDIO");
  form.append("stemPart", part);
  form.append("file", new Blob([wav(frequency)], { type: "audio/wav" }), name);
  const file = await (await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form })).json();
  await api(me, "PATCH", `/song-versions/${song.id}/attachments/${file.id}`, {
    cuePoints: [{ at: 0, sectionId: verse }, { at: loop.start, sectionId: chorus }, { at: loop.end, sectionId: bridge }],
    recordingTempo: 97,
    recordingFirstBeat: 0,
    recordingTimeSignature: "4/4",
  });
}

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(() => {
    window.audioSources = [];
    const proto = AudioBufferSourceNode.prototype;
    const { start, stop } = proto;
    proto.start = function (when = 0, offset = 0) {
      this.kept = { when, offset, at: this.context.currentTime, length: this.buffer.duration, speed: this.playbackRate.value, stops: [] };
      window.audioSources.push(this.kept);
      return start.apply(this, arguments);
    };
    proto.stop = function (when = 0) {
      this.kept?.stops.push({ when, at: this.context.currentTime });
      return stop.apply(this, arguments);
    };
    // The stretch node takes a while to be made, as on a slow phone.
    const { addModule } = AudioWorklet.prototype;
    AudioWorklet.prototype.addModule = async function (...args) {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return addModule.apply(this, args);
    };
    /** Heard: not silenced before its time. */
    window.audioHeard = (parts) => window.audioSources.filter((one) => one.length > 5 === parts && !one.stops.some((stopped) => stopped.when <= one.when && stopped.at < one.when));
    window.pageBusy = (ms) => {
      const until = performance.now() + ms;
      while (performance.now() < until);
    };
  });
  await signIn(page, me);
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  const player = () => page.getByTestId("stem-player");
  const position = () => player().getByRole("slider", { name: "Position" });
  const at = async () => Number(await position().inputValue());
  const state = (name) => page.locator(`[data-testid="stem-player"][data-state="${name}"]`).waitFor({ timeout: 20000 });
  /** The song's page, its stems loaded, at full speed. */
  async function open() {
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("songverse.stems.speed.")).forEach((key) => localStorage.removeItem(key)));
    await page.goto(`${WEB}/library/${song.id}`);
    await state("ready");
    await player().getByRole("button", { name: "Expand the player" }).click();
  }

  await step("Slower pressed twice while the first is made ready: from where it was, at the second's speed", async () => {
    await open();
    await position().fill("40");
    await page.getByTestId("stem-play").click();
    await page.waitForTimeout(700);
    const before = await at();
    const known = await page.evaluate(() => window.audioSources.length);
    await page.getByTestId("stem-speed-down").click();
    await page.getByTestId("stem-speed-down").click();
    await page.waitForFunction((n) => window.audioSources.length > n, known);
    await page.waitForTimeout(300);
    const started = await page.evaluate((n) => window.audioSources.slice(n), known);
    check("started again once, both parts", started.length === 2, `${started.length} sources`);
    check("at the second press's speed", started.every((one) => Math.abs(one.speed - 0.9) < 0.001), started.map((one) => one.speed.toFixed(2)).join(" "));
    check("from where it was", started.every((one) => one.offset >= before - 0.05 && one.offset < before + 1), `${before} → ${started[0].offset.toFixed(2)}`);
  });

  await step("Pause while a speed is made ready: it stays where it was, and Play goes on from there", async () => {
    await open();
    await position().fill("40");
    await page.getByTestId("stem-play").click();
    await page.waitForTimeout(700);
    const before = await at();
    await page.getByTestId("stem-speed-up").click();
    await page.getByTestId("stem-play").click();
    const paused = await at();
    check("the place kept", paused >= before - 0.05 && paused < before + 1, `${before} → ${paused}`);
    const known = await page.evaluate(() => window.audioSources.length);
    await page.waitForTimeout(1200);
    check("still paused once it's ready", (await page.evaluate(() => window.audioSources.length)) === known);
    await page.getByTestId("stem-play").click();
    await page.waitForFunction((n) => window.audioSources.length > n, known);
    const from = await page.evaluate((n) => window.audioSources[n].offset, known);
    check("played from there", Math.abs(from - paused) < 0.05, `${paused} → ${from}`);
  });

  await step("a section looped with the click on, the page busy for 0.6 s at a time: each pass on time, no click lost or cut", async () => {
    await open();
    await position().fill((loop.start + 0.2).toFixed(1));
    await page.getByTestId("stem-loop").click();
    await page.getByTestId("stem-click").click();
    await page.evaluate(() => (window.audioSources.length = 0));
    // On a slow machine too: what the page does between two busy moments takes six times as long.
    const slow = await page.context().newCDPSession(page);
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.getByTestId("stem-play").click();
    for (let i = 0; i < 11; i++) {
      await page.waitForTimeout(500);
      await page.evaluate(() => window.pageBusy(600));
    }
    await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const { parts, clicks } = await page.evaluate(() => ({ parts: window.audioHeard(true), clicks: window.audioHeard(false) }));
    const passes = parts.filter((one) => Math.abs(one.offset - loop.start) < 0.001).map((one) => one.when);
    const starts = [...new Set(passes.map((when) => when.toFixed(4)))].map(Number);
    check("it went round, both parts each time", starts.length >= 4 && passes.length === starts.length * 2, `${starts.length} passes, ${passes.length} sources`);
    const late = Math.max(...parts.map((one) => one.at - one.when)) * 1000;
    check("each pass scheduled before it's due (ms late, at most)", late < 0, late.toFixed(0));
    const uneven = Math.max(...starts.slice(1).map((when, i) => Math.abs(when - starts[i] - bar))) * 1000;
    check("a bar apart (ms off, at most)", uneven < 1, uneven.toFixed(2));
    const beats = clicks.map((one) => one.when);
    const off = Math.max(...beats.slice(1).map((when, i) => Math.abs(when - beats[i] - bar / 4))) * 1000;
    check("a click on every beat, once (ms off, at most)", beats.length > 14 && off < 1, `${beats.length} clicks, ${off.toFixed(2)}`);
    const cut = clicks.filter((one) => one.stops.some((stopped) => stopped.at < one.when + one.length));
    check("none cut", cut.length === 0, cut.map((one) => `at ${one.when.toFixed(3)}: ${one.stops.map((stopped) => stopped.at.toFixed(3)).join(" ")}`).join(", "));
    await page.getByTestId("stem-play").click();
  });

  await step("the metronome with the page busy for 0.4 s at a time: every beat", async () => {
    await page.goto(`${WEB}/metronome`);
    await page.waitForLoadState("networkidle");
    await page.locator('input[type="range"]').first().fill("120");
    await page.getByTestId("metronome-play").first().click();
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(130);
      await page.evaluate(() => window.pageBusy(400));
    }
    const beats = (await page.evaluate(() => window.audioHeard(false))).map((one) => one.when);
    const gaps = beats.slice(1).map((when, i) => Math.round((when - beats[i]) * 1000));
    check("half a second apart", beats.length > 6 && gaps.every((gap) => gap === 500), gaps.join(" "));
    await page.getByTestId("metronome-play").first().click();
  });

  await step("clicks are placed well ahead, but a new tempo is heard from the next beat, and Stop silences the rest", async () => {
    await page.locator('input[type="range"]').first().fill("60");
    await page.evaluate(() => (window.audioSources.length = 0));
    await page.getByTestId("metronome-play").first().click();
    // Just after the second beat, the next ones already placed.
    await page.waitForFunction(() => window.audioSources[1] && window.songverseMetronome.now() > window.audioSources[1].when + 0.1, null, { polling: 20 });
    await page.locator('input[type="range"]').first().fill("120");
    const changed = await page.evaluate(() => window.songverseMetronome.now());
    await page.waitForTimeout(1500);
    await page.getByTestId("metronome-play").first().click();
    const stopped = await page.evaluate(() => window.songverseMetronome.now());
    const { all, beats } = await page.evaluate(() => ({ all: window.audioSources.map((one) => one.when), beats: window.audioHeard(false).map((one) => one.when) }));
    const gaps = beats.slice(1).map((when, i) => Math.round((when - beats[i]) * 1000));
    const from = gaps.indexOf(500);
    check("a second apart up to the next beat, then half a second", from >= 1 && gaps.every((gap, i) => gap === (i < from ? 1000 : 500)) && beats[from] < changed + 1, `${gaps.join(" ")}, from ${(beats[from] - changed).toFixed(2)} s after`);
    check("nothing heard after Stop", beats.every((when) => when <= stopped) && all.some((when) => when > stopped + 0.5), `${all.filter((when) => when > stopped).length} silenced`);
  });

  await step("its tempo dragged from 50 to 170 within a beat: no beat twice, the accent on each bar's first", async () => {
    await page.locator('input[type="range"]').first().fill("50");
    await page.evaluate(() => window.songverseMetronome.clicks.splice(0));
    await page.getByTestId("metronome-play").first().click();
    // Just after the second beat.
    await page.waitForFunction(() => window.songverseMetronome.clicks[1] && window.songverseMetronome.now() > window.songverseMetronome.clicks[1].time + 0.1, null, { polling: 20 });
    for (const tempo of [60, 90, 130, 170]) await page.locator('input[type="range"]').first().fill(String(tempo));
    await page.waitForTimeout(3000);
    const clicks = await page.evaluate(() => window.songverseMetronome.clicks.map((click) => ({ position: click.position, level: click.level })));
    check("each beat once, in order", clicks.length > 6 && clicks.every((click, i) => click.position === i), clicks.map((click) => click.position).join(" "));
    check("accents every four beats", clicks.every((click) => (click.level === "accent") === (click.position % 4 === 0)));
    await page.getByTestId("metronome-play").first().click();
  });
} finally {
  await browser.close();
}
finish();

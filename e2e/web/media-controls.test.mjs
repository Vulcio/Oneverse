// The videos and sounds on the screens run from the operator's view (issue #995): paused, played again, moved in,
// slower or faster, without their sound, stopped and started again - a file's and YouTube's alike, on Songverse's
// operate page and the screen app's /operate. The screens say where they are, a screen that comes on late joins at the
// same place, and one that may play no sound says so. YouTube's subtitles: off, or in one of the video's languages.
// Only whoever may present is told where a screen is, or can change it.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { API, ONEVERSE, SCREEN, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";
import { takeScreens } from "../lib/operator.mjs";

const tmp = mkdtempSync("/tmp/media-controls-");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10,noise=alls=30:allf=t", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "60", "-g", "10", "-c:v", "libvpx", "-b:v", "1M", "-deadline", "realtime", "-cpu-used", "8", `${tmp}/film.webm`]);
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=330", "-t", "30", `${tmp}/tone.wav`]);

let page;
const step = stepper(() => page);
const leader = await user("Media leader");
const guest = await user("Media guest");
const set = await api(leader, "POST", "/setlists", { name: `Controls ${stamp}` });
const items = `/setlists/${set.id}/items`;
const add = async (name, shown, file, type) => {
  const made = await api(leader, "POST", items, { media: { name, shown } });
  const item = made.items?.at(-1);
  if (!item) throw new Error(JSON.stringify(made));
  if (file) {
    const form = new FormData();
    form.append("file", new Blob([readFileSync(`${tmp}/${file}`)], { type }), file);
    const answer = await fetch(`${API}${items}/${item.id}/media?seconds=30`, { method: "POST", headers: { Authorization: `Bearer ${leader.bearer}` }, body: form });
    if (!answer.ok) throw new Error(await answer.text());
  }
  return item;
};
const film = await add("Film", { kind: "video", duration: 60 }, "film.webm", "video/webm");
const tube = await add("Tube", { kind: "video", youtube: "dQw4w9WgXcQ", start: 12, end: 100 });
const tone = await add("Tone", { kind: "audio" }, "tone.wav", "audio/wav");
const token = (await api(leader, "POST", `/setlists/${set.id}/share-link`)).link.token;
await api(guest, "POST", `/set-invites/${token}/join`);

// YouTube's player as its API has it, on a clock of its own: YouTube itself isn't reached from the tests.
const YOUTUBE = `(() => {
  const tracks = [{ languageCode: "en", displayName: "English" }, { languageCode: "fr", displayName: "French" }, { languageCode: "fr", displayName: "French" }];
  window.YT = { Player: class {
    constructor(element, { events }) {
      Object.assign(this, { events, state: -1, base: 12, from: 0, rate: 1, silent: false, track: null });
      window.tube = this;
      setTimeout(() => { events.onReady(); this.set(1); }, 50);
    }
    now() { return this.state === 1 ? this.base + ((performance.now() - this.from) / 1000) * this.rate : this.base; }
    keep() { this.base = this.now(); this.from = performance.now(); }
    set(state) { this.keep(); this.state = state; this.events.onStateChange?.({ data: state }); }
    playVideo() { if (this.state !== 1) this.set(1); }
    pauseVideo() { if (this.state !== 2) this.set(2); }
    seekTo(to) { this.keep(); this.base = to; }
    getCurrentTime() { return this.now(); }
    getDuration() { return 212; }
    getPlayerState() { return this.state; }
    setPlaybackRate(rate) { this.keep(); this.rate = rate; this.events.onPlaybackRateChange?.({ data: rate }); }
    getPlaybackRate() { return this.rate; }
    mute() { this.silent = true; }
    unMute() { this.silent = false; }
    isMuted() { return this.silent; }
    loadModule(name) { setTimeout(() => { this.module = name; this.track = tracks[0]; this.events.onApiChange?.(); }, 50); }
    getOption(module, option) { return this.module === module && option === "tracklist" ? tracks : undefined; }
    setOption(module, option, value) { if (this.module === module && option === "track") this.track = value; }
    destroy() { window.tube = null; }
  } };
  window.onYouTubeIframeAPIReady?.();
})();`;

const browser = await chromium.launch();
const devices = [];
try {
  const errors = [];
  const opened = async (viewport, options) => {
    const one = await (await browser.newContext({ viewport, ...options })).newPage();
    one.setDefaultTimeout(10_000);
    one.on("pageerror", (error) => errors.push(error.message));
    return one;
  };
  /** A screen paired with the set, its page never clicked: as a TV's browser is, no sound until it is. */
  const screen = async (name, options) => {
    const tv = await opened({ width: 1280, height: 720 }, options);
    await tv.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      let clicked = false;
      addEventListener("pointerdown", () => (clicked = true), true);
      HTMLMediaElement.prototype.play = function () {
        return this.muted || clicked ? play.call(this) : Promise.reject(new DOMException("Nobody clicked", "NotAllowedError"));
      };
    });
    await tv.route(/^https:\/\/([\w-]+\.)?(youtube-nocookie\.com|ytimg\.com|youtube\.com)\//, (route) => (route.request().url() === "https://www.youtube.com/iframe_api" ? route.fulfill({ contentType: "text/javascript", body: YOUTUBE }) : route.fulfill({ contentType: "text/html", body: "<body style='background:#222'>" })));
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").textContent()).replace(/\W/g, "");
    await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `${name} ${stamp}`, setlistId: set.id });
    return tv;
  };
  const video = (tv, get, arg) => tv.locator(".sv-deck video").evaluate(get, arg);
  const near = (what, is, wanted, by = 1.5) => {
    if (!(Math.abs(is - wanted) <= by)) throw new Error(`${what}: ${is}, not about ${wanted}`);
  };
  const seconds = (text) => text.replace("−", "").split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

  const tv = await screen("TV");
  const desk = await opened({ width: 1366, height: 860 });
  const guestDevice = await syncDevice(guest);
  devices.push(guestDevice);
  guestDevice.send({ type: "join", setId: set.id, deviceId: `media-guest-${stamp}` });
  const controls = desk.getByTestId("media-controls");
  const time = async () => seconds(await controls.getByTestId("media-time").textContent());
  /** Dragged there and let go. */
  const moveTo = async (at) => {
    const bar = controls.getByTestId("media-position");
    await bar.evaluate((input, at) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(at));
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }, at);
    await bar.dispatchEvent("pointerup");
  };
  const put = async (name) => {
    await desk.getByTestId("operator-rundown-card").filter({ hasText: name }).click();
    await desk.getByTestId("operator-slide").first().click();
  };

  await step("a video on the screen: where it is, as the screen says, and that it can't play its sound yet", async () => {
    page = desk;
    await signIn(desk, leader);
    await desk.goto(`${WEB}/sets/${set.id}/operate`);
    await takeScreens(desk);
    await put("Film");
    await desk.locator('[data-testid="media-controls"][data-playing="true"][data-heard]').waitFor();
    await controls.getByTestId("media-silent").waitFor();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video")?.currentTime > 1.5);
    near("the time shown", await time(), await video(tv, (one) => one.currentTime));
    near("the time left", seconds(await controls.getByTestId("media-left").textContent()), 60 - (await time()), 2);
    await tv.mouse.click(600, 300);
    await controls.getByTestId("media-silent").waitFor({ state: "detached" });
    if (await controls.getByTestId("media-captions").count()) throw new Error("subtitles for a file");
    if (process.env.SHOTS) await desk.screenshot({ path: `${process.env.SHOTS}/file.png` });
  });

  await step("paused, moved while paused, played again from there", async () => {
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").paused);
    await moveTo(30);
    await tv.waitForFunction(() => Math.abs(document.querySelector(".sv-deck video").currentTime - 30) < 0.5);
    if (!(await video(tv, (one) => one.paused))) throw new Error("moving it played it");
    if ((await time()) !== 30) throw new Error(`the bar says ${await time()}`);
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return !one.paused && one.currentTime > 31 && one.currentTime < 36; });
  });

  await step("moved to a part it hasn't read yet, its file begun from the network and since kept by the screen", async () => {
    await tv.waitForFunction(async () => {
      const kept = await (await caches.open("oneverse-screen-files")).keys();
      const playing = new URL(document.querySelector(".sv-deck video").currentSrc);
      return kept.some((one) => one.url === playing.origin + playing.pathname) && !!navigator.serviceWorker.controller;
    });
    for (const to of [50, 12, 44, 25]) {
      await video(tv, (one, to) => (one.currentTime = to), to);
      await tv.waitForFunction((to) => { const one = document.querySelector(".sv-deck video"); return !one.error && !one.seeking && one.readyState >= 2; }, to);
    }
    const problem = await tv.evaluate(async () => {
      const { currentSrc } = document.querySelector(".sv-deck video");
      const [whole, one] = await Promise.all([fetch(currentSrc), fetch(currentSrc, { headers: { Range: "bytes=100-199" } })]);
      const [all, some] = await Promise.all([whole.arrayBuffer(), one.arrayBuffer()]);
      const same = new Uint8Array(some).every((byte, i) => byte === new Uint8Array(all)[100 + i]);
      return one.status === 206 && one.headers.get("content-range") === `bytes 100-199/${all.byteLength}` && some.byteLength === 100 && same ? null : `${one.status} ${one.headers.get("content-range")} ${some.byteLength}`;
    });
    if (problem) throw new Error(`a part of the kept file: ${problem}`);
  });

  await step("twice as fast, and without its sound", async () => {
    await controls.getByTestId("media-speed").selectOption("2");
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").playbackRate === 2);
    await controls.getByTestId("media-mute").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").muted);
    if (await controls.getByTestId("media-silent").count()) throw new Error("muted by the operator isn't a screen that can't play it");
    await controls.getByTestId("media-mute").click();
    await tv.waitForFunction(() => !document.querySelector(".sv-deck video").muted);
    await controls.getByTestId("media-speed").selectOption("1");
  });

  await step("a screen that comes on late is where the others are", async () => {
    await controls.getByTestId("media-again").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").currentTime > 2);
    const late = await screen("Late");
    await late.waitForFunction(() => document.querySelector(".sv-deck video")?.currentTime > 3);
    const [a, b] = await Promise.all([tv, late].map((one) => video(one, (two) => two.currentTime)));
    near("the late screen", b, a, 1);
    await late.context().close();
  });

  await step("a screen whose network fails it as the video is moved goes on by itself", async () => {
    const weak = await screen("Weak", { serviceWorkers: "block" });
    let failing = false;
    let failed = 0;
    await weak.route(/\/decks\/files\//, (route) => {
      if (!failing || failed >= 2) return route.continue();
      failed++;
      return route.abort("connectionreset");
    });
    await weak.waitForFunction(() => document.querySelector(".sv-deck video")?.currentTime > 1);
    failing = true;
    await moveTo(45);
    await weak.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return one.currentTime > 46 && !one.paused && !one.error; });
    if (failed !== 2) throw new Error(`failed ${failed} times`);
    near("the screen that failed", await video(weak, (one) => one.currentTime), await video(tv, (one) => one.currentTime), 1);
    await weak.context().close();
  });

  await step("stopped at its beginning, started again", async () => {
    await controls.getByTestId("media-stop").click();
    await tv.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return one.paused && one.currentTime < 0.5; });
    await controls.getByTestId("media-again").click();
    await tv.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return !one.paused && one.currentTime > 0.5; });
  });

  await step("on YouTube: its player follows, its subtitles off until a language is picked, off again", async () => {
    await put("Tube");
    await tv.waitForFunction(() => window.tube?.getPlayerState() === 1);
    const captions = controls.getByTestId("media-captions");
    await captions.locator("option", { hasText: "French" }).waitFor({ state: "attached" });
    const offered = await captions.locator("option").allTextContents();
    if (offered.join() !== "Subtitles off,Subtitles: English,Subtitles: French") throw new Error(offered.join());
    const track = () => tv.evaluate(() => window.tube.track?.languageCode ?? null);
    if ((await track()) !== null) throw new Error(`subtitles nobody asked for: ${await track()}`);
    await captions.selectOption("fr");
    await tv.waitForFunction(() => window.tube.track?.languageCode === "fr");
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => window.tube.getPlayerState() === 2);
    // Its bar goes from where the set starts it to where it ends it.
    await moveTo(40);
    await tv.waitForFunction(() => Math.abs(window.tube.getCurrentTime() - 40) < 0.5);
    // …as asked, then as the screen says.
    await desk.locator('[data-testid="media-controls"][data-heard]').waitFor();
    if ((await time()) !== 28 || seconds(await controls.getByTestId("media-left").textContent()) !== 60) throw new Error(`${await time()} ${await controls.getByTestId("media-left").textContent()}`);
    if ((await track()) !== "fr") throw new Error("the subtitles went as it was moved");
    if (process.env.SHOTS) await desk.screenshot({ path: `${process.env.SHOTS}/youtube.png` });
    await captions.selectOption("");
    await tv.waitForFunction(() => !window.tube.track?.languageCode);
    await controls.getByTestId("media-speed").selectOption("1.5");
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => window.tube.getPlayerState() === 1 && window.tube.getPlaybackRate() === 1.5);
    await controls.getByTestId("media-stop").click();
    await tv.waitForFunction(() => window.tube.getPlayerState() === 2 && Math.abs(window.tube.getCurrentTime() - 12) < 0.5);
  });

  await step("a sound, from the screen app's console on a phone; what was asked of the video is forgotten once left", async () => {
    const phone = await opened({ width: 390, height: 844 });
    page = phone;
    await phone.goto(`${SCREEN}/operate/${set.id}`);
    await phone.waitForURL(`${ONEVERSE}/sign-in**`);
    await phone.waitForLoadState("networkidle");
    await phone.fill("#signin-email", leader.email);
    await phone.fill("#signin-password", "hunter2pass");
    await phone.getByRole("button", { name: /Sign in/ }).first().click();
    await phone.waitForURL(`${SCREEN}/operate/${set.id}**`);
    await put("Tone");
    await phone.locator('[data-testid="media-controls"][data-playing="true"][data-heard]').waitFor();
    await phone.getByTestId("media-play").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck audio")?.paused);
    await phone.locator('[data-testid="media-controls"][data-playing="false"]').waitFor();
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 0) throw new Error(`the page is ${wide}px too wide`);
    if (process.env.SHOTS) await phone.screenshot({ path: `${process.env.SHOTS}/phone.png` });
    page = desk;
    await put("Film");
    await tv.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return one && !one.paused && one.playbackRate === 1; });
    await phone.context().close();
  });

  // --- who's told, who may
  const mine = await syncDevice(leader);
  devices.push(mine);
  mine.send({ type: "join", setId: set.id, deviceId: `media-mine-${stamp}` });
  const played = await mine.next((m) => m.type === "played", 5000);
  check("whoever may present is told where a screen's video is", played?.playing === true && played.duration > 59 && !!played.screen, JSON.stringify(played));
  check("someone who may not isn't", !(await guestDevice.next((m) => m.type === "played", 500)));
  const { session } = await mine.next((m) => m.type === "session" && !!m.session?.presenting);
  const playback = { slide: played?.slide, from: 0, to: 0, element: played?.element, playing: false, position: 1, at: Date.now(), speed: 1 };
  guestDevice.send({ type: "command", id: `media-guest-cmd-${stamp}`, op: { kind: "present", presenting: { ...session.presenting, playback } } });
  const refused = await guestDevice.next((m) => m.type === "error");
  check("…nor can they pause it", refused?.code === "forbidden", JSON.stringify(refused));
  check("no page errors", errors.length === 0, errors.join("\n"));
} finally {
  for (const device of devices) device.close();
  await browser.close();
}
finish();

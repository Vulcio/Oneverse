// A set's video in several languages, with subtitles (issue #996): both read out of the file as it's added, others
// given with it; the original language played unless whoever runs the screens picks another, in time with the video
// whatever is done to it; subtitles off until a language is picked, and off again.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { SCREEN, WEB, addToSet, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { takeScreens } from "../lib/operator.mjs";

const tmp = mkdtempSync("/tmp/video-tracks-");
writeFileSync(`${tmp}/inside.srt`, "1\n00:00:00,000 --> 00:00:30,000\nBonjour à tous\n\n2\n00:00:30,000 --> 00:01:00,000\n<i>Plus tard</i>\n");
writeFileSync(`${tmp}/film.en.srt`, "1\n00:00:00,000 --> 00:01:00,000\nHello everyone\n");
writeFileSync(`${tmp}/words.srt`, "Just words");
// English first, as browsers play it, then French, and French subtitles: what a film's MP4 holds, in codecs any Chromium plays.
execFileSync("ffmpeg", [
  ...["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10", "-f", "lavfi", "-i", "sine=frequency=440", "-f", "lavfi", "-i", "sine=frequency=880", "-i", `${tmp}/inside.srt`],
  ...["-map", "0:v", "-map", "1:a", "-map", "2:a", "-map", "3:s", "-t", "60", "-c:v", "libvpx-vp9", "-deadline", "realtime", "-g", "10", "-c:a", "libopus", "-c:s", "mov_text", "-strict", "-2"],
  ...["-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=fra", "-metadata:s:s:0", "language=fra", `${tmp}/film.mp4`],
]);
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=660", "-t", "60", `${tmp}/dub.ogg`]);

let page;
const step = stepper(() => page);
const leader = await user("Tracks leader");
const set = await api(leader, "POST", "/setlists", { name: `Tracks ${stamp}` });
const element = async () => {
  const item = (await api(leader, "GET", `/setlists/${set.id}`)).items.at(-1);
  return (await api(leader, "GET", `/setlists/${set.id}/items/${item.id}/song`)).deck.document.slides[0].elements[0];
};
const languages = (tracks) => (tracks ?? []).map((one) => one.language).join();

const browser = await chromium.launch();
try {
  const errors = [];
  const opened = async (viewport) => {
    const one = await (await browser.newContext({ viewport })).newPage();
    one.setDefaultTimeout(10_000);
    one.on("pageerror", (error) => errors.push(error.message));
    return one;
  };
  const desk = await opened({ width: 1366, height: 900 });
  page = desk;
  await signIn(desk, leader);
  await desk.goto(`${WEB}/sets/${set.id}`);
  const rows = (within, kind) => within.locator(`[data-testid="set-video-track-row"][data-kind="${kind}"]`);
  const spoken = (within, kind) => rows(within, kind).getByTestId("set-video-track-language").evaluateAll((all) => all.map((one) => one.value).join());

  await step("its languages and subtitles are found in the file; others given with it", async () => {
    const panel = await addToSet(desk, { filter: "video" });
    await panel.getByTestId("set-media-video").setInputFiles(`${tmp}/film.mp4`);
    await rows(panel, "captions").waitFor({ timeout: 30_000 });
    if ((await spoken(panel, "audio")) !== "en,fr" || (await spoken(panel, "captions")) !== "fr") throw new Error(`${await spoken(panel, "audio")} ${await spoken(panel, "captions")}`);
    await panel.getByTestId("set-video-track").setInputFiles([`${tmp}/film.en.srt`, `${tmp}/dub.ogg`, `${tmp}/words.srt`]);
    await panel.getByText("words.srt isn't an SRT or VTT").waitFor();
    if ((await spoken(panel, "captions")) !== "fr,en" || (await spoken(panel, "audio")) !== "en,fr,") throw new Error(`given: ${await spoken(panel, "audio")} ${await spoken(panel, "captions")}`);
    // One whose language nobody said isn't kept.
    await panel.getByText("it won't be kept").waitFor();
    if (process.env.SHOTS) await panel.getByTestId("set-video-tracks").screenshot({ path: `${process.env.SHOTS}/tracks.png` });
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("film is in the set.").waitFor();
    const film = await element();
    if (film.language !== "en" || languages(film.audio) !== "fr" || languages(film.captions) !== "fr,en") throw new Error(JSON.stringify(film));
  });

  const tv = await opened({ width: 1280, height: 720 });
  await tv.goto(`${SCREEN}/`);
  const code = (await tv.getByTestId("screen-code").textContent()).replace(/\W/g, "");
  await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `Tracks TV ${stamp}`, setlistId: set.id });
  const controls = desk.getByTestId("media-controls");
  const film = (get) => tv.locator(".sv-deck video").evaluate(get);
  /** Both playing, as one. */
  const together = () =>
    tv.waitForFunction(() => {
      const [video, sound] = [document.querySelector(".sv-deck video"), document.querySelector('.sv-deck [data-element="video-sound"]')];
      return video && sound && !video.paused && !sound.paused && video.muted && !sound.muted && Math.abs(video.currentTime - sound.currentTime) < 0.1;
    });
  const says = (text) => tv.locator('.sv-deck [data-element="captions"]').getByText(text).waitFor();

  await step("on a screen: its original language, no subtitles", async () => {
    await desk.goto(`${WEB}/sets/${set.id}/operate`);
    await takeScreens(desk);
    await desk.getByTestId("operator-rundown-card").filter({ hasText: "film" }).click();
    await desk.getByTestId("operator-slide").first().click();
    await desk.locator('[data-testid="media-controls"][data-playing="true"][data-heard]').waitFor();
    await tv.mouse.click(600, 300);
    await tv.waitForFunction(() => document.querySelector(".sv-deck video")?.muted === false);
    if (await tv.locator('.sv-deck [data-element="video-sound"], .sv-deck [data-element="captions"]').count()) throw new Error("a language or subtitles nobody picked");
    const offered = await Promise.all(["media-audio", "media-captions"].map((id) => controls.getByTestId(id).locator("option").allTextContents()));
    if (offered.map((one) => one.join()).join("|") !== "Audio: English (original),Audio: French|Subtitles off,Subtitles: French,Subtitles: English") throw new Error(JSON.stringify(offered));
  });

  await step("in French, in time with the video: paused, moved, faster, without its sound", async () => {
    await controls.getByTestId("media-audio").selectOption({ label: "Audio: French" });
    await together();
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").paused && document.querySelector('.sv-deck [data-element="video-sound"]').paused);
    const bar = controls.getByTestId("media-position");
    await bar.evaluate((input) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "40");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await bar.dispatchEvent("pointerup");
    await controls.getByTestId("media-play").click();
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").currentTime > 40);
    await together();
    await controls.getByTestId("media-speed").selectOption("1.5");
    await tv.waitForFunction(() => document.querySelector(".sv-deck video").playbackRate === 1.5 && document.querySelector('.sv-deck [data-element="video-sound"]').playbackRate > 1.4);
    await together();
    await controls.getByTestId("media-speed").selectOption("1");
    await controls.getByTestId("media-mute").click();
    await tv.waitForFunction(() => document.querySelector('.sv-deck [data-element="video-sound"]').muted);
    if (!(await film((one) => one.muted))) throw new Error("its own sound came back");
    await controls.getByTestId("media-mute").click();
    await together();
  });

  await step("subtitles in one language, in the other, off again", async () => {
    const captions = controls.getByTestId("media-captions");
    await captions.selectOption({ label: "Subtitles: French" });
    await says("Plus tard");
    if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/tv-captions.png` });
    if (process.env.SHOTS) await controls.screenshot({ path: `${process.env.SHOTS}/controls-tracks.png` });
    await captions.selectOption({ label: "Subtitles: English" });
    await says("Hello everyone");
    await captions.selectOption("");
    await tv.locator('.sv-deck [data-element="captions"]').waitFor({ state: "detached" });
    await controls.getByTestId("media-audio").selectOption({ label: "Audio: English (original)" });
    await tv.locator('.sv-deck [data-element="video-sound"]').waitFor({ state: "detached" });
    await tv.waitForFunction(() => { const one = document.querySelector(".sv-deck video"); return !one.paused && !one.muted; });
  });

  await step("changed in the set: French said to be the original, the English subtitles taken off", async () => {
    // From a device that doesn't run the screens.
    const other = await opened({ width: 1366, height: 900 });
    page = other;
    await signIn(other, leader);
    await other.goto(`${WEB}/sets/${set.id}`);
    await other.waitForLoadState("networkidle");
    await other.getByTestId("set-song-row").filter({ hasText: "film" }).getByTestId("set-media-edit").click();
    const dialog = other.getByTestId("set-media-dialog");
    await rows(dialog, "captions").nth(1).waitFor();
    await dialog.getByTestId("set-video-original").selectOption({ label: "French" });
    await rows(dialog, "captions").nth(1).getByTestId("set-video-track-remove").click();
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    const now = await element();
    if (now.audio?.[0].original !== true || languages(now.captions) !== "fr") throw new Error(JSON.stringify(now));
    // The screen, told of it, plays the original at once.
    await together();
  });

  check("no page errors", errors.length === 0, errors.join("\n"));
} finally {
  await browser.close();
}
finish();

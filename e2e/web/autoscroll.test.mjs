// Autoscroll (issue #414): in Practice as in Live, its own button (not Play), paced by the song's
// bars and stretched to its duration when it has one - "~" the length worked out from the tempo
// when it hasn't - and following the music (the metronome here) while it plays. The time beside it
// sets how long the page takes, kept on the device or saved to the song (issue #963).
import { chromium } from "playwright";
import { WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Autoscroll");
const verses = Array.from({ length: 40 }, (_, i) => `[G]Line ${i + 1} of the [C]song and [D]on it goes`).join("\n");
const content = `{start_of_verse}\n${verses}\n{end_of_verse}\n`;
// Ten seconds long: it reaches its end within the test.
const timed = await api(me, "POST", "/song-versions", { title: `Timed ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, durationSeconds: 10, content, contentFormat: "CHORDPRO" });
// No duration: its length from its bars - 40 lines of 3 chords, 3 bars each, 4 beats at 120 BPM: 4 minutes.
const untimed = await api(me, "POST", "/song-versions", { title: `Untimed ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 120, content, contentFormat: "CHORDPRO" });

const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await signIn(page, me);
await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
const scrollY = () => page.evaluate(() => window.scrollY);
const bottom = () => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
const control = () => page.getByTestId("practice-autoscroll");

await step("Practice: the song's length, its own icon, not Play", async () => {
  await page.goto(`${WEB}/library/${timed.id}`);
  await page.waitForLoadState("networkidle");
  if ((await page.getByTestId("practice-length").innerText()).trim() !== "0:10") throw new Error(await page.getByTestId("practice-length").innerText());
  await control().getByRole("button", { name: "Start autoscroll" }).waitFor();
  if (!(await control().locator("svg.lucide-chevrons-down").count())) throw new Error("not the autoscroll icon");
  if (await control().locator("svg.lucide-play").count()) throw new Error("a Play icon");
});

await step("it goes through the song in its duration, line by line, then stops", async () => {
  const start = Date.now();
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await control().getByRole("button", { name: "Pause autoscroll" }).waitFor();
  await control().getByText("0:10").waitFor();
  await page.waitForTimeout(4000);
  const partway = await scrollY();
  if (partway <= 0 || partway >= (await bottom()) - 2) throw new Error(`after 4s of 10: ${partway} of ${await bottom()}`);
  // Line 20 of 40, at 5s: about a third of the way down what's seen.
  await page.waitForTimeout(1000 - (Date.now() - start - 4000));
  const line = await page.locator("[data-line-id]", { hasText: "Line 20 of" }).first().evaluate((el) => el.getBoundingClientRect().top / window.innerHeight);
  if (line < 0.15 || line > 0.55) throw new Error(`line 20 at ${line} of the screen at 5s`);
  await control().getByRole("button", { name: "Start autoscroll" }).waitFor({ timeout: 10000 });
  const took = (Date.now() - start) / 1000;
  if (took < 8 || took > 13) throw new Error(`ended after ${took}s`);
  // The song's end is at the bottom of the screen, just above this control: no further (issue #972).
  const gap = await page.evaluate(() => {
    const last = [...document.querySelectorAll("[data-line-id]")].at(-1).getBoundingClientRect().bottom;
    return document.querySelector('[data-testid="practice-autoscroll"]').getBoundingClientRect().top - last;
  });
  if (gap < 0 || gap > 120) throw new Error(`the last line ends ${gap}px above the control`);
});

await step("paused, it stays; started again, it carries on from there", async () => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForTimeout(1500);
  await control().getByRole("button", { name: "Pause autoscroll" }).click();
  const paused = await scrollY();
  if (paused <= 0) throw new Error("didn't scroll");
  await page.waitForTimeout(500);
  if ((await scrollY()) !== paused) throw new Error("still scrolling after pausing");
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForFunction((from) => window.scrollY > from + 20, paused, { timeout: 5000 });
  await control().getByRole("button", { name: "Pause autoscroll" }).click();
});

await step("scrolled by hand, it lets go, then carries on from there (#508)", async () => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForTimeout(1000);
  await page.mouse.move(640, 400);
  // A trackpad's or wheel's scroll, a few moves in a row: autoscroll doesn't touch the page meanwhile.
  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(60);
  }
  const left = await scrollY();
  await page.waitForTimeout(100);
  if (Math.abs((await scrollY()) - left) > 1) throw new Error(`moved while the hand was on it: ${left} -> ${await scrollY()}`);
  // Then it carries on from where it was left, forwards, never back to where it was.
  await page.waitForFunction((from) => window.scrollY > from + 1, left, { timeout: 5000 });
  if ((await scrollY()) < left) throw new Error("went back");
  await control().getByRole("button", { name: "Pause autoscroll" }).click();
});

await step("no duration: the length worked out from the tempo, marked as a guess", async () => {
  await page.goto(`${WEB}/library/${untimed.id}`);
  await page.waitForLoadState("networkidle");
  const length = page.getByTestId("practice-length");
  if ((await length.innerText()).trim() !== "~2:40") throw new Error(await length.innerText());
});

const time = () => page.getByTestId("song-time");
const timeButton = () => page.getByTestId("practice-autoscroll-time");
await step("its time, beside autoscroll: changed by 5 seconds or typed, kept on the device, the page following", async () => {
  if ((await timeButton().innerText()).trim() !== "~2:40") throw new Error(await timeButton().innerText());
  await timeButton().click();
  await time().getByText("Worked out from the tempo").waitFor();
  await time().getByRole("button", { name: "Longer" }).click();
  await timeButton().getByText("2:45", { exact: true }).waitFor();
  await time().getByRole("button", { name: "Shorter" }).click();
  await time().getByRole("button", { name: "Shorter" }).click();
  await timeButton().getByText("2:35", { exact: true }).waitFor();
  // Not a time: put back as it was.
  await page.getByTestId("song-time-input").fill("soon");
  await page.getByTestId("song-time-input").press("Enter");
  if ((await page.getByTestId("song-time-input").inputValue()) !== "2:35") throw new Error(await page.getByTestId("song-time-input").inputValue());
  await page.keyboard.press("Escape");
  await time().waitFor({ state: "detached" });
  // Scrolling at 2:35, then in 20 seconds: much faster, from where it is, at once and without a leap.
  await page.evaluate(() => window.scrollTo(0, 0));
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForTimeout(1500);
  const slow = await scrollY();
  await timeButton().click();
  await page.evaluate(() => {
    window.__scrolled = [];
    const record = () => window.__scrolled.push(window.scrollY) < 2000 && requestAnimationFrame(record);
    record();
  });
  await page.getByTestId("song-time-input").fill("0:20");
  await page.getByTestId("song-time-input").press("Enter");
  await page.waitForTimeout(2500);
  const fast = (await scrollY()) - slow;
  if (fast < slow * 3) throw new Error(`2:35: ${slow}px in 1.5s; 0:20: ${fast}px in 2.5s`);
  const leap = await page.evaluate(() => Math.max(...window.__scrolled.slice(1).map((y, i) => y - window.__scrolled[i])));
  if (leap > 80) throw new Error(`a leap of ${leap}px`);
  await page.keyboard.press("Escape");
  await control().getByRole("button", { name: "Pause autoscroll" }).click();
  await page.reload();
  await timeButton().getByText("0:20", { exact: true }).waitFor();
  if ((await api(me, "GET", `/song-versions/${untimed.id}`)).documentJson.defaults.durationSeconds) throw new Error("saved to the song without being asked");
});

await step("put back to what it was, or saved to the song", async () => {
  await timeButton().click();
  await page.getByTestId("song-time-reset").getByText("Back to ~2:40").click();
  await timeButton().getByText("~2:40", { exact: true }).waitFor();
  await page.getByTestId("song-time-input").fill("3:05");
  await page.getByTestId("song-time-input").press("Enter");
  await page.getByTestId("song-time-save").click();
  await page.getByTestId("song-time-save").waitFor({ state: "detached" });
  await timeButton().getByText("3:05", { exact: true }).waitFor();
  const saved = (await api(me, "GET", `/song-versions/${untimed.id}`)).documentJson.defaults.durationSeconds;
  if (saved !== 185) throw new Error(`saved ${saved}`);
  await page.reload();
  await page.getByTestId("practice-length").getByText("3:05", { exact: true }).waitFor();
});

await step("with the metronome playing, it follows the music", async () => {
  await page.getByTestId("practice-metronome").click();
  await page.locator('[data-testid="practice-metronome"][aria-pressed="true"]').waitFor();
  await control().getByRole("button", { name: "Start autoscroll" }).click();
  await control().getByText("With the music").waitFor();
  // The pace is the music's: no time to change.
  if (await timeButton().count()) throw new Error("a time while following");
  // The metronome counts in, then the page goes on with its beats.
  await page.waitForFunction(() => window.scrollY > 0, null, { timeout: 15000 });
  // Read ahead by hand: the page stays there a moment, then comes back to the music (#508).
  const following = await scrollY();
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 2000);
  await page.waitForFunction((from) => window.scrollY > from + 1000, following);
  const ahead = await scrollY();
  await page.waitForTimeout(1500);
  if ((await scrollY()) < ahead - 2) throw new Error(`back to the music too soon: ${ahead} -> ${await scrollY()}`);
  await page.waitForFunction((from) => window.scrollY < from - 500, ahead, { timeout: 8000 });
  // Stopped: its own clock again.
  await page.getByTestId("practice-metronome").click();
  await timeButton().waitFor();
  await control().getByRole("button", { name: "Pause autoscroll" }).click();
});

await step("Live: the same icon, no Play", async () => {
  await page.goto(`${WEB}/library/${untimed.id}/live`);
  await page.getByTestId("live-view").waitFor();
  const button = page.getByRole("button", { name: "Start autoscroll" });
  await button.waitFor();
  if (!(await button.locator("svg.lucide-chevrons-down").count()) || (await button.locator("svg.lucide-play").count())) throw new Error("not the autoscroll icon");
  if (!(await page.getByTestId("live-details").innerText()).includes("3:05")) throw new Error(await page.getByTestId("live-details").innerText());
});

await step("Live: songs in segue, the page never leaps from one to the next", async () => {
  const body = (lines) => `{start_of_verse}\n${Array.from({ length: lines }, (_, i) => `[G]Line ${i + 1} of the [C]song`).join("\n")}\n{end_of_verse}\n`;
  const set = await api(me, "POST", "/setlists", { name: `Segue ${stamp}` });
  let items = [];
  for (const title of ["First", "Second"]) {
    const { id } = await api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, durationSeconds: 12, content: body(14), contentFormat: "CHORDPRO" });
    items = (await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: id })).items;
  }
  await api(me, "PATCH", `/setlists/${set.id}/items/${items[0].id}`, { transition: "SEGUE" });
  await page.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const scroller = document.querySelector('[data-testid="live-scroll"]');
    window.__path = [];
    const record = () => {
      window.__path.push([performance.now(), scroller.scrollTop]);
      requestAnimationFrame(record);
    };
    record();
  });
  await page.getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForURL(`**/live/${items[1].id}**`, { timeout: 20000 });
  await page.waitForTimeout(3000);
  // Its speed over each half second: under twice its average, and never back.
  const { fastest, average, back } = await page.evaluate(() => {
    const path = window.__path;
    const start = path.findIndex(([, y]) => y > 0);
    let fastest = 0;
    let back = 0;
    for (let i = start, j = start; i < path.length; i++) {
      while (path[i][0] - path[j][0] > 500) j++;
      if (path[i][0] - path[j][0] > 400) fastest = Math.max(fastest, ((path[i][1] - path[j][1]) / (path[i][0] - path[j][0])) * 1000);
      if (i > start) back = Math.max(back, path[i - 1][1] - path[i][1]);
    }
    const [from, to] = [path[start], path.at(-1)];
    return { fastest, average: ((to[1] - from[1]) / (to[0] - from[0])) * 1000, back };
  });
  if (back > 1) throw new Error(`went back ${back}px`);
  if (fastest > average * 2) throw new Error(`up to ${Math.round(fastest)}px/s, ${Math.round(average)}px/s on average`);
});

await step("Live: it ends with the last song's end at the bottom, the last song current though it's short (#972)", async () => {
  const body = (lines) => `{start_of_verse}\n${Array.from({ length: lines }, (_, i) => `[G]Line ${i + 1} of the [C]song`).join("\n")}\n{end_of_verse}\n`;
  const set = await api(me, "POST", "/setlists", { name: `Short end ${stamp}` });
  let items = [];
  for (const [title, lines] of [["Long", 14], ["Short", 2]]) {
    const { id } = await api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, durationSeconds: 5, content: body(lines), contentFormat: "CHORDPRO" });
    items = (await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: id })).items;
  }
  await api(me, "PATCH", `/setlists/${set.id}/items/${items[0].id}`, { transition: "SEGUE" });
  await page.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Start autoscroll" }).click();
  await page.waitForURL(`**/live/${items[1].id}**`, { timeout: 15000 });
  await page.getByRole("button", { name: "Start autoscroll" }).waitFor({ timeout: 15000 });
  const { gap, top } = await page.evaluate(() => {
    const scroller = document.querySelector('[data-testid="live-scroll"]');
    // The last song's end: its lines, then what comes next.
    const last = [...scroller.querySelectorAll('[data-testid="live-song"]')].at(-1).getBoundingClientRect().bottom;
    const controls = document.querySelector('[data-testid="live-controls"]').getBoundingClientRect().top;
    return { gap: Math.min(controls, scroller.getBoundingClientRect().bottom) - last, top: scroller.scrollTop };
  });
  if (top <= 0) throw new Error("didn't scroll");
  if (gap < -1 || gap > 20) throw new Error(`the song ends ${gap}px above the bottom`);
  // Reached its end: the page counts as played.
  await page.waitForFunction((id) => JSON.parse(localStorage.getItem(`songverse.sets.progress.${id}`) ?? "{}").played?.length >= 2, set.id);
  // Still the short song's a moment later, and by hand it goes further.
  await page.waitForTimeout(500);
  if (!page.url().includes(`/live/${items[1].id}`)) throw new Error(`back on ${page.url()}`);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, 150);
  await page.waitForFunction((from) => document.querySelector('[data-testid="live-scroll"]').scrollTop > from + 100, top);
});

await browser.close();
finish();

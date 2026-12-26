// The screen stays on (issue #969) over a song, in any mode, a set and the Metronome, and is let go elsewhere. Safari
// refuses a page that hasn't been tapped yet: it's asked for again on the next tap. A stand-in for navigator.wakeLock
// refuses the same way.
import { chromium } from "playwright";
import { WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Awake");
const song = await api(me, "POST", "/song-versions", { title: `Awake ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, content: "[G]Here I [C]am\n", contentFormat: "CHORDPRO" });
const set = await api(me, "POST", "/setlists", { name: `Awake ${stamp}` });
const { items } = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  await context.addInitScript(() => {
    window.wakeLocks = new Set();
    window.wakeRefused = 0;
    const request = async () => {
      if (!navigator.userActivation.hasBeenActive) {
        window.wakeRefused++;
        throw new DOMException("Not allowed", "NotAllowedError");
      }
      const lock = { released: false, release: async () => void ((lock.released = true), window.wakeLocks.delete(lock)) };
      window.wakeLocks.add(lock);
      return lock;
    };
    Object.defineProperty(Navigator.prototype, "wakeLock", { configurable: true, get: () => ({ request }) });
  });
  page = await context.newPage();
  await signIn(page, me);
  const held = (count) => page.waitForFunction((n) => window.wakeLocks.size === n, count, { timeout: 5000 });
  const open = async (path, mode = "practice") => {
    await page.evaluate((to) => localStorage.setItem("songverse.mode", to), mode);
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState("networkidle");
  };

  for (const [name, path, mode] of [
    ["a song in Practice", `/library/${song.id}`, "practice"],
    ["a set's song", `/sets/${set.id}/songs/${items[0].id}`, "practice"],
    ["Live", `/library/${song.id}/live`, "live"],
    ["the Metronome", "/metronome", "practice"],
  ]) {
    await step(`${name}: refused as it opens, kept on from the first tap`, async () => {
      await open(path, mode);
      await page.waitForFunction(() => window.wakeRefused > 0);
      await held(0);
      await page.touchscreen.tap(700, 500);
      await held(1);
    });
  }
  await step("taken back by the device: asked for again on the next tap", async () => {
    await page.evaluate(() => [...window.wakeLocks].forEach((lock) => lock.release()));
    await held(0);
    await page.touchscreen.tap(700, 500);
    await held(1);
  });
  await step("the library lets the screen sleep", async () => {
    await open("/library/songs");
    await page.touchscreen.tap(700, 5);
    await page.waitForTimeout(500);
    await held(0);
  });
} finally {
  await browser.close();
}
finish();

// Opening songs fast, and saying so while the app isn't ready (issues #980, #981):
// a page drawn by the server shows before its code runs. Until it does, a
// message says it's loading, or updating when the code changed, and a button
// tapped too early is pressed once it can be. In a set, the next song is
// loaded before it's asked for, and reading songs doesn't load the session
// and the sidebar's lists again. A song's page is ready before the tap, its first screen drawn
// before the rest, and an update's code taken from where it was fetched ahead (issue #982).
import { chromium } from "playwright";
import { WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Ready");
const set = await api(me, "POST", "/setlists", { name: `Quick ${stamp}` });
let items;
for (const n of [1, 2, 3, 4]) {
  const song = await api(me, "POST", "/song-versions", { title: `Swift ${n} ${stamp}`, language: "en", artists: ["Band"], content: "[G]One two [C]three four\n", contentFormat: "CHORDPRO" });
  ({ items } = await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id }));
}

const browser = await chromium.launch();
// Without the service worker's copies: the code comes from the network, held up here.
const context = await browser.newContext({ viewport: { width: 820, height: 1100 }, serviceWorkers: "block" });
page = await context.newPage();
await signIn(page, me);
const notice = page.getByTestId("app-loading");

/** Opens a page whose code comes only when let through. */
async function openHeld(path) {
  let release;
  const held = new Promise((done) => (release = done));
  await page.route("**/assets/*.js", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${WEB}${path}`, { waitUntil: "commit" });
  return async () => {
    release();
    await page.waitForFunction(() => !document.documentElement.dataset.loading, null, { timeout: 20000 });
    await page.unroute("**/assets/*.js");
  };
}

await step("while the page's code is on its way, it says so; then it's gone", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForFunction(() => localStorage.getItem("oneverse.build"));
  const release = await openHeld("/library");
  await notice.getByText("Loading…").waitFor({ timeout: 10000 });
  await release();
  if (await notice.isVisible()) throw new Error("still there");
});

await step("after an update, it says it's updating", async () => {
  await page.evaluate(() => localStorage.setItem("oneverse.build", "/assets/older.js"));
  const release = await openHeld("/library");
  await notice.getByText("Updating Songverse…").waitFor({ timeout: 10000 });
  await release();
  if ((await page.evaluate(() => localStorage.getItem("oneverse.build"))) === "/assets/older.js") throw new Error("the update isn't remembered");
});

await step("a button tapped too early is pressed once the app can answer", async () => {
  const release = await openHeld("/library");
  const bell = page.getByRole("button", { name: /^Notifications/ }).first();
  await bell.waitFor();
  await bell.click();
  await notice.waitFor();
  await release();
  await page.locator('[data-slot="popover-content"], [data-slot="dropdown-menu-content"], [role="dialog"], [role="menu"]').first().waitFor({ timeout: 10000 });
  await page.keyboard.press("Escape");
});

await step("Live: the next song is there before it's asked for, and nothing else is loaded again", async () => {
  await page.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
  await page.getByTestId("live-next").waitFor();
  const asked = [];
  page.on("request", (request) => request.method() === "GET" && asked.push(new URL(request.url()).pathname));
  for (const next of [1, 2]) {
    const its = `/setlists/${set.id}/items/${items[next].id}/song`;
    for (let i = 0; i < 50 && !asked.includes(its); i++) await page.waitForTimeout(100);
    if (next > 1 && !asked.includes(its)) throw new Error(`song ${next + 1} wasn't loaded ahead`);
    await page.waitForTimeout(500);
    asked.length = 0;
    await page.getByTestId("live-next").click();
    await page.locator(`[data-testid="live-song"][data-item="${items[next].id}"]`).waitFor();
    await page.waitForTimeout(300);
    const again = asked.filter((path) => ["/teams", "/songbooks", "/setlists"].includes(path));
    if (again.length > 0) throw new Error(`loaded again: ${again}`);
  }
});

await step("…and a change to the set still shows", async () => {
  await api(me, "PATCH", `/setlists/${set.id}/items/${items[3].id}`, { transposeSteps: 2, notes: "Slower here" });
  await page.waitForTimeout(500);
  await page.getByTestId("live-next").click();
  await page.locator(`[data-testid="live-song"][data-item="${items[3].id}"]`).getByText("A", { exact: true }).first().waitFor({ timeout: 10000 });
});

await step("a song's page is ready before a song is tapped", async () => {
  const code = [];
  page.on("request", (request) => code.push(new URL(request.url()).pathname));
  const ahead = page.waitForRequest((request) => /_songVersionId-[^/]*\.js$/.test(request.url()), { timeout: 15000 });
  await page.goto(`${WEB}/library`);
  await ahead;
  await page.waitForTimeout(1500);
  code.length = 0;
  await page.locator('main a[href^="/library/"], [data-slot="sidebar-inset"] a[href^="/library/"]').filter({ hasText: "Swift" }).first().click();
  await page.locator('[data-testid="song-chart"]').first().waitFor();
  const late = code.filter((path) => /_songVersionId-/.test(path));
  if (late.length > 0) throw new Error(`still loaded on the tap: ${late}`);
});

await step("a chart opened from the app is drawn whole, its end just after its start", async () => {
  const long = await api(me, "POST", "/song-versions", { title: `Long ${stamp}`, language: "en", artists: ["Band"], content: Array.from({ length: 12 }, (_, v) => `{start_of_verse}\n${Array.from({ length: 6 }, (_, l) => `[G]Line ${l} of the [C]verse ${v}`).join("\n")}\n{end_of_verse}\n`).join("\n"), contentFormat: "CHORDPRO" });
  await page.goto(`${WEB}/library`);
  await page.waitForFunction(() => window.__appReady?.toString().length < 20);
  await page.evaluate(() => {
    window.held = 0;
    new MutationObserver(() => (window.held = Math.max(window.held, document.querySelectorAll("[data-undrawn]").length))).observe(document, { childList: true, subtree: true });
  });
  await page.locator(`a[href^="/library/${long.id}"]`).first().click();
  await page.getByText("Line 5 of the verse 11").or(page.locator('[data-testid="song-chart"] [data-line]').nth(71)).first().waitFor({ timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector("[data-undrawn]"));
  if ((await page.evaluate(() => window.held)) === 0) throw new Error("all drawn at once");
});
await context.close();

await step("after an update, the code the new version already fetched is used", async () => {
  // With the service worker: another build's copies, as the one waiting to take over keeps them.
  const kept = await browser.newContext();
  page = await kept.newPage();
  await signIn(page, me);
  await page.goto(`${WEB}/library`);
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => !!navigator.serviceWorker.controller), null, { timeout: 60000 });
  const answer = await page.evaluate(async () => {
    const next = await caches.open("songverse-app-next");
    await next.put("/assets/next-build.js", new Response("kept"));
    return (await fetch("/assets/next-build.js")).text();
  });
  if (answer !== "kept") throw new Error("asked the network");
});

await browser.close();
finish();

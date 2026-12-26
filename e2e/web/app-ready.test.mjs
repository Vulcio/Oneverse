// Opening songs fast, and saying so while the app isn't ready (issues #980, #981):
// a page drawn by the server shows before its code runs. Until it does, a
// message says it's loading, or updating when the code changed, and a button
// tapped too early is pressed once it can be. In a set, the next song is
// loaded before it's asked for, and reading songs doesn't load the session
// and the sidebar's lists again.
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

await browser.close();
finish();

// The sidebar (issues #80, #668, #672): the same on every page - a rail of
// the app's groups (pins beside them), and a panel listing the section's: Library's
// lists, the sets, the songbooks; one level deep, what a song was opened
// from (your favorites, Songs as searched, a set's or a songbook's songs),
// to go from one to the next, with a way back; filtering it; collapsing
// the panel (remembered), a panel shown on pointing; the rail's names left
// out on a short screen.
import { chromium } from "playwright";
import { WEB, api, finish, railLink, signIn, stamp, stepper, tag, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Sidebar");
const first = await api(me, "POST", "/song-versions", { title: `Aardvark hymn ${stamp}`, language: "en", artists: ["Someone"] });
const second = await api(me, "POST", "/song-versions", { title: `Aardvark psalm ${stamp}`, language: "en", artists: ["Someone Else"] });
const set = await api(me, "POST", "/setlists", { name: `Sidebar set ${stamp}` });
await api(me, "POST", "/setlists", { name: `Other set ${stamp}` });
for (const song of [first, second]) await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
// A text isn't a song: the sidebar counts 2 in the set.
await api(me, "POST", `/setlists/${set.id}/items`, { text: { title: "Welcome", body: "Good morning" } });
const { items } = await api(me, "GET", `/setlists/${set.id}`);
const book = await api(me, "POST", "/songbooks", { name: `Sidebar book ${stamp}`, kind: "NUMBERED" });
await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: first.id, entryCode: "7" });
await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: second.id, entryCode: "12" });

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, me);
const panel = () => page.getByTestId("sidebar-panel");
const state = () => page.locator('[data-slot="sidebar"]').getAttribute("data-state");
const until = (want) => page.waitForFunction((w) => document.querySelector('[data-slot="sidebar"]')?.getAttribute("data-state") === w, want);

await step("Library's page: the rail names the groups, Library marked; the panel lists Library's lists, Songbooks too", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  if ((await state()) !== "expanded") throw new Error(await state());
  const rail = page.getByTestId("sidebar-rail");
  for (const name of ["Library", "Sets", "My calendar", "Community", "Tools", "Metronome", "Screens"]) await rail.getByText(name, { exact: true }).waitFor();
  // What's in a group isn't on the rail until pinned (issue #672).
  for (const name of ["Songbooks", "Teams", "People", "Tuner", "Operator", "Help"]) if (await rail.getByText(name, { exact: true }).count()) throw new Error(`${name} on the rail`);
  await page.getByTestId("panel-songbooks").waitFor();
  if ((await railLink(page, "Library").getAttribute("data-active")) !== "true") throw new Error("Library isn't marked");
  if ((await panel().getAttribute("aria-label")) !== "Library list") throw new Error(await panel().getAttribute("aria-label"));
  await page.getByTestId("library-sections").getByRole("link", { name: /^Artists( |$)/ }).waitFor();
  // The app switcher is the app's logo (issue #668).
  await rail.getByTestId("app-switcher").or(rail.getByRole("link", { name: "Songverse" })).first().waitFor();
});

await step("the metronome on the rail (issue #1010): its controls beside it, on the page you're on; on a phone in the menu and the header", async () => {
  const button = page.getByTestId("rail-metronome");
  const controls = page.getByTestId("metronome-panel");
  await button.click();
  await controls.getByRole("button", { name: "Start" }).click();
  await page.locator('[data-testid="rail-metronome"][data-playing]').waitFor();
  const [rail, box] = [await page.getByTestId("sidebar-rail").boundingBox(), await controls.boundingBox()];
  if (box.x < rail.x + rail.width - 8) throw new Error(`over the rail: ${box.x}`);
  if (new URL(page.url()).pathname !== "/library") throw new Error(page.url());
  if (await page.getByTestId("metronome-button").isVisible()) throw new Error("in the header too");
  await controls.getByRole("button", { name: "Stop" }).click();
  await page.keyboard.press("Escape");
  await controls.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("metronome-button").click();
  await controls.waitFor();
  await page.keyboard.press("Escape");
  await controls.waitFor({ state: "detached" });
  await page.locator('[data-slot="sidebar-trigger"]').click();
  await button.click();
  await controls.waitFor();
  await page.waitForTimeout(300);
  const phone = await controls.boundingBox();
  if (phone.x < 0 || phone.x + phone.width > 390) throw new Error(`off the phone's screen: ${JSON.stringify(phone)}`);
  await page.screenshot({ path: "e2e/.artifacts/rail-metronome-phone.png" });
  await controls.getByTestId("metronome-panel-page").click();
  await page.waitForURL(`${WEB}/metronome`);
  await button.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
});

await step("Songs, Artists and a set show how many; none, no number", async () => {
  const count = (link) => link.getByTestId("sidebar-count");
  const library = page.getByTestId("library-sections");
  // As many as Songs and Artists list (shared songs count too).
  const stats = await api(me, "GET", "/song-versions/stats");
  if (stats.binCount !== 0) throw new Error(`bin: ${stats.binCount}`);
  await count(library.getByRole("link", { name: /^Songs/ })).filter({ hasText: new RegExp(`^${stats.songCount.toLocaleString("en")}$`) }).waitFor();
  await count(library.getByRole("link", { name: /^Artists/ })).filter({ hasText: new RegExp(`^${stats.artistCount.toLocaleString("en")}$`) }).waitFor();
  // Nothing in the bin, no favorites yet: no 0.
  if (stats.favoriteCount !== 0 || stats.ownSongCount !== 2) throw new Error(JSON.stringify(stats));
  if (await count(library.getByRole("link", { name: /^Bin/ })).count()) throw new Error("a count for an empty bin");
  if (await count(library.getByRole("link", { name: /^Favorites/ })).count()) throw new Error("a count for no favorites");
  // The set's two songs, not its text.
  await railLink(page, "Sets").click();
  await page.waitForURL(/\/sets$/);
  await panel().getByRole("link", { name: new RegExp(`^Sidebar set ${stamp}`) }).getByText("Personal · 2 songs").waitFor();
});

await step("a song opened from Favorites has your favorites beside it", async () => {
  await api(me, "PUT", `/song-versions/${second.id}/favorite`);
  await railLink(page, "Library").click();
  await page.getByTestId("library-sections").getByRole("link", { name: /^Favorites( |$)/ }).click();
  await page.waitForURL(/\/library\/songs\?favorites=true/);
  await page.getByTestId("library-range").waitFor(); // Songs, not the home's table still showing
  await page.getByRole("row").filter({ hasText: `Aardvark psalm ${stamp}` }).click();
  await page.waitForURL(new RegExp(`/library/${second.id}\\?from=`));
  if ((await railLink(page, "Library").getAttribute("data-active")) !== "true") throw new Error("Library isn't marked");
  await panel().getByTestId("sidebar-panel-title").getByText("Favorites", { exact: true }).waitFor();
  await panel().getByRole("link", { name: `Aardvark psalm ${stamp}` }).waitFor();
  if (await panel().getByRole("link", { name: `Aardvark hymn ${stamp}` }).count()) throw new Error("not only the favorites");
});

await step("a song opened from Songs has the songs as searched; one marked, the next one click away; back to Library's lists, and the list as it was", async () => {
  await page.goto(`${WEB}/library/songs?q=Aardvark`);
  await page.getByRole("row").filter({ hasText: `Aardvark hymn ${stamp}` }).click();
  await page.waitForURL(new RegExp(`/library/${first.id}\\?from=q%3DAardvark`));
  await panel().getByTestId("sidebar-panel-title").getByText("Songs", { exact: true }).waitFor();
  if ((await panel().getByRole("link", { name: `Aardvark hymn ${stamp}` }).getAttribute("aria-current")) !== "page") throw new Error("not marked");
  await panel().getByRole("link", { name: `Aardvark psalm ${stamp}` }).click();
  await page.waitForURL(new RegExp(`/library/${second.id}\\?from=q%3DAardvark`));
  await page.getByRole("heading", { name: `Aardvark psalm ${stamp}` }).first().waitFor();
  // Back: Library's lists, still on the song.
  await panel().getByTestId("sidebar-panel-back").getByText("Library").waitFor();
  await panel().getByTestId("sidebar-panel-back").click();
  await page.getByTestId("library-sections").waitFor();
  if (!page.url().includes(`/library/${second.id}`)) throw new Error(page.url());
  // The list's own name goes to it, as it was searched.
  await page.goto(`${WEB}/library/${second.id}?from=q%3DAardvark`);
  await panel().getByTestId("sidebar-panel-title").getByText("Songs", { exact: true }).click();
  await page.waitForURL(/\/library\/songs\?q=Aardvark/);
});

await step("from the home's Favorites shelf, the favorites; a set from the Sets panel", async () => {
  await page.goto(`${WEB}/library`);
  await page.getByTestId("shelf-favorites").getByTestId("song-card").first().click();
  await panel().getByTestId("sidebar-panel-title").getByText("Favorites", { exact: true }).waitFor();
  await page.goto(`${WEB}/sets`);
  await panel().getByRole("link", { name: new RegExp(`^Sidebar set ${stamp}`) }).click();
  await page.waitForURL(`${WEB}/sets/${set.id}`);
});

await step("in a set, the panel lists its songs, says it's a set; one opens, and is marked; back to the sets", async () => {
  await panel().getByTestId("sidebar-panel-kind").getByText("Set", { exact: true }).waitFor();
  await panel().getByTestId("sidebar-panel-title").getByText(`Sidebar set ${stamp}`).waitFor();
  const songs = panel().getByTestId("sidebar-panel-list");
  await songs.getByRole("link", { name: `1. Aardvark hymn ${stamp}` }).waitFor();
  await songs.getByRole("link", { name: `2. Aardvark psalm ${stamp}` }).click();
  await page.waitForURL(`${WEB}/sets/${set.id}/songs/${items[1].id}`);
  if ((await songs.getByRole("link", { name: `2. Aardvark psalm ${stamp}` }).getAttribute("aria-current")) !== "page") throw new Error("not marked");
  await songs.getByRole("link", { name: `1. Aardvark hymn ${stamp}` }).click();
  await page.waitForURL(`${WEB}/sets/${set.id}/songs/${items[0].id}`);
  // Back lists the sets again, without leaving the song.
  await panel().getByTestId("sidebar-panel-back").click();
  await panel().getByLabel("Filter…").fill(""); // still what was typed before
  await panel().getByRole("link", { name: new RegExp(`Other set ${stamp}`) }).waitFor();
  if (!page.url().endsWith(`/songs/${items[0].id}`)) throw new Error(page.url());
  await panel().getByRole("link", { name: new RegExp(`Sidebar set ${stamp}`) }).click();
  await page.waitForURL(`${WEB}/sets/${set.id}`);
  await panel().getByTestId("sidebar-panel-list").getByRole("link", { name: `1. Aardvark hymn ${stamp}` }).waitFor();
});

await step("a change on the set's page shows in the panel's songs at once, without reloading", async () => {
  const songs = panel().getByTestId("sidebar-panel-list");
  await songs.getByRole("link", { name: `2. Aardvark psalm ${stamp}` }).waitFor();
  await page.getByRole("button", { name: `Remove Aardvark psalm ${stamp}` }).click();
  await songs.getByRole("link", { name: `2. Aardvark psalm ${stamp}` }).waitFor({ state: "detached" });
  await songs.getByRole("link", { name: `1. Aardvark hymn ${stamp}` }).waitFor();
  await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: second.id }); // as it was, for what follows
});

await step("in a songbook, the panel lists its songs by number; a song opened from it stays in it", async () => {
  await page.goto(`${WEB}/songbooks/${book.id}`);
  await page.waitForLoadState("networkidle");
  const songs = panel().getByTestId("sidebar-panel-list");
  await songs.getByRole("link", { name: `12. Aardvark psalm ${stamp}` }).waitFor();
  await panel().getByLabel("Filter…").fill("7");
  await songs.getByRole("link", { name: `7. Aardvark hymn ${stamp}` }).waitFor();
  if (await songs.getByRole("link", { name: `12. Aardvark psalm ${stamp}` }).count()) throw new Error("not filtered by number");
  await songs.getByRole("link", { name: `7. Aardvark hymn ${stamp}` }).click();
  await page.waitForURL(`${WEB}/library/${first.id}?songbook=${book.id}`);
  // Still the songbook, the song marked, and Library (Songbooks' group) on the rail.
  if ((await songs.getByRole("link", { name: `7. Aardvark hymn ${stamp}` }).getAttribute("aria-current")) !== "page") throw new Error("not marked");
  if ((await railLink(page, "Library").getAttribute("data-active")) !== "true") throw new Error("Library isn't marked");
  // Changing tab on the song keeps it.
  await page.getByRole("tab", { name: "History" }).click();
  await page.waitForURL(/tab=history/);
  if (!page.url().includes(`songbook=${book.id}`)) throw new Error(page.url());
  await panel().getByTestId("sidebar-panel-back").click();
  await panel().getByRole("link", { name: new RegExp(`Sidebar book ${stamp}`) }).waitFor();
  // The songbooks, back to their group.
  await panel().getByRole("button", { name: "Back to Library" }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid="sidebar-panel"]')?.getAttribute("aria-label") === "Library list");
});

await step("collapsed, remembered: the panel hides, the rail stays, named; the header's button and the edge open it", async () => {
  await page.keyboard.press("Control+b");
  await until("collapsed");
  // The panel's container closes to nothing; the rail stays.
  await page.waitForFunction(() => document.querySelector('[data-testid="sidebar-panel"]').parentElement.parentElement.getBoundingClientRect().width < 1);
  await railLink(page, "Library").waitFor();
  await page.reload();
  await page.waitForLoadState("networkidle");
  await until("collapsed");
  await page.goto(`${WEB}/songbooks`);
  await page.waitForLoadState("networkidle");
  await until("collapsed");
  await page.getByTestId("sidebar-rail").getByText("Library", { exact: true }).waitFor();
  // The account's avatar, at the rail's foot (issue #147).
  if (!(await page.getByTestId("account-menu").locator('[data-slot="avatar"]').isVisible())) throw new Error("no avatar");
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  await until("expanded");
  await page.locator('[data-slot="sidebar-rail"]').click();
  await until("collapsed");
  await page.getByRole("button", { name: "Toggle Sidebar" }).click();
  await until("expanded");
});

await step("each list starts with what adds to it; its close button hides the panel, the rail opens it again (issue #960)", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  await panel().getByRole("link", { name: "Add a song", exact: true }).click();
  await page.waitForURL(`${WEB}/library/new`);
  for (const [path, label, to] of [["sets", "New set", "/sets/new"], ["songbooks", "Create songbook", "/songbooks/new"], ["teams", "New team", "/teams/new"]]) {
    await page.goto(`${WEB}/${path}`);
    if ((await panel().getByRole("link", { name: label, exact: true }).getAttribute("href")) !== to) throw new Error(label);
    await panel().getByTestId("sidebar-close").waitFor();
  }
  // In a set too, beside the way back.
  await page.goto(`${WEB}/sets/${set.id}`);
  await page.waitForLoadState("networkidle");
  await panel().getByRole("button", { name: "Close the sidebar" }).click();
  await until("collapsed");
  await railLink(page, "Library").click();
  await until("expanded");
  // With a mouse it stays until closed: no pin.
  // Where you are already: its item opens the panel on the set's songs, on the same page (issue #1002); open, it goes to the sets.
  await page.goto(`${WEB}/sets/${set.id}`);
  await page.waitForLoadState("networkidle");
  await panel().getByTestId("sidebar-panel-back").click();
  await panel().getByTestId("sidebar-close").click();
  await until("collapsed");
  await railLink(page, "Sets").click();
  await until("expanded");
  await panel().getByRole("link", { name: /Aardvark hymn/ }).first().waitFor();
  if (new URL(page.url()).pathname !== `/sets/${set.id}`) throw new Error(`left the set for ${page.url()}`);
  await railLink(page, "Sets").click();
  await page.waitForURL(`${WEB}/sets`);
  // In a songbook, Library holds it.
  await page.goto(`${WEB}/songbooks/${book.id}`);
  await page.waitForLoadState("networkidle");
  await panel().getByTestId("sidebar-close").click();
  await until("collapsed");
  await railLink(page, "Library").click();
  await until("expanded");
  if ((await panel().getAttribute("data-section")) !== "songbooks" || new URL(page.url()).pathname !== `/songbooks/${book.id}`) throw new Error(`not the songbook: ${page.url()}`);
  // On a phone it closes the menu, which leaves room beside it to tap too.
  const phone = await page.context().browser().newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  try {
    const p = await phone.newPage();
    await signIn(p, me);
    const open = () => p.getByRole("button", { name: "Toggle Sidebar" }).tap();
    await open();
    await p.getByTestId("sidebar-close").tap();
    await p.getByTestId("sidebar-panel").waitFor({ state: "detached" });
    await open();
    await p.getByTestId("sidebar-panel").waitFor();
    await p.waitForFunction(() => Math.abs(document.querySelector('[data-slot="sidebar"]').getBoundingClientRect().left) < 1);
    const box = await p.locator('[data-slot="sidebar"]').boundingBox();
    if (390 - (box.x + box.width) < 64) throw new Error(`${390 - box.x - box.width}px beside the menu`);
    await p.touchscreen.tap(365, 400);
    await p.getByTestId("sidebar-panel").waitFor({ state: "detached" });
  } finally {
    await phone.close();
  }
});

await step("Tools: a panel of pages; one pinned goes on the rail under its group, marked on its page, and comes off from its menu (issue #672)", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  const rail = page.getByTestId("sidebar-rail");
  await rail.getByTestId("rail-tools").click();
  if ((await panel().getAttribute("aria-label")) !== "Tools list") throw new Error(await panel().getAttribute("aria-label"));
  await panel().getByTestId("panel-tuner").click();
  await page.getByTestId("tuner-start").waitFor();
  if ((await rail.getByTestId("rail-tools").getAttribute("data-active")) !== "true") throw new Error("Tools isn't marked");
  await panel().getByTestId("pin-tuner").click();
  await railLink(page, "Tuner").waitFor();
  if ((await railLink(page, "Tuner").getAttribute("data-active")) !== "true") throw new Error("Tuner isn't marked");
  const tools = await rail.getByTestId("rail-tools").boundingBox();
  const tuner = await railLink(page, "Tuner").boundingBox();
  if (!(tuner.y > tools.y)) throw new Error("Tuner isn't under Tools");
  // Kept on the device.
  await page.reload();
  await railLink(page, "Tuner").waitFor();
  await railLink(page, "Tuner").click({ button: "right" });
  await page.getByTestId("rail-unpin").click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="sidebar-rail"] [data-testid="rail-tuner"]'));
  if ((await panel().getByTestId("pin-tuner").getAttribute("aria-pressed")) !== "false") throw new Error("still pinned");
});

await step("Community holds Teams, People; a pinned one opens its own panel; Help is in the account menu", async () => {
  const rail = page.getByTestId("sidebar-rail");
  await rail.getByTestId("rail-community").click();
  await panel().getByTestId("panel-people").waitFor();
  await panel().getByTestId("pin-teams").click();
  await railLink(page, "Teams").click();
  await page.waitForURL(/\/teams$/);
  if ((await panel().getAttribute("aria-label")) !== "Teams list") throw new Error(await panel().getAttribute("aria-label"));
  // Pinned, no way back to Community.
  if (await panel().getByRole("button", { name: "Back to Community" }).count()) throw new Error("a way back for a pinned one");
  await panel().getByTestId("pin-teams").or(page.getByTestId("rail-teams")).first().waitFor();
  await railLink(page, "Teams").click({ button: "right" });
  await page.getByTestId("rail-unpin").click();
  await panel().getByRole("button", { name: "Back to Community" }).click();
  await panel().getByTestId("panel-teams").waitFor();
  await page.getByTestId("account-menu").click();
  if (!(await page.getByTestId("nav-docs").getAttribute("href")).startsWith("https://docs.oneverse.top/")) throw new Error("not the docs");
  await page.keyboard.press("Escape");
});

await step("pointing at a rail item shows its panel: over the page when hidden, in place when open; back on leaving", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  const rail = page.getByTestId("sidebar-rail");
  await rail.getByTestId("rail-community").hover();
  await page.waitForFunction(() => document.querySelector('[data-testid="sidebar-panel"]')?.getAttribute("aria-label") === "Community list");
  await page.mouse.move(900, 450);
  await page.waitForFunction(() => document.querySelector('[data-testid="sidebar-panel"]')?.getAttribute("aria-label") === "Library list");
  await page.keyboard.press("Control+b");
  await until("collapsed");
  await rail.getByTestId("rail-tools").hover();
  await page.getByTestId("sidebar-overlay").waitFor();
  // Into the panel and on: it stays while the pointer's in the sidebar.
  const box = await page.getByTestId("sidebar-overlay").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 200, { steps: 4 });
  await page.waitForTimeout(500);
  await page.getByTestId("sidebar-overlay").getByTestId("panel-tuner").waitFor();
  // The page stays put as the overlay goes (issue #674): where it starts, every frame for a while.
  await page.evaluate(() => {
    const main = document.querySelector("main");
    const lefts = [];
    window.__pageLefts = lefts;
    const start = performance.now();
    const sample = () => {
      lefts.push(Math.round(main.getBoundingClientRect().left));
      if (performance.now() - start < 1200) requestAnimationFrame(sample);
    };
    sample();
  });
  await page.mouse.move(1100, 450);
  await page.getByTestId("sidebar-overlay").waitFor({ state: "detached" });
  await page.waitForTimeout(1300);
  const lefts = [...new Set(await page.evaluate(() => window.__pageLefts))];
  if (lefts.length !== 1) throw new Error(`the page moved: ${lefts.join(", ")}`);
  if ((await state()) !== "collapsed") throw new Error(await state());
  await page.keyboard.press("Control+b");
  await until("expanded");
});

await step("the sidebar stays put while the page scrolls (issue #676)", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  // A long page, whatever the library holds.
  await page.evaluate(() => {
    const tall = document.createElement("div");
    tall.style.height = "3000px";
    document.querySelector("main").append(tall);
    window.scrollTo(0, 1500);
  });
  await page.waitForFunction(() => window.scrollY > 0);
  const top = await page.getByTestId("sidebar-rail").evaluate((rail) => Math.round(rail.getBoundingClientRect().top));
  if (top !== 0) throw new Error(`the sidebar scrolled away: its top at ${top}`);
});

await step("a short screen: the rail never scrolls; its names left out, icons alone, named when pointed at", async () => {
  // Six groups fit a laptop; a very short window can't hold their names.
  await page.setViewportSize({ width: 1280, height: 340 });
  const rail = page.getByTestId("sidebar-rail");
  await page.waitForFunction(() => document.querySelector('[data-testid="sidebar-rail"]').getBoundingClientRect().width <= 48);
  // Every item in sight, the account too.
  const items = page.getByTestId("sidebar-rail-items");
  if (await items.evaluate((el) => el.scrollHeight > el.clientHeight + 1)) throw new Error("the rail overflows");
  await page.getByTestId("account-menu").waitFor();
  if ((await rail.getByText("My calendar", { exact: true }).boundingBox()).width > 2) throw new Error("names on a short screen");
  await railLink(page, "My calendar").hover();
  await page.getByRole("tooltip").or(page.locator('[data-slot="tooltip-content"]')).getByText("My calendar").first().waitFor();
  await page.mouse.move(900, 300);
  await page.setViewportSize({ width: 1280, height: 900 });
  await rail.getByText("My calendar", { exact: true }).waitFor();
});

await step("the Sets panel lists every coming set, the Sets page every one (issue #642)", async () => {
  for (let n = 0; n < 6; n++) await api(me, "POST", "/setlists", { name: `More set ${n} ${stamp}` });
  await page.goto(`${WEB}/songbooks`);
  await railLink(page, "Sets").click();
  const setLinks = () => panel().getByTestId("sidebar-panel-list").locator('a[href^="/sets/"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="sidebar-panel-list"] a[href^="/sets/"]').length === 8);
  await panel().getByTestId("sidebar-all-sets").click();
  await page.waitForURL(/\/sets$/);
  if ((await setLinks().count()) !== 8) throw new Error(`${await setLinks().count()} sets`);
  // The songbooks, from the Library's panel.
  await railLink(page, "Library").click();
  await page.getByTestId("panel-songbooks").click();
  await panel().getByRole("link", { name: new RegExp(`Sidebar book ${stamp}`) }).waitFor();
});

await step("the Songs panel's filter searches as the Library does (issue #424): a songbook number, shown on the song; then the words", async () => {
  const abbr = `SB${[...tag].map((digit) => "ABCDEFGHIJ"[Number(digit)]).join("")}`;
  await api(me, "PATCH", `/songbooks/${book.id}`, { abbreviation: abbr });
  const word = `Zebrafinch${[...tag].map((digit) => "klmnopqrst"[Number(digit)]).join("")}`;
  const sung = await api(me, "POST", "/song-versions", { title: `Aardvark canticle ${stamp}`, language: "en", artists: ["Singer"], content: `{start_of_verse}\nThe ${word} sings at dawn\n{end_of_verse}\n`, contentFormat: "CHORDPRO" });
  await page.goto(`${WEB}/library/${first.id}?from=q%3DAardvark`);
  const songs = panel().getByTestId("sidebar-panel-list");
  await songs.getByRole("link", { name: new RegExp(`Aardvark psalm ${stamp}`) }).waitFor();
  await panel().getByLabel("Filter…").fill(`${abbr} 12`);
  await songs.getByRole("link", { name: new RegExp(`Aardvark psalm ${stamp}.*${abbr} 12`) }).waitFor();
  if (await songs.getByRole("link", { name: new RegExp(`Aardvark hymn ${stamp}`) }).count()) throw new Error("not found by number");
  // Words: under "In the lyrics", with the line.
  await panel().getByLabel("Filter…").fill(`${word.toLowerCase()} sings`);
  await panel().getByTestId("sidebar-songs-in-lyrics").waitFor();
  await songs.getByRole("link", { name: new RegExp(`Aardvark canticle ${stamp}.*${word} sings at dawn`) }).click();
  await page.waitForURL(new RegExp(`/library/${sung.id}`));
  // A songbook's panel takes its abbreviation too.
  await page.goto(`${WEB}/songbooks/${book.id}`);
  await page.waitForLoadState("networkidle");
  await panel().getByLabel("Filter…").fill(`${abbr}7`);
  await songs.getByRole("link", { name: `7. Aardvark hymn ${stamp}` }).waitFor();
  if (await songs.getByRole("link", { name: `12. Aardvark psalm ${stamp}` }).count()) throw new Error("not filtered by its reference");
});

await step("on a computer: closed at first, over the page once opened, closed by a click on the page; pinned, there from the first paint (issue #1000)", async () => {
  await page.close();
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, me, { pinned: false });
  await until("collapsed");
  const width = () => page.locator('[data-slot="sidebar-inset"]').evaluate((one) => one.getBoundingClientRect().width);
  const before = await width();
  await railLink(page, "Sets").click();
  await page.waitForURL(`${WEB}/sets`);
  await page.getByTestId("sidebar-overlay").waitFor();
  if ((await width()) !== before) throw new Error("the page moved");
  await page.mouse.click(1000, 850);
  await until("collapsed");
  await page.mouse.move(1000, 700);
  await page.getByTestId("sidebar-overlay").waitFor({ state: "detached" });
  await page.keyboard.press("Control+b");
  await page.getByTestId("sidebar-pin").click();
  await page.waitForFunction((w) => document.querySelector('[data-slot="sidebar-inset"]').getBoundingClientRect().width < w - 280, before);
  await page.mouse.click(1000, 850);
  // Its room is there before the page's code runs.
  const plain = await browser.newContext({ storageState: await page.context().storageState(), viewport: { width: 1280, height: 900 } });
  const early = await plain.newPage();
  await early.route(/\/assets\/.*\.js/, (route) => route.abort());
  await early.goto(`${WEB}/sets`, { waitUntil: "domcontentloaded" });
  const room = await early.locator('[data-slot="sidebar-inset"]').evaluate((one) => one.getBoundingClientRect().width);
  await plain.close();
  if (room > before - 280) throw new Error(`${room}px at first, ${before} without it`);
  if ((await state()) !== "expanded") throw new Error("closed though pinned");
});

await step("a tablet, either way up: over the page, closed by touching it or opening a song; pinned, it stays (issue #1000)", async () => {
  await page.close();
  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
  page = await context.newPage();
  await signIn(page, me, { pinned: false });
  await page.goto(`${WEB}/sets/${set.id}`);
  await until("collapsed");
  await page.waitForFunction(() => window.__appReady?.toString().length < 20);
  const inset = () => page.locator('[data-slot="sidebar-inset"]').boundingBox();
  const before = await inset();
  const toggle = page.locator('[data-slot="sidebar-trigger"]').first();
  await toggle.tap();
  await page.getByTestId("sidebar-overlay").waitFor();
  if ((await inset()).width !== before.width) throw new Error("the page moved");
  // Touched itself, it stays; its close button closes it.
  await page.touchscreen.tap(250, 1100);
  if ((await state()) !== "expanded") throw new Error("closed by touching the panel");
  await page.getByTestId("sidebar-close").tap();
  await until("collapsed");
  // Touching the page closes it, and what was touched still works.
  await toggle.tap();
  await until("expanded");
  await page.getByRole("button", { name: /^Notifications/ }).last().tap();
  await until("collapsed");
  await page.locator('[data-slot="popover-content"], [data-slot="dropdown-menu-content"], [role="dialog"], [role="menu"]').first().waitFor();
  await page.keyboard.press("Escape");
  await toggle.tap();
  await panel().getByRole("link", { name: /Aardvark hymn/ }).first().tap();
  await page.waitForURL(/\/songs\//);
  await until("collapsed");
  // Pinned: beside the page, whatever is touched, after a reload too.
  await toggle.tap();
  await page.getByTestId("sidebar-pin").tap();
  await page.waitForFunction((w) => document.querySelector('[data-slot="sidebar-inset"]').getBoundingClientRect().width < w - 280, before.width);
  await page.touchscreen.tap(700, 1000);
  await page.reload();
  await page.locator('[data-testid="sidebar-pin"][aria-pressed="true"]').waitFor();
  await until("expanded");
  await page.waitForTimeout(400);
  // The same in Live.
  await page.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
  await page.getByTestId("live-next").waitFor();
  await until("expanded");
  // Unpinned, over the page again until it's touched.
  await page.getByTestId("sidebar-pin").tap();
  await page.getByTestId("sidebar-overlay").waitFor();
  await page.touchscreen.tap(700, 1000);
  await until("collapsed");
  // Sets opens the set's songs again, the song staying.
  await railLink(page, "Sets").tap();
  await page.getByTestId("sidebar-overlay").getByRole("link", { name: /Aardvark hymn/ }).first().waitFor();
  if (!page.url().includes(`/live/${items[0].id}`)) throw new Error(`left the song for ${page.url()}`);
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.getByTestId("sidebar-overlay").waitFor();
  // Sideways, the same.
  await page.touchscreen.tap(1000, 500);
  await until("collapsed");
  await railLink(page, "Sets").tap();
  await page.getByTestId("sidebar-overlay").getByTestId("sidebar-pin").waitFor();
  // From Live to the Library (issue #1017): its page, and its panel over it, whether the set's songs were showing or not.
  for (const open of [true, false]) {
    await page.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
    await page.getByTestId("live-next").waitFor();
    await until("collapsed");
    await page.waitForFunction(() => window.__appReady?.toString().length < 20);
    if (open) {
      await railLink(page, "Sets").tap();
      await until("expanded");
    }
    await railLink(page, "Library").tap();
    await page.waitForURL(`${WEB}/library`);
    await page.locator('[data-slot="sidebar-inset"]').waitFor();
    await page.waitForTimeout(500);
    await page.getByTestId("sidebar-overlay").getByTestId("library-sections").waitFor({ timeout: 3000 });
  }
});

await browser.close();
finish();

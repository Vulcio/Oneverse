// Songverse's right-click menus (issue #942): on songs, sets, what's in a set and songbooks, in the lists
// and in the sidebar; a long press on a touch screen; the browser's own menu kept where there's no row.
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { SP, WEB, api, call, finish, signIn, stamp, stepper, user, waitUntil } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Right click");
const other = await user("Right click guest");
const song = (title) => api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"] });
const [alpha, bravo, charlie, delta] = [await song("Alpha"), await song("Bravo"), await song("Charlie"), await song("Delta")];
const set = await api(me, "POST", "/setlists", { name: `Sunday ${stamp}` });
const spare = await api(me, "POST", "/setlists", { name: `Spare ${stamp}` });
for (const one of [alpha, bravo, charlie]) await api(me, "POST", `/setlists/${set.id}/items`, { songVersionId: one.id });
const book = await api(me, "POST", "/songbooks", { name: `Hymns ${stamp}`, kind: "SIMPLE" });
await api(me, "POST", `/songbooks/${book.id}/entries`, { songVersionId: alpha.id });
await api(me, "POST", "/people/requests", { email: other.email });
const request = (await api(other, "GET", "/people")).incoming.find((one) => one.from.id === me.id);
await api(other, "POST", `/people/requests/${request.id}/accept`);
await api(me, "PUT", `/songbooks/${book.id}/shares/users/${other.id}`, { canEdit: false });
const inSet = async () => (await api(me, "GET", `/setlists/${set.id}`)).items.map((item) => item.song.title.split(" ")[0]).join(" ");
const expect = (got, wanted) => {
  if (got !== wanted) throw new Error(`${got} (not ${wanted})`);
};
const shots = `${SP}/right-click`;
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, me);
  const open = async (path) => {
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState("networkidle");
  };
  const right = async (row, menu) => {
    // The one before, closing: not taken for this one's.
    await page.getByTestId(menu).waitFor({ state: "detached" });
    await row.click({ button: "right" });
    await page.getByTestId(menu).waitFor();
  };
  const pick = (item) => page.getByTestId(`row-menu-${item}`).click();
  const songRow = (one) => page.getByTestId("library-song-row").filter({ hasText: one.title });
  const panel = page.getByTestId("sidebar-panel-list");

  await step("a song in the list: starred, once its star is known, then in the Quick selection and a set", async () => {
    await open("/library/songs");
    await right(songRow(delta), "song-menu");
    await page.screenshot({ path: `${shots}/song.png` });
    await page.getByTestId("row-menu-favorite").getByText("Add to favorites").waitFor();
    await page.locator('[data-testid="row-menu-favorite"]:not([data-disabled])').click();
    await right(songRow(delta), "song-menu");
    await page.getByTestId("row-menu-favorite").getByText("Remove from favorites").waitFor();
    await pick("quick-selection");
    await songRow(delta).getByRole("button", { name: "Take out of Quick selection" }).waitFor();
    await right(songRow(delta), "song-menu");
    await pick("add-to-set");
    await page.getByTestId("add-to-set-list").locator(`[data-set-id="${set.id}"]`).click();
    await page.getByTestId("add-to-set-list").locator(`[data-set-id="${set.id}"][data-state="in"]`).waitFor();
    await page.keyboard.press("Escape");
    expect(await inSet(), "Alpha Bravo Charlie Delta");
    expect((await api(me, "GET", `/song-versions/${delta.id}`)).isFavorite, true);
    expect(new URL(page.url()).pathname, "/library/songs");
  });

  await step("its preview, over the list; and it opens in a new tab", async () => {
    await right(songRow(bravo), "song-menu");
    await pick("preview");
    await page.getByTestId("song-peek").getByText(bravo.title).first().waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("song-peek").waitFor({ state: "detached" });
    await right(songRow(bravo), "song-menu");
    const [tab] = await Promise.all([page.waitForEvent("popup"), pick("open-tab")]);
    await tab.waitForURL(`**/library/${bravo.id}**`);
    await tab.close();
  });

  await step("the search field, and what isn't a row, keep the browser's own menu", async () => {
    const kept = (selector) =>
      page.locator(selector).first().evaluate((el) => {
        const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
        el.dispatchEvent(event);
        return !event.defaultPrevented;
      });
    expect(await kept('main input[type="search"]'), true);
    expect(await kept("main thead th"), true);
    expect(await page.getByTestId("song-menu").count(), 0);
  });

  await step("the menu key opens the focused song's, and Escape closes it", async () => {
    await open("/library");
    await page.getByTestId("shelf-newest").locator(`[data-song="${charlie.id}"] a`).first().focus();
    await page.keyboard.press("ContextMenu");
    await page.getByTestId("song-menu").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("song-menu").waitFor({ state: "detached" });
  });

  await step("a card on the Library home: its shelf's own preview", async () => {
    await right(page.getByTestId("shelf-newest").locator(`[data-song="${charlie.id}"]`), "song-menu");
    await page.screenshot({ path: `${shots}/card.png` });
    await pick("preview");
    await page.getByTestId("song-peek-position").getByText(/^2 of \d+$/).waitFor();
    await page.keyboard.press("Escape");
  });

  await step("what's in a set moves up and down, as far as it goes, and is taken out", async () => {
    await open(`/sets/${set.id}`);
    const row = (one) => page.getByTestId("set-song-row").filter({ hasText: one.title });
    await right(row(alpha), "set-item-menu");
    await page.screenshot({ path: `${shots}/set-item.png` });
    await page.locator('[data-testid="row-menu-up"][data-disabled]').waitFor();
    await pick("down");
    await waitUntil(page, (title) => document.querySelectorAll('[data-testid="set-song-row"]')[1]?.textContent.includes(title), alpha.title);
    await right(row(delta), "set-item-menu");
    await pick("remove");
    await row(delta).waitFor({ state: "detached" });
    expect(await inSet(), "Bravo Alpha Charlie");
    await right(row(charlie), "set-item-menu");
    await pick("song");
    await page.waitForURL(`**/library/${charlie.id}**`);
  });

  await step("a tempo typed in the set keeps the browser's menu; its key's picker has the row's", async () => {
    await open(`/sets/${set.id}`);
    await page.getByTestId("set-song-row").first().getByTestId("set-song-tempo").click({ button: "right" });
    await page.waitForTimeout(200);
    expect(await page.getByTestId("set-item-menu").count(), 0);
    await right(page.getByTestId("set-song-row").first().getByRole("combobox").first(), "set-item-menu");
    await page.keyboard.press("Escape");
  });

  await step("the sidebar's songs of the set: asked first, then off the song's page", async () => {
    await page.getByTestId("set-song-row").filter({ hasText: charlie.title }).getByRole("link", { name: charlie.title }).click();
    await page.waitForURL(/\/songs\//);
    await right(panel.getByText(charlie.title), "set-item-menu");
    await pick("remove");
    const dialog = page.getByTestId("row-menu-dialog");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    expect(await inSet(), "Bravo Alpha Charlie");
    await right(panel.getByText(charlie.title), "set-item-menu");
    await pick("remove");
    await page.getByTestId("row-menu-confirm").click();
    await page.waitForURL(`${WEB}/sets/${set.id}`);
    await panel.getByText(charlie.title).waitFor({ state: "detached" });
    expect(await inSet(), "Bravo Alpha");
  });

  await step("a set deleted from the Sets page, once said yes to", async () => {
    await open("/sets");
    await right(page.getByTestId("set-row").filter({ hasText: spare.name }), "set-menu");
    await page.screenshot({ path: `${shots}/set.png` });
    await pick("delete");
    await page.getByTestId("row-menu-dialog").getByText(`Delete “${spare.name}”?`).waitFor();
    await page.getByTestId("row-menu-confirm").click();
    await page.getByTestId("set-row").filter({ hasText: spare.name }).waitFor({ state: "detached" });
    expect((await call(me, "GET", `/setlists/${spare.id}`)).status, 404);
    await panel.getByText(spare.name).waitFor({ state: "detached" });
  });

  await step("a panel pointed at in the rail stays while its menu and its dialog are used", async () => {
    const extra = await api(me, "POST", "/setlists", { name: `Extra ${stamp}` });
    await open("/library/songs");
    await page.getByTestId("sidebar-rail").getByRole("link", { name: "Sets", exact: true }).hover();
    await right(panel.getByText(extra.name), "set-menu");
    // Out over the page: only the menu's backdrop is under the pointer.
    await page.mouse.move(1000, 600, { steps: 4 });
    await page.waitForTimeout(500);
    await pick("delete");
    await page.getByTestId("row-menu-dialog").waitFor();
    await page.mouse.move(1200, 800, { steps: 4 });
    await page.waitForTimeout(500);
    await page.getByTestId("row-menu-confirm").click();
    await page.getByTestId("row-menu-dialog").waitFor({ state: "detached" });
    expect((await call(me, "GET", `/setlists/${extra.id}`)).status, 404);
  });

  await step("a song deleted from the list goes to the bin", async () => {
    await open("/library/songs");
    await right(songRow(delta), "song-menu");
    await pick("delete");
    await page.getByTestId("delete-song-confirm").click();
    await songRow(delta).waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Bin", exact: true }).waitFor();
    expect((await call(me, "GET", `/song-versions/${delta.id}`)).status, 404);
  });

  await step("a songbook's song: out of the songbook, never deleted from there", async () => {
    await open(`/songbooks/${book.id}`);
    await right(page.getByTestId("songbook-song-row").filter({ hasText: alpha.title }), "song-menu");
    await page.screenshot({ path: `${shots}/songbook-song.png` });
    expect(await page.getByTestId("row-menu-delete").count(), 0);
    await page.getByTestId("songbook-remove-song").click();
    await page.getByTestId("songbook-song-row").filter({ hasText: alpha.title }).waitFor({ state: "detached" });
    expect((await call(me, "GET", `/song-versions/${alpha.id}`)).status, 200);
  });

  await step("a songbook shared with someone: theirs to leave, not to delete; its owner deletes it", async () => {
    const theirs = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await signIn(theirs, other);
    await theirs.goto(`${WEB}/songbooks`);
    await theirs.waitForLoadState("networkidle");
    const row = theirs.getByTestId("songbook-row").filter({ hasText: book.name });
    await row.click({ button: "right" });
    await theirs.getByTestId("songbook-menu").waitFor();
    expect(await theirs.getByTestId("row-menu-delete").count(), 0);
    await theirs.getByTestId("row-menu-leave").click();
    await row.waitFor({ state: "detached" });
    await theirs.close();
    await open("/songbooks");
    const mine = page.getByTestId("songbook-row").filter({ hasText: book.name });
    await right(mine, "songbook-menu");
    await pick("delete");
    await page.getByTestId("row-menu-confirm").click();
    await mine.waitFor({ state: "detached" });
  });

  await step("someone let into a set to view it: Leave, and nothing that changes it", async () => {
    await api(me, "PUT", `/setlists/${set.id}/shares/users/${other.id}`, { canEdit: false });
    const theirs = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await signIn(theirs, other);
    await theirs.goto(`${WEB}/sets/${set.id}`);
    await theirs.waitForLoadState("networkidle");
    await theirs.getByTestId("set-song-row").first().click({ button: "right" });
    await theirs.getByTestId("set-item-menu").waitFor();
    for (const item of ["up", "down", "remove"]) expect(await theirs.getByTestId(`row-menu-${item}`).count(), 0);
    await theirs.keyboard.press("Escape");
    await theirs.goto(`${WEB}/sets`);
    await theirs.waitForLoadState("networkidle");
    const row = theirs.getByTestId("set-row").filter({ hasText: set.name });
    await row.click({ button: "right" });
    await theirs.getByTestId("set-menu").waitFor();
    expect(await theirs.getByTestId("row-menu-delete").count(), 0);
    await theirs.getByTestId("row-menu-leave").click();
    await theirs.getByTestId("row-menu-confirm").click();
    await row.waitFor({ state: "detached" });
    await theirs.close();
  });

  await step("on a touch screen, a long press opens a song's menu, and doesn't open the song", async () => {
    const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
    await signIn(phone, me);
    await phone.goto(`${WEB}/library/songs`);
    await phone.waitForLoadState("networkidle");
    const box = await phone.getByTestId("library-song-row").filter({ hasText: bravo.title }).boundingBox();
    const touch = await phone.context().newCDPSession(phone);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 90, y: box.y + box.height / 2 }] });
    await phone.getByTestId("song-menu").waitFor();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await phone.waitForTimeout(400);
    await phone.screenshot({ path: `${shots}/phone.png` });
    await phone.getByTestId("song-menu").waitFor();
    expect(new URL(phone.url()).pathname, "/library/songs");
    await phone.close();
  });

  await step("nothing went wrong on the pages", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

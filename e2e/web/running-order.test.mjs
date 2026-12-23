// A set's running order in the Oneverse app (issue #521), for those who plan
// a service rather than play it: its songs, texts and passages in order,
// added, moved and removed by those who edit it, read only for the others,
// kept the same as Songverse's set page while both are open, and where
// Plan's address for a set leads.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, WEB, addToSet, api, check, closeAddToSet, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { importBible } from "../lib/bibles.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Running order admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const member = await user("Running order member");
const team = await api(admin, "POST", "/teams", { name: `Running order band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmro${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const opener = await api(admin, "POST", "/song-versions", { title: `Opening song ${stamp}`, language: "en", artists: ["Someone"], key: "G", teamId: team.id });
const closer = await api(admin, "POST", "/song-versions", { title: `Closing song ${stamp}`, language: "en", artists: ["Someone else"], teamId: team.id });
const set = await api(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
await api(admin, "POST", `/setlists/${set.id}/items`, { songVersionId: opener.id });
const abbreviation = `R${stamp % 10000}`;
await importBible(admin, `Running Bible ${stamp}`, abbreviation, {});
await api(admin, "POST", "/decks", { name: `Notices ${stamp}` });
const address = `${ONEVERSE}/sets/${set.id}`;

const titles = async (on) => on.getByTestId("running-order-item-title").allInnerTexts();
const order = () => sql(`select string_agg(coalesce(s.title, i.text->>'title', i.kind::text), '|' order by i.position) from "SetlistItem" i left join "SongVersion" s on s.id = i."songVersionId" where i."setlistId"='${set.id}'`);

const browser = await chromium.launch();
try {
  const adminContext = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
  page = await adminContext.newPage();

  await step("the running order shows the set's items, with Songverse one click away", async () => {
    await signIn(page, admin);
    await page.goto(address);
    await page.getByTestId("running-order-title").filter({ hasText: `Sunday ${stamp}` }).waitFor();
    check("its song", (await titles(page)).join("|") === `Opening song ${stamp}`, (await titles(page)).join("|"));
    check("its editor edits it", (await page.getByTestId("running-order").getAttribute("data-can-edit")) === "true");
    check("Open in Songverse", (await page.getByTestId("running-order-songverse").getAttribute("href")) === `${WEB}/sets/${set.id}`);
  });

  await step("a song is added from the search", async () => {
    await (await addToSet(page, { query: `Closing song ${stamp}` })).getByTestId("set-add-song").filter({ hasText: `Closing song ${stamp}` }).click();
    await page.getByTestId("running-order-item-title").filter({ hasText: `Closing song ${stamp}` }).waitFor();
    await closeAddToSet(page);
  });

  await step("an announcement is added, then moved first", async () => {
    // From what's typed: "Write a text", its title already there.
    const panel = await addToSet(page, { query: `Welcome ${stamp}` });
    await panel.getByTestId("set-add-write").click();
    check("its title is what was typed", (await panel.locator("#set-text-title").inputValue()) === `Welcome ${stamp}`);
    await panel.locator("#set-text-body").fill("Good morning!\n\nCoffee after the service.");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByTestId("set-add-status").getByText(`Welcome ${stamp} is in the set.`).waitFor();
    await closeAddToSet(page);
    const welcome = page.getByTestId("running-order-item").filter({ hasText: `Welcome ${stamp}` });
    await welcome.waitFor();
    check("a text item", (await welcome.getAttribute("data-kind")) === "TEXT");
    await welcome.getByTestId("running-order-up").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=running-order-item]")[1]?.textContent?.includes("Welcome"));
    await welcome.getByTestId("running-order-up").click();
    await page.waitForFunction(() => document.querySelectorAll("[data-testid=running-order-item]")[0]?.textContent?.includes("Welcome"));
    check("saved in that order", order() === `Welcome ${stamp}|Opening song ${stamp}|Closing song ${stamp}`, order());
  });

  await step("a Bible reference is understood as it's typed, and added, as in Songverse", async () => {
    const panel = await addToSet(page, { query: "psa" });
    // Only a book yet: picking it goes on to its chapter.
    await panel.getByTestId("set-add-filter-bible").click();
    await panel.getByTestId("set-add-version").selectOption({ label: `${abbreviation} - Running Bible ${stamp}` });
    await panel.getByTestId("set-add-passage").filter({ hasText: "Psalms" }).click();
    check("the book is written", (await panel.getByTestId("set-add-search").inputValue()) === "Psalms ");
    await panel.getByTestId("set-add-search").fill("Psaume 23:1-2");
    await panel.getByTestId("set-add-passage").getByText("Psalms 23:1-2", { exact: true }).click();
    // Its Bible may not be shown on screens: said as it's added.
    await panel.getByTestId("set-add-status").getByText("may not be shown on screens").waitFor();
    await closeAddToSet(page);
    const line = page.getByTestId("running-order-item").filter({ hasText: `Psalms 23:1-2 (${abbreviation})` });
    await line.waitFor();
    check("a passage", (await line.getAttribute("data-kind")) === "PASSAGE");
  });

  await step("a deck is added, and named in the running order", async () => {
    await (await addToSet(page, { filter: "decks" })).getByTestId("set-add-deck").filter({ hasText: `Notices ${stamp}` }).click();
    // Their own, in the team's set (issue #898).
    await page.getByTestId("set-deck-access-share").click();
    await closeAddToSet(page);
    const line = page.getByTestId("running-order-item").filter({ hasText: `Notices ${stamp}` });
    await line.waitFor();
    check("a deck", (await line.getAttribute("data-kind")) === "DECK");
  });

  await step("Songverse and the Oneverse app show the same set, live", async () => {
    const songverse = await adminContext.newPage();
    await songverse.goto(`${WEB}/sets/${set.id}`);
    await songverse.waitForLoadState("networkidle");
    const inSongverse = songverse.getByTestId("set-song-list").getByRole("link", { name: `Closing song ${stamp}` });
    await inSongverse.waitFor();
    // Removed here: gone from Songverse's set page without a reload.
    await page.getByTestId("running-order-item").filter({ hasText: `Closing song ${stamp}` }).getByTestId("running-order-remove").click();
    await page.getByTestId("running-order-item").filter({ hasText: `Closing song ${stamp}` }).waitFor({ state: "detached" });
    await inSongverse.waitFor({ state: "detached", timeout: 10000 });
    // Changed elsewhere: here without a reload.
    await api(admin, "POST", `/setlists/${set.id}/items`, { songVersionId: closer.id });
    await page.getByTestId("running-order-item-title").filter({ hasText: `Closing song ${stamp}` }).waitFor({ timeout: 10000 });
    await inSongverse.waitFor({ timeout: 10000 });
    await songverse.close();
  });

  await step("Plan's address for a set opens its running order", async () => {
    await page.goto(`${PLANIVERSE}/sets/${set.id}`);
    await page.waitForURL(address);
    await page.getByTestId("running-order-title").waitFor();
  });

  await step("a set one can't open says so", async () => {
    await page.goto(`${ONEVERSE}/sets/nothing-${stamp}`);
    await page.getByTestId("running-order-missing").waitFor();
  });

  await step("a team member who doesn't edit it reads it only", async () => {
    const memberContext = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    page = await memberContext.newPage();
    await signIn(page, member);
    await page.goto(address);
    await page.getByTestId("running-order-title").waitFor();
    check("read only", (await page.getByTestId("running-order").getAttribute("data-can-edit")) === "false");
    check("no tools", (await page.getByTestId("set-add").count()) === 0 && (await page.getByTestId("running-order-remove").count()) === 0);
    check("the same items", (await titles(page)).length === 5, (await titles(page)).join("|"));
  });
} finally {
  await browser.close();
}
finish();

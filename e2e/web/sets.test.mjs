// Browser test for Sets (issue #1).
import { chromium } from "playwright";
import { SP, WEB, addToSet, api, closeAddToSet, finish, pickDay, sidebarEntry, signIn, sql, stamp, stepper, tag, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);

// Fixtures
const leader = await user("Leader");
const member = await user("Member");
const team = await api(leader, "POST", "/teams", { name: `Worship ${tag}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tm${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const grace = await api(leader, "POST", "/song-versions", { artists: ["Test Artist"], title: `Amazing Grace ${tag}`, language: "en" });
await api(leader, "PATCH", `/song-versions/${grace.id}`, { key: "G" });
const howGreat = await api(leader, "POST", "/song-versions", { artists: ["Test Artist"], title: `How Great ${tag}`, language: "en", teamId: team.id });
await api(leader, "PATCH", `/song-versions/${howGreat.id}`, { key: "C" });
const holy = await api(leader, "POST", "/song-versions", { artists: ["Test Artist"], title: `Holy Holy ${tag}`, language: "en" });
sql(`update "SongVersion" set "ownerScope"='GLOBAL', "ownerUserId"=null, "publicationState"='APPROVED' where id='${holy.id}'`);
const holyTeam = await api(leader, "POST", "/song-versions", { artists: ["Test Artist"], title: `Holy Holy ${tag} (acoustic)`, language: "en", teamId: team.id, workId: holy.workId });

const date = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const longDate = new Date(`${date}T00:00:00Z`).toLocaleDateString("en", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const browser = await chromium.launch();
page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const rows = () => page.getByTestId("set-song-row");
const rowTitles = async () => (await rows().allInnerTexts()).map((text) => text.split(/[\n\t]/).find((line) => line.includes(tag)));
let setUrl;

await step("sidebar has a Sets section", async () => {
  await signIn(page, leader);
  await page.getByRole("link", { name: "Sets", exact: true }).waitFor();
});

await step("create a dated set without a name; it's titled by its date", async () => {
  await page.getByRole("link", { name: "Sets", exact: true }).click();
  await page.waitForURL("**/sets");
  await page.waitForLoadState("networkidle");
  await page.locator('[data-slot="sidebar"]').getByText("No sets yet").waitFor();
  await page.getByRole("main").getByRole("link", { name: "New set" }).click();
  await page.waitForURL("**/sets/new");
  await page.waitForLoadState("networkidle");
  // The date on the calendar (issue #235).
  await page.getByTestId("set-date").click();
  await pickDay(page.locator("[data-slot=calendar]").last(), date);
  await page.getByRole("button", { name: "Create set" }).click();
  await page.waitForURL("**/sets/**");
  await page.getByRole("heading", { name: longDate }).waitFor();
  await page.waitForLoadState("networkidle");
  setUrl = page.url();
  await (await sidebarEntry(page, "Sets", longDate)).waitFor(); // sidebar
});

await step("add songs by searching", async () => {
  // It stays open, to add several in a row (issue #803).
  const panel = await addToSet(page);
  for (const title of [`Amazing Grace ${tag}`, `How Great ${tag}`, `Holy Holy ${tag}`]) {
    await panel.getByTestId("set-add-search").fill(title);
    await panel.getByTestId("set-add-song").filter({ has: page.getByText(title, { exact: true }) }).click();
    await panel.getByTestId("set-add-status").getByText(`${title} is in the set.`).waitFor();
    await rows().filter({ hasText: title }).first().waitFor();
  }
  await closeAddToSet(page);
  if ((await rows().count()) !== 3) throw new Error(`expected 3 rows, got ${await rows().count()}`);
});

await step("set a custom key (shows the resulting key)", async () => {
  const graceRow = rows().filter({ hasText: `Amazing Grace ${tag}` });
  await graceRow.getByLabel("Key").selectOption({ label: "A (+2)" });
  await page.waitForLoadState("networkidle");
  await page.reload();
  await page.waitForLoadState("networkidle");
  const selected = await rows().filter({ hasText: `Amazing Grace ${tag}` }).getByLabel("Key").evaluate((el) => el.selectedOptions[0].textContent);
  if (selected !== "A (+2)") throw new Error(`key after reload: ${selected}`);
});

// What a screen reader is told while something is reordered.
const said = () => page.locator('[id^="dnd-kit-announcement"]').allInnerTexts().then((all) => all.join(" ").trim());

await step("reorder with the keyboard, its title and place said", async () => {
  const handle = page.getByTestId("set-song-list").getByRole("button", { name: `Drag to reorder Holy Holy ${tag}` });
  await handle.focus();
  // dnd-kit measures between key presses, so give it a moment each time.
  const count = await rows().count();
  for (const [key, words] of [["Space", `Holy Holy ${tag} picked up, 3 of ${count}`], ["ArrowUp", `Holy Holy ${tag}, now 2 of ${count}`], ["ArrowUp", `Holy Holy ${tag}, now 1 of ${count}`], ["Space", `Holy Holy ${tag} put down, 1 of ${count}`]]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
    if (!(await said()).includes(words)) throw new Error(`${key}: "${await said()}", not "${words}"`);
  }
  const how = await handle.evaluate((element) => document.getElementById(element.getAttribute("aria-describedby"))?.textContent);
  if (!how?.startsWith("Press Space to pick it up")) throw new Error(`how to move it: ${how}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForLoadState("networkidle");
  const titles = await rowTitles();
  if (!titles[0]?.startsWith(`Holy Holy ${tag}`)) throw new Error(`order after reload: ${titles.join(" | ")}`);
});

await step("reorder by dragging with the mouse", async () => {
  // Holy Holy is first after the keyboard step; drag Amazing Grace (now second) to the bottom.
  const from = await page.getByTestId("set-song-list").getByRole("button", { name: `Drag to reorder Amazing Grace ${tag}` }).boundingBox();
  const to = await rows().nth(2).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + from.width / 2, from.y + (to.y + to.height - from.y) * (i / 10));
  await page.mouse.up();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForLoadState("networkidle");
  const titles = await rowTitles();
  if (!titles[2]?.startsWith(`Amazing Grace ${tag}`)) throw new Error(`order after reload: ${titles.join(" | ")}`);
});

await step("reorder with a finger, without holding it still first", async () => {
  const want = (await rowTitles())[1];
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true });
  const phone = await context.newPage();
  try {
    await signIn(phone, leader);
    await phone.goto(page.url());
    await phone.waitForLoadState("networkidle");
    const songs = phone.getByTestId("set-song-row");
    const from = await songs.nth(1).getByRole("button", { name: /^Drag to reorder/ }).boundingBox();
    const to = await songs.nth(0).boundingBox();
    const [x, y] = [from.x + from.width / 2, from.y + from.height / 2];
    const cdp = await context.newCDPSession(phone);
    const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at === null ? [] : [{ x, y: at }] });
    await touch("touchStart", y);
    for (let i = 1; i <= 10; i++) await touch("touchMove", y + (to.y + to.height / 2 - y) * (i / 10));
    await phone.waitForTimeout(200);
    await touch("touchEnd", null);
    await phone.waitForLoadState("networkidle");
    await phone.waitForTimeout(500);
  } finally {
    await context.close();
  }
  await page.reload();
  await page.waitForLoadState("networkidle");
  const [first] = await rowTitles();
  if (first !== want) throw new Error(`first after a drag by finger: ${first}, not ${want}`);
  // Back as it was, for the steps after.
  const handle = page.getByTestId("set-song-row").nth(1).getByRole("button", { name: /^Drag to reorder/ });
  await handle.focus();
  for (const key of ["Space", "ArrowUp", "Space"]) {
    await page.keyboard.press(key);
    await page.waitForTimeout(250);
  }
  await page.waitForLoadState("networkidle");
});

await step("in Live, the sidebar's list says the title and place too, and Escape leaves it where it was", async () => {
  const href = await page.locator('[data-testid="set-song-list"] a[href*="/songs/"]').first().getAttribute("href");
  const previous = page;
  // Its own browser: Live is kept on the device, and the next steps edit.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  try {
    await signIn(page, leader);
    await page.goto(new URL(href.replace("/songs/", "/live/"), WEB).href);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("sidebar-set-song").getByRole("button", { name: `Drag to reorder Holy Holy ${tag}` }).focus();
    for (const [key, words] of [["Space", `Holy Holy ${tag} picked up, 1 of`], ["ArrowDown", `Holy Holy ${tag}, now 2 of`], ["ArrowUp", `Holy Holy ${tag}, now 1 of`], ["ArrowDown", `Holy Holy ${tag}, now 2 of`], ["Escape", `Holy Holy ${tag} left where it was, 1 of`]]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(250);
      if (!(await said()).includes(words)) throw new Error(`${key}: "${await said()}", not "${words}"`);
    }
  } finally {
    await context.close();
    page = previous;
  }
});

await step("switch a song to another version", async () => {
  const holyRow = rows().filter({ hasText: `Holy Holy ${tag}` });
  await holyRow.getByLabel("Translation").selectOption(holyTeam.id);
  await page.getByTestId("set-song-list").getByRole("link", { name: `Holy Holy ${tag} (acoustic)`, exact: true }).waitFor();
  await page.screenshot({ path: `${SP}/sets-page.png`, fullPage: true });
});

await step("rename the set; the sidebar follows", async () => {
  await page.getByLabel("Name (optional)").fill("Sunday Morning");
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("heading", { name: "Sunday Morning" }).waitFor();
  await (await sidebarEntry(page, "Sets", "Sunday Morning")).waitFor();
  await page.getByText(longDate).first().waitFor(); // date moves to the subtitle
});

await step("remove a song", async () => {
  await page.getByRole("button", { name: `Remove How Great ${tag}` }).click();
  await rows().filter({ hasText: `How Great ${tag}` }).waitFor({ state: "detached" });
  if ((await rows().count()) !== 2) throw new Error("expected 2 rows");
});

let teamSetUrl;
await step("create a team set with a team-only song", async () => {
  await page.goto(`${WEB}/sets/new`);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name (optional)").fill(`Team Night ${tag}`);
  await page.getByLabel("Owner").selectOption({ label: `Worship ${tag}` });
  await page.getByRole("button", { name: "Create set" }).click();
  await page.waitForURL((url) => /^\/sets\/(?!new$)[^/]+$/.test(url.pathname));
  await page.waitForLoadState("networkidle");
  teamSetUrl = page.url();
  await (await addToSet(page, { filter: "songs" })).getByText("A team's set holds the team's songs").waitFor();
  // One's own personal song is offered, and adding it asks to share it with the team or move it (issue #331).
  await (await addToSet(page, { query: `Amazing Grace ${tag}` })).getByTestId("set-add-song").filter({ hasText: `Amazing Grace ${tag}` }).first().click();
  const asking = page.getByTestId("set-team-access");
  await asking.getByRole("button", { name: `Share with Worship ${tag}` }).waitFor();
  await asking.getByRole("button", { name: `Move to Worship ${tag}` }).waitFor();
  await asking.getByRole("button", { name: "Cancel" }).click();
  await asking.waitFor({ state: "detached" });
  if ((await rows().count()) !== 0) throw new Error("added without sharing");
  await (await addToSet(page, { query: `How Great ${tag}` })).getByTestId("set-add-song").filter({ hasText: `How Great ${tag}` }).click();
  await rows().filter({ hasText: `How Great ${tag}` }).waitFor();
  await closeAddToSet(page);
});

await step("a team member sees the team set read-only (in French)", async () => {
  sql(`update "User" set locale='fr' where id='${member.id}'`);
  const memberPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const previous = page;
  page = memberPage;
  try {
  await signIn(memberPage, member);
  await memberPage.getByRole("link", { name: "Déroulés", exact: true }).waitFor();
  await memberPage.goto(teamSetUrl);
  await memberPage.waitForLoadState("networkidle");
  await memberPage.getByText("seuls les administrateurs de l'équipe").waitFor();
  if ((await memberPage.getByRole("button", { name: /Faire glisser/ }).count()) !== 0) throw new Error("drag handles shown to a read-only member");
  if ((await memberPage.getByLabel("Tonalité").count()) !== 0) throw new Error("key picker shown to a read-only member");
  await memberPage.locator("main").getByText(`How Great ${tag}`).waitFor();
  await memberPage.locator("main").getByText("C (originale)").waitFor();
  await memberPage.screenshot({ path: `${SP}/sets-readonly-fr.png`, fullPage: true });
  await memberPage.goto(setUrl);
  await memberPage.getByText("Déroulé introuvable").waitFor(); // leader's personal set
  } finally {
    page = previous;
  }
});

await step("delete a set", async () => {
  await page.goto(setUrl);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Delete set" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete set" }).click();
  await page.waitForURL(`${WEB}/sets`);
  if ((await page.getByRole("link", { name: "Sunday Morning" }).count()) !== 0) throw new Error("still in sidebar");
  await page.screenshot({ path: `${SP}/sets-index.png`, fullPage: true });
});

await browser.close();
finish();

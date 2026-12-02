// Who has Songverse, in the browser (issue #622): someone whose groups only
// plan sees Songverse's tile offering to turn it on at the Oneverse app's
// home, the "Songverse isn't yours yet" page in Songverse, and My Songverse
// in Settings; turning it on opens the library. A group's admin says which
// apps it uses: without Plan, Plan's Teams doesn't list it.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, WEB, call, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Songverse web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Songverse web planner");
const host = await user("Songverse web host", { songverse: false });

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const browser = await chromium.launch();
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Songverse web church ${stamp}` })).body;
  const hosts = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Hosts ${stamp}`, adminUserId: planner.id })).body;
  const cleaning = (await call(planner, "POST", `/organizations/${org.id}/groups`, { name: `Cleaning ${stamp}`, adminUserId: planner.id })).body;
  sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsw1${stamp}', '${org.id}', '${host.id}', 'MEMBER', now(), now()) on conflict do nothing`);
  sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw1${stamp}', '${hosts.id}', '${host.id}', 'MEMBER', now(), now())`);

  page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });

  await step("Songverse isn't the host's: its page offers to turn it on", async () => {
    await signIn(page, host);
    await page.getByTestId("turn-on-songverse").waitFor();
    check("no library behind it", (await page.getByTestId("library-recently-updated").count()) === 0);
  });

  await step("the Oneverse app's home offers it, and Settings says it's off", async () => {
    await page.goto(ONEVERSE);
    const tile = page.getByTestId("home-app-songverse");
    await tile.waitFor();
    check("the tile turns it on", (await tile.getAttribute("data-turn-on")) === "true" && (await tile.innerText()).includes("Turn on my Songverse"));
    await page.goto(`${ONEVERSE}/settings/account`);
    const card = page.getByTestId("my-songverse");
    await card.getByTestId("my-songverse-status").filter({ hasText: "Songverse isn't yours yet" }).waitFor();
  });

  await step("turned on from Songverse's page, Songverse opens", async () => {
    await page.goto(`${WEB}/library`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("turn-on-songverse-button").click();
    await page.getByTestId("turn-on-songverse").waitFor({ state: "detached" });
    await page.getByTestId("app-switcher").waitFor();
    check("on in the account", sql(`select "personalSongverse" from "User" where id='${host.id}'`) === "t");
    await page.goto(`${ONEVERSE}/settings/account`);
    await page.getByTestId("my-songverse-status").filter({ hasText: "Your own Songverse is on." }).waitFor();
    check("the home's tile opens it now", (await (async () => {
      await page.goto(ONEVERSE);
      await page.getByTestId("home-app-songverse").waitFor();
      return page.getByTestId("home-app-songverse").getAttribute("data-turn-on");
    })()) === null);
  });

  await step("a group's admin turns Plan off for it: Plan's Teams doesn't list it", async () => {
    const adminPage = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    await signIn(adminPage, planner);
    await adminPage.goto(`${PLANIVERSE}/teams/${cleaning.id}`);
    await adminPage.waitForLoadState("networkidle");
    const card = adminPage.getByTestId("team-group-card");
    check("Plan on by default", await card.getByTestId("team-uses-plan").isChecked());
    for (let tries = 0; tries < 10 && (await card.getByTestId("team-uses-plan").isChecked()); tries++) {
      await card.getByTestId("team-uses-plan").click();
      await adminPage.waitForTimeout(300);
    }
    await card.getByTestId("team-group-save").click();
    await adminPage.waitForFunction(() => !document.querySelector("[data-testid=team-group-save]")?.textContent?.includes("Saving"));
    for (let tries = 0; tries < 20 && sql(`select "usesPlan" from "Team" where id='${cleaning.id}'`) !== "f"; tries++) await adminPage.waitForTimeout(250);
    check("saved", sql(`select "usesPlan" from "Team" where id='${cleaning.id}'`) === "f");
    await adminPage.goto(`${PLANIVERSE}/teams`);
    await adminPage.getByTestId("teams-row-name").filter({ hasText: `Hosts ${stamp}` }).waitFor();
    check("not in Plan's Teams", (await adminPage.getByTestId("teams-row-name").filter({ hasText: `Cleaning ${stamp}` }).count()) === 0);
    await adminPage.goto(`${ONEVERSE}/teams`);
    await adminPage.getByTestId("teams-row-name").filter({ hasText: `Cleaning ${stamp}` }).waitFor();
    await adminPage.close();
  });
} finally {
  await browser.close();
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();

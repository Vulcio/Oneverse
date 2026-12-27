// The app switcher (issue #552): a grid in every app's header - Oneverse's
// home, Plan, Songverse, Screen's console - listing the apps one can open,
// the current one marked. The same list as the home's tiles: an app shows
// when it's deployed and one's roles allow it. Switching keeps the place
// where the other app has it (a team between Plan and Songverse, a set
// between Songverse and the console), else the app's home. Ctrl K finds
// the other apps by name.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, SCREEN, WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Switch admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const musician = await user("Switch musician");
// Songverse is theirs only through a team that uses it (issue #622).
const planner = await user("Switch planner", { songverse: false });
const desk = await user("Switch desk", { songverse: false });
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });

const team = await api(musician, "POST", "/teams", { name: `Switch band ${stamp}` });
const set = await api(musician, "POST", "/setlists", { name: `Switch set ${stamp}` });
// An organisation's group that only plans: the planner's and the desk's.
const org = await api(admin, "POST", "/organizations", { name: `Switch church ${stamp}` });
const kids = await api(admin, "POST", `/organizations/${org.id}/groups`, { adminUserId: admin.id, name: `Switch kids ${stamp}` });
for (const [n, who] of [planner, desk].entries()) {
  sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('oms${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
  sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tms${n}${stamp}', '${kids.id}', '${who.id}', 'MEMBER', now(), now())`);
}
// The desk runs screens by a role.
const role = await api(admin, "POST", "/admin/roles", { name: `Switch screens ${stamp}`, canOperateScreens: true });
await api(admin, "PUT", `/admin/users/${desk.id}/roles`, { roleIds: [role.id, "role_audio_uploads"] });

// The apps they open; Songverse offered to turn on (issue #622) is left out, as the switcher leaves it.
const appsOf = async (who) => (await api(who, "GET", "/users/me/apps")).filter((link) => !link.turnOn).map((link) => link.app).join(",");
// The button is in the server's page: a press before the page has come alive does nothing, so press again.
async function openSwitcher() {
  for (let tries = 0; ; tries++) {
    await page.getByTestId("app-switcher").click();
    try {
      return await page.getByTestId("app-switcher-menu").waitFor({ timeout: 1000 });
    } catch (error) {
      if (tries >= 10) throw error;
    }
  }
}
const menuHref = (app) => page.getByTestId(`app-switcher-${app}`).getAttribute("href");

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, timezoneId: "UTC" });

  await step("the apps each one can open: deployed, and as what they run and their roles allow", async () => {
    check("a Songverse team's member: all five", (await appsOf(musician)) === "oneverse,plan,songverse,screen,slides", await appsOf(musician));
    check("a member of a group that only plans: Oneverse and Slides (issue #646), not Plan, where they run nothing (issue #948)", (await appsOf(planner)) === "oneverse,slides", await appsOf(planner));
    sql(`update "TeamMembership" set role='ADMIN' where "teamId"='${kids.id}' and "userId"='${planner.id}'`);
    check("…its admin: Plan too", (await appsOf(planner)) === "oneverse,plan,slides", await appsOf(planner));
    sql(`update "Team" set "usesPlan"=false where id='${kids.id}'`);
    check("…not when the team doesn't use Plan", (await appsOf(planner)) === "oneverse,slides", await appsOf(planner));
    sql(`update "Team" set "usesPlan"=true where id='${kids.id}'`);
    sql(`update "TeamMembership" set role='MEMBER' where "teamId"='${kids.id}' and "userId"='${planner.id}'`);
    sql(`update "OrganizationMembership" set role='ADMIN' where "organizationId"='${org.id}' and "userId"='${planner.id}'`);
    check("…the organisation's admin: Plan too", (await appsOf(planner)) === "oneverse,plan,slides", await appsOf(planner));
    sql(`update "OrganizationMembership" set role='MEMBER' where "organizationId"='${org.id}' and "userId"='${planner.id}'`);
    check("a global admin: Plan", (await appsOf(admin)).includes("plan"), await appsOf(admin));
    check("…Songverse offered to turn on", (await api(planner, "GET", "/users/me/apps")).some((link) => link.app === "songverse" && link.turnOn === true));
    check("with a role that runs screens: the console too", (await appsOf(desk)) === "oneverse,screen,slides", await appsOf(desk));
    const [first] = await api(musician, "GET", "/users/me/apps");
    check("with their addresses", first.url === ONEVERSE, first.url);
  });

  await step("Songverse: the switcher, by the keyboard, Songverse marked", async () => {
    await signIn(page, musician);
    await page.goto(`${WEB}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    const button = page.getByTestId("app-switcher");
    await button.focus();
    await page.keyboard.press("Enter");
    await page.getByTestId("app-switcher-menu").waitFor();
    check("Songverse is the current one", (await page.getByTestId("app-switcher-songverse").getAttribute("aria-current")) === "page");
    check("the team in Plan", (await menuHref("plan")) === `${PLANIVERSE}/teams/${team.id}`, await menuHref("plan"));
    check("the home", (await menuHref("oneverse")) === ONEVERSE, await menuHref("oneverse"));
    check("the console", (await menuHref("screen")) === `${SCREEN}/operate`, await menuHref("screen"));
    await page.keyboard.press("Escape");
  });

  await step("Songverse to Plan keeps the team", async () => {
    await page.getByTestId("app-switcher").click();
    await page.getByTestId("app-switcher-plan").click();
    await page.waitForURL(`${PLANIVERSE}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("app-switcher").click();
    check("Plan is the current one", (await page.getByTestId("app-switcher-plan").getAttribute("aria-current")) === "page");
    check("back to the team in Songverse", (await menuHref("songverse")) === `${WEB}/teams/${team.id}`, await menuHref("songverse"));
    await page.keyboard.press("Escape");
  });

  await step("a set in Songverse opens in the console, and back", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("app-switcher").click();
    check("the set's console", (await menuHref("screen")) === `${SCREEN}/operate/${set.id}`, await menuHref("screen"));
    await page.getByTestId("app-switcher-screen").click();
    await page.waitForURL(`${SCREEN}/operate/${set.id}**`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("app-switcher").click();
    check("Screen is the current one", (await page.getByTestId("app-switcher-screen").getAttribute("aria-current")) === "page");
    check("back to the set in Songverse", (await menuHref("songverse")) === `${WEB}/sets/${set.id}`, await menuHref("songverse"));
    await page.keyboard.press("Escape");
  });

  await step("the home's switcher: Oneverse marked, the others at their homes", async () => {
    await page.goto(ONEVERSE);
    await page.getByTestId("home").waitFor();
    await openSwitcher();
    check("Oneverse is the current one", (await page.getByTestId("app-switcher-oneverse").getAttribute("aria-current")) === "page");
    check("Plan's calendar", (await menuHref("plan")) === `${PLANIVERSE}/calendar`, await menuHref("plan"));
    check("Songverse", (await menuHref("songverse")) === WEB, await menuHref("songverse"));
    await page.keyboard.press("Escape");
  });

  await step("the button comes with the header, before the API answers; a spinner meanwhile", async () => {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    await page.route("**/users/me/apps", async (route) => {
      await held;
      // The page may have moved on meanwhile.
      await route.continue().catch(() => {});
    });
    await page.goto(`${WEB}/library`);
    await page.getByTestId("app-switcher").waitFor({ timeout: 10000 });
    await openSwitcher();
    await page.getByTestId("app-switcher-loading").waitFor();
    release();
    await page.getByTestId("app-switcher-plan").waitFor();
    await page.keyboard.press("Escape");
    await page.unrouteAll({ behavior: "wait" });
  });

  await step("Ctrl K in Songverse finds Plan by its name", async () => {
    await page.goto(`${WEB}/library`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+k");
    await page.getByPlaceholder(/Songs, tags, sets/).fill("plan");
    const group = page.getByTestId("search-apps");
    await group.getByText("Plan", { exact: true }).click();
    await page.waitForURL(`${PLANIVERSE}/calendar`);
  });
} finally {
  await browser.close();
}
finish();

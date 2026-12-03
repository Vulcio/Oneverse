// An organisation's screens, in the browser (issue #623): its admin chooses
// the teams that use the lobby TV and the team that approves the others; a
// Welcome member asks for it from Songverse's Screens, and for the stage
// monitor from the date's page; Media approves one on its team page in Plan,
// the organisation's admin declines the other with a note, and the date's
// page says so.
import { chromium } from "playwright";
import { API, ONEVERSE, PLANIVERSE, WEB, call, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Screens web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const head = await user("Screens web organiser");
const media = await user("Screens web media");
const greeter = await user("Screens web greeter");

const pair = async (who, body) => {
  const pairing = await (await fetch(`${API}/screens/pairings`, { method: "POST", headers: { "Content-Type": "application/json" } })).json();
  return (await call(who, "POST", `/screens/pairings/${pairing.code}/confirm`, body)).body;
};

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const browser = await chromium.launch();
try {
  const org = (await call(head, "POST", "/organizations", { name: `Screens web church ${stamp}` })).body;
  const group = async (name) => (await call(head, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, usesSongverse: true, adminUserId: head.id })).body;
  const mediaTeam = await group("Media");
  const music = await group("Music");
  const welcome = await group("Welcome");
  for (const [n, who, team] of [[1, media, mediaTeam], [2, greeter, welcome]]) {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsw${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`);
  }
  const lobby = await pair(head, { owner: { kind: "organization", id: org.id }, name: `Lobby TV ${stamp}`, mode: "LYRICS", setMode: "DAY" });
  const stage = await pair(head, { owner: { kind: "organization", id: org.id }, name: `Stage monitor ${stamp}`, mode: "LYRICS", setMode: "DAY" });
  await call(head, "PATCH", `/screens/${stage.id}`, { allowedTeamIds: [music.id] });
  const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const sunday = (await call(head, "POST", `/teams/${welcome.id}/events`, { title: `Welcome Sunday ${stamp}`, date, startTime: "10:00", timeZone: "UTC" })).body;

  page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });

  await step("the organisation's admin chooses who uses the lobby TV, and who approves", async () => {
    await signIn(page, head);
    await page.goto(`${WEB}/screens`);
    const tile = page.getByTestId(`screen-Lobby TV ${stamp}`);
    await tile.waitFor();
    await page.waitForLoadState("networkidle");
    await tile.getByTestId("screen-settings").click();
    const dialog = page.getByTestId("screen-dialog");
    const musicBox = dialog.getByTestId("screen-allowed-team").and(page.locator(`[data-team="Music ${stamp}"]`));
    // Ticked once the server has it.
    await musicBox.click();
    for (let tries = 0; tries < 20 && !(await musicBox.isChecked()); tries++) await page.waitForTimeout(250);
    await dialog.getByTestId("screen-approving-team").selectOption({ label: `Media ${stamp}` });
    for (let tries = 0; tries < 20 && sql(`select count(*) from "Screen" where id='${lobby.id}' and "approvingTeamId"='${mediaTeam.id}'`) !== "1"; tries++) await page.waitForTimeout(250);
    check("saved", sql(`select string_agg("B", ',') from "_ScreenAllowedTeams" where "A"='${lobby.id}'`) === music.id && sql(`select "approvingTeamId" from "Screen" where id='${lobby.id}'`) === mediaTeam.id);
    await page.keyboard.press("Escape");
  });

  await step("a Welcome member asks for the lobby TV from Screens", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    page = await context.newPage();
    await signIn(page, greeter);
    await page.goto(`${WEB}/screens`);
    const tile = page.getByTestId(`screen-Lobby TV ${stamp}`);
    await tile.getByTestId("screen-ask").waitFor();
    await page.waitForLoadState("networkidle");
    await tile.getByTestId("screen-ask-open").click();
    const dialog = page.getByTestId("screen-ask-dialog");
    await dialog.getByTestId("screen-ask-date").filter({ hasText: `Welcome Sunday ${stamp}` }).getByTestId("screen-ask-date-button").click();
    await dialog.waitFor({ state: "hidden" });
    await tile.getByTestId("screen-request").and(page.locator('[data-status="REQUESTED"]')).waitFor();
    check("asked", sql(`select status from "ScreenRequest" where "screenId"='${lobby.id}' and "eventId"='${sunday.id}'`) === "REQUESTED");
  });

  await step("…and for the stage monitor from the date's page", async () => {
    await page.goto(`${ONEVERSE}/events/${sunday.id}/${date}`);
    const card = page.getByTestId("date-screens");
    await card.waitFor();
    check("the lobby TV says it's asked", (await card.getByTestId("date-screen").and(page.locator(`[data-name="Lobby TV ${stamp}"]`)).getAttribute("data-status")) === "REQUESTED");
    const monitor = card.getByTestId("date-screen").and(page.locator(`[data-name="Stage monitor ${stamp}"]`));
    await page.waitForLoadState("networkidle");
    await monitor.getByTestId("date-screen-ask").click();
    await card.getByTestId("date-screen").and(page.locator(`[data-name="Stage monitor ${stamp}"][data-status="REQUESTED"]`)).waitFor();
  });

  await step("Media approves the lobby TV on its team page in Plan", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    const mediaPage = await context.newPage();
    await signIn(mediaPage, media);
    await mediaPage.goto(`${PLANIVERSE}/teams/${mediaTeam.id}`);
    const card = mediaPage.getByTestId("screen-requests");
    const request = card.getByTestId("screen-request-to-answer").and(mediaPage.locator(`[data-screen="Lobby TV ${stamp}"]`));
    await request.waitFor();
    check("only the screen it approves", (await card.getByTestId("screen-request-to-answer").count()) === 1);
    await mediaPage.waitForLoadState("networkidle");
    await request.getByTestId("screen-request-approve").click();
    await card.waitFor({ state: "detached" });
    await context.close();
  });

  await step("the organisation's admin declines the stage monitor, saying why", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    const headPage = await context.newPage();
    await signIn(headPage, head);
    await headPage.goto(`${PLANIVERSE}/organizations/${org.id}`);
    const request = headPage.getByTestId("screen-request-to-answer").and(headPage.locator(`[data-screen="Stage monitor ${stamp}"]`));
    await request.waitFor();
    await headPage.waitForLoadState("networkidle");
    await request.getByTestId("screen-request-decline").click();
    const dialog = headPage.getByTestId("screen-request-decline-dialog");
    await dialog.getByTestId("screen-request-decline-note").fill("Music needs it");
    await dialog.getByTestId("screen-request-decline-send").click();
    await request.waitFor({ state: "detached" });
    await context.close();
  });

  await step("the date's page says what was answered", async () => {
    await page.reload();
    const card = page.getByTestId("date-screens");
    await card.getByTestId("date-screen").and(page.locator(`[data-name="Lobby TV ${stamp}"][data-status="APPROVED"]`)).waitFor();
    const monitor = card.getByTestId("date-screen").and(page.locator(`[data-name="Stage monitor ${stamp}"][data-status="DECLINED"]`));
    await monitor.waitFor();
    check("with the note", (await monitor.innerText()).includes("Music needs it"));
    check("…and they may ask again", (await monitor.getByTestId("date-screen-ask").innerText()).includes("Ask again"));
  });
} finally {
  await browser.close();
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();

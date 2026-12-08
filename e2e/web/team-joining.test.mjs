// Joining an organisation's teams in Plan (issue #664): a team's admin sets
// its Who can join to On request; someone of the organisation asks from the
// organisation's page, with a word, and sees Asked; the admin accepts from
// Asking to join on the team's page; she's in. An open team is joined with
// one press; a hidden one isn't on her page at all.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Team joining web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const boss = await user("Team joining web boss");
const lead = await user("Team joining web lead");
const anna = await user("Team joining web anna");
const org = await api(boss, "POST", "/organizations", { name: `Joining web church ${stamp}` });
const orgLink = await api(boss, "POST", `/organizations/${org.id}/invite-links`, {});
for (const one of [lead, anna]) await api(one, "POST", `/organizations/join/${orgLink.token}`);
const choir = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Choir ${stamp}`, adminUserId: lead.id });
const welcome = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Welcome ${stamp}`, adminUserId: lead.id, joining: "OPEN" });
const elders = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Elders ${stamp}`, adminUserId: lead.id, joining: "HIDDEN" });
const row = (id) => page.locator(`[data-testid="organization-teams"] [data-team="${id}"]`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });

  await step("the team's admin takes requests to join", async () => {
    await signIn(page, lead);
    await page.goto(`${PLANIVERSE}/teams/${choir.id}`);
    await page.waitForLoadState("networkidle");
    const card = page.getByTestId("team-group-card");
    await card.getByTestId("team-joining").selectOption("REQUEST");
    await card.getByTestId("team-group-save").click();
    // Saved: nothing left to save.
    await card.locator('[data-testid="team-group-save"]:disabled').waitFor();
    const after = await api(lead, "GET", `/organizations/${org.id}`);
    if (after.teams.find((team) => team.id === choir.id)?.joining !== "REQUEST") throw new Error(`not saved: ${JSON.stringify(after.teams)}`);
  });

  await step("someone of the organisation asks to join, with a word", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, anna);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}`);
    await page.waitForLoadState("networkidle");
    await row(choir.id).getByTestId("team-joining-badge").getByText("On request").waitFor();
    await row(choir.id).getByTestId("team-ask").click();
    await row(choir.id).getByTestId("team-ask-message").fill("I sing alto");
    await row(choir.id).getByTestId("team-ask-send").click();
    await row(choir.id).getByTestId("team-asked").waitFor();
  });

  await step("…a hidden team isn't there, an open one is joined at once", async () => {
    if ((await row(elders.id).count()) !== 0) throw new Error("the hidden team shows");
    await row(welcome.id).getByTestId("team-join-open").click();
    await row(welcome.id).getByText("Your team").waitFor();
  });

  await step("the team's admin accepts her from Asking to join", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, lead);
    await page.goto(`${PLANIVERSE}/teams/${choir.id}`);
    await page.waitForLoadState("networkidle");
    const card = page.getByTestId("team-join-requests");
    const request = card.locator(`[data-join-request="${anna.id}"]`);
    await request.getByText("I sing alto").waitFor();
    await request.getByTestId("join-request-accept").click();
    await card.waitFor({ state: "detached" });
    const team = await api(anna, "GET", `/teams/${choir.id}`);
    if (team.currentUserRole !== "MEMBER") throw new Error(`not in: ${JSON.stringify(team)}`);
  });
} finally {
  await browser.close();
}

finish();

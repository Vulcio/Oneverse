// Adding people already on the server to a team in Plan (issue #766): the
// team's admin finds someone of the organisation by name in Add people and
// adds them; they wait under it until they accept. She accepts on her Teams
// page and is in; he declines from the bell and isn't.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Team add web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const boss = await user("Team add web boss");
const lead = await user("Team add web lead");
const anna = await user("Team add web anna");
const ben = await user("Team add web ben");
const org = await api(boss, "POST", "/organizations", { name: `Adding web church ${stamp}` });
const orgLink = await api(boss, "POST", `/organizations/${org.id}/invite-links`, {});
for (const one of [lead, anna, ben]) await api(one, "POST", `/organizations/join/${orgLink.token}`);
const choir = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Choir ${stamp}`, adminUserId: lead.id });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });

  await step("the team's admin adds two people of the organisation, found by name", async () => {
    await signIn(page, lead);
    await page.goto(`${PLANIVERSE}/teams/${choir.id}`);
    await page.waitForLoadState("networkidle");
    const card = page.getByTestId("team-add-people");
    for (const name of ["Team add web anna", "Team add web ben"]) {
      await card.getByTestId("add-people-search").fill(name.slice(-4));
      const person = card.locator(`[data-testid="person-to-add"][data-name="${name}"]`);
      await person.getByTestId("person-add").click();
      await card.locator(`[data-testid="member-invitation"][data-name="${name}"]`).waitFor();
    }
    const members = await api(lead, "GET", `/teams/${choir.id}/members`);
    if (members.some((member) => member.userId === anna.id || member.userId === ben.id)) throw new Error("in before accepting");
  });

  await step("she accepts on her Teams page and is in", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, anna);
    await page.goto(`${PLANIVERSE}/teams`);
    await page.waitForLoadState("networkidle");
    const invitation = page.locator(`[data-testid="my-team-invitation"][data-team="Choir ${stamp}"]`);
    await invitation.getByText("Added by Team add web lead, as Member").waitFor();
    await invitation.getByTestId("my-team-invitation-accept").click();
    await page.getByTestId("my-team-invitations").waitFor({ state: "detached" });
    const team = await api(anna, "GET", `/teams/${choir.id}`);
    if (team.currentUserRole !== "MEMBER") throw new Error(`not in: ${JSON.stringify(team)}`);
  });

  await step("he declines from the bell and isn't in", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, ben);
    await page.goto(`${PLANIVERSE}/teams`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("notification-bell").click();
    const note = page.getByTestId("notification-list").locator('[data-notification="TEAM_INVITED"]');
    await note.getByText(`Team add web lead adds you to Choir ${stamp}`).waitFor();
    await note.getByTestId("team-invitation-decline").click();
    await note.getByTestId("team-invitation-answered").getByText("Declined").waitFor();
    const members = await api(lead, "GET", `/teams/${choir.id}/members`);
    if (members.some((member) => member.userId === ben.id)) throw new Error("in after declining");
  });
} finally {
  await browser.close();
}

finish();

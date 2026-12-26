// Teams that clash (issue #949) in the browser: an organisation's admin says
// that Worship and Kids clash, on the event; someone on Worship reads why
// they can't join Kids that day; Kids' admin is warned when putting them on
// its line-up, and does it anyway; the organisation's calendar says who's on both.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Clash web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Clash web planner");
const anna = await user("Anna Clash");
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = await api(planner, "POST", "/organizations", { name: `Clash web ${stamp}` });
const group = (name) => api(planner, "POST", `/organizations/${org.id}/groups`, { name: `${name} ${stamp}`, adminUserId: planner.id });
const [worship, kids] = [await group("Worship"), await group("Kids")];
await api(anna, "POST", `/organizations/join/${(await api(planner, "POST", `/organizations/${org.id}/invite-links`, {})).token}`);
[worship, kids].forEach((team, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmcw${n}${stamp}', '${team.id}', '${anna.id}', 'MEMBER', now(), now())`));
const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
const event = await api(planner, "POST", `/organizations/${org.id}/events`, { title: "Sunday service", date, startTime: "10:00", timeZone: "UTC", hostUserId: planner.id, needs: [{ teamId: worship.id }, { teamId: kids.id }] });
const partOf = (team) => event.needs.find((need) => need.teamId === team.id).teamEventId;
const shot = (name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, timezoneId: "UTC" });

  await step("the organisation's admin says Worship and Kids clash", async () => {
    await signIn(page, planner);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}/events`);
    await page.waitForLoadState("networkidle");
    await page.locator("[data-org-event-date]").first().getByRole("button", { name: / actions$/ }).click();
    await page.getByTestId("org-edit-event").click();
    const dialog = page.getByTestId("org-event-dialog");
    const team = (one) => dialog.locator(`[data-testid=event-team][data-team="${one.name}"]`);
    await team(worship).getByTestId("event-team-toggle").click();
    const chip = team(worship).locator(`[data-clash-team="${kids.name}"]`);
    await chip.click();
    if ((await chip.getAttribute("aria-pressed")) !== "true") throw new Error("not marked as clashing");
    await chip.scrollIntoViewIfNeeded();
    await shot("clash-event");
    // Said on one, it's said on the other.
    await team(kids).getByTestId("event-team-toggle").click();
    if ((await team(kids).locator(`[data-clash-team="${worship.name}"]`).getAttribute("aria-pressed")) !== "true") throw new Error("the other team doesn't say it");
    if (!(await team(worship).getByTestId("event-team-summary").textContent()).includes(`clashes with ${kids.name}`)) throw new Error("the summary doesn't say it");
    await dialog.getByTestId("org-event-save").click();
    await dialog.waitFor({ state: "hidden" });
  });

  await step("on Worship that day, Anna reads why she can't join Kids", async () => {
    await api(anna, "PUT", `/teams/${worship.id}/events/${partOf(worship)}/dates/${date}/answer`, { answer: "AVAILABLE" });
    await page.context().clearCookies();
    await signIn(page, anna);
    await page.goto(`${PLANIVERSE}/events/${partOf(kids)}/${date}`);
    const answer = page.getByTestId("team-answer");
    await answer.getByTestId("team-answer-clash").getByText(`You're on ${worship.name} that day`).waitFor();
    if (await answer.getByTestId("team-answer-join").count()) throw new Error("Join is still offered");
    if (await answer.getByTestId("team-answer-lead").count()) throw new Error("Lead is still offered");
    await answer.getByTestId("team-answer-cant").waitFor();
    await shot("clash-member");
  });

  await step("Kids' admin is warned, and puts her on anyway", async () => {
    await page.context().clearCookies();
    await signIn(page, planner);
    await page.goto(`${PLANIVERSE}/events/${partOf(kids)}/${date}`);
    await page.getByTestId("event-date-edit-lineup").click();
    const lead = page.getByTestId("lineup-dialog").locator("[data-lineup-part=LEAD]");
    await lead.locator("option", { hasText: `Anna Clash · On ${worship.name} that day` }).waitFor({ state: "attached" });
    await lead.getByTestId("lineup-add").selectOption(anna.id);
    await lead.getByTestId("clash-warning").getByText(`Anna Clash is on ${worship.name} that day`).waitFor();
    if (await lead.locator(`[data-place="${anna.id}"]`).count()) throw new Error("she's on it before the admin said so");
    await shot("clash-admin");
    await lead.getByTestId("clash-anyway").click();
    await lead.locator(`[data-place="${anna.id}"] [data-conflict=CLASH]`).getByText(`On ${worship.name} that day`).waitFor();
    if (await lead.getByTestId("clash-warning").count()) throw new Error("the warning stays");
  });

  await step("the organisation's calendar says who's on both", async () => {
    await page.goto(`${PLANIVERSE}/organizations/${org.id}/events`);
    await page.locator(`[data-org-group="${kids.id}"]`).getByTestId("org-group-clash").getByText(`Also on ${worship.name}: Anna Clash`).waitFor();
    await shot("clash-organisation");
  });
} finally {
  await browser.close();
  await api(admin, "DELETE", "/admin/organizations/settings");
}
finish();

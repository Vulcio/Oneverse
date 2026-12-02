// An organisation's events in the browser (issue #241): its admin keeps
// what a Sunday needs as an event type (issue #559: music from the music
// team, a greeter from the welcome team), makes the event from it with a host; each group's
// calendar shows its part, planned by the organisation; the host cancels a
// date for everyone from the organisation's Events.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Orgev web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const alice = await user("Orgev web alice");
const host = await user("Orgev web host");
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = await api(alice, "POST", "/organizations", { name: `Events web ${stamp}` });
const music = await api(alice, "POST", "/teams", { name: `Music ${stamp}` });
await api(alice, "PUT", `/teams/${music.id}/organization`, { organizationId: org.id });
const welcome = await api(alice, "POST", `/organizations/${org.id}/groups`, { adminUserId: alice.id, name: `Welcome ${stamp}` });
await api(alice, "POST", `/teams/${welcome.id}/positions`, { name: "Greeter" });
await api(host, "POST", `/organizations/join/${(await api(alice, "POST", `/organizations/${org.id}/invite-links`, {})).token}`);
const typeName = `Sunday ${stamp}`;

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  const dialog = () => page.getByTestId("org-event-dialog");

  await step("the admin keeps an event type: drums from the music team, a greeter from welcome", async () => {
    await signIn(page, alice);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}/events`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("org-new-event").click();
    await dialog().getByLabel("Title").fill("Sunday service");
    // A line per team (issue #605), each asking for its own positions.
    await dialog().getByTestId("event-team-add").selectOption({ label: `Music ${stamp}` });
    await dialog().locator(`[data-testid=event-team][data-team="Music ${stamp}"]`).getByTestId("event-team-ask").selectOption("DRUMS");
    await dialog().getByTestId("event-team-add").selectOption({ label: `Welcome ${stamp}` });
    await dialog().locator(`[data-testid=event-team][data-team="Welcome ${stamp}"]`).getByTestId("event-team-ask").selectOption({ label: "Greeter" });
    await dialog().getByTestId("org-save-type").click();
    await dialog().getByLabel("Event type's name").fill(typeName);
    await dialog().getByTestId("org-type-save").click();
    await dialog().waitFor({ state: "hidden" });
    const saved = (await api(alice, "GET", `/organizations/${org.id}/event-types`)).find((one) => one.name === typeName);
    if (saved?.parts.map((part) => part.openTo.join()).join() !== `${music.id},${welcome.id}`) throw new Error(`each part from the team it was asked of: ${JSON.stringify(saved)}`);
  });

  await step("…makes the event from it, with a host", async () => {
    await page.getByTestId("org-new-event").click();
    await dialog().getByTestId("org-event-type").selectOption({ label: typeName });
    if ((await dialog().getByLabel("Title").inputValue()) !== typeName) throw new Error("the type didn't fill the title");
    await dialog().getByTestId("org-event-host").selectOption({ label: "Orgev web host" });
    await dialog().getByTestId("org-event-save").click();
    await dialog().waitFor({ state: "hidden" });
    const row = page.locator("[data-org-event-date]").first();
    await row.getByText("Organised by Orgev web host").waitFor();
    await row.locator(`[data-org-group="${music.id}"]`).getByTestId("org-group-short").getByText("Drums").waitFor();
    await row.locator(`[data-org-group="${welcome.id}"]`).getByTestId("org-group-short").getByText("Greeter").waitFor();
  });

  await step("the music team's calendar: its part, planned by the organisation, only its parts to change", async () => {
    await page.goto(`${PLANIVERSE}/teams/${music.id}`);
    await page.waitForLoadState("networkidle");
    const row = page.locator("[data-event-date]").first();
    await row.getByTestId("calendar-planned").getByText(`Planned by Events web ${stamp}`).waitFor();
    await row.getByRole("button", { name: / actions$/ }).click();
    if (await page.getByTestId("calendar-toggle-date").count()) throw new Error("a date of the organisation's event can be cancelled from the team");
    await page.getByTestId("calendar-edit-event").click();
    await page.getByTestId("event-planned").waitFor();
    if (await page.getByTestId("event-dialog").getByLabel("Title").count()) throw new Error("its title can be changed from the team");
    await page.getByTestId("event-dialog").getByTestId("event-team-positions").waitFor();
    await page.keyboard.press("Escape");
  });

  await step("the host cancels the first date for every group", async () => {
    await page.context().clearCookies();
    await signIn(page, host);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}/events`);
    await page.waitForLoadState("networkidle");
    const row = page.locator("[data-org-event-date]").first();
    await row.getByRole("button", { name: / actions$/ }).click();
    await page.getByTestId("org-toggle-date").click();
    await row.getByText("Cancelled").waitFor();
  });
} finally {
  await browser.close();
  await api(admin, "DELETE", "/admin/organizations/settings");
}
finish();

// Series in the apps (issue #612): the team's page lists its series and makes one; a date's page puts the
// date in one (for its admins and set leaders) or asks for a new one (anyone); the admins answer the request
// on the team's page; the series' page gathers its events, adds dates ahead, and opens each date.
import { chromium } from "playwright";
import { PLANIVERSE, WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Seriesweb admin");
const member = await user("Seriesweb member");
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const team = await api(admin, "POST", "/teams", { name: `Seriesweb band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const first = plus(3);
const sunday = await api(admin, "POST", `/teams/${team.id}/events`, { title: `Sunday ${stamp}`, date: first, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1 } });
const later = [plus(17), plus(24)];

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });

  await step("a member asks for a series on a date's page", async () => {
    await signIn(page, member);
    await page.goto(`${WEB}/events/${sunday.id}/${first}`);
    await page.getByTestId("event-date-series-ask").click();
    await page.getByTestId("series-ask-name").fill("Psalms");
    await page.getByTestId("series-ask-send").click();
    await page.getByTestId("event-date-series-asked").filter({ hasText: "Psalms" }).waitFor();
    check("members don't pick one", (await page.getByTestId("event-date-series-choose").count()) === 0);
  });

  await step("the team's admin creates it from the team's page", async () => {
    await page.context().clearCookies();
    await signIn(page, admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    const request = page.getByTestId("series-request").filter({ hasText: "Psalms" });
    await request.getByTestId("series-request-create").click();
    await page.getByTestId("series-row").filter({ hasText: "Psalms" }).waitFor();
    check("the request is answered", (await page.getByTestId("series-request").count()) === 0);
  });

  await step("its page adds more dates ahead, not in a row", async () => {
    await page.getByTestId("series-row").filter({ hasText: "Psalms" }).click();
    await page.getByTestId("series-page").waitFor();
    await page.getByTestId("series-add-dates").click();
    for (const date of later) await page.locator(`[data-testid=series-candidate][data-date="${date}"] input[type=checkbox]`).check();
    await page.getByTestId("series-add-save").click();
    await page.locator(`[data-testid=series-date][data-date="${later[1]}"]`).waitFor();
    const dates = await page.getByTestId("series-date").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-date")));
    check("the asked date and the two added", dates.join() === [first, ...later].join(), dates.join());
  });

  await step("a date in it shows it, and its admin changes it", async () => {
    await page.locator(`[data-testid=series-date][data-date="${first}"] a`).first().click();
    await page.waitForURL(`**/events/${sunday.id}/${first}`);
    await page.getByTestId("series-chip").filter({ hasText: "Psalms" }).waitFor();
    await page.getByTestId("event-date-series-choose").click();
    await page.getByTestId("series-choose").selectOption({ label: "None" });
    await page.getByTestId("series-choose-save").click();
    await page.getByTestId("event-date-series-theme").getByTestId("series-chip").waitFor({ state: "detached" });
    check("taken out of it", (await api(admin, "GET", `/event-dates/${sunday.id}/${first}/series`)).series === null);
  });
} finally {
  await browser.close();
}
finish();

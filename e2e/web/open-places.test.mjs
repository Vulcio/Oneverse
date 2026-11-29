// Required teams and the leading place on a team's calendar (issues #528,
// #605): the admin marks the team required on a new event. A member sees
// what's missing - the team's leader - leads the date themselves from the
// team's line, and gives it up again.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const shots = process.env.E2E_SHOTS;
const admin = await user("Opal Admin");
const member = await user("Opal Member");
const team = await api(admin, "POST", "/teams", { name: `Open places ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmwop${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, timezoneId: "UTC", deviceScaleFactor: shots ? 2 : 1 });
  let calendar = page.getByTestId("team-calendar");

  await step("the admin makes an event: the team required", async () => {
    await signIn(page, admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    await calendar.getByTestId("calendar-new-event").click();
    const dialog = page.getByTestId("event-dialog");
    await dialog.getByLabel("Title").fill("Sunday");
    await dialog.getByTestId("event-team-required").check();
    if (shots) await dialog.screenshot({ path: `${shots}/required-open-parts.png` });
    await dialog.getByRole("button", { name: "Save event" }).click();
    await dialog.waitFor({ state: "hidden" });
    await calendar.locator("[data-event-date]").filter({ hasText: "Sunday" }).first().getByTestId("lineup-missing").getByText(`Missing: Open places ${stamp}`).waitFor();
  });

  await step("a member leads the date, then gives it up", async () => {
    await page.context().clearCookies();
    await signIn(page, member);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    calendar = page.getByTestId("team-calendar");
    const row = calendar.locator("[data-event-date]").filter({ hasText: "Sunday" }).first();
    await row.getByTestId("lineup-missing").waitFor();
    if (shots) await row.screenshot({ path: `${shots}/open-place.png` });
    await row.getByTestId("team-answer-lead").click();
    await row.locator("[data-standing=LEAD]").waitFor();
    await row.getByTestId("lineup-missing").waitFor({ state: "detached" });
    await row.getByTestId("team-answer-change").click();
    await row.getByTestId("team-answer-lead").click();
    await row.locator("[data-standing=NONE]").waitFor();
    await row.getByTestId("lineup-missing").getByText(`Missing: Open places ${stamp}`).waitFor();
  });
} finally {
  await browser.close();
}
await finish();

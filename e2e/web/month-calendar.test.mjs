// The month (issue #632): Oneverse's Calendar shows one's teams' dates as a
// grid, each a chip in its team's colour with one's answer on it; a date that
// waits for an answer is counted and picked from the bar, answered from the
// day beside the month, and its mark follows. One's days away, under it, are
// read on it too (issue #948). Arrows and Today change the
// month; the teams shown are chosen with chips. On a phone, the month is
// small with a dot per date, the day under it. Plan's Calendar has the month
// beside its list.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, api, check, finish, pickDay, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const alice = await user("Month alice");
const music = await api(alice, "POST", "/teams", { name: `Month music ${stamp}`, color: "violet" });
const kids = await api(alice, "POST", "/teams", { name: `Month kids ${stamp}`, color: "teal" });
const bob = await user("Month bob");
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmm${stamp}', '${music.id}', '${bob.id}', 'MEMBER', now(), now())`);
const plus = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
// Two days ahead, in its own month.
const day = plus(2);
const month = day.slice(0, 7);
await api(alice, "POST", `/teams/${music.id}/events`, { title: `Rehearsal ${stamp}`, date: day, startTime: "19:30", timeZone: "UTC" });
await api(alice, "POST", `/teams/${kids.id}/events`, { title: `Kids club ${stamp}`, date: day, startTime: "09:30", timeZone: "UTC" });

async function signInAt(app, who) {
  await page.goto(app);
  await page.waitForURL(`${ONEVERSE}/sign-in**`);
  await page.waitForLoadState("networkidle");
  await page.fill("#signin-email", who.email);
  await page.fill("#signin-password", "hunter2pass");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => url.href.startsWith(`${app}/`) && !url.pathname.startsWith("/sign-in"));
}

/** Opens a page of `app`, through Oneverse's sign-in form when it asks. */
async function openAt(address, who) {
  await page.goto(address);
  await page.waitForLoadState("networkidle");
  if (!page.url().startsWith(`${ONEVERSE}/sign-in`)) return;
  await page.fill("#signin-email", who.email);
  await page.fill("#signin-password", "hunter2pass");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.href.startsWith(`${ONEVERSE}/sign-in`));
  await page.goto(address);
  await page.waitForLoadState("networkidle");
}
const chip = (title) => page.getByTestId("month-chip").filter({ hasText: title });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });

  await step("Calendar in Oneverse's header: the month, a chip per date, waiting for an answer", async () => {
    await signInAt(ONEVERSE, bob);
    await page.getByTestId("calendar-link").click();
    await page.waitForURL(`${ONEVERSE}/calendar**`);
    await page.goto(`${ONEVERSE}/calendar?month=${month}`);
    await page.waitForLoadState("networkidle");
    await chip(`Rehearsal ${stamp}`).waitFor();
    check("waiting for his answer", (await chip(`Rehearsal ${stamp}`).getAttribute("data-mark")) === "ask");
    check("only his teams' dates", (await chip(`Kids club ${stamp}`).count()) === 0);
    await page.getByTestId("month-waiting").waitFor();
  });

  await step("days away, under the month (issue #948): the date reads Can't make it, until they're removed", async () => {
    await page.getByTestId("calendar-away").click();
    const away = page.getByTestId("away-card");
    await away.getByTestId("away-add-open").click();
    // One day: picked once.
    await pickDay(away, day);
    await away.getByTestId("away-save").click();
    await away.locator(`[data-away-range="${day}/${day}"]`).waitFor();
    const marked = (mark) => page.locator(`[data-testid="month-chip"][data-mark="${mark}"]`).filter({ hasText: `Rehearsal ${stamp}` }).waitFor();
    await marked("no");
    await away.getByTestId("away-remove").click();
    await marked("ask");
    await page.getByTestId("calendar-feed").waitFor();
  });

  await step("the bar picks the date; answered beside the month, its mark follows", async () => {
    await page.getByTestId("month-answer-first").click();
    const dayPanel = page.getByTestId("month-day");
    await page.locator(`[data-testid="month-day"][data-day="${day}"]`).waitFor();
    const row = dayPanel.locator(`[data-event-date="${day}"]`).first();
    // The row lays out for the panel's width: the answer buttons stay inside it, the title isn't squeezed.
    const fits = await row.evaluate((li) => {
      const panel = li.getBoundingClientRect();
      const group = li.querySelector("[role=group]")?.getBoundingClientRect();
      const title = li.querySelector("[data-testid=event-date-link]")?.getBoundingClientRect();
      return { overflow: group ? group.right - panel.right : 0, title: title?.width ?? 0 };
    });
    if (fits.overflow > 1 || fits.title < 40) throw new Error(`the row doesn't fit the day panel: ${JSON.stringify(fits)}`);
    await row.getByTestId("team-answer-join").click();
    await row.getByTestId("team-join-confirm").click();
    await row.locator('[data-standing="JOINED"]').waitFor();
    await page.waitForFunction((title) => [...document.querySelectorAll("[data-testid=month-chip]")].some((one) => one.textContent?.includes(title) && ["on", "yes"].includes(one.getAttribute("data-mark") ?? "")), `Rehearsal ${stamp}`);
  });

  await step("arrows and Today change the month", async () => {
    await page.getByTestId("month-next").click();
    await page.locator(`[data-testid="month-calendar"]:not([data-month="${month}"])`).waitFor();
    await page.getByTestId("month-today").click();
    await page.locator(`[data-testid="month-calendar"][data-month="${plus(0).slice(0, 7)}"]`).waitFor();
  });

  await step("Alice's two teams: a chip each, one hidden from the filter", async () => {
    await page.context().clearCookies();
    await signInAt(ONEVERSE, alice);
    await page.goto(`${ONEVERSE}/calendar?month=${month}`);
    await page.waitForLoadState("networkidle");
    await chip(`Kids club ${stamp}`).waitFor();
    await chip(`Rehearsal ${stamp}`).waitFor();
    const cell = page.locator(`[data-testid="month-calendar"] button[data-day="${day}"]`).first();
    check("two dates that day", (await cell.getAttribute("data-count")) === "2", await cell.getAttribute("data-count"));
    await page.getByTestId("month-team-filter").filter({ hasText: `Month kids ${stamp}` }).click();
    await chip(`Kids club ${stamp}`).waitFor({ state: "detached" });
    await page.getByTestId("month-team-filter").filter({ hasText: `Month kids ${stamp}` }).click();
    await chip(`Kids club ${stamp}`).waitFor();
  });

  await step("on a phone: the small month, a dot per date, the day under it", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await page.waitForLoadState("networkidle");
    check("no chips", (await page.getByTestId("month-chip").filter({ visible: true }).count()) === 0);
    const cell = page.locator(`button[data-day="${day}"]`).filter({ visible: true }).first();
    await cell.click();
    await page.locator(`[data-testid="month-day"][data-day="${day}"]`).getByText(`Kids club ${stamp}`).waitFor();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    check("no sideways scroll", width <= 390, String(width));
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  await step("Plan's Calendar: the month beside its list, for a team too", async () => {
    await openAt(`${PLANIVERSE}/calendar?of=${encodeURIComponent(`team:${music.id}`)}`, alice);
    await page.getByTestId("calendar-view-month").click();
    await page.getByTestId("month-calendar").waitFor();
    if ((await page.getByTestId("month-calendar").getAttribute("data-month")) !== month) await page.getByTestId("month-next").click();
    await chip(`Rehearsal ${stamp}`).click();
    const link = page.getByTestId("month-day").getByTestId("month-day-link").filter({ hasText: `Rehearsal ${stamp}` });
    check("to the date's page", (await link.getAttribute("href"))?.includes(`/${day}`), await link.getAttribute("href"));
    await page.getByTestId("calendar-view-list").click();
    await page.getByTestId("month-calendar").waitFor({ state: "detached" });
  });

  await step("on a phone, Plan's menu and a team's page fit the screen", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const address of [`${PLANIVERSE}/calendar`, `${ONEVERSE}/teams/${music.id}`]) {
      await page.goto(address);
      await page.waitForLoadState("networkidle");
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      check(`no sideways scroll on ${new URL(address).pathname}`, width <= 390, String(width));
    }
    // Plan's pages in the menu (issue #855).
    await page.goto(`${PLANIVERSE}/calendar`);
    await page.waitForLoadState("networkidle");
    const opened = await page.getByTestId("calendar-section").getAttribute("data-calendar");
    check("in no organisation, Plan opens on a team she runs (issue #948)", [music.id, kids.id].some((id) => opened === `team:${id}`), opened);
    await page.getByTestId("app-menu-open").click();
    await page.getByTestId("app-menu").getByRole("link", { name: "Teams", exact: true }).click();
    await page.waitForURL(`${PLANIVERSE}/teams`);
  });
} finally {
  await browser.close();
}
finish();

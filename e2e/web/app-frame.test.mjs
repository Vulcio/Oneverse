// The apps' shared frame (issue #855): the same sidebar in Oneverse, Plan,
// Songverse, Slides and Screen, each in its own two colours, its logo and
// name on top; Songverse's modes change the page, never the sidebar. The page
// takes the whole width, and on a phone the sidebar is a menu, the app's logo
// and name in the bar.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, SCREEN, SLIDES, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Frame");
const team = await api(me, "POST", "/teams", { name: `Frame band ${stamp}` });
const date = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
const event = await api(me, "POST", `/teams/${team.id}/events`, { title: `Frame service ${stamp}`, date, startTime: "10:00", timeZone: "UTC" });

const APPS = [
  { app: "oneverse", name: "Oneverse", address: ONEVERSE, rail: "app-rail" },
  { app: "plan", name: "Plan", address: `${PLANIVERSE}/calendar`, rail: "app-rail" },
  { app: "songverse", name: "Songverse", address: `${WEB}/library`, rail: "sidebar-rail" },
  { app: "slides", name: "Slides", address: `${SLIDES}/decks`, rail: "slides-rail" },
  { app: "screen", name: "Screen", address: `${SCREEN}/operate`, rail: "app-rail" },
];
const backgroundOf = (testId) => page.getByTestId(testId).evaluate((element) => getComputedStyle(element).backgroundImage);
const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1920, height: 1000 }, timezoneId: "UTC" });
  await signIn(page, me);

  const colours = new Map();
  for (const { app, name, address, rail } of APPS) {
    await step(`${name}: its sidebar, in its colours, its name under its logo`, async () => {
      await page.goto(address);
      await page.waitForLoadState("networkidle");
      await page.getByTestId(rail).waitFor();
      check("the page knows its app", (await page.evaluate(() => document.documentElement.dataset.app)) === app);
      check("its name on the logo", (await page.getByTestId("app-switcher").innerText()).trim() === name, await page.getByTestId("app-switcher").innerText());
      const background = await backgroundOf(rail);
      check("a gradient", background.includes("linear-gradient"), background);
      check("its own", ![...colours.values()].includes(background), background);
      colours.set(app, background);
      await page.getByTestId("app-switcher").click();
      await page.getByTestId(`app-switcher-${app}`).getByText("You're here").waitFor();
      const listed = await page.getByTestId("app-switcher-menu").locator('[data-testid^="app-switcher-"]').evaluateAll((items) => items.map((item) => item.dataset.testid.replace("app-switcher-", "")));
      check("the same apps in the same order", listed.join() === APPS.map((one) => one.app).join(), listed.join());
    });
  }

  await step("Songverse's modes leave the sidebar alone", async () => {
    await page.goto(`${WEB}/library`);
    const panel = await page.locator('[data-slot="sidebar"]').evaluate((element) => getComputedStyle(element).backgroundImage);
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    await page.reload();
    await page.locator('html[data-mode="practice"]').waitFor();
    check("the rail in Practice", (await backgroundOf("sidebar-rail")) === colours.get("songverse"));
    check("its panel too", (await page.locator('[data-slot="sidebar"]').evaluate((element) => getComputedStyle(element).backgroundImage)) === panel);
    // Live is dark, as Edit is with the dark theme: the same dark sidebar in both.
    await page.evaluate(() => localStorage.setItem("songverse.mode", "live"));
    await page.reload();
    await page.locator('html[data-mode="live"]').waitFor();
    const live = await backgroundOf("sidebar-rail");
    await page.evaluate(() => {
      localStorage.setItem("songverse.mode", "edit");
      localStorage.setItem("songverse.theme", "dark");
    });
    await page.reload();
    await page.locator('html.dark[data-mode="edit"]').waitFor();
    check("the dark rail in Live", (await backgroundOf("sidebar-rail")) === live, live);
    await page.evaluate(() => localStorage.removeItem("songverse.theme"));
  });

  await step("a date in Plan takes the whole width, its cards side by side, and leads back to the calendar", async () => {
    await page.goto(`${PLANIVERSE}/events/${event.id}/${date}`);
    await page.getByTestId("event-date-lineup").waitFor();
    const box = await page.getByTestId("event-date-page").boundingBox();
    check("up to the edge", box.x < 140 && box.x + box.width > 1920 - 60, JSON.stringify(box));
    const lineup = await page.getByTestId("event-date-lineup").boundingBox();
    check("the line-up beside the answer", lineup.x > 500, JSON.stringify(lineup));
    await page.getByTestId("app-bar-back").click();
    await page.waitForURL(`${PLANIVERSE}/calendar`);
    await page.getByTestId("app-bar-back").waitFor({ state: "detached" });
  });

  await step("on a phone: the logo and name in the bar, the sidebar in a menu", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PLANIVERSE}/calendar`);
    await page.waitForLoadState("networkidle");
    check("no rail beside the page", !(await page.getByTestId("app-rail").isVisible()));
    check("nothing overflows", (await overflow()) <= 0, `+${await overflow()}px`);
    await page.getByTestId("app-menu-open").click();
    await page.getByTestId("app-menu").getByTestId("nav-teams").click();
    await page.waitForURL(`${PLANIVERSE}/teams`);
    await page.getByTestId("app-menu").waitFor({ state: "detached" });
    await page.getByTestId("app-switcher-bar").click();
    await page.getByTestId("app-switcher-songverse").click();
    await page.waitForURL(`${WEB}/**`);
    await page.waitForLoadState("networkidle");
    check("Songverse's name in its bar", (await page.getByTestId("app-switcher-bar").innerText()).trim() === "Songverse");
    check("nothing overflows there", (await overflow()) <= 0, `+${await overflow()}px`);
  });
} finally {
  await browser.close();
}
finish();

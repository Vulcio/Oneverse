// One Admin at Oneverse (issue #850): opened from every app by a global
// admin, its pages in their groups (a list at the top on a phone);
// Songverse's old addresses lead to it, signed out too; not for others.
//
//   node e2e/web/admin-everywhere.test.mjs
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, SCREEN, SLIDES, WEB, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);

const admin = await user(`Admin everywhere ${stamp}`);
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const someone = await user(`Admin nowhere ${stamp}`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  await step("signed out, an old Admin link in an email: signing in, then that page", async () => {
    await page.goto(`${WEB}/admin/organizations`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", admin.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: /Sign in/ }).first().click();
    await page.waitForURL(`${ONEVERSE}/admin/organizations`);
    await page.getByTestId("organization-mode").waitFor();
  });

  await step("its pages in their groups, the open one marked, and the version", async () => {
    const nav = page.getByTestId("admin-nav");
    for (const group of ["People", "Server", "Shared content", "Songverse", "Slides"]) await nav.locator("span").getByText(group, { exact: true }).waitFor();
    check("Organisations is marked", (await nav.locator('[aria-current="page"]').innerText()).trim() === "Organisations");
    check("Review opens in Songverse", (await page.getByTestId("admin-review").getAttribute("href")) === `${WEB}/review`);
    await page.getByTestId("admin-version").click();
    await page.waitForURL(`${ONEVERSE}/admin/server`);
  });

  await step("Songverse's old addresses: Admin itself, a page and its query", async () => {
    await page.goto(`${WEB}/admin`);
    await page.waitForURL(`${ONEVERSE}/admin/users`);
    await page.goto(`${WEB}/admin/metadata?from=bookmark`);
    await page.waitForURL(`${ONEVERSE}/admin/metadata?from=bookmark`);
  });

  await step("Songverse: Admin on the rail, beside Review", async () => {
    await page.goto(`${WEB}/library`);
    const rail = page.getByTestId("sidebar-rail");
    await rail.getByRole("link", { name: "Review", exact: true }).waitFor();
    await rail.getByTestId("rail-admin").click();
    await page.waitForURL(`${ONEVERSE}/admin/users`);
  });

  for (const [name, address] of [["Songverse", `${WEB}/library`], ["Plan", `${PLANIVERSE}/calendar`], ["Slides", `${SLIDES}/decks`], ["Screen", `${SCREEN}/operate`], ["Oneverse", ONEVERSE]]) {
    await step(`${name}: Admin under Switch app`, async () => {
      await page.goto(address);
      await page.waitForLoadState("networkidle");
      await page.getByTestId("app-switcher").click();
      await page.getByTestId("app-switcher-admin").click();
      await page.waitForURL(`${ONEVERSE}/admin/users`);
    });
  }

  await step("on a phone: the pages in a list, nothing wider than the screen", async () => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.getByTestId("admin-picker").selectOption({ label: "Bibles" });
    await page.waitForURL(`${ONEVERSE}/admin/bibles`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    check("Admin's in the menu and the switcher, not beside the page", !(await page.getByTestId("admin-link").isVisible()));
    check("nothing overflows", over <= 0, `+${over}px`);
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  await step("someone who isn't a global admin: no Admin anywhere, its address leads home", async () => {
    await page.context().clearCookies();
    await signIn(page, someone);
    await page.getByTestId("app-switcher").click();
    await page.getByTestId("app-switcher-oneverse").waitFor();
    check("not in the switcher", (await page.getByTestId("app-switcher-admin").count()) === 0);
    check("not on the rail", (await page.getByTestId("rail-admin").count()) === 0);
    await page.goto(`${WEB}/admin/users`);
    await page.waitForURL(`${ONEVERSE}/`);
    await page.getByTestId("home").waitFor();
    check("nor on Oneverse's rail", (await page.getByTestId("admin-link").count()) === 0);
  });
} finally {
  await browser.close();
}
finish();

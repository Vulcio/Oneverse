// Admin > Bibles: a Bible file imported (issue #301), what it may be used
// for ticked, a passage read from it, and the Bible deleted; YouVersion's
// App Key saved (issue #304), then a passage read through it, with its
// version's copyright beneath - against the suites' stand-in for YouVersion
// (lib/fake-providers.mjs).
import { chromium } from "playwright";
import { ONEVERSE, WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { startFakeProviders, youversionKey } from "../lib/fake-providers.mjs";

const fake = await startFakeProviders();
let page;
const step = stepper(() => page);
const admin = await user("Bibles admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "DELETE", "/admin/scriptures/youversion");
// Ctrl K finds passages for people whose team has the Bible turned on.
const team = await api(admin, "POST", "/teams", { name: `Bibles ${stamp}` });
await api(admin, "PATCH", `/teams/${team.id}`, { bible: true });
youversionKey.key = "yvp-e2e-app-key-0123456789";

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, admin);

  await step("Admin > Bibles: no App Key, nothing to try", async () => {
    await page.goto(`${ONEVERSE}/admin/bibles`);
    await page.getByTestId("youversion-source").getByText("no App Key").waitFor();
    if (await page.getByTestId("youversion-try").count()) throw new Error("a passage to try without a key");
  });

  await step("a Bible file imported: the Worker reads it, its rights all off", async () => {
    await page.waitForLoadState("networkidle");
    await page.getByTestId("bible-file").setInputFiles({
      name: "web.xml",
      mimeType: "application/xml",
      buffer: Buffer.from(
        `<XMLBIBLE biblename="Web Bible ${stamp}"><INFORMATION><identifier>WEB${stamp % 1000}</identifier><rights>Public Domain</rights></INFORMATION>` +
          `<BIBLEBOOK bnumber="19"><CHAPTER cnumber="23"><VERS vnumber="1">The LORD is my shepherd; I shall not want.</VERS><VERS vnumber="2">He maketh me to lie down.</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>`,
      ),
    });
    const row = page.getByTestId("imported-bible").filter({ hasText: `Web Bible ${stamp}` });
    await row.and(page.locator('[data-status="ready"]')).waitFor({ timeout: 30000 });
    await row.getByText("1 books, 2 verses (zefania)").waitFor();
    if (await row.getByTestId("bible-right-projection").isChecked()) throw new Error("projected before the admin said so");
    // Saved, then ticked.
    await row.getByTestId("bible-right-projection").click();
    await row.getByTestId("bible-right-projection").and(page.locator(":checked")).waitFor();
  });

  await step("a passage read from it, its copyright beneath", async () => {
    const tryIt = page.getByTestId("imported-try");
    await tryIt.locator("#imported-version").selectOption({ label: `WEB${stamp % 1000} - Web Bible ${stamp}` });
    await tryIt.locator("#imported-reference").fill("Psalm 23:1-2");
    await tryIt.getByRole("button", { name: "Read" }).click();
    const passage = page.getByTestId("imported-passage");
    await passage.getByText("Psalms 23:1-2").waitFor();
    await passage.getByText("He maketh me to lie down.").waitFor();
    await passage.getByText("Public Domain").waitFor();
  });

  await step("Ctrl K finds a passage as its reference is typed, and opens it on the Bible page (issue #803)", async () => {
    await page.goto(`${WEB}/library`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog");
    await search.getByRole("combobox").fill("Psaume 23:1-2");
    await search.getByRole("option").filter({ hasText: "Psalms 23:1-2" }).click();
    await page.waitForURL("**/bible?reference=**");
    await page.getByText("Psalms 23:1-2").first().waitFor();
    await page.goto(`${ONEVERSE}/admin/bibles`);
    await page.getByTestId("imported-bible").filter({ hasText: `Web Bible ${stamp}` }).waitFor();
  });

  await step("the Bible deleted", async () => {
    const row = page.getByTestId("imported-bible").filter({ hasText: `Web Bible ${stamp}` });
    await row.getByRole("button", { name: "Delete" }).click();
    await row.getByRole("button", { name: "Delete this Bible" }).click();
    await row.waitFor({ state: "detached" });
  });

  await step("the App Key saved: it's the database's", async () => {
    await page.locator("#youversion-app-key").fill(youversionKey.key);
    await page.getByTestId("youversion-settings").getByRole("button", { name: "Save" }).click();
    await page.getByTestId("youversion-source").getByText("the App Key saved here").waitFor();
  });

  await step("a passage read, its copyright beneath", async () => {
    await page.getByRole("button", { name: "Find versions" }).click();
    await page.locator("#youversion-version").waitFor();
    await page.locator("#youversion-reference").fill("John 3:16-17");
    await page.getByTestId("youversion-try").getByRole("button", { name: "Read" }).click();
    const passage = page.getByTestId("youversion-passage");
    await passage.getByText("BSB text of John 3:17.").waitFor();
    await passage.getByText("The Holy Bible, Berean Standard Bible, BSB.").waitFor();
  });

  await step("YouVersion's last answers, with their Cache-Control and how long it lets them be kept (issue #485)", async () => {
    youversionKey.cacheControl = "public, max-age=7200";
    await page.locator("#youversion-reference").fill("John 3:18");
    await page.getByTestId("youversion-try").getByRole("button", { name: "Read" }).click();
    await page.getByTestId("youversion-passage").getByText("BSB text of John 3:18.").waitFor();
    youversionKey.cacheControl = null;
    const answers = page.getByTestId("youversion-answers");
    await answers.getByRole("button", { name: "Refresh" }).click();
    const newest = answers.getByTestId("youversion-answer").first();
    await newest.getByText("/v1/bibles/3034/passages/JHN.3.18").waitFor();
    await newest.getByText("public, max-age=7200").waitFor();
    await newest.getByText("2 hours").first().waitFor();
    if ((await answers.getByTestId("youversion-answer").count()) > 10) throw new Error("more than the last 10 shown at first");
  });
} finally {
  await api(admin, "DELETE", "/admin/scriptures/youversion");
  await browser.close();
  fake.close();
}
finish();

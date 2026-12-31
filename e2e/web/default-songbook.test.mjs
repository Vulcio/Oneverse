// An organisation's default songbook (issue #1081), in the browser: its admin
// chooses it on the organisation's page; Create the song on one of its
// requests says the song goes in it, and it's listed there once saved.
import { chromium } from "playwright";
import { PLANIVERSE, WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Default songbook web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const boss = await user("Default songbook web boss");
const org = await api(boss, "POST", "/organizations", { name: `Default web church ${stamp}` });
const book = await api(boss, "POST", "/songbooks", { name: `Church songs ${stamp}`, kind: "SIMPLE", organizationId: org.id });
const title = `Asked for ${stamp}`;
const { request } = await api(boss, "POST", "/song-requests", { organizationId: org.id, title });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  await signIn(page, boss);

  await step("its admin chooses its default songbook", async () => {
    await page.goto(`${PLANIVERSE}/organizations/${org.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("default-songbook").selectOption({ label: book.name });
    await page.waitForFunction(() => document.querySelector('[data-testid="songbook-readers"] option[value="TEAMS"]')?.disabled);
    check("saved", (await api(boss, "GET", `/organizations/${org.id}/songbook-access`)).defaultSongbookId === book.id);
  });

  await step("Create the song says it goes in it, and saving puts it there", async () => {
    await page.goto(`${WEB}/library/new?request=${request.id}`);
    await page.getByTestId("song-from-request").getByText(`It goes in ${book.name}.`).waitFor();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Save song" }).last().click();
    await page.waitForURL(/\/library\/(?!new)[a-z0-9]+/);
    await page.goto(`${WEB}/songbooks/${book.id}`);
    await page.getByRole("link", { name: title }).first().waitFor();
  });
} finally {
  await browser.close();
  await api(admin, "DELETE", "/admin/organizations/settings");
}
finish();

// Organisation songbooks only some teams read (issue #665), on the
// organisation's page in Plan: its admin limits one to the teams given it
// (Who reads it); a team's admin, whose team no longer has it, asks for it
// with a word and sees Asked; the admin gives it, and the team reads it.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Songbook readers web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const boss = await user("Songbook readers web boss");
const host = await user("Songbook readers web host");
const org = await api(boss, "POST", `/organizations`, { name: `Readers web church ${stamp}` });
const orgLink = await api(boss, "POST", `/organizations/${org.id}/invite-links`, {});
await api(host, "POST", `/organizations/join/${orgLink.token}`);
const hosts = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Hosts ${stamp}`, usesSongverse: false, adminUserId: host.id });
const book = await api(boss, "POST", "/songbooks", { name: `Band charts ${stamp}`, kind: "SIMPLE", organizationId: org.id });
const songbook = () => page.locator(`[data-testid="organization-songbook"][data-name="${book.name}"]`);
const reads = async () => (await api(host, "GET", "/songbooks")).some((one) => one.id === book.id);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });

  await step("the organisation's admin limits a songbook to the teams given it", async () => {
    await signIn(page, boss);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}`);
    await page.waitForLoadState("networkidle");
    await songbook().getByTestId("songbook-readers").selectOption("TEAMS");
    await page.locator(`[data-testid="organization-songbook"][data-name="${book.name}"][data-readers="TEAMS"]`).waitFor();
    if (await reads()) throw new Error("the hosts still read it");
  });

  await step("a team's admin asks for it for their team, with a word", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, host);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}`);
    await page.waitForLoadState("networkidle");
    const team = songbook().locator(`[data-testid="songbook-team"][data-team="${hosts.name}"]`);
    await team.getByText("doesn't have it").waitFor();
    await team.getByTestId("songbook-ask").click();
    // A team that only plans reads it, it doesn't edit it.
    if ((await team.getByTestId("songbook-ask-edit").count()) !== 0) throw new Error("a planning team is offered to edit it");
    await team.getByTestId("songbook-ask-message").fill("To show the words");
    await team.getByTestId("songbook-ask-send").click();
    await songbook().locator(`[data-testid="songbook-team"][data-request="PENDING"]`).getByText("Asked").waitFor();
  });

  await step("the organisation's admin gives it, and the team reads it", async () => {
    await page.goto("about:blank");
    await page.context().clearCookies();
    await signIn(page, boss);
    await page.goto(`${PLANIVERSE}/organizations/${org.id}#songbooks`);
    await page.waitForLoadState("networkidle");
    const request = songbook().locator(`[data-testid="songbook-request"][data-team="${hosts.name}"]`);
    await request.getByText("To show the words").waitFor();
    await request.getByTestId("songbook-request-give").click();
    await request.waitFor({ state: "detached" });
    if (!(await reads())) throw new Error("the hosts don't read it");
  });
} finally {
  await browser.close();
}

finish();

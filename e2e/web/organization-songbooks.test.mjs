// An organisation's songbooks in Songverse (issue #620): its admin makes one
// from New songbook and names the team that edits it; that team's admin
// gives their own song to it from the songbook; someone shares their own
// songbook with the organisation, to view; everyone in it sees them.
import { chromium } from "playwright";
import { WEB, api, call, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Org songbooks web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const boss = await user("Org songbooks web boss");
const lead = await user("Org songbooks web lead");
const host = await user("Org songbooks web host");
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const org = await api(boss, "POST", "/organizations", { name: `Web songbooks church ${stamp}` });
const link = await api(boss, "POST", `/organizations/${org.id}/invite-links`, {});
await api(lead, "POST", `/organizations/join/${link.token}`);
await api(host, "POST", `/organizations/join/${link.token}`);
const music = await api(boss, "POST", `/organizations/${org.id}/groups`, { name: `Web music ${stamp}`, usesSongverse: true, adminUserId: lead.id });
const song = await api(lead, "POST", "/song-versions", { title: `Lead gives ${stamp}`, language: "en", artists: ["Org Artist"] });
const catalog = await api(admin, "POST", "/songbook-catalogs", { name: `Org catalog ${stamp}`, abbreviation: `OC${stamp % 1000}` });
await api(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { content: "Number,Title\n1,First of the catalog\n2,Second of the catalog\n" });
const name = `Church book ${stamp}`;
let book;

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  await step("an organisation's admin makes its songbook from New songbook", async () => {
    await signIn(page, boss);
    await page.goto(`${WEB}/songbooks/new`);
    await page.waitForLoadState("networkidle");
    await page.locator("#songbook-name").fill(name);
    await page.locator(`#songbook-ownership option[value="organization:${org.id}"]`).waitFor({ state: "attached" });
    await page.locator("#songbook-ownership").selectOption(`organization:${org.id}`);
    await page.getByRole("button", { name: "Create songbook" }).click();
    await page.waitForURL(/\/songbooks\/(?!new)[^/]+$/);
    book = (await api(boss, "GET", "/songbooks")).find((one) => one.name === name);
    if (book?.ownerScope !== "ORGANIZATION") throw new Error(JSON.stringify(book));
    await page.getByText(`${org.name} (organisation)`).first().waitFor();
  });

  // Not a server admin: catalogues are everyone's to start from (issue #1071).
  const fromCatalog = async () => (await api(boss, "GET", "/songbooks")).filter((one) => one.name === catalog.name);
  await step("…and one straight from a catalogue, in the same form", async () => {
    await page.goto(`${WEB}/songbooks/new`);
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Start from a catalog").selectOption(catalog.id);
    await page.locator("#songbook-name").waitFor({ state: "detached" });
    await page.locator(`#songbook-ownership option[value="organization:${org.id}"]`).waitFor({ state: "attached" });
    await page.locator("#songbook-ownership").selectOption(`organization:${org.id}`);
    await page.getByRole("button", { name: "Create songbook" }).click();
    await page.waitForURL(/\/songbooks\/(?!new)[^/]+$/);
    await page.getByText("First of the catalog").first().waitFor();
    const made = await fromCatalog();
    if (made.length !== 1 || made[0].ownerScope !== "ORGANIZATION") throw new Error(JSON.stringify(made));
  });

  await step("…or from the catalogue's own page", async () => {
    await page.goto(`${WEB}/songbook-catalogs/${catalog.id}`);
    await page.waitForLoadState("networkidle");
    await page.locator(`#songbook-ownership option[value="organization:${org.id}"]`).waitFor({ state: "attached" });
    await page.locator("#songbook-ownership").selectOption(`organization:${org.id}`);
    await page.getByRole("button", { name: "Create songbook" }).click();
    await page.waitForURL(/\/songbooks\/(?!new)[^/]+$/);
    const made = await fromCatalog();
    if (made.length !== 2 || made.some((one) => one.ownerScope !== "ORGANIZATION")) throw new Error(JSON.stringify(made));
  });

  await step("…and names the team that edits it, from Share", async () => {
    await page.goto(`${WEB}/songbooks/${book.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("songbook-share").click();
    await page.getByTestId("songbook-editor-teams").waitFor();
    await page.getByTestId(`songbook-editor-team-${music.id}`).check();
    for (let tries = 0; tries < 20 && !(await api(boss, "GET", `/songbooks/${book.id}`)).editorTeams?.length; tries++) await page.waitForTimeout(150);
    const detail = await api(boss, "GET", `/songbooks/${book.id}`);
    if (detail.editorTeams?.[0]?.id !== music.id) throw new Error(JSON.stringify(detail.editorTeams));
  });

  await step("that team's admin gives their own song to the organisation as they add it", async () => {
    await page.context().clearCookies();
    await signIn(page, lead);
    await page.goto(`${WEB}/songbooks/${book.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByText(`Edited by ${music.name}`).waitFor();
    await page.getByLabel("Add a song").fill(`Lead gives ${stamp}`);
    await page.getByRole("option", { name: new RegExp(`Lead gives ${stamp}`) }).click();
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByTestId("songbook-organization-access").waitFor();
    await page.getByTestId("songbook-organization-access-give").click();
    await page.getByTestId("songbook-organization-access").waitFor({ state: "detached" });
    await page.getByRole("link", { name: `Lead gives ${stamp}` }).first().waitFor();
    const owner = sql(`select "ownerScope" from "SongVersion" where id='${song.id}'`);
    if (owner !== "ORGANIZATION") throw new Error(owner);
  });

  await step("someone shares their own songbook with the organisation, to view", async () => {
    const own = await api(lead, "POST", "/songbooks", { name: `Lead's book ${stamp}`, kind: "SIMPLE" });
    await page.goto(`${WEB}/songbooks/${own.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("songbook-share").click();
    await page.locator(`[data-testid="songbook-share-with"] option[value="org:${org.id}"]`).waitFor({ state: "attached" });
    await page.getByTestId("songbook-share-with").selectOption(`org:${org.id}`);
    if (!(await page.getByTestId("songbook-share-rights").isDisabled())) throw new Error("an organisation can be given edit rights");
    await page.getByTestId("songbook-share-add").click();
    await page.locator(`[data-share="org:${org.id}"]`).waitFor();
    if (!(await api(host, "GET", "/songbooks")).some((one) => one.id === own.id)) throw new Error("the organisation doesn't see it");
  });

  await step("everyone in the organisation sees its songbook, marked as the organisation's", async () => {
    await page.context().clearCookies();
    await signIn(page, host);
    await page.goto(`${WEB}/songbooks`);
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: new RegExp(name) }).getByText("Organisation").waitFor();
  });
} finally {
  await browser.close();
}

check("the host reads the given song", (await call(host, "GET", `/song-versions/${song.id}`)).status === 200);
finish();

// One song per catalogue number, in Songverse (issue #1039): someone in two
// organisations that both started a songbook number sees it once in their
// library, with "1 other copy", and the song's page lists the other
// organisation's copy under The same song elsewhere, with its files, to open.
import { chromium } from "playwright";
import { API, WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Copies web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const bossA = await user("Copies web boss A");
const bossB = await user("Copies web boss B");
const both = await user("Copies web both");
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const orgA = await api(bossA, "POST", "/organizations", { name: `Web church A ${stamp}` });
const orgB = await api(bossB, "POST", "/organizations", { name: `Web church B ${stamp}` });
for (const [boss, org] of [[bossA, orgA], [bossB, orgB]]) await api(both, "POST", `/organizations/join/${(await api(boss, "POST", `/organizations/${org.id}/invite-links`, {})).token}`);
const title = `Web grace ${stamp}`;
const catalog = await api(admin, "POST", "/songbook-catalogs", { name: `Web copies ${stamp}`, abbreviation: `WC${stamp}`.slice(0, 12), language: "en" });
await api(admin, "POST", `/songbook-catalogs/${catalog.id}/entries/import`, { filename: "c.csv", content: `Number,Title\n7,${title}\n` });
const entry = (await api(admin, "GET", `/songbook-catalogs/${catalog.id}`)).entries[0];
const startIn = async (boss, org) => {
  const book = await api(boss, "POST", "/songbooks/import-from-catalog", { catalogId: catalog.id, organizationId: org.id });
  return (await api(boss, "POST", `/songbooks/${book.id}/catalog-entries/${entry.id}/materialize`)).songVersionId;
};
const copyA = await startIn(bossA, orgA);
const copyB = await startIn(bossB, orgB);
await api(bossA, "PATCH", `/song-versions/${copyA}`, { content: "[Verse 1]\n[G]Amazing grace" });
// B's copy has a sheet everyone in B sees.
const form = new FormData();
form.append("file", new Blob(["%PDF-1.4\n%%EOF\n"], { type: "application/pdf" }), "sheet-music.pdf");
form.append("type", "PDF");
form.append("visibility", "SONG");
const uploaded = await fetch(`${API}/song-versions/${copyB}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${bossB.bearer}` }, body: form });
if (uploaded.status !== 201) throw new Error(`upload ${uploaded.status} ${await uploaded.text()}`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

  await step("someone in both organisations finds the number once, with 1 other copy", async () => {
    await signIn(page, both);
    await page.goto(`${WEB}/library/songs?q=${encodeURIComponent(title)}`);
    await page.getByTestId("library-range").getByText("1–1 of 1").waitFor();
    await page.getByRole("row").filter({ hasText: title }).getByTestId("song-other-copies").getByText("1 other copy").waitFor();
  });

  await step("the song's page lists the other organisation's copy, with its files", async () => {
    await page.goto(`${WEB}/library/${copyA}`);
    const card = page.getByTestId("catalog-copies");
    await card.getByText("The same song elsewhere").waitFor();
    const copy = card.getByTestId("catalog-copy");
    await copy.getByTestId("catalog-copy-owner").getByText(orgB.name).waitFor();
    await copy.getByText("No words yet · 1 file").waitFor();
    await copy.getByText("Its files").click();
    await copy.getByText("sheet-music.pdf").waitFor();
  });

  await step("Open goes to that copy", async () => {
    await page.getByTestId("catalog-copy").getByRole("link", { name: "Open" }).click();
    await page.waitForURL(`**/library/${copyB}**`);
    await page.getByTestId("catalog-copies").getByTestId("catalog-copy-owner").getByText(orgA.name).waitFor();
  });
} finally {
  await browser.close();
}
finish();

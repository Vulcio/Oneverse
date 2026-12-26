// Bars and beats kept for admins (Admin > Features, issue #970): someone else sees none of them - no bars row in
// Practice, on a set's song or in Live, no choice for it in Display, no Grid view, no bar lines or beats in the
// Editor - though the song has them, and keeps them through a save; an admin sees them all.
import { chromium } from "playwright";
import { WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Bars admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const player = await user("Elodie");
// Its bar lines over the words, as lead sheets print them.
const content = "Verse\n|G       |C\nAmazing  grace how\n";
const songOf = (who) => api(who, "POST", "/song-versions", { title: `Barred ${stamp}`, language: "en", artists: ["Band"], key: "G", tempo: 100, timeSignature: "4/4", content, contentFormat: "CHORDS_OVER_LYRICS" });
const song = await songOf(player);
const theirs = await songOf(admin);
const rhythm = async () => JSON.stringify((await api(player, "GET", `/song-versions/${song.id}`)).documentJson.sections[0].rhythm);
const written = await rhythm();
if (written === "null") throw new Error("the song came in without its bars");
const set = await api(player, "POST", "/setlists", { name: `Barred ${stamp}` });
const { items } = await api(player, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
// Someone who had chosen the Grid view while it was open.
await api(player, "PATCH", "/users/me", { liveView: "GRID" });

await api(admin, "PUT", "/admin/features", { gridView: "admins" });
const browser = await chromium.launch();
try {
  const open = async (path, mode) => {
    await page.evaluate((to) => localStorage.setItem("songverse.mode", to), mode);
    await page.goto(`${WEB}${path}`);
    await page.waitForLoadState("networkidle");
  };
  const none = async (...ids) => {
    for (const id of ids) if (await page.getByTestId(id).count()) throw new Error(`${id} shows`);
  };

  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, player);
  await step("not an admin: no bars row and no Grid view in Practice, nor their choice in Display", async () => {
    await open(`/library/${song.id}`, "practice");
    await page.getByTestId("practice-chart").waitFor();
    await none("bars-row", "chart-view-grid", "chord-grid");
    await page.getByTestId("display-open").click();
    await page.getByTestId("display-panel").getByTestId("display-chartRepeats-once").waitFor();
    await none("display-bars-hidden", "display-bars-shown");
  });
  await step("nor on a set's song, nor in Live", async () => {
    await open(`/sets/${set.id}/songs/${items[0].id}`, "practice");
    await page.getByTestId("chart-view").waitFor();
    await none("bars-row", "chart-view-grid", "chord-grid");
    await open(`/library/${song.id}/live`, "live");
    await page.getByTestId("live-autoscroll").waitFor();
    await none("bars-row", "chart-view-grid", "chord-grid");
  });
  await step("nor in the Editor, where the song's bars stay through a save", async () => {
    await open(`/library/${song.id}?tab=editor`, "edit");
    await page.locator(".sv-editor .ProseMirror").waitFor();
    await none("editor-bars", "bar-new");
    if (await page.getByRole("radio", { name: "Bars", exact: true }).count()) throw new Error("the Bars mode is offered");
    const seen = await page.locator(".sv-bar, .sv-beat").evaluateAll((all) => ({ all: all.length, shown: all.filter((one) => one.getClientRects().length > 0).length }));
    if (!seen.all || seen.shown) throw new Error(JSON.stringify(seen));
    await page.locator(".sv-editor [data-sv-line]").first().click();
    await page.keyboard.press("End");
    await page.keyboard.type(" sweet");
    await page.getByRole("button", { name: "Save song" }).first().click();
    for (let i = 0; ; i++) {
      const line = (await api(player, "GET", `/song-versions/${song.id}`)).documentJson.sections[0].lines[0].text;
      if (line.endsWith("sweet")) break;
      if (i === 40) throw new Error(`not saved: ${line}`);
      await page.waitForTimeout(250);
    }
    if ((await rhythm()) !== written) throw new Error(`${written} became ${await rhythm()}`);
  });

  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, admin);
  await step("an admin sees them", async () => {
    await open(`/library/${theirs.id}`, "practice");
    await page.getByTestId("bars-row").waitFor();
    await page.getByTestId("chart-view-grid").waitFor();
    await open(`/library/${theirs.id}?tab=editor`, "edit");
    await page.getByTestId("editor-bars").waitFor();
    await page.locator(".sv-bar").first().waitFor({ state: "visible" });
  });
} finally {
  await browser.close();
  // As the server was set up, for the other suites.
  await api(admin, "PUT", "/admin/features", { gridView: null });
}
finish();

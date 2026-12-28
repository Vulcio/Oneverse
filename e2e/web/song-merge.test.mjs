// Merging a duplicate (issue #1034): from the song's More menu, its
// look-alike is offered; which of the two to keep is chosen, what moves is
// said, and the page is the song kept. From a list, by right click, with the
// other song searched for.
import { chromium } from "playwright";
import { WEB, api, call, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const owner = await user("Merging owner");
const CHART = "{start_of_verse}\n[G]Amazing grace\n{end_of_verse}\n";
const make = (title, extra = {}) => api(owner, "POST", "/song-versions", { title, language: "en", artists: ["Merge Artist"], ...extra });
const kept = await make(`Amazing Grace ${stamp}`, { key: "G", content: CHART });
const twin = await make(`Amasing Grace ${stamp}`, { key: "D", content: CHART.replace("[G]", "[D]") });
const other = await make(`Zebra hymn ${stamp}`);
const set = await api(owner, "POST", "/setlists", { name: `Merging set ${stamp}` });
await api(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: twin.id });

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, owner);
const dialog = page.getByTestId("merge-song-dialog");

await step("the look-alike is offered, with what's on each song", async () => {
  await page.goto(`${WEB}/library/${twin.id}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByTestId("menu-merge").click();
  await dialog.getByTestId("merge-song-look-alike").filter({ hasText: `Amazing Grace ${stamp}` }).click();
  await dialog.getByTestId("merge-song-choice").filter({ hasText: `Amasing Grace ${stamp}` }).getByText("1 set").waitFor();
});

await step("the other one is kept instead: the page is that song, the set has it", async () => {
  await dialog.getByTestId("merge-song-choice").filter({ hasText: `Amazing Grace ${stamp}` }).click();
  await dialog.getByTestId("merge-song-summary").getByText("Moves to the song you keep: 1 set.").waitFor();
  await dialog.getByTestId("merge-song-summary").getByText("the other one becomes a version").waitFor();
  await dialog.getByTestId("merge-song-confirm").click();
  await page.waitForURL(`**/library/${kept.id}*`);
  const [item] = (await call(owner, "GET", `/setlists/${set.id}`)).body.items;
  if (item.song?.id !== kept.id) throw new Error(`the set has ${item.song?.id}`);
  if (sql(`select count(*) from "SongVersion" where id='${twin.id}'`) !== "0") throw new Error("the other is still there");
});

await step("from a list: right click, search for the other song", async () => {
  await page.goto(`${WEB}/library/songs?q=${stamp}`);
  await page.waitForLoadState("networkidle");
  await page.getByTestId("library-song-row").filter({ hasText: `Amazing Grace ${stamp}` }).click({ button: "right" });
  await page.getByTestId("row-menu-merge").click();
  await dialog.getByText("None of the songs you manage looks like this one.").waitFor();
  await dialog.getByTestId("merge-song-search").fill(`Zebra hymn ${stamp}`);
  await dialog.getByTestId("merge-song-found").first().click();
  await dialog.getByTestId("merge-song-choice").first().waitFor();
  await dialog.getByTestId("merge-song-confirm").click();
  await page.getByText(`Merged into “Amazing Grace ${stamp}”.`).waitFor();
  if (sql(`select count(*) from "SongVersion" where id='${other.id}'`) !== "0") throw new Error("the other is still there");
});

await browser.close();
finish();

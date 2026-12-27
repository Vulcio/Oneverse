// Library > Tags (issue #1021): the tags on the songs one can see, grouped as
// the tag picker groups them, each with how many songs, the most used first;
// a search by any of a tag's names; the unused ones on request; a tag opens
// the songs list filtered by it. The search command (Ctrl K) finds tags too.
import { chromium } from "playwright";
import { WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Tagger");
// Christmas on two songs, Hope on one: built-in tags everyone has.
const carol = await api(me, "POST", "/song-versions", { title: `Carol ${stamp}`, language: "en", tagIds: ["tag_christmas", "tag_hope"] });
await api(me, "POST", "/song-versions", { title: `Noel ${stamp}`, language: "en", tagIds: ["tag_christmas"] });
await api(me, "POST", "/song-versions", { title: `Untagged ${stamp}`, language: "en" });

const counts = new Map((await api(me, "GET", "/song-versions/tags")).map((count) => [count.tagId, count.songCount]));
check("the API counts the songs per tag", counts.get("tag_christmas") >= 2 && counts.get("tag_hope") >= 1, JSON.stringify([...counts]));
check("a tag on none of one's songs isn't counted", !counts.has("tag_lament"));
const outsider = await user("Outsider");
const theirs = new Map((await api(outsider, "GET", "/song-versions/tags")).map((count) => [count.tagId, count.songCount]));
check("someone else doesn't count songs they can't see", (theirs.get("tag_christmas") ?? 0) < counts.get("tag_christmas"));

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, me);
const chip = (scope, name) => scope.getByRole("link", { name: new RegExp(`^${name} \\d+$`) });

await step("Library > Tags lists the tags in use, by group, with how many songs", async () => {
  await page.goto(`${WEB}/library`);
  await page.getByTestId("library-sections").getByRole("link", { name: "Tags" }).click();
  await page.waitForURL(`${WEB}/library/tags`);
  await page.getByRole("heading", { name: "Tags", level: 1 }).waitFor();
  // The Library's sections stay in the sidebar, Tags among them.
  await page.getByTestId("library-sections").getByRole("link", { name: "Tags" }).and(page.locator("[aria-current=page]")).waitFor();
  const card = (name) => page.getByTestId("tag-group").filter({ has: page.getByRole("heading", { name, exact: true }) });
  const seasons = card("Season");
  await seasons.getByRole("link", { name: `Christmas ${counts.get("tag_christmas")}`, exact: true }).waitFor();
  const hope = card("Feelings");
  await chip(hope, "Hope").waitFor();
  await chip(page.getByTestId("tags-most-used"), "Christmas").waitFor();
  if (await page.getByTestId("tag-groups").getByRole("link", { name: /^Lament \d+$/ }).count()) throw new Error("an unused tag shows without asking");
});

await step("the unused tags on request; a search finds a tag by any of its names", async () => {
  await page.getByLabel("Show tags with no songs").check();
  await page.getByTestId("tag-groups").getByRole("link", { name: /^Lament 0$/ }).waitFor();
  // Its French name, in English.
  await page.getByLabel("Search tags…").fill("noël");
  await chip(page.getByTestId("tag-groups"), "Christmas").waitFor();
  if ((await page.getByTestId("tag-groups").getByRole("link").count()) !== 1) throw new Error("more than Christmas is left");
  await page.getByTestId("tags-most-used").waitFor({ state: "detached" });
});

await step("a tag opens its songs", async () => {
  await chip(page.getByTestId("tag-groups"), "Christmas").click();
  await page.waitForURL(/\/library\/songs\?tagId=tag_christmas/);
  await page.getByText(`Carol ${stamp}`).first().waitFor();
  await page.getByText(`Noel ${stamp}`).first().waitFor();
  if (await page.getByRole("main").getByText(`Untagged ${stamp}`).count()) throw new Error("a song without the tag is listed");
});

await step("Ctrl K finds a tag by any of its names and opens its songs", async () => {
  await page.goto(`${WEB}/library/${carol.id}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Search songs, sets, songbooks and teams" });
  await dialog.getByRole("combobox").fill("espérance");
  const found = dialog.getByRole("group", { name: "Tags", exact: true }).getByRole("option", { name: /Hope/ });
  await found.getByText(/Theme · Feelings · \d+ songs?/).waitFor();
  await found.click();
  await page.waitForURL(/\/library\/songs\?tagId=tag_hope/);
  await page.getByText(`Carol ${stamp}`).first().waitFor();
});

await browser.close();
finish();

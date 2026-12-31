// How often songs are sung (issue #1077): the most sung offered first when adding to a set, "New" and the
// counts beside the songs, the filters, the set's page, the song's card and Library > Statistics.
import { chromium } from "playwright";
import { finish, signIn, stamp, stepper, WEB } from "../lib/harness.mjs";
import { sungChurch } from "../lib/sung-church.mjs";

let page;
const step = stepper(() => page);
const { lead, org, music, often, next } = await sungChurch();
const browser = await chromium.launch();
page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "en-US" })).newPage();
const panel = page.getByTestId("set-add-panel");
const row = (title) => panel.getByTestId("set-add-song").filter({ hasText: `${title} ${stamp}` });
const add = async (title) => {
  await row(title).click();
  await panel.getByText(`${title} ${stamp} is in the set.`).waitFor();
};

await step("nothing typed: the songs sung most, with how often and when last", async () => {
  await signIn(page, lead);
  await page.goto(`${WEB}/sets/${next.id}`);
  await page.waitForLoadState("networkidle"); // hydrated: a click before it opens nothing
  await page.getByTestId("set-add").click();
  await panel.getByTestId("set-add-group-songs").getByText("Most sung").waitFor();
  await row("Often").getByText(/^4 times in 6 months · last /).waitFor();
});

await step("typed: a song never sung is marked New", async () => {
  await panel.getByTestId("set-add-search").fill(`Fresh ${stamp}`);
  await row("Fresh").getByTestId("song-new").waitFor();
  await add("Fresh");
});

await step("under Songs: not sung lately, never sung", async () => {
  await panel.getByTestId("set-add-filter-songs").click();
  await panel.getByTestId("set-add-sung-notLately").click();
  await row("Old").getByText(/^Last sung .* · 3 times in all$/).waitFor();
  if (await row("Often").count()) throw new Error("a song sung lately is listed");
  await add("Old");
  await panel.getByTestId("set-add-sung-never").click();
  await row("Fresh").waitFor();
  await panel.getByTestId("set-add-sung-most").click();
  await add("Often");
  await panel.getByTestId("set-add-done").click();
});

await step("the set's page: each song's count, New, and how fresh the set is", async () => {
  const songs = page.getByTestId("set-song-row");
  await songs.filter({ hasText: `Often ${stamp}` }).getByTestId("song-sung").getByText("4 times in 6 months", { exact: true }).waitFor();
  await songs.filter({ hasText: `Fresh ${stamp}` }).getByTestId("song-new").waitFor();
  await page.getByTestId("set-sung-summary").getByText("1 new song · 1 not sung in 6 months").waitFor();
});

await step("the song's page: its card, for each team or organisation", async () => {
  await page.goto(`${WEB}/library/${often.id}`);
  const card = page.getByTestId("song-sung-card");
  await card.getByText(`How often Sung church ${stamp} sang it`, { exact: false }).or(card.getByText(`How often Sung music ${stamp} sang it`, { exact: false })).waitFor();
  await card.getByTestId("song-sung-by").selectOption(org.id);
  await card.getByText("Sunday service (4)").waitFor();
  if ((await card.getByTestId("song-sung-months").locator("li").count()) !== 12) throw new Error("not 12 months");
  if ((await card.getByTestId("song-sung-dates").locator("li").count()) !== 5) throw new Error("not its 5 dates");
});

await step("Library > Statistics: most sung, not lately, over a period", async () => {
  await page.goto(`${WEB}/library`);
  await page.getByTestId("library-sections").getByRole("link", { name: "Statistics" }).click();
  await page.waitForURL(/\/library\/statistics/);
  await page.getByTestId("statistics-most").getByText(`Often ${stamp}`).waitFor();
  await page.getByTestId("statistics-not-lately").getByText(`Old ${stamp}`).waitFor();
  await page.waitForLoadState("networkidle");
  await page.getByTestId("statistics-months").selectOption("0");
  await page.waitForURL(/months=0/);
  await page.getByTestId("statistics-most").getByText(`Old ${stamp}`).waitFor();
  await page.getByTestId("statistics-of").selectOption(music.id);
  await page.waitForURL(new RegExp(`of=${music.id}`));
  await page.getByTestId("statistics-most").getByText(`Often ${stamp}`).waitFor();
});

await browser.close();
finish();

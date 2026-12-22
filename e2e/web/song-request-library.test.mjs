// Library > Requests (issue #644), in the browser: a member asks for a song,
// picked among the music services' answers with its cover; another member
// types the same song and is told it's already asked, and adds their vote;
// a member finds it in the library (waiting for review) and an admin
// confirms it; another is made with "Create the song", the form filled in
// from the request; one is declined with a reason. The Oneverse app lists
// the same requests.
import { chromium } from "playwright";
import { ONEVERSE, WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { startFakeProviders } from "../lib/fake-providers.mjs";

// The music services, stood in for.
const fake = await startFakeProviders();

let page;
const step = stepper(() => page);
const lead = await user("Requests page lead");
const asker = await user("Requests page asker");
const voter = await user("Requests page voter");
const team = await api(lead, "POST", "/teams", { name: `Requests page band ${stamp}` });
for (const [who, n] of [[asker, 1], [voter, 2]]) sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmrp${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`);
const inLibrary = await api(lead, "POST", "/song-versions", { title: `Goodness of God ${stamp}`, language: "en", artists: ["Bethel"], teamId: team.id });
const title = `Cornerstone ${stamp}`;

const browser = await chromium.launch();
const row = (name) => page.getByTestId("song-request-row").filter({ hasText: name });
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, asker);

  await step("Library > Requests: a member asks for a song, the right one picked with its cover", async () => {
    await page.goto(`${WEB}/library`);
    await page.getByTestId("library-sections").getByRole("link", { name: /^Requests/ }).click();
    await page.waitForURL("**/library/requests");
    await page.getByTestId("song-requests-new").click();
    const dialog = page.getByTestId("song-request-new-dialog");
    await dialog.getByTestId("song-request-new-title").fill(title);
    // One with its cover: the music services that have artwork.
    const result = dialog.getByTestId("song-request-result").filter({ has: page.locator("img") }).first();
    await result.waitFor({ timeout: 15000 });
    await result.click();
    await dialog.getByTestId("song-request-new-note").fill("For Sunday");
    await dialog.getByTestId("song-request-new-send").click();
    await row(title).waitFor();
    if (!(await row(title).locator("img").count())) throw new Error("no cover");
  });

  await step("another member types the same song: already asked, so they add their vote", async () => {
    await page.context().clearCookies();
    await signIn(page, voter);
    await page.goto(`${WEB}/library/requests`);
    await row(title).waitFor();
    await page.getByTestId("song-requests-new").click();
    const dialog = page.getByTestId("song-request-new-dialog");
    await dialog.getByTestId("song-request-new-title").fill(title);
    await dialog.getByTestId("song-request-result").filter({ has: page.locator("img") }).first().click();
    await dialog.getByTestId("song-request-already-asked").waitFor();
    await dialog.getByTestId("song-request-new-vote").click();
    await row(title).getByTestId("song-request-votes").waitFor();
  });

  await step("a member finds it in the library: waiting for review", async () => {
    await row(title).getByTestId("song-request-find").click();
    const dialog = page.getByTestId("song-request-find-dialog");
    await dialog.getByTestId("song-request-find-search").fill(`Goodness of God ${stamp}`);
    await dialog.getByTestId("song-request-find-result").first().click();
    await page.locator(`[data-testid="song-request-row"][data-status="FULFILLED"]`).filter({ hasText: title }).waitFor();
  });

  await step("the admin confirms it: under Done, with the song", async () => {
    await page.context().clearCookies();
    await signIn(page, lead);
    await page.goto(`${WEB}/library/requests`);
    await row(title).getByTestId("song-request-confirm").click();
    await page.getByTestId("song-requests-tab-done").click();
    await row(title).getByTestId("song-request-done").getByText(`Goodness of God ${stamp}`).waitFor();
  });

  await step("a song asked for without its artist: its title alone, and already asked for the next one", async () => {
    await page.goto(`${WEB}/library/requests`);
    const dialog = page.getByTestId("song-request-new-dialog");
    const untitled = `Old hymn ${stamp}`;
    await page.getByTestId("song-requests-new").click();
    await dialog.getByTestId("song-request-new-title").fill(untitled);
    await dialog.getByTestId("song-request-new-send").click();
    await row(untitled).waitFor();
    await page.getByTestId("song-requests-new").click();
    await dialog.getByTestId("song-request-new-title").fill(untitled);
    await dialog.getByTestId("song-request-already-asked").waitFor();
    await page.keyboard.press("Escape");
  });

  const second = (await api(asker, "POST", "/song-requests", { teamId: team.id, title: `Gratitude ${stamp}`, artist: "Brandon Lake" })).request;
  const third = (await api(asker, "POST", "/song-requests", { teamId: team.id, title: `Not this one ${stamp}`, artist: "Someone" })).request;

  await step("Create the song: the form is filled in from the request, and saving fulfils it", async () => {
    await page.goto(`${WEB}/library/requests`);
    await row(`Gratitude ${stamp}`).getByTestId("song-request-create").click();
    await page.waitForURL(`**/library/new?request=${second.id}**`);
    await page.getByTestId("song-from-request").waitFor();
    if ((await page.locator("#song-title").inputValue()) !== `Gratitude ${stamp}`) throw new Error("title not filled in");
    await page.getByRole("button", { name: "Save song" }).last().click();
    await page.waitForURL(/\/library\/(?!new)[a-z0-9]+/);
    const done = await api(asker, "GET", `/song-requests/${second.id}`);
    check("…the admin's song fulfils it, needing no review, owned by the team", done.status === "DONE" && !!done.song, JSON.stringify(done));
    const song = await api(lead, "GET", `/song-versions/${done.song.id}`);
    check("…the song is the team's", song.ownerTeamId === team.id, song.ownerTeamId);
  });

  await step("declined with a reason, shown under Declined", async () => {
    await page.goto(`${WEB}/library/requests`);
    await row(`Not this one ${stamp}`).getByTestId("song-request-decline").click();
    const dialog = page.getByTestId("song-request-decline-dialog");
    await dialog.getByTestId("song-request-reason").selectOption("NOT_SUITABLE");
    await dialog.getByTestId("song-request-decline-send").click();
    await page.getByTestId("song-requests-tab-declined").click();
    await row(`Not this one ${stamp}`).getByTestId("song-request-declined").getByText("Not suitable").waitFor();
    check("…declined", (await api(asker, "GET", `/song-requests/${third.id}`)).declineReason === "NOT_SUITABLE");
  });

  await step("the Oneverse app lists the same requests, from its home", async () => {
    await page.goto(ONEVERSE);
    await page.getByTestId("home-requests").click();
    await page.waitForURL(`${ONEVERSE}/requests`);
    await page.getByTestId("song-requests-tab-done").click();
    await row(title).waitFor();
  });
} finally {
  await browser.close();
  fake.close();
}

finish();

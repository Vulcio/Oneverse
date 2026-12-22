// Suggesting a change to a catalogue song in the browser (issue #74): the
// song editor opens for a suggestion, which the reviewer reads as a
// before/after and accepts; the suggester sees what became of it. And to a
// team's song one only reads (issue #754), reviewed by the team's admin
// from the song's page.
import { chromium } from "playwright";
import { WEB, api, finish, signIn, sql, giveRole, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Sugg web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const reviewer = await user("Sugg web reviewer");
giveRole(reviewer.id, "REVIEWER");
const alice = await user("Sugg web alice");
const title = `Catalogue ${stamp}`;
const song = await api(admin, "POST", "/song-versions", { title, language: "en", artists: ["Band"], content: "{start_of_verse}\n[G]Old line\n{end_of_verse}\n" });
await api(admin, "POST", `/song-versions/${song.id}/publish`, {});

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, alice);

await step("a catalogue song can't be edited, but a change can be suggested", async () => {
  await page.goto(`${WEB}/library/${song.id}`);
  await page.getByText("You can suggest a change.").waitFor();
  if (await page.getByLabel("Song name").isEditable()) throw new Error("editable before suggesting");
  await page.getByRole("button", { name: "Suggest a change" }).click();
  await page.getByText("The song isn't changed until it's accepted.").waitFor();
  await page.getByLabel("Song name").fill(`${title} (live)`);
});

await step("sent with a message; the song itself is unchanged", async () => {
  await page.getByRole("button", { name: "Send suggestion" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("What does it change, and why? (optional)").fill("That's how we sing it");
  await dialog.getByRole("button", { name: "Send suggestion" }).click();
  await page.getByText("Suggestion sent.").waitFor();
  await page.getByRole("heading", { name: title, exact: true }).waitFor();
  if ((await page.getByLabel("Song name").inputValue()) !== title) throw new Error("the form kept the suggestion");
  await page.getByTestId("my-suggestions").getByText("Waiting for review").waitFor();
});

await step("the reviewer reads it as a before/after and accepts it", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  await signIn(page, reviewer);
  await page.goto(`${WEB}/review`);
  await page.getByTestId("suggestion-queue").getByRole("link").filter({ hasText: title }).click();
  await page.waitForURL(/\/review\/suggestions\//);
  await page.getByText("That's how we sing it").waitFor();
  const changes = page.getByTestId("suggestion-changes");
  await changes.locator("del", { hasText: title }).waitFor();
  await changes.locator("ins", { hasText: `${title} (live)` }).waitFor();
  await page.getByRole("button", { name: "Accept" }).click();
  await page.getByText("Accepted").first().waitFor();
  const updated = await api(alice, "GET", `/song-versions/${song.id}`);
  if (updated.title !== `${title} (live)`) throw new Error(updated.title);
  await context.close();
});

await step("the suggester sees it accepted, and it's in the song's history in their name", async () => {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, alice);
  await page.goto(`${WEB}/library/${song.id}`);
  await page.getByTestId("my-suggestions").getByText("Accepted").waitFor();
  await page.goto(`${WEB}/library/${song.id}?tab=history`);
  await page.getByTestId("history-list").getByRole("button").first().getByText("Sugg web alice").waitFor();
});

// --- a team's song, from a songbook shared to read (issue #754)
const teamAdmin = await user("Sugg web team admin");
const team = await api(teamAdmin, "POST", "/teams", { name: `Sugg web band ${stamp}` });
const readers = await api(admin, "POST", "/teams", { name: `Sugg web readers ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw${stamp}', '${readers.id}', '${alice.id}', 'MEMBER', now(), now())`);
const bandTitle = `Band song ${stamp}`;
const bandSong = await api(teamAdmin, "POST", "/song-versions", { title: bandTitle, language: "en", artists: ["Band"], content: "{start_of_verse}\n[D]Band line\n{end_of_verse}\n", teamId: team.id });
const book = await api(teamAdmin, "POST", "/songbooks", { name: `Band book ${stamp}`, kind: "SIMPLE", teamId: team.id });
await api(teamAdmin, "POST", `/songbooks/${book.id}/entries`, { songVersionId: bandSong.id });
sql(`insert into "SongbookShare" (id, "songbookId", "teamId", "canEdit") values ('sbsw${stamp}', '${book.id}', '${readers.id}', false)`);

await step("a song from a songbook shared to read: a change is suggested too", async () => {
  await page.goto(`${WEB}/library/${bandSong.id}`);
  await page.getByText("You can read this song, not change it.").waitFor();
  await page.getByRole("button", { name: "Suggest a change" }).click();
  await page.getByLabel("Song name").fill(`${bandTitle} (acoustic)`);
  await page.getByRole("button", { name: "Send suggestion" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Send suggestion" }).click();
  await page.getByText("Suggestion sent.").waitFor();
  await page.getByTestId("my-suggestions").getByText("Waiting for review").waitFor();
});

await step("the team's admin reviews it from the song's page, and goes back to the song", async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  await signIn(page, teamAdmin);
  await page.goto(`${WEB}/library/${bandSong.id}`);
  await page.getByTestId("suggestions-to-review").getByRole("link").filter({ hasText: "Sugg web alice" }).click();
  await page.waitForURL(/\/review\/suggestions\//);
  await page.getByTestId("suggestion-changes").locator("ins", { hasText: `${bandTitle} (acoustic)` }).waitFor();
  await page.getByRole("button", { name: "Accept" }).click();
  await page.getByText("Accepted").first().waitFor();
  await page.getByRole("link", { name: bandTitle }).first().click();
  await page.waitForURL(`**/library/${bandSong.id}`);
  const updated = await api(teamAdmin, "GET", `/song-versions/${bandSong.id}`);
  if (updated.title !== `${bandTitle} (acoustic)`) throw new Error(updated.title);
  await context.close();
});

await step("Review shows 50 at a time; Show more brings the rest (issue #789)", async () => {
  const { id } = await api(alice, "POST", `/song-versions/${song.id}/suggestions`, { key: "E" });
  sql(`insert into "ChangeProposal" (id, "songVersionId", "proposerId", state, type, title, "proposedChange", "createdAt", "updatedAt") select 'cpsw' || lpad(n::text, 4, '0') || '${stamp}', "songVersionId", "proposerId", 'OPEN', type, title, "proposedChange", "createdAt" + n * interval '1 second', now() from "ChangeProposal", generate_series(1, 59) n where id = '${id}'`);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  page = await context.newPage();
  await signIn(page, reviewer);
  await page.goto(`${WEB}/review`);
  const rows = page.getByTestId("suggestion-queue").getByRole("listitem");
  await rows.nth(49).waitFor();
  if ((await rows.count()) !== 50) throw new Error(`${await rows.count()} at first`);
  await page.getByRole("button", { name: "Show more" }).click();
  await rows.nth(59).waitFor();
  // The last page, when nothing else waits on this server: nothing more to show.
  if ((await rows.count()) < 100) await page.getByRole("button", { name: "Show more" }).waitFor({ state: "detached" });
  await context.close();
  sql(`delete from "ChangeProposal" where id like 'cpsw%${stamp}'`);
});

await browser.close();
finish();

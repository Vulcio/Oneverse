// Browser test for sharing a set by name (issue #921): chosen on the set's
// page, opened from the notification, edited, left.
import { chromium } from "playwright";
import { SP, WEB, api, finish, signIn, sql, stamp, stepper, tag, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const owner = await user("Olga Owner");
const mate = await user("Max Mate");
const team = await api(owner, "POST", "/teams", { name: `Namers ${tag}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('wss${stamp}', '${team.id}', '${mate.id}', 'MEMBER', now())`);
const song = (who, title) => api(who, "POST", "/song-versions", { artists: ["Test Artist"], title: `${title} ${tag}`, language: "en", content: "[G]Hello\n", contentFormat: "CHORDPRO" });
const [first, mates] = [await song(owner, "Olga's song"), await song(mate, "Max's song")];
await song(owner, "Olga's secret");
const set = await api(owner, "POST", "/setlists", { name: `By name ${tag}` });
await api(owner, "POST", `/setlists/${set.id}/items`, { songVersionId: first.id });

const browser = await chromium.launch();
const errors = [];
async function newPage(who, viewport = { width: 1280, height: 900 }) {
  const p = await (await browser.newContext({ viewport })).newPage();
  p.on("pageerror", (e) => errors.push(`${e.message} @ ${p.url()}`));
  await signIn(p, who);
  return p;
}
const [ownerPage, matePage] = [await newPage(owner), await newPage(mate, { width: 390, height: 844 })];
page = ownerPage;
const list = ownerPage.getByTestId("shares-by-name");

await step("shared with a teammate, to view", async () => {
  await ownerPage.goto(`${WEB}/sets/${set.id}`);
  await ownerPage.waitForLoadState("networkidle");
  await ownerPage.getByTestId("share-by-name-with").selectOption({ label: "Max Mate" });
  await ownerPage.getByTestId("share-by-name-add").click();
  await list.getByText("Max Mate").waitFor();
  if ((await list.getByLabel("What Max Mate can do").inputValue()) !== "view") throw new Error("not to view");
  if (await ownerPage.getByTestId("share-by-name-with").locator("option", { hasText: "Max Mate" }).count()) throw new Error("still offered");
});

page = matePage;
await step("the notification opens it, to view", async () => {
  await matePage.goto(`${WEB}/sets/${set.id}`);
  await matePage.waitForLoadState("networkidle");
  await matePage.getByText("Olga Owner shared this set with you. You can read").waitFor();
  await matePage.getByText("Shared with you", { exact: true }).first().waitFor();
  await matePage.getByText(first.title).first().waitFor();
  if (await matePage.getByTestId("share-by-name").count()) throw new Error("they can share it");
});

page = ownerPage;
await step("to edit now, and with the team", async () => {
  await list.getByLabel("What Max Mate can do").selectOption("edit");
  await ownerPage.waitForFunction(() => !document.querySelector("[data-testid=shares-by-name] select")?.disabled);
  await ownerPage.getByTestId("share-by-name-with").selectOption({ label: `Namers ${tag}` });
  await ownerPage.getByTestId("share-by-name-add").click();
  await list.getByText(`Namers ${tag}`).waitFor();
  await ownerPage.getByTestId("share-by-name").screenshot({ path: `${SP}/set-shares.png` });
});

page = matePage;
await step("they add a song of theirs, never offered the owner's, and don't share it", async () => {
  await matePage.reload();
  await matePage.waitForLoadState("networkidle");
  await matePage.getByText("shared this set with you to edit").waitFor();
  if (await matePage.getByTestId("share-by-name").count()) throw new Error("they can share it");
  await matePage.getByRole("button", { name: "Add to the set" }).click();
  const search = matePage.getByRole("dialog").getByRole("combobox").or(matePage.getByRole("dialog").getByRole("searchbox")).or(matePage.getByRole("dialog").getByRole("textbox")).first();
  await search.fill(tag);
  await matePage.getByRole("dialog").getByText(mates.title).first().waitFor();
  if (await matePage.getByRole("dialog").getByText(`Olga's secret ${tag}`).count()) throw new Error("offered the owner's song");
  await matePage.getByRole("dialog").getByText(mates.title).first().click();
  await matePage.getByTestId("set-add-status").getByText("Max's song").waitFor();
  await matePage.getByTestId("set-add-done").click();
});

await step("they leave it, still theirs through the team", async () => {
  await matePage.getByRole("button", { name: "Leave set" }).click();
  await matePage.getByRole("dialog").getByRole("button", { name: "Leave set" }).click();
  await matePage.waitForURL(`${WEB}/sets`);
  await matePage.goto(`${WEB}/sets/${set.id}`);
  await matePage.waitForLoadState("networkidle");
  await matePage.getByText("Olga Owner shared this set with you. You can read").waitFor();
  if (await matePage.getByRole("button", { name: "Leave set" }).count()) throw new Error("a team's share can't be left");
});

page = ownerPage;
await step("stopped", async () => {
  await ownerPage.reload();
  await ownerPage.waitForLoadState("networkidle");
  await ownerPage.getByRole("button", { name: `Stop sharing with Namers ${tag}` }).click();
  await list.waitFor({ state: "detached" });
});

await step("no page errors", async () => {
  if (errors.length) throw new Error(errors.slice(0, 2).join(" | "));
});

await browser.close();
finish();

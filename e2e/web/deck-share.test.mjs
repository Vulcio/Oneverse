// One's own presentation put in a team's set (issue #898) in the browser:
// asked who can change it; shared, the set's other admin changes its slides in
// Oneverse Slides, told whose it is, without Delete; moved, it's the team's.
import { chromium } from "playwright";
import { SLIDES, WEB, addToSet, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Decksweb maker");
const admin = await user("Decksweb admin");
const team = await api(admin, "POST", "/teams", { name: `Decksweb team ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmdw${stamp}', '${team.id}', '${maker.id}', 'ADMIN', now(), now())`);
const set = await api(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
const talk = await api(maker, "POST", "/decks", { name: `Talk ${stamp}` });
const notices = await api(maker, "POST", "/decks", { name: `Notices ${stamp}` });

const browser = await chromium.launch();
const newPage = async (who) => {
  const made = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  made.setDefaultTimeout(10_000);
  await signIn(made, who);
  return made;
};
try {
  page = await newPage(maker);
  const pick = async (name) => {
    const panel = await addToSet(page, { filter: "decks", query: name });
    await panel.getByTestId("set-add-deck").filter({ hasText: name }).click();
    await page.getByTestId("set-deck-access").waitFor();
  };
  await step("adding one's own asks who can change it; Cancel adds nothing", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    await pick(talk.name);
    await page.getByTestId("set-deck-access").getByText(`Who can change ${talk.name}?`).waitFor();
    await page.getByTestId("set-deck-access").getByRole("button", { name: "Cancel" }).click();
    await page.getByTestId("set-deck-access").waitFor({ state: "detached" });
    if ((await api(maker, "GET", `/setlists/${set.id}`)).items.length) throw new Error("it was added");
  });
  await step("shared, it's in the set and stays theirs", async () => {
    await pick(talk.name);
    await page.getByTestId("set-deck-access-share").click();
    await page.getByTestId("set-add-status").getByText(talk.name).waitFor();
    if ((await api(maker, "GET", `/decks/${talk.id}`)).ownerScope !== "USER") throw new Error("it changed hands");
  });
  await step("moved, it's the team's", async () => {
    await pick(notices.name);
    await page.getByTestId("set-deck-access-move").click();
    await page.getByTestId("set-add-status").getByText(notices.name).waitFor();
    if ((await api(maker, "GET", `/decks/${notices.id}`)).ownerTeamId !== team.id) throw new Error("it isn't the team's");
  });
  page = await newPage(admin);
  await step("the set's other admin changes it, told it's shared, without Delete", async () => {
    await page.goto(`${SLIDES}/decks/${talk.id}`);
    await page.getByTestId("deck-shared").getByText("Shared for a set").waitFor();
    await page.waitForLoadState("networkidle");
    await page.getByTestId("deck-name").fill(`Fixed ${stamp}`);
    await page.keyboard.press("Enter");
    for (let tries = 0; tries < 40 && (await api(maker, "GET", `/decks/${talk.id}`)).name !== `Fixed ${stamp}`; tries++) await page.waitForTimeout(150);
    if ((await api(maker, "GET", `/decks/${talk.id}`)).name !== `Fixed ${stamp}`) throw new Error("its name wasn't saved");
    await page.getByTestId("deck-shared").waitFor();
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-size").waitFor();
    if (await page.getByTestId("deck-delete").count()) throw new Error("Delete is offered");
  });
} finally {
  await browser.close();
}
finish();

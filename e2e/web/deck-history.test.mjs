// Browser test for a presentation's history in Slides (issue #1049): opened
// from its menu, a save looked at with what it changed marked, restored, and
// what it replaced kept; someone who only views it sees it, no more.
import { chromium } from "playwright";
import { SLIDES, SP, api, finish, signIn, sql, stamp, stepper, tag, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const ann = await user("Ann Keeper");
const ben = await user("Ben Viewer");
// Someone one can share with by name.
const team = await api(ann, "POST", "/teams", { name: `Keepers ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('dhw${stamp}', '${team.id}', '${ben.id}', 'MEMBER', now())`);
const deck = await api(ann, "POST", "/decks", { name: `Sunday ${tag}` });
await api(ann, "PUT", `/decks/${deck.id}/shares/users/${ben.id}`, { canEdit: false });
const slide = (id, text, color) => ({ id: `sld_${id}`, background: { color }, elements: [{ id: `el_${id}`, kind: "text", x: 160, y: 380, w: 1600, h: 300, size: 150, color: "#ffffff", paragraphs: [{ align: "center", runs: [{ text }] }] }] });
const save = async (slides) => {
  const { document } = await api(ann, "GET", `/decks/${deck.id}`);
  await api(ann, "PATCH", `/decks/${deck.id}`, { document: { ...document, slides } });
  // Eleven minutes go by.
  sql(`update "DeckRevision" set "createdAt" = "createdAt" - interval '11 minutes' where "deckId" = '${deck.id}'`);
};
const welcome = slide("one", "Welcome", "#1e3a8a");
const notices = slide("two", "Notices", "#166534");
await save([welcome, notices]);
await save([slide("one", "Good morning", "#1e3a8a"), notices, slide("three", "Lunch after church", "#7c2d12")]);
// The last one through an AI app.
sql(`update "Deck" set "savedViaApp" = 'Claude' where id = '${deck.id}'`);

const browser = await chromium.launch();
const errors = [];
async function newPage(who, viewport = { width: 1280, height: 860 }) {
  const p = await (await browser.newContext({ viewport })).newPage();
  p.setDefaultTimeout(15_000);
  p.on("pageerror", (err) => errors.push(String(err)));
  await signIn(p, who);
  await p.goto(`${SLIDES}/decks/${deck.id}`);
  return p;
}
const dialog = () => page.getByTestId("deck-history");
const saves = () => dialog().getByTestId("deck-history-save");
const marks = () => dialog().getByTestId("deck-history-slides").getByRole("button").evaluateAll((all) => all.map((one) => one.dataset.mark ?? "-").join());
const same = (is, wanted) => {
  if (is !== wanted) throw new Error(`${is}, not ${wanted}`);
};

try {
  page = await newPage(ann);
  await step("its history says who made each save, and through which app", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-history-open").click();
    await saves().nth(2).waitFor();
    same(await saves().count(), 3);
    await saves().first().getByText("Now").waitFor();
    await saves().first().getByText("Ann Keeper via Claude · 3 slides").waitFor();
    await saves().nth(1).getByText("Ann Keeper · 2 slides").waitFor();
  });
  await step("what the last one did is marked on its slides, shown on the first of them", async () => {
    await dialog().getByTestId("deck-history-changes").getByText("1 slide added · 1 slide changed").waitFor();
    same(await marks(), "changed,-,added");
    await dialog().getByTestId("deck-history-stage").getByText("Good morning").waitFor();
    same(await dialog().getByTestId("deck-history-restore").count(), 0);
    await page.screenshot({ path: `${SP}/deck-history.png` });
  });
  await step("an earlier one is restored, and shows in the editor", async () => {
    await saves().nth(1).click();
    await dialog().getByTestId("deck-history-stage").getByText("Welcome").waitFor();
    await dialog().getByTestId("deck-history-restore").click();
    await dialog().waitFor({ state: "detached" });
    await page.getByTestId("panel-slides").getByText("Welcome").first().waitFor();
    same(await page.getByText("Lunch after church").count(), 0);
    same((await api(ann, "GET", `/decks/${deck.id}`)).document.slides.length, 2);
  });
  await step("a change made after it is saved, and in the history with it", async () => {
    await page.getByLabel("Notes", { exact: false }).last().fill("Smile");
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-history-open").click();
    await saves().nth(4).waitFor();
    await saves().nth(1).getByText("earlier save restored").waitFor();
    await saves().nth(2).getByText("via Claude").waitFor();
    await dialog().getByTestId("deck-history-changes").getByText("1 slide changed").waitFor();
    same((await api(ann, "GET", `/decks/${deck.id}`)).document.slides[0].notes, "Smile");
  });
  page = await newPage(ben, { width: 390, height: 844 });
  await step("who only views it looks at its saves on a phone, and can't restore", async () => {
    await page.getByTestId("deck-history-open").click();
    await saves().nth(2).click();
    await dialog().getByTestId("deck-history-stage").getByText("Good morning").waitFor();
    same(await dialog().getByTestId("deck-history-restore").count(), 0);
    same(await dialog().evaluate((one) => one.scrollWidth <= one.clientWidth), true);
    await page.screenshot({ path: `${SP}/deck-history-phone.png` });
  });
  await step("no page errors", () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

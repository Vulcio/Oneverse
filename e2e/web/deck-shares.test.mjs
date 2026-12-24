// Browser test for sharing a presentation by name (issue #921): chosen in
// Slides' Share window, opened from the notification, edited, left.
import { chromium } from "playwright";
import { SLIDES, SP, WEB, api, finish, signIn, sql, stamp, stepper, tag, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const owner = await user("Dora Owner");
const mate = await user("Milo Mate");
const team = await api(owner, "POST", "/teams", { name: `Deckers ${tag}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('wds${stamp}', '${team.id}', '${mate.id}', 'MEMBER', now())`);
const name = `By name ${tag}`;
const deck = await api(owner, "POST", "/decks", { name });
await api(owner, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_one", elements: [{ id: "el_one", kind: "text", x: 100, y: 100, w: 1600, h: 300, size: 120, paragraphs: [{ runs: [{ text: "Hello" }] }] }] }] } });
await api(mate, "POST", "/decks", { name: `Milo's own ${tag}` });

const browser = await chromium.launch();
const errors = [];
async function newPage(who, viewport = { width: 1280, height: 900 }) {
  const p = await (await browser.newContext({ viewport })).newPage();
  p.setDefaultTimeout(15_000);
  p.on("pageerror", (err) => errors.push(String(err)));
  await signIn(p, who);
  return p;
}
const cardOf = (p, title = name) => p.getByTestId("deck-list").locator(":scope > li").filter({ hasText: title });
let ownerPage;
const choose = async (who, rights) => {
  const dialog = ownerPage.getByTestId("deck-share-dialog");
  await dialog.getByTestId("share-by-name-with").selectOption({ label: who });
  await dialog.getByTestId("share-by-name-rights").selectOption(rights);
  await dialog.getByTestId("share-by-name-add").click();
  await dialog.getByTestId("shares-by-name").getByText(who).waitFor();
};

try {
  ownerPage = await newPage(owner);
  page = ownerPage;
  await step("shared with a teammate from its card, to edit", async () => {
    await ownerPage.goto(`${SLIDES}/decks`);
    await cardOf(ownerPage).getByTestId("deck-card-more").click();
    await ownerPage.getByTestId("deck-menu-share").click();
    await choose("Milo Mate", "edit");
    await ownerPage.getByTestId("deck-share-dialog").getByRole("heading", { name: "Public link" }).waitFor();
    await ownerPage.getByTestId("deck-share-dialog").screenshot({ path: `${SP}/deck-shares.png` });
    await ownerPage.keyboard.press("Escape");
    await cardOf(ownerPage).getByRole("img", { name: "Shared with people or teams" }).waitFor();
  });
  const matePage = await newPage(mate);
  page = matePage;
  await step("the bell in Songverse opens it in Slides", async () => {
    await matePage.goto(`${WEB}/notifications`);
    await matePage.locator('[data-notification="DECK_SHARED"] button').first().click();
    await matePage.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await matePage.getByTestId("deck-shared").getByText("Shared with you").waitFor();
  });
  await step("they change it, and it isn't theirs to share or delete", async () => {
    await matePage.getByTestId("deck-name").fill(`${name} v2`);
    await matePage.getByTestId("deck-name").press("Enter");
    await matePage.waitForTimeout(300);
    await matePage.getByTestId("deck-more").click();
    await matePage.getByTestId("deck-size").waitFor();
    if ((await matePage.getByTestId("deck-share").count()) + (await matePage.getByTestId("deck-delete").count())) throw new Error("offered to share or delete it");
    await matePage.keyboard.press("Escape");
    if ((await api(owner, "GET", `/decks/${deck.id}`)).name !== `${name} v2`) throw new Error("not renamed");
  });
  await step("in their list under its owner, and under Shared; not one to select", async () => {
    await matePage.goto(`${SLIDES}/decks?view=shared`);
    await cardOf(matePage).getByRole("img", { name: "Shared with you" }).waitFor();
    if (await cardOf(matePage, "Milo's own").count()) throw new Error("their own is under Shared");
    if (await cardOf(matePage).getByTestId("deck-select").count()) throw new Error("it can be selected");
    await matePage.getByTestId(`decks-owner-user-${owner.id}`).click();
    await matePage.getByTestId("decks-title").getByText("Dora Owner").waitFor();
    await cardOf(matePage).waitFor();
  });
  await step("they remove it from their presentations", async () => {
    await cardOf(matePage).getByTestId("deck-card-more").click();
    await matePage.getByTestId("deck-menu-leave").click();
    await matePage.getByTestId("deck-leave-confirm").click();
    await cardOf(matePage).waitFor({ state: "detached" });
  });
  page = ownerPage;
  await step("shared with a team from the editor, then stopped; it fits a phone", async () => {
    await ownerPage.setViewportSize({ width: 390, height: 844 });
    await ownerPage.goto(`${SLIDES}/decks/${deck.id}`);
    await ownerPage.getByTestId("deck-more").click();
    await ownerPage.getByTestId("deck-share").click();
    await choose(`Deckers ${tag}`, "view");
    const dialog = ownerPage.getByTestId("deck-share-dialog");
    if (await dialog.evaluate((one) => one.scrollWidth > one.clientWidth + 1)) throw new Error("it scrolls sideways");
    await ownerPage.screenshot({ path: `${SP}/deck-shares-phone.png` });
    await dialog.getByRole("button", { name: `Stop sharing with Deckers ${tag}` }).click();
    await dialog.getByTestId("shares-by-name").waitFor({ state: "detached" });
  });
  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.slice(0, 2).join(" | "));
  });
} finally {
  await browser.close();
}
finish();

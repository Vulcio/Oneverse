// The list of presentations (issue #867): what's done to one without opening it, from a right click or its
// … button (rename, duplicate, archive, delete), and to several selected together; one's rights kept.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides manager");
const team = await api(maker, "POST", "/teams", { name: `Manage team ${stamp}` });
const make = (name) => api(maker, "POST", "/decks", { name: `${name} ${stamp}` });
const notices = await make("Notices");
for (const name of ["Advent one", "Advent two", "Advent three"]) await make(name);
const names = async (query = "") => (await api(maker, "GET", `/decks${query}`)).map((one) => one.name.replace(` ${stamp}`, "")).sort().join(", ");
const expect = (got, wanted) => {
  if (got !== wanted) throw new Error(`${got} (not ${wanted})`);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const card = (name) => page.getByTestId("deck-card").filter({ hasText: `${name} ${stamp}` });
  const more = (name) => page.getByRole("button", { name: `More: ${name} ${stamp}` });
  const gone = (name) => card(name).waitFor({ state: "detached" });

  await step("a right click on a card opens its menu, not the browser's, and renames it", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks`);
    await card("Notices").click({ button: "right" });
    await page.getByTestId("deck-context-menu").waitFor();
    await page.getByTestId("deck-menu-rename").click();
    await page.getByTestId("deck-rename-name").fill(`Welcome ${stamp}`);
    await page.getByTestId("deck-rename-save").click();
    await card("Welcome").waitFor();
    expect((await api(maker, "GET", `/decks/${notices.id}`)).name, `Welcome ${stamp}`);
  });

  await step("its … button duplicates it, then deletes the copy once said yes to", async () => {
    await more("Welcome").click();
    await page.getByTestId("deck-menu-duplicate").click();
    const copy = page.getByTestId("deck-card").filter({ hasText: `Welcome ${stamp} (copy)` });
    await copy.waitFor();
    const { id } = (await api(maker, "GET", "/decks")).find((one) => one.name.endsWith("(copy)"));
    const button = page.getByRole("button", { name: `More: Welcome ${stamp} (copy)` });
    await button.click();
    await page.getByTestId("deck-menu-delete").click();
    const dialog = page.getByTestId("deck-delete-dialog");
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await dialog.waitFor({ state: "detached" });
    expect((await call(maker, "GET", `/decks/${id}`)).status, 200);
    await button.click();
    await page.getByTestId("deck-menu-delete").click();
    await page.getByTestId("deck-delete-confirm").click();
    await copy.waitFor({ state: "detached" });
    expect((await call(maker, "GET", `/decks/${id}`)).status, 404);
  });

  await step("Ctrl and a click selects, Shift and a click selects up to there, Escape lets go", async () => {
    const order = await page.getByTestId("deck-card").allInnerTexts();
    await page.getByTestId("deck-card").first().click({ modifiers: ["ControlOrMeta"] });
    await page.getByTestId("deck-card").nth(2).click({ modifiers: ["Shift"] });
    await page.getByTestId("deck-selection").getByText("3 selected").waitFor();
    if (order.length !== 4) throw new Error(order.join(" | "));
    // With some selected, a click selects too, and opens nothing.
    await page.getByTestId("deck-card").nth(3).click();
    await page.getByTestId("deck-selection").getByText("4 selected").waitFor();
    expect(page.url(), `${SLIDES}/decks`);
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-selection").waitFor({ state: "detached" });
  });

  await step("several archived together, from one's right click: gone from the list, undone, archived again", async () => {
    for (const name of ["Advent one", "Advent two", "Advent three"]) await page.getByRole("checkbox", { name: `Select ${name} ${stamp}` }).check();
    await card("Advent two").click({ button: "right" });
    await page.getByTestId("deck-context-menu").getByText("3 selected").waitFor();
    await page.getByTestId("deck-menu-archive").click();
    await gone("Advent one");
    expect(await names(), "Welcome");
    await page.getByRole("button", { name: "Undo" }).click();
    await card("Advent one").waitFor();
    await card("Advent one").click({ modifiers: ["ControlOrMeta"] });
    await card("Advent three").click();
    await page.getByTestId("deck-selection-archive").click();
    await gone("Advent three");
    expect(await names("?archived=true"), "Advent one, Advent three");
  });

  await step("the archived ones on their own, one brought back", async () => {
    await page.getByTestId("rail-archived").click();
    await page.getByTestId("decks-title").getByText("Archived").waitFor();
    await card("Welcome").waitFor({ state: "detached" });
    await card("Advent one").click({ button: "right" });
    await page.getByTestId("deck-menu-archive").click();
    await gone("Advent one");
    await card("Advent three").waitFor();
    await page.getByTestId("rail-all").click();
    await card("Advent one").waitFor();
  });

  await step("two moved to a team one runs, then all of the team's deleted together", async () => {
    await card("Advent one").click({ modifiers: ["ControlOrMeta"] });
    await card("Advent two").click();
    await page.getByTestId("deck-selection-move").click();
    await page.getByTestId("deck-move-owner").selectOption(`team:${team.id}`);
    await page.getByTestId("deck-move-save").click();
    await page.getByTestId(`decks-owner-team-${team.id}`).click();
    await card("Advent two").waitFor();
    expect(await names(`?teamId=${team.id}`), "Advent one, Advent two");
    await card("Advent two").click({ modifiers: ["ControlOrMeta"] });
    await page.getByTestId("deck-select-all").click();
    await page.keyboard.press("Delete");
    await page.getByRole("dialog").getByText("Delete 2 presentations?").waitFor();
    await page.getByTestId("deck-delete-confirm").click();
    await gone("Advent one");
    expect(await names(), "Welcome");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

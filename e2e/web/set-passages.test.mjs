// A set's Bible passages (issue #301), in two browsers: the leader adds one
// from the set's page ("Add to the set": an imported Bible, a reference
// typed, its verses tapped), changes it, reads it in the set with its Bible's copyright; a
// paired screen shows its verses when they're presented, the copyright under
// them; the operator's page steps through them - until the admin says the
// Bible may not be shown on screens. A YouVersion passage (issue #310) is
// picked the same way and read live, with its attribution and link.
import { chromium } from "playwright";
import { SCREEN, WEB, addToSet, api, closeAddToSet, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { importBible } from "../lib/bibles.mjs";
import { startFakeProviders, youversionKey } from "../lib/fake-providers.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Passage web admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const abbreviation = `W${stamp % 10000}`;
const bible = await importBible(admin, `Web Passages ${stamp}`, abbreviation, { canProject: true });
const leader = await user("Passage leader");
const set = await api(leader, "POST", "/setlists", { name: `Passages ${stamp}` });
const song = await api(leader, "POST", "/song-versions", { title: `Opening ${stamp}`, language: "en", artists: ["Band"], content: "{start_of_verse}\nFirst song line\n{end_of_verse}\n", contentFormat: "CHORDPRO" });
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });

const fake = await startFakeProviders();
youversionKey.key = "yvp-e2e-set-passages-0123456789";
const browser = await chromium.launch();
let leading;
try {
  const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  for (const one of [desk, tv]) one.on("pageerror", (error) => errors.push(error.message));
  let passageId;

  await step("the leader adds a passage from the set's page: a Bible, a reference typed, its verses tapped", async () => {
    page = desk;
    await signIn(desk, leader);
    await desk.goto(`${WEB}/sets/${set.id}`);
    await desk.waitForLoadState("networkidle");
    // A reference as it's typed (issue #803): the version picked there, some of the chapter's verses tapped.
    const panel = await addToSet(desk, { filter: "bible", query: "jn 3" });
    await panel.getByTestId("set-add-version").selectOption({ label: `${abbreviation} - Web Passages ${stamp}` });
    // One this Bible doesn't have is said so, its version still there to change.
    await panel.getByTestId("set-add-filter-all").click();
    await panel.getByTestId("set-add-search").fill("Exode 14");
    await panel.getByTestId("set-add-not-in-version").getByText(`${abbreviation} doesn't have Exodus 14.`).waitFor();
    await panel.getByTestId("set-add-search").fill("jn 3");
    await panel.getByTestId("set-add-passage").getByText("John 3", { exact: true }).waitFor();
    await panel.getByTestId("set-add-verses").getByRole("button", { name: "16", exact: true }).click();
    await panel.getByTestId("set-add-verses").getByRole("button", { name: "17", exact: true }).click();
    if ((await panel.getByTestId("set-add-search").inputValue()) !== "John 3:16-17") throw new Error(await panel.getByTestId("set-add-search").inputValue());
    await panel.getByTestId("set-add-passage").getByText("John 3:16-17", { exact: true }).waitFor();
    await panel.getByTestId("set-add-search").press("Enter");
    await panel.getByTestId("set-add-status").getByText(`John 3:16-17 (${abbreviation}) is in the set.`).waitFor();
    await closeAddToSet(desk);
    await desk.getByTestId("set-passage-row").getByText(`John 3:16-17 (${abbreviation})`).waitFor();
    passageId = (await api(leader, "GET", `/setlists/${set.id}`)).items.find((item) => item.kind === "PASSAGE")?.id;
    if (!passageId) throw new Error("no passage item");
  });

  await step("changes it to another passage", async () => {
    await desk.getByRole("button", { name: `Edit John 3:16-17 (${abbreviation})` }).click();
    const dialog = desk.getByTestId("set-passage-dialog");
    await dialog.getByRole("heading", { name: "Edit the passage" }).waitFor();
    await dialog.locator("#bible-reference").fill("Psalm 23:1-2");
    await dialog.getByTestId("set-passage-save").click();
    await desk.getByTestId("set-passage-row").getByText(`Psalms 23:1-2 (${abbreviation})`).waitFor();
  });

  await step("opened in the set, it reads as its verses, its Bible's copyright beneath", async () => {
    await desk.getByTestId("set-passage-row").getByRole("link", { name: `Psalms 23:1-2 (${abbreviation})` }).click();
    await desk.waitForURL(`${WEB}/sets/${set.id}/songs/${passageId}`);
    const reading = desk.getByTestId("set-passage-reading");
    await reading.getByText("He maketh me to lie down in green pastures.").waitFor();
    await reading.getByText("Public Domain").waitFor();
  });

  await step("a YouVersion passage: its versions in the picker, read live in the set with its attribution and link", async () => {
    await api(admin, "PUT", "/admin/scriptures/youversion", { appKey: youversionKey.key });
    await desk.goto(`${WEB}/sets/${set.id}`);
    await desk.waitForLoadState("networkidle");
    // Words are searched in YouVersion's version when they're asked for, and a verse found is added.
    const panel = await addToSet(desk, { filter: "bible", query: "love" });
    await panel.getByTestId("set-add-version").selectOption({ label: await panel.getByTestId("set-add-version").locator("option", { hasText: "BSB" }).innerText() });
    await panel.getByTestId("set-add-search-bible").click();
    await panel.getByTestId("set-add-verse").filter({ hasText: "John 3:17" }).click();
    await panel.getByTestId("set-add-status").getByText("John 3:17 (BSB) is in the set.").waitFor();
    // In All too: the passage comes first, Enter adds it.
    // Enter as its row appears, before anything else runs: it's not lost (issue #878).
    await addToSet(desk, { filter: "all", query: "" });
    await desk.evaluate(() => {
      const field = document.querySelector('[data-testid="set-add-search"]');
      const appeared = new MutationObserver(() => {
        if (!document.querySelector('[data-testid="set-add-passage"]')) return;
        appeared.disconnect();
        field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      });
      appeared.observe(document.body, { childList: true, subtree: true });
    });
    await panel.getByTestId("set-add-search").fill("Jean 3:16");
    await panel.getByTestId("set-add-status").getByText("John 3:16 (BSB) is in the set.").waitFor();
    await closeAddToSet(desk);
    // Changing one: the Bible page's search, and the text before it's kept.
    await desk.getByRole("button", { name: "Edit John 3:17 (BSB)" }).click();
    const dialog = desk.getByTestId("set-passage-dialog");
    const search = dialog.getByTestId("bible-search");
    await search.getByTestId("bible-search-query").fill("love");
    await search.getByTestId("bible-search-button").click();
    await search.getByTestId("bible-search-verses").getByRole("button", { name: "John 3:17" }).click();
    await dialog.getByTestId("set-passage-preview").getByText("BSB text of John 3:17.").waitFor();
    if (await dialog.getByTestId("set-passage-not-projected").count()) throw new Error("a YouVersion passage said to be kept off the screens");
    await desk.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await desk.getByTestId("set-passage-row").getByRole("link", { name: "John 3:16 (BSB)" }).click();
    const reading = desk.getByTestId("set-passage-reading");
    await reading.getByText("BSB text of John 3:16.").waitFor();
    await reading.getByText(/Berean/).waitFor();
    if ((await reading.getByRole("link", { name: "Read on YouVersion" }).getAttribute("href")) !== "https://www.bible.com/versions/3034") throw new Error("no link to YouVersion");
  });

  await step("a screen on the set shows its verses when they're presented, the copyright under them", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    leading = await syncDevice(leader);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    leading.send({ type: "update", presenting: { itemId: passageId, slide: 1, black: false } });
    await tv.locator(`[data-testid="screen-showing"][data-item="${passageId}"]`).waitFor({ timeout: 10000 });
    await tv.getByTestId("screen-lines").getByText("He maketh me to lie down in green").waitFor({ timeout: 5000 });
    await tv.locator('[data-testid="widget-credits"], [data-testid="screen-credits"]').getByText("Public Domain").waitFor();
  });

  await step("a template numbering every verse, raised and red (issue #485): the screen draws the numbers so", async () => {
    const numbered = await api(leader, "POST", "/screen-themes", {
      name: `Numbered ${stamp}`,
      content: { builtIn: "chapel" },
      background: { builtIn: "chapel" },
      template: { tags: ["scripture"], passages: { numbers: "always" }, tweaks: { content: { verses: { position: "raised", color: "#ff0000" } } } },
    });
    await api(leader, "PATCH", `/setlists/${set.id}/items/${passageId}`, { screenTemplate: { id: numbered.id } });
    // A change to the set reaches the screen: it loads again.
    await tv.reload();
    leading.send({ type: "update", presenting: { itemId: passageId, slide: 0, black: false } });
    const number = tv.getByTestId("screen-lines").getByTestId("screen-verse-number");
    await number.first().waitFor({ timeout: 15000 });
    const look = await number.first().evaluate((element) => ({ text: element.textContent, color: getComputedStyle(element).color, raised: getComputedStyle(element).verticalAlign }));
    if (look.text !== "1" || look.color !== "rgb(255, 0, 0)" || look.raised === "baseline") throw new Error(JSON.stringify(look));
    await api(leader, "PATCH", `/setlists/${set.id}/items/${passageId}`, { screenTemplate: null });
    await api(leader, "DELETE", `/screen-themes/${numbered.id}`);
    await tv.reload();
    leading.send({ type: "update", presenting: { itemId: passageId, slide: 1, black: false } });
    await tv.getByTestId("screen-lines").getByText("He maketh me to lie down in green").waitFor({ timeout: 15000 });
  });

  await step("the operator's page: the passage in the set's list, a slide a verse, the one on the screens", async () => {
    page = desk;
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${passageId}`);
    await desk.getByTestId("operator-slides").getByTestId("operator-slide").nth(1).getByText("green pastures.").waitFor({ timeout: 10000 });
    await desk.getByText(`2. Psalms 23:1-2 (${abbreviation})`).first().waitFor();
    // What's up (issue #358), above the slides and in Screens & layers.
    await desk.getByTestId("operator-state-presenting").getByText(`Psalms 23:1-2 (${abbreviation}) · 2 of 2`).waitFor({ timeout: 10000 });
    await desk.getByTestId("operator-drawer-open").click();
    await desk.getByTestId("operator-on-screens").getByText("He maketh me to lie down in green", { exact: false }).waitFor();
  });

  await step("its Bible no longer allowed on screens: the operator's page says so", async () => {
    await api(admin, "PATCH", `/admin/scriptures/bibles/${bible.id}`, { canProject: false });
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${passageId}`);
    await desk.getByTestId("operator-passage-hidden").getByText("This version may not be shown on screens").waitFor({ timeout: 10000 });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
  await api(admin, "DELETE", `/admin/scriptures/bibles/${bible.id}`);
  await api(admin, "DELETE", "/admin/scriptures/youversion");
  fake.close();
}
finish();

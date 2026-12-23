// A set that moves on by itself (issue #895): on the set's page, a presentation's autoplay, what starts the
// next item and a segment that repeats, the same in the Oneverse app; in the operator's view, the
// countdown to the next move, Hold and Go now; the leader's Live follows the set to its next item and
// doesn't pull the screens back.
import { chromium } from "playwright";
import { ONEVERSE, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const leader = await user("Auto web leader");
const slide = (id, seconds) => ({ id, ...(seconds && { seconds }), elements: [{ id: `el_${id}`, kind: "text", x: 160, y: 400, w: 1600, h: 280, paragraphs: [{ runs: [{ text: id }] }] }] });
const deck = await api(leader, "POST", "/decks", { name: `Notices ${stamp}` });
await api(leader, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [slide("sld_one", 60), slide("sld_two", 60)] } });
const set = await api(leader, "POST", "/setlists", { name: `Auto web ${stamp}` });
const items = [];
for (const body of [{ text: { title: "Welcome", body: "Hello" } }, { deckId: deck.id }, { text: { title: "Prayer", body: "Amen" } }]) {
  const { items: now } = await api(leader, "POST", `/setlists/${set.id}/items`, body);
  items.push(now.find((one) => !items.some((had) => had.id === one.id)));
}
const [welcome, notices, prayer] = items;
await api(leader, "POST", `/setlists/${set.id}/segments`, { name: "Before we start", beforeItemId: notices.id });
await api(leader, "POST", `/setlists/${set.id}/segments`, { name: "Prayer time", beforeItemId: prayer.id });

const browser = await chromium.launch();
let screen;
const session = (test, ms = 6000) => screen.next((m) => m.type === "session" && !!m.session?.presenting && test(m.session), ms);
try {
  page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  const row = (title) => page.getByTestId("set-song-row").filter({ hasText: title });
  await step("on the set's page: the welcome goes on after 5 seconds", async () => {
    await signIn(page, leader);
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await row("Welcome").getByTestId("set-item-moves-on").click();
    await page.getByTestId("set-item-next").selectOption("5");
    await row("Welcome").getByText("Next after 0:05").waitFor();
    await page.keyboard.press("Escape");
  });
  await step("the presentation plays by itself, turned off and on again", async () => {
    await row("Notices").getByText("Autoplay").waitFor();
    await row("Notices").getByTestId("set-item-moves-on").click();
    await page.getByTestId("set-item-autoplay").click();
    await row("Notices").getByText("Autoplay").waitFor({ state: "detached" });
    await page.getByTestId("set-item-autoplay").click();
    await row("Notices").getByText("Autoplay").waitFor();
    await page.keyboard.press("Escape");
  });
  await step("its segment repeats, and says so", async () => {
    await page.getByTestId("set-segment-more").first().click();
    await page.getByTestId("set-segment-repeat").click();
    await page.getByTestId("set-segment-repeats").waitFor();
  });

  await step("the same in the running order of the Oneverse app", async () => {
    const songverse = page;
    page = await songverse.context().newPage();
    await page.goto(`${ONEVERSE}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    const line = page.getByTestId("running-order-item").filter({ hasText: "Prayer" });
    await line.getByTestId("set-item-moves-on").click();
    await page.getByTestId("set-item-next").selectOption("finished");
    await line.getByText("Next when finished").waitFor();
    await page.getByTestId("set-segment-repeats").waitFor();
    await page.close();
    page = songverse;
  });

  screen = await syncDevice(leader);
  screen.send({ type: "join", setId: set.id, deviceId: `auto-watch-${stamp}` });
  await screen.next((m) => m.type === "session");
  await step("the operator's view counts down to the next item, holds and goes on", async () => {
    await page.goto(`${WEB}/sets/${set.id}/operate`);
    await page.getByTestId("operator-take-shared").click();
    await page.getByTestId("operator-control-switch").waitFor();
    screen.send({ type: "command", id: `show-${stamp}`, op: { kind: "present", presenting: { itemId: welcome.id, slide: 0, black: false } } });
    await page.getByTestId("moves-on-said").getByText(/Notices .* in 0:0/).waitFor();
    await page.getByTestId("moves-on-hold").click();
    await page.getByTestId("moves-on-said").getByText("Held").waitFor();
    // The time goes round the slide's tile and the item it starts the next one from, and stands still.
    const passed = () => page.getByTestId("operator-slide").first().locator("xpath=..").getByTestId("progress-outline").getAttribute("data-passed");
    const before = await passed();
    if (!(Number(before) > 0 && Number(before) < 1)) throw new Error(`the tile's outline is at ${before}`);
    await page.getByTestId("operator-rundown-card").filter({ hasText: "Welcome" }).getByTestId("progress-outline").waitFor({ state: "attached" });
    screen.drain();
    if (await session((one) => one.presenting.itemId === notices.id, 5500)) throw new Error("it went on while held");
    if ((await passed()) !== before) throw new Error("the outline went on while held");
    await page.getByTestId("moves-on-hold").click();
    if (!(await session((one) => one.presenting.itemId === notices.id))) throw new Error("it didn't go on");
    await page.getByTestId("moves-on-said").getByText(/Next slide in/).waitFor();
  });
  await step("Go now doesn't wait, and a segment that repeats goes back to its first slide", async () => {
    await page.getByTestId("moves-on-now").click();
    if (!(await session((one) => one.presenting.slide === 1))) throw new Error("not on its second slide");
    await page.getByTestId("moves-on-said").getByText(/Notices .* in/).waitFor();
    await page.getByTestId("moves-on-now").click();
    if (!(await session((one) => one.presenting.itemId === notices.id && one.presenting.slide === 0))) throw new Error("not back on its first");
  });

  await step("the leader's Live goes where the set goes, and doesn't pull it back", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.mode", "live"));
    await page.goto(`${WEB}/sets/${set.id}/live/${welcome.id}`);
    await page.locator('[data-testid="sync-control"][data-state-sync="on"]').first().waitFor();
    // On this device: the one that leads is the one that could pull the screens back.
    await page.getByTestId("sync-control").first().click();
    await page.getByTestId("sync-lead").or(page.getByTestId("sync-present")).first().waitFor();
    if (await page.getByTestId("sync-lead").count()) await page.getByTestId("sync-lead").first().click();
    await page.keyboard.press("Escape");
    screen.drain();
    // Leading, its open item goes on the screens; 5 seconds later the set goes on.
    screen.send({ type: "command", id: `again-${stamp}`, op: { kind: "present", presenting: { itemId: welcome.id, slide: 0, black: false } } });
    await page.getByTestId("moves-on").waitFor();
    await page.waitForURL(`**/live/${notices.id}`, { timeout: 9000 });
    const followed = await session((one) => one.itemId === notices.id && one.presenting.itemId === notices.id);
    if (!followed) throw new Error("this Live wasn't the leader's");
    if (await session((one) => one.presenting.itemId === welcome.id && one.rev > followed.session.rev, 2000)) throw new Error("the leader's Live pulled the screens back");
  });
} finally {
  screen?.close();
  await browser.close();
}
finish();

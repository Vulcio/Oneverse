// The operator's view (issue #1025) in the browser. Simple: the running order, the slides, what's on and next, and
// what's pressed all the time; a slide pressed with nobody running the screens takes them; the words off until the
// next slide; what Advanced left on the screens said, and brought back. Advanced: a slide looked at before it's sent; Ctrl K finds a song nobody planned,
// previewed, shown, then back to the very slide the set was left on; a screen's template changed for the set. On a
// phone, one list and a big Next, the tools in a sheet, a clicker held sideways. On a tablet, an HTML presentation
// takes the whole page by itself. In the Screen app, light or dark as chosen there, read either way; one's own song
// in a team's set asks first (issue #1027).
import { chromium } from "playwright";
import { API, SCREEN, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { htmlDeck } from "../lib/html-deck.mjs";
import { letGo, operatorTool } from "../lib/operator.mjs";

const IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
let page;
const step = stepper(() => page);
const leader = await user("Modes leader");
const song = (title, lines) =>
  api(leader, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], content: lines.map((line) => `{start_of_verse}\n${line}\n{end_of_verse}\n`).join("\n"), contentFormat: "CHORDPRO" });
const opening = await song("Opening", ["Opening one", "Opening two", "Opening three"]);
const closing = await song("Closing", ["Closing one", "Closing two"]);
await song("Surprise", ["Surprise one", "Surprise two"]);
const deck = await api(leader, "POST", "/decks", { name: `Hall ${stamp}` });
const form = new FormData();
form.append("file", new Blob([htmlDeck(API)], { type: "text/html" }), "Hall.html");
await fetch(`${API}/decks/${deck.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${leader.bearer}` }, body: form });
const set = await api(leader, "POST", "/setlists", { name: `Modes ${stamp}` });
for (const item of [{ songVersionId: opening.id }, { songVersionId: closing.id }, { deckId: deck.id }]) await api(leader, "POST", `/setlists/${set.id}/items`, item);
const itemsOf = async () => (await api(leader, "GET", `/setlists/${set.id}`)).items;
const [one, two, slides] = await itemsOf();

const browser = await chromium.launch();
const errors = [];
const open = async (options) => {
  const opened = await (await browser.newContext(options)).newPage();
  opened.on("pageerror", (error) => errors.push(error.message));
  return opened;
};
try {
  const tv = await open({ viewport: { width: 1280, height: 720 } });
  const desk = await open({ viewport: { width: 1440, height: 900 } });
  const on = (item, slide) => tv.locator(`[data-testid="screen-showing"][data-item="${item}"][data-slide="${slide}"]`).waitFor({ timeout: 10000 });
  const console = `${WEB}/sets/${set.id}/operate`;
  const tile = (p, slide) => p.locator(`[data-testid="operator-slide"][data-slide="${slide}"]`);

  await step("Simple first: what runs the set, and nothing of Advanced's", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    page = desk;
    await signIn(desk, leader);
    await desk.goto(console);
    await desk.locator('[data-testid="operator-mode-simple"][aria-pressed="true"]').waitFor({ timeout: 15000 });
    await operatorTool(desk, "set");
    for (const id of ["operator-bar", "operator-side", "operator-next", "operator-words", "operator-black"]) await desk.getByTestId(id).first().waitFor();
    for (const id of ["operator-find", "operator-sections", "operator-timers-strip", "operator-panels", "operator-screens-view"]) if (await desk.getByTestId(id).count()) throw new Error(`${id} in Simple`);
  });

  await step("a slide pressed with nobody running the screens takes them, and shows", async () => {
    await tile(desk, 1).click();
    await on(one.id, 1);
    await desk.locator('[data-testid="operator-control"][data-control="shared"]').waitFor();
  });

  await step("Check first, in Advanced: a slide pressed is only looked at, Next sends it", async () => {
    await desk.getByTestId("operator-mode-advanced").click();
    await desk.getByTestId("operator-check").click();
    await tile(desk, 2).click();
    const next = desk.locator('[data-testid="operator-next"][data-kind="send"]');
    await next.waitFor();
    await desk.waitForTimeout(500);
    await on(one.id, 1);
    await next.click();
    await on(one.id, 2);
    await desk.getByTestId("operator-check").click();
    await tile(desk, 1).click();
    await on(one.id, 1);
    await desk.getByTestId("operator-mode-simple").click();
  });

  await step("Words off lasts until the next slide", async () => {
    await tv.getByText("Opening two").first().waitFor({ timeout: 5000 });
    await desk.getByTestId("operator-words").click();
    await tv.getByText("Opening two").first().waitFor({ state: "hidden", timeout: 5000 });
    await tile(desk, 0).click();
    await on(one.id, 0);
    await tv.getByText("Opening one").first().waitFor({ timeout: 5000 });
    await tile(desk, 1).click();
    await on(one.id, 1);
  });

  await step("a message left on from Advanced: Simple says so, and brings it back", async () => {
    await desk.getByTestId("operator-mode-advanced").click();
    await desk.getByTestId("operator-messages-strip").getByText("Wrap up").click();
    await desk.getByTestId("operator-on-screens-message").waitFor();
    await desk.getByTestId("operator-mode-simple").click();
    await desk.getByTestId("operator-left-on").getByText("Wrap up").waitFor();
    await desk.getByTestId("operator-bring-back").click();
    await desk.getByTestId("operator-left-on").waitFor({ state: "detached" });
  });

  await step("Ctrl K in Advanced: a song nobody planned, previewed, on the screens at Enter", async () => {
    await desk.getByTestId("operator-mode-advanced").click();
    await letGo(desk);
    await desk.keyboard.press("Control+k");
    await desk.getByTestId("operator-find-input").fill(`Surprise ${stamp}`);
    await desk.getByTestId("operator-find-preview").getByText("Surprise two").first().waitFor({ timeout: 10000 });
    await on(one.id, 1);
    await desk.keyboard.press("Enter");
    await tv.getByText("Surprise one").first().waitFor({ timeout: 10000 });
    await desk.getByTestId("operator-find-input").waitFor({ state: "detached" });
    await desk.getByTestId("operator-unplanned").waitFor();
    const items = await itemsOf();
    if (items.length !== 4 || !items[1].unplanned) throw new Error(`the set: ${JSON.stringify(items.map((item) => [item.kind, item.unplanned]))}`);
  });

  await step("Back to the set: the very slide it was left on, and the song is out of the set", async () => {
    await desk.getByTestId("operator-back-to-set").click();
    await on(one.id, 1);
    await desk.getByTestId("operator-back-to-set").waitFor({ state: "detached" });
    await desk.getByTestId("operator-rundown-item").filter({ hasText: `Surprise ${stamp}` }).waitFor({ state: "detached", timeout: 10000 });
    if ((await itemsOf()).length !== 3) throw new Error("still in the set");
  });

  await step("found from the sidebar's Songs: only looked at; past its last slide, Next is back in the set; kept, it stays", async () => {
    const panel = await operatorTool(desk, "songs");
    await panel.getByTestId("operator-find-field").fill(`Surprise ${stamp}`);
    await panel.getByTestId("operator-find-result").filter({ hasText: `Surprise ${stamp}` }).first().click();
    await desk.getByTestId("operator-looked").getByText(`Surprise ${stamp}`).waitFor({ timeout: 10000 });
    await on(one.id, 1);
    const added = (await itemsOf()).find((item) => item.unplanned);
    await tile(desk, 1).click();
    await on(added.id, 1);
    await desk.getByTestId("operator-unplanned-keep").click();
    await desk.getByTestId("operator-unplanned").waitFor({ state: "detached", timeout: 10000 });
    await desk.getByTestId("operator-next").click();
    await tv.locator(`[data-testid="screen-showing"]:not([data-item="${added.id}"])`).waitFor({ timeout: 10000 });
    await desk.waitForTimeout(1000);
    if (!(await itemsOf()).some((item) => item.id === added.id)) throw new Error("it was kept, and it's gone");
    await api(leader, "DELETE", `/setlists/${set.id}/items/${added.id}`);
  });

  await step("a screen's template, from its name: drawn on the slide that's on, changed at once, then its own again", async () => {
    await operatorTool(desk, "set");
    await desk.getByTestId("operator-rundown-item").filter({ hasText: `Opening ${stamp}` }).click();
    await desk.getByTestId("operator-looked").getByText(`Opening ${stamp}`).waitFor();
    await tile(desk, 1).click();
    await on(one.id, 1);
    const name = desk.getByTestId("operator-side").getByTestId("operator-screen-template");
    await name.click();
    const list = desk.getByTestId("operator-templates");
    await list.getByTestId("operator-template").first().getByText("Opening two").first().waitFor({ timeout: 10000 });
    const picked = list.locator('[data-testid="operator-template"][aria-pressed="false"]').first();
    const id = await picked.getAttribute("data-template");
    await picked.click();
    await list.getByTestId("operator-template-undo").waitFor({ timeout: 10000 });
    const look = async () => (await api(leader, "GET", `/screens/looks?setlistId=${set.id}`)).screens[0];
    if ((await look()).templates.songs.builtIn !== id || !(await look()).changed) throw new Error(JSON.stringify((await look()).templates));
    await list.getByTestId("operator-template-undo").click();
    await list.getByTestId("operator-template-undo").waitFor({ state: "detached", timeout: 10000 });
    if ((await look()).changed) throw new Error("still changed");
    await desk.keyboard.press("Escape");
  });

  await step("on a phone: one list of the set, a big Next, the timers in a sheet", async () => {
    const phone = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    page = phone;
    await signIn(phone, leader);
    await phone.goto(console);
    await phone.getByTestId("operator-phone").waitFor({ timeout: 15000 });
    const list = phone.getByTestId("operator-phone-list");
    await list.getByText("Opening three").first().waitFor();
    await list.getByText("Closing one").first().waitFor({ state: "attached" });
    await on(one.id, 1);
    await phone.getByTestId("operator-next").click();
    await on(one.id, 2);
    await phone.getByTestId("operator-next").click();
    await on(two.id, 0);
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) throw new Error(`the page scrolls sideways by ${wide}px`);
    await phone.getByTestId("operator-phone-tools").click();
    await phone.getByTestId("operator-tools-sheet").getByTestId("operator-tool-timers").click();
    await phone.getByTestId("operator-tools-sheet").getByTestId("operator-timer").waitFor();
    await phone.keyboard.press("Escape");
    await phone.getByTestId("operator-tools-sheet").waitFor({ state: "detached" });
    await phone.setViewportSize({ width: 844, height: 390 });
    await phone.getByTestId("operator-clicker").waitFor();
    await phone.getByTestId("operator-next").click();
    await on(two.id, 1);
    await phone.context().close();
  });

  await step("on a tablet: an HTML presentation takes the page by itself; Next, its pages by name, back to the running order", async () => {
    const tablet = await open({ viewport: { width: 1180, height: 820 }, hasTouch: true, userAgent: IPAD });
    page = tablet;
    await signIn(tablet, leader);
    await tablet.goto(console);
    await tablet.getByTestId("operator-bar").waitFor({ timeout: 15000 });
    await (await operatorTool(tablet, "set")).getByTestId("operator-rundown-item").filter({ hasText: `Hall ${stamp}` }).click();
    await tablet.getByTestId("operator-looked").getByText(`Hall ${stamp}`).waitFor();
    await tile(tablet, 0).click();
    await tablet.getByTestId("operator-tablet").waitFor({ timeout: 10000 });
    await on(slides.id, 0);
    const html = tablet.getByTestId("operator-tablet").locator('[data-element="html"]').first();
    await html.waitFor();
    const box = await html.boundingBox();
    if (!box || box.width * box.height < 0.6 * 1180 * 820) throw new Error(`the presentation is small: ${JSON.stringify(box)}`);
    await tablet.getByTestId("operator-next").click();
    await on(slides.id, 1);
    await tablet.getByTestId("operator-tablet-pages").click();
    await tablet.getByTestId("operator-tablet-page").nth(2).click();
    await on(slides.id, 2);
    await tablet.getByTestId("operator-tablet-close").click();
    await tablet.getByTestId("operator-bar").waitFor();
    await on(slides.id, 2);
    await tablet.context().close();
  });

  await step("in the Screen app, light or dark from the account's menu, its slides readable either way", async () => {
    page = desk;
    await desk.goto(`${SCREEN}/operate/${set.id}?item=${one.id}`);
    await desk.getByTestId("operator-mode-simple").waitFor({ timeout: 15000 });
    await desk.getByTestId("operator-mode-simple").click();
    await tile(desk, 0).filter({ hasText: "Opening one" }).waitFor();
    for (const theme of ["dark", "light"]) {
      await desk.getByTestId("user-menu").click();
      await desk.getByTestId(`theme-${theme}`).click();
      await desk.keyboard.press("Escape");
      const seen = await desk.evaluate(() => {
        const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const light = (color) => {
          paint.clearRect(0, 0, 1, 1);
          paint.fillStyle = color;
          paint.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).map((one) => (one / 255 <= 0.04045 ? one / 255 / 12.92 : ((one / 255 + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const slide = document.querySelector('[data-testid="operator-slide"]');
        const [ink, tile, page] = [getComputedStyle(slide).color, getComputedStyle(slide).backgroundColor, getComputedStyle(document.querySelector('[data-testid="operator"]')).backgroundColor].map(light);
        return { contrast: (Math.max(ink, tile) + 0.05) / (Math.min(ink, tile) + 0.05), dark: page < 0.2 };
      });
      if (seen.dark !== (theme === "dark") || seen.contrast < 7) throw new Error(`${theme}: ${JSON.stringify(seen)}`);
    }
  });

  await step("a window made as large as the desk's keeps every button of the top bar working", async () => {
    for (const size of [{ width: 700, height: 800 }, { width: 1100, height: 700 }, { width: 1920, height: 1080 }]) {
      await desk.setViewportSize(size);
      for (const mode of ["advanced", "simple"]) {
        await desk.getByTestId(`operator-mode-${mode}`).click({ timeout: 5000 });
        await desk.locator(`[data-testid="operator-mode-${mode}"][aria-pressed="true"]`).waitFor();
      }
    }
    await desk.setViewportSize({ width: 1440, height: 900 });
  });

  await step("one's own song in a team's set: asked first, left out or shared and shown", async () => {
    const team = await api(leader, "POST", "/teams", { name: `Modes team ${stamp}` });
    const teams = await api(leader, "POST", "/setlists", { name: `Modes team set ${stamp}`, teamId: team.id });
    const teamSong = await api(leader, "POST", "/song-versions", { title: `Teams ${stamp}`, language: "en", teamId: team.id, content: "Team one\n", contentFormat: "CHORDPRO" });
    await api(leader, "POST", `/setlists/${teams.id}/items`, { songVersionId: teamSong.id });
    await desk.goto(`${SCREEN}/operate/${teams.id}`);
    const pick = async () => {
      const panel = await operatorTool(desk, "songs");
      await panel.getByTestId("operator-find-field").fill(`Surprise ${stamp}`);
      await panel.getByTestId("operator-find-result").filter({ hasText: `Surprise ${stamp}` }).first().click();
      await desk.getByTestId("operator-access").waitFor();
    };
    await desk.getByTestId("operator-mode-simple").waitFor({ timeout: 15000 });
    await pick();
    await desk.keyboard.press("Escape");
    await desk.getByTestId("operator-access").waitFor({ state: "detached" });
    if ((await api(leader, "GET", `/setlists/${teams.id}`)).items.length !== 1) throw new Error("added without an answer");
    await pick();
    await desk.getByTestId("operator-access-share").click();
    await desk.getByTestId("operator-looked").filter({ hasText: `Surprise ${stamp}` }).waitFor({ timeout: 10000 });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join(" | "));
  });
} finally {
  await browser.close();
  for (const screen of await api(leader, "GET", "/screens")) await api(leader, "DELETE", `/screens/${screen.id}`);
}
finish();

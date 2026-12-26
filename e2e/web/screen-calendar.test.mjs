// A calendar on a screen's template (issue #291), for a screen in a lobby: added in the template editor, it shows its
// team's coming events, in their types' colours, and marks one shown from there; under each type's name, then on one
// line going by along the bottom. A screen with the template shows it with no set, keeps it over a set's presentation
// and in the operator's picture of it, changes as soon as an event does, and keeps its events without a network. Someone without a team isn't offered it.
// In Plan, a type of event's form sets its colour. No page errors.
import { chromium } from "playwright";
import { PLANIVERSE, SCREEN, WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const maker = await user("Screen calendar");
const alone = await user("Screen calendar alone");
const church = await api(maker, "POST", "/teams", { name: `Lobby church ${stamp}` });
const service = await api(maker, "POST", `/teams/${church.id}/event-types`, { name: "Service", onScreens: true, color: "sky" });
const youth = await api(maker, "POST", `/teams/${church.id}/event-types`, { name: "Youth", onScreens: true, color: "orange" });
const event = (title, days, fields = {}) => api(maker, "POST", `/teams/${church.id}/events`, { title, date: plus(days), startTime: "18:30", durationMinutes: 60, timeZone: "UTC", ...fields });
const quiz = await event("Quiz night", 1, { onScreens: true, typeId: youth.id, place: "The hall" });
await event("Carols", 2, { onScreens: true, typeId: service.id });
await event("Budget", 3);
const name = `Lobby ${stamp}`;

const same = (what, is, wanted) => {
  if (JSON.stringify(is) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(is)}, not ${JSON.stringify(wanted)}`);
};
async function until(what, read, wanted, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const is = await read();
    if (JSON.stringify(is) === JSON.stringify(wanted)) return;
    if (Date.now() > end) same(what, is, wanted);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
/** The events a calendar shows, once each: a line going by has them twice. */
const titles = (where) => where.getByTestId("calendar-event").evaluateAll((all) => all.filter((one) => !one.closest("[data-again]")).map((one) => one.querySelector(".font-semibold").textContent));

const browser = await chromium.launch();
try {
  const errors = [];
  const open = async (size) => {
    const opened = await (await browser.newContext({ viewport: size, timezoneId: "UTC" })).newPage();
    opened.setDefaultTimeout(10_000);
    opened.on("pageerror", (error) => errors.push(error.message));
    return opened;
  };
  const desk = await open({ width: 1440, height: 1000 });
  const tv = await open({ width: 1280, height: 720 });
  const editor = desk.getByTestId("theme-editor");
  const preview = editor.getByTestId("theme-preview");
  const edit = async (card) => {
    await card.click();
    await editor.waitFor();
    await editor.getByTestId("theme-tab-widgets").click();
  };
  let theme;
  page = desk;

  await step("added to a template: its team's events, in their types' colours", async () => {
    await signIn(desk, maker);
    await desk.goto(`${WEB}/screens?tab=templates`);
    await desk.waitForLoadState("networkidle");
    await edit(desk.getByTestId("builtin-theme-stage-display").getByTestId("customize-theme"));
    await editor.locator('[data-testid="theme-widget-add"] option[value="calendar"]').waitFor({ state: "attached" });
    await editor.getByTestId("theme-widget-add").selectOption("calendar");
    await until("events", () => titles(preview), ["Quiz night", "Carols"]);
    same("whose", await editor.getByTestId("calendar-whose").inputValue(), `team:${church.id}`);
    same("colours", await preview.getByTestId("calendar-event").evaluateAll((all) => all.map((one) => one.dataset.color)), ["orange", "sky"]);
  });

  await step("an event it leaves out is shown from there", async () => {
    await editor.getByTestId("calendar-left-out").getByRole("button", { name: "Show Budget on screens" }).click();
    await until("events", () => titles(preview), ["Quiz night", "Carols", "Budget"]);
  });

  await step("under each type of event, those without one last", async () => {
    await editor.getByTestId("calendar-by-type").check();
    await until("types", () => preview.getByTestId("calendar-type-group").evaluateAll((all) => all.map((one) => one.dataset.type)), ["Youth", "Service", ""]);
    await preview.getByText("Other events").waitFor();
  });

  await step("one line going by, along the bottom; saved", async () => {
    await editor.getByTestId("calendar-layout").selectOption("ticker");
    await preview.locator('[data-layout="ticker"]').waitFor();
    same("place", await editor.locator('[data-testid="grid-widget-calendar"]').getAttribute("data-place"), "0,11,12,1");
    await editor.getByLabel("Name").fill(name);
    await editor.getByTestId("theme-save").click();
    await desk.getByTestId(`saved-theme-${name}`).waitFor();
    theme = (await api(maker, "GET", "/screen-themes")).find((one) => one.name === name);
    same("kept", theme.theme.grid.widgets.find((one) => one.kind === "calendar").options.calendar, { teamId: church.id, layout: "ticker", byType: true });
  });

  await step("on a screen without a set: the line goes by", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Lobby ${stamp}`, mode: "LYRICS", setMode: "DAY", themeId: theme.id });
    await until("events", () => titles(tv), ["Quiz night", "Carols", "Budget"], 15_000);
    const at = () => tv.locator(".calendar-ticker").evaluate((line) => line.getBoundingClientRect().left);
    const before = await at();
    await tv.waitForTimeout(700);
    if (!((await at()) < before)) throw new Error("the line stands still");
  });

  await step("it changes as soon as an event does", async () => {
    // Well before its next look by itself, two minutes on.
    await api(maker, "PATCH", `/teams/${church.id}/events/${quiz.id}`, { title: "Bake-off" });
    await until("renamed", () => titles(tv), ["Bake-off", "Carols", "Budget"], 8000);
    await api(maker, "PATCH", `/teams/${church.id}/event-types/${youth.id}`, { color: "green" });
    await until("coloured", () => tv.locator(".calendar-ticker [data-color]").first().getAttribute("data-color"), "green", 8000);
    await event("Lunch", 4, { onScreens: true });
    await until("added", () => titles(tv), ["Bake-off", "Carols", "Budget", "Lunch"], 8000);
    await api(maker, "PATCH", `/teams/${church.id}/events/${quiz.id}`, { onScreens: false });
    await until("no longer shown", () => titles(tv), ["Carols", "Budget", "Lunch"], 8000);
  });

  await step("around a set's song, and in the operator's picture of the screen", async () => {
    const song = await api(maker, "POST", "/song-versions", { title: `Carol ${stamp}`, language: "en", artists: ["Someone"], content: "{key: G}\n{start_of_verse}\nJoy to the world\n{end_of_verse}\n", contentFormat: "CHORDPRO" });
    const set = await api(maker, "POST", "/setlists", { name: `Service ${stamp}`, teamId: church.id });
    await api(maker, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
    const screen = (await api(maker, "GET", "/screens")).find((one) => one.name === `Lobby ${stamp}`);
    await api(maker, "PATCH", `/screens/${screen.id}`, { setMode: "FIXED", setlistId: set.id });
    const looks = await api(maker, "GET", `/screens/looks?setlistId=${set.id}`);
    same("the console's", Object.values(looks.calendars).map((all) => all.map((one) => one.title)), [["Carols", "Budget", "Lunch"]]);
    await until("the screen's", () => titles(tv), ["Carols", "Budget", "Lunch"]);
  });

  await step("reloaded without a network, the screen keeps the events it had", async () => {
    await tv.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15_000 });
    await tv.context().setOffline(true);
    await tv.reload();
    await until("kept", () => titles(tv), ["Carols", "Budget", "Lunch"], 15_000);
    await tv.context().setOffline(false);
  });

  await step("the Widgets tab shows what it looks like; someone without a team isn't offered it", async () => {
    page = desk;
    await desk.goto(`${WEB}/screens?tab=widgets`);
    await until("made up", () => titles(desk.getByTestId("widget-calendar").first()), ["Prayer evening", "Youth group", "Sunday service", "Carol concert"]);
    const other = await open({ width: 1440, height: 1000 });
    page = other;
    await signIn(other, alone);
    await other.goto(`${WEB}/screens?tab=templates`);
    await other.getByTestId("builtin-theme-stage-display").getByTestId("customize-theme").click();
    await other.getByTestId("theme-tab-widgets").click();
    await other.waitForLoadState("networkidle");
    same("offered", await other.locator('[data-testid="theme-widget-add"] option[value="calendar"]').count(), 0);
    await other.context().close();
  });

  await step("in Plan, a type of event has a colour", async () => {
    page = desk;
    await desk.goto(`${PLANIVERSE}/calendar?of=${encodeURIComponent(`team:${church.id}`)}`);
    await desk.waitForLoadState("networkidle");
    await desk.getByTestId("calendar-tab-types").click();
    await desk.locator('[data-event-type="Service"]').getByTestId("event-type-edit").click();
    const dialog = desk.getByTestId("event-type-dialog");
    same("its colour", await dialog.getByTestId("event-type-color").inputValue(), "sky");
    await dialog.getByTestId("event-type-color").selectOption({ label: "Violet" });
    await dialog.getByTestId("event-type-save").click();
    await dialog.waitFor({ state: "detached" });
    same("stored", sql(`select color from "TeamEventType" where id='${service.id}'`), "violet");
  });

  await step("no page errors", async () => same("errors", errors, []));
} finally {
  await browser.close();
}
finish();

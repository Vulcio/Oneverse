// A calendar on a slide (issue #650), from the editor's Widgets menu: it starts with the presentation's own team, says
// which events aren't shown on screens and marks one from there; its sub-teams, its type, its days and its look are
// chosen in the panel; played and on the public link it shows the same, and it's words in a PowerPoint. In Plan, an
// event's form and a type's say whether it's shown on screens. No page errors.
import { strFromU8, unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { PLANIVERSE, SLIDES, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const maker = await user("Deck calendar");
const youth = await api(maker, "POST", "/teams", { name: `Youth ${stamp}` });
const kids = await api(maker, "POST", "/teams", { name: `Kids ${stamp}` });
sql(`update "Team" set "parentId"='${youth.id}' where id='${kids.id}'`);
const type = await api(maker, "POST", `/teams/${youth.id}/event-types`, { name: "Outing" });
await api(maker, "POST", `/teams/${youth.id}/event-types`, { name: "Open evening", onScreens: true });
const event = (team, title, days, fields = {}) => api(maker, "POST", `/teams/${team.id}/events`, { title, date: plus(days), startTime: "18:30", durationMinutes: 60, timeZone: "UTC", ...fields });
await event(youth, "Youth night", 1, { onScreens: true, place: "The hall" });
await event(youth, "Hike", 2, { typeId: type.id });
await event(kids, "Kids party", 3, { onScreens: true });
const deck = await api(maker, "POST", "/decks", { name: `Notices ${stamp}`, teamId: youth.id });
await api(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_a", background: { color: "#203040" }, elements: [] }] } });

const same = (what, is, wanted) => {
  if (JSON.stringify(is) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(is)}, not ${JSON.stringify(wanted)}`);
};
async function until(what, read, wanted, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const is = await read();
    if (JSON.stringify(is) === JSON.stringify(wanted)) return;
    if (Date.now() > end) same(what, is, wanted);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true, timezoneId: "UTC" });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const titles = (where) => where.getByTestId("calendar-event").evaluateAll((all) => all.map((one) => one.querySelector(".font-semibold").textContent));
  const stage = page.getByTestId("deck-stage");
  const stored = async () => (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements[0]?.options.calendar;

  await step("the Widgets menu puts the presentation's team's calendar on the slide", async () => {
    await signIn(page, maker);
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("insert-widgets").click();
    await page.getByTestId("insert-widget-calendar").click();
    await page.getByTestId("calendar-options").waitFor();
    await until("shown", () => titles(stage), ["Youth night"]);
    same("whose", await page.getByTestId("calendar-whose").inputValue(), `team:${youth.id}`);
    await stage.getByText("The hall").waitFor();
    await stage.getByText("18:30").waitFor();
  });

  await step("an event it leaves out is shown on screens from there", async () => {
    const left = page.getByTestId("calendar-left-out");
    await left.getByText("1 event isn't shown on screens").waitFor();
    await left.locator('[data-event="Hike"]').getByRole("button", { name: "Show Hike on screens" }).click();
    await until("shown", () => titles(stage), ["Youth night", "Hike"]);
    await left.waitFor({ state: "detached" });
  });

  await step("its sub-teams', only a type's, fewer days: each chosen in the panel", async () => {
    await page.getByTestId("calendar-sub-teams").check();
    await until("with sub-teams", () => titles(stage), ["Youth night", "Hike", "Kids party"]);
    await page.getByTestId("calendar-teams").check();
    await stage.getByText(kids.name).waitFor();
    await page.getByTestId("calendar-types").getByLabel("Outing").check();
    await until("a type's", () => titles(stage), ["Hike"]);
    await page.getByTestId("calendar-types").getByLabel("Outing").uncheck();
    await page.getByTestId("calendar-when").selectOption("days");
    await page.getByTestId("calendar-days").fill("3");
    await until("three days", () => titles(stage), ["Youth night", "Hike"]);
    await page.getByTestId("calendar-when").selectOption("upcoming");
    await page.getByTestId("calendar-count").fill("1");
    await until("one", () => titles(stage), ["Youth night"]);
    await page.getByTestId("calendar-count").fill("5");
    await page.getByTestId("calendar-times").uncheck();
    await stage.getByText("18:30").first().waitFor({ state: "detached" });
    await until("saved", stored, { teamId: youth.id, subTeams: true, when: "upcoming", days: 3, count: 5, hideTimes: true, showTeams: true });
  });

  await step("a week in seven columns", async () => {
    await page.getByTestId("calendar-layout").selectOption("week");
    const week = stage.locator('[data-layout="week"]');
    await week.waitFor();
    same("days", await week.locator("[data-date]").count(), 7);
    same("choices", await page.getByTestId("calendar-when").locator("option").allInnerTexts(), ["This week", "Next week"]);
    await page.getByTestId("calendar-layout").selectOption("list");
    await until("saved", async () => (await stored()).layout, undefined);
  });

  await step("on the public link, the same", async () => {
    const { link } = await api(maker, "PUT", `/decks/${deck.id}/link`, {});
    const visitor = await (await browser.newContext({ viewport: { width: 1200, height: 800 }, timezoneId: "UTC" })).newPage();
    visitor.on("pageerror", (error) => errors.push(error.message));
    await visitor.goto(`${SLIDES}/view/${link.token}`);
    await until("shown", () => titles(visitor.getByTestId("public-deck-stage")), ["Youth night", "Hike", "Kids party"]);
    await visitor.context().close();
  });

  await step("in a PowerPoint, a line an event", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    const slide = strFromU8(unzipSync(readFileSync(await download.path()))["ppt/slides/slide1.xml"]);
    for (const title of ["Youth night", "Hike", "Kids party"]) if (!slide.includes(title)) throw new Error(`no ${title} in the PowerPoint`);
  });

  await step("in Plan, an event's form says whether it's shown on screens, and a type's sets it", async () => {
    await page.goto(`${PLANIVERSE}/calendar?of=${encodeURIComponent(`team:${youth.id}`)}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("calendar-new-event").click();
    const dialog = page.getByTestId("event-dialog");
    same("off at first", await dialog.getByTestId("event-on-screens").isChecked(), false);
    await dialog.getByTestId("event-type").selectOption({ label: "Open evening" });
    same("as its type says", await dialog.getByTestId("event-on-screens").isChecked(), true);
    await dialog.getByLabel("Title").fill("Picnic");
    await dialog.getByRole("button", { name: "Save event" }).click();
    await dialog.waitFor({ state: "detached" });
    same("stored", sql(`select "onScreens" from "TeamEvent" where title='Picnic' and "teamId"='${youth.id}'`), "t");
  });

  await step("no page errors", async () => same("errors", errors, []));
} finally {
  await browser.close();
}
finish();

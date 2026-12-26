// An event's picture (issue #947), chosen in Plan by its admins on the event's page - a photo from the device, every
// date's or one date's own, or one of Media's - and an event type's in its form. In a template's calendar: small ones
// beside a list's events, then one event at a time with its picture large. A paired screen goes through them by the
// clock, follows a new picture at once, and keeps them without a network. No page errors.
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { API, PLANIVERSE, SCREEN, WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
// From when it starts, so a run over midnight keeps its dates.
const started = Date.now();
const plus = (days) => new Date(started + days * 86400000).toISOString().slice(0, 10);
const tmp = mkdtempSync("/tmp/event-pictures-web-");
const picture = (color) => {
  const to = `${tmp}/${color}.png`;
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=${color}:size=800x450`, "-vf", `drawbox=x=${stamp % 700}:y=${stamp % 400}:w=20:h=20:color=white:t=fill`, "-frames:v", "1", to]);
  return to;
};
const maker = await user("Picture maker");
const member = await user("Picture seer");
const church = await api(maker, "POST", "/teams", { name: `Poster church ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmwp${stamp}', '${church.id}', '${member.id}', 'MEMBER', now(), now())`);
const youth = await api(maker, "POST", `/teams/${church.id}/event-types`, { name: "Youth", onScreens: true, color: "orange" });
const event = (title, days, fields = {}) => api(maker, "POST", `/teams/${church.id}/events`, { title, date: plus(days), startTime: "18:30", durationMinutes: 60, timeZone: "UTC", onScreens: true, ...fields });
const carols = await event("Carols", 1, { place: "The hall", repeat: { everyWeeks: 1, until: plus(8) } });
await event("Quiz night", 2, { typeId: youth.id });
const name = `Posters ${stamp}`;

const same = (what, is, wanted) => {
  if (JSON.stringify(is) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(is)}, not ${JSON.stringify(wanted)}`);
};
async function until(what, read, wanted, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const is = await read();
    if (JSON.stringify(is) === JSON.stringify(wanted)) return;
    if (Date.now() > end) same(what, is, wanted);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
}
/** Each event a calendar shows, and whether its picture is drawn. */
const shown = (where) => where.getByTestId("calendar-event").evaluateAll((all) => all.map((one) => `${(one.querySelector("p.font-semibold") ?? one.querySelector(".font-semibold")).textContent}: ${(one.querySelector("img")?.naturalWidth ?? 0) > 0}`));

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
  page = desk;
  const card = desk.getByTestId("event-date-picture");
  const dialog = desk.getByTestId("event-picture-dialog");
  const visit = async (days) => {
    await desk.goto(`${PLANIVERSE}/events/${carols.id}/${plus(days)}`);
    await card.waitFor();
    await desk.waitForLoadState("networkidle");
  };

  await step("on an event's page: a photo for every date", async () => {
    await signIn(desk, maker);
    await visit(1);
    await card.getByRole("button", { name: "Add a picture" }).click();
    same("for", await dialog.getByTestId("event-picture-whose").inputValue(), "whole");
    await dialog.getByTestId("picture-file").setInputFiles(picture("blue"));
    await dialog.getByTestId("picture-shown").waitFor();
    await dialog.getByTestId("event-picture-done").click();
    await until("drawn", () => card.locator("img").evaluate((img) => img.naturalWidth), 800);
  });

  await step("another for one date, from Media", async () => {
    const form = new FormData();
    form.append("file", new Blob([readFileSync(picture("green"))], { type: "image/png" }), "Choir.png");
    await fetch(`${API}/media?teamId=${church.id}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
    await visit(8);
    same("from its event", await card.getAttribute("data-from"), "event");
    await card.getByRole("button", { name: "Change picture" }).click();
    await dialog.getByTestId("event-picture-whose").selectOption("date");
    await dialog.getByText("It shows the picture of all the events.").waitFor();
    await dialog.getByTestId("picture-from-media").click();
    await desk.getByTestId("picture-media-dialog").locator('[data-testid="media-picker-item"][data-name="Choir"]').click();
    await dialog.getByTestId("picture-shown").waitFor();
    await dialog.getByTestId("event-picture-done").click();
    await until("its own", () => card.getAttribute("data-from"), "date");
    await visit(1);
    same("the other date", await card.getAttribute("data-from"), "event");
  });

  await step("a type of event's, in its form", async () => {
    await desk.goto(`${PLANIVERSE}/calendar?of=${encodeURIComponent(`team:${church.id}`)}`);
    await desk.waitForLoadState("networkidle");
    await desk.getByTestId("calendar-tab-types").click();
    await desk.locator('[data-event-type="Youth"]').getByTestId("event-type-edit").click();
    const form = desk.getByTestId("event-type-dialog");
    await form.getByTestId("picture-file").setInputFiles(picture("orange"));
    await form.getByTestId("picture-shown").waitFor();
    await form.getByTestId("event-type-save").click();
    await form.waitFor({ state: "detached" });
    same("kept", !!(await api(maker, "GET", `/teams/${church.id}/event-types`))[0].picture, true);
  });

  await step("a member sees it, with nothing to change", async () => {
    page = await open({ width: 390, height: 800 });
    await signIn(page, member);
    await page.goto(`${PLANIVERSE}/events/${carols.id}/${plus(1)}`);
    await page.getByTestId("event-date-picture").locator("img").waitFor();
    same("button", await page.getByTestId("event-date-picture-change").count(), 0);
    same("wider than the phone", await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.context().close();
  });

  await step("in a template: small pictures in a list, then one event at a time; saved", async () => {
    page = desk;
    const editor = desk.getByTestId("theme-editor");
    const preview = editor.getByTestId("theme-preview");
    await desk.goto(`${WEB}/screens?tab=templates`);
    await desk.waitForLoadState("networkidle");
    await desk.getByTestId("builtin-theme-stage-display").getByTestId("customize-theme").click();
    await editor.getByTestId("theme-tab-widgets").click();
    await editor.locator('[data-testid="theme-widget-add"] option[value="calendar"]').waitFor({ state: "attached" });
    await editor.getByTestId("theme-widget-add").selectOption("calendar");
    await until("no pictures unless asked", () => shown(preview), ["Carols: false", "Quiz night: false", "Carols: false"]);
    await editor.getByTestId("calendar-pictures").check();
    await until("pictures", () => shown(preview), ["Carols: true", "Quiz night: true", "Carols: true"]);
    await editor.getByTestId("calendar-layout").selectOption("one");
    await editor.getByTestId("calendar-seconds").fill("3");
    await preview.locator('[data-layout="one"]').waitFor();
    await editor.getByLabel("Name").fill(name);
    await editor.getByTestId("theme-save").click();
    await desk.getByTestId(`saved-theme-${name}`).waitFor();
  });

  const turns = async () => {
    const seen = new Set();
    const end = Date.now() + 14_000;
    while (Date.now() < end && seen.size < 2) {
      for (const one of await shown(tv)) if (one.endsWith("true")) seen.add(one);
      await tv.waitForTimeout(200);
    }
    return [...seen].sort();
  };
  await step("a screen shows them in turn, each with its picture", async () => {
    page = tv;
    const theme = (await api(maker, "GET", "/screen-themes")).find((one) => one.name === name);
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name, mode: "LYRICS", setMode: "DAY", themeId: theme.id });
    await tv.locator('[data-layout="one"]').waitFor({ timeout: 15_000 });
    same("turns", await turns(), ["Carols: true", "Quiz night: true"]);
  });

  await step("a new picture is there at once; kept without a network", async () => {
    await tv.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 15_000 });
    const { picture: before } = await api(maker, "GET", `/event-dates/${carols.id}/${plus(1)}/picture`);
    await api(maker, "DELETE", `/event-dates/${carols.id}/${plus(1)}/picture?whole=true`);
    await until("gone", async () => (await tv.locator(`img[src="${before.large}"]`).count()) === 0, true, 8000);
    const form = new FormData();
    form.append("file", new Blob([readFileSync(picture("purple"))], { type: "image/png" }), "New.png");
    const { picture: now } = await (await fetch(`${API}/event-dates/${carols.id}/${plus(1)}/picture?whole=true`, { method: "PUT", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form })).json();
    await tv.locator(`img[src="${now.large}"]`).first().waitFor({ state: "attached", timeout: 10_000 });
    await until("all kept", () => tv.evaluate(async () => (await (await caches.open("oneverse-screen-pictures")).keys()).length >= 3), true, 14_000);
    await tv.context().setOffline(true);
    await tv.reload();
    await tv.locator('[data-layout="one"]').waitFor({ timeout: 15_000 });
    same("turns", await turns(), ["Carols: true", "Quiz night: true"]);
    await tv.context().setOffline(false);
  });

  await step("no page errors", async () => same("errors", errors, []));
} finally {
  await browser.close();
}
finish();

// Switching with one person, and asking about empty places (issue #950), in
// the browser: Ana offers Ben her date for his from its page; he accepts on
// his; a team's admin turns on asking about its empty places.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Switch web admin");
const ana = await user("Ana Switch");
const ben = await user("Ben Switch");
for (const who of [ana, ben]) sql(`update "User" set instruments='{DRUMS}' where id='${who.id}'`);
const team = await api(admin, "POST", "/teams", { name: `Switch web ${stamp}` });
[ana, ben].forEach((who, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmws${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`));
const plus = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const [first, second] = [plus(3), plus(10)];
const event = await api(admin, "POST", `/teams/${team.id}/events`, { title: "Morning service", date: first, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1, until: plus(30) }, parts: [{ part: "DRUMS", count: 1 }] });
for (const [date, who] of [[first, ana], [second, ben]]) {
  const place = await api(admin, "POST", `/teams/${team.id}/events/${event.id}/dates/${date}/lineup`, { userId: who.id, part: "DRUMS" });
  await api(who, "PUT", `/teams/${team.id}/events/${event.id}/dates/${date}/lineup/${place.id}/response`, { status: "ACCEPTED" });
}
const shot = (name) => (process.env.SHOTS ? page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : undefined);
const as = async (who) => {
  await page.context().clearCookies();
  await signIn(page, who);
};

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, timezoneId: "UTC" });

  await step("Ana offers Ben her date for his, with a note", async () => {
    await signIn(page, ana);
    await page.goto(`${PLANIVERSE}/events/${event.id}/${first}`);
    await page.getByTestId("lineup-switch").click();
    const dialog = page.getByTestId("switch-dialog");
    await dialog.getByTestId("switch-person").selectOption(ben.id);
    // His date is picked for her; "Nothing" is there too.
    if ((await dialog.getByTestId("switch-return").count()) !== 2 || !(await dialog.getByTestId("switch-return").first().isChecked())) throw new Error("his date isn't the one picked");
    await dialog.getByTestId("switch-note").fill("I'm at a wedding");
    await shot("switch-dialog");
    await dialog.getByTestId("switch-send").click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByTestId("lineup-switch-offered").getByText("Offered to Ben Switch").waitFor();
    await shot("switch-offered");
  });

  await step("Ben accepts from the date's page: he's on it", async () => {
    await as(ben);
    await page.goto(`${PLANIVERSE}/events/${event.id}/${first}`);
    const offer = page.getByTestId("switch-offer");
    await offer.getByText("Ana Switch offers you Drums, for yours on").waitFor();
    await offer.getByText('"I\'m at a wedding"').waitFor();
    await shot("switch-offer");
    await offer.getByTestId("switch-accept").click();
    await offer.waitFor({ state: "detached" });
    await page.getByTestId("lineup-switch").waitFor();
  });

  await step("Ana has his date instead, on My calendar", async () => {
    await as(ana);
    await page.goto(`${PLANIVERSE}/calendar?of=me`);
    await page.locator(`[data-event-date="${second}"]`).first().getByTestId("lineup-switch").waitFor();
    if (await page.locator(`[data-event-date="${first}"]`).first().getByTestId("lineup-switch").count()) throw new Error("she's still on the first date");
  });

  await step("the admin turns on asking about empty places, from 4 weeks before", async () => {
    await as(admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    const setting = page.getByTestId("calendar-empty-places");
    await setting.click();
    const weeks = page.getByTestId("calendar-empty-places-weeks");
    await weeks.selectOption("4");
    await page.waitForFunction(() => !document.querySelector("[data-testid=calendar-empty-places-weeks]").disabled);
    await weeks.scrollIntoViewIfNeeded();
    await shot("empty-places-setting");
    await page.reload();
    await weeks.waitFor();
    if ((await weeks.inputValue()) !== "4") throw new Error("not kept");
  });
} finally {
  await browser.close();
}
finish();

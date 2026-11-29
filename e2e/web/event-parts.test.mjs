// The parts an event needs, in the browser (issue #235, phase 7): an admin
// adds them in the event's dialog, in its team's line (issue #605) -
// instruments, a new position of the team's - the calendar shows the admins
// what's short, and Who can play lists them by part.
import { chromium } from "playwright";
import { PLANIVERSE, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Parts web admin");
const drummer = await user("Parts web drummer");
sql(`update "User" set instruments='{DRUMS}' where id='${drummer.id}'`);
const team = await api(admin, "POST", "/teams", { name: `Parts web ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmpw${stamp}', '${team.id}', '${drummer.id}', 'MEMBER', now(), now())`);
const plus = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const first = plus(3);
const event = await api(admin, "POST", `/teams/${team.id}/events`, { title: "Morning service", date: first, startTime: "10:00", timeZone: "UTC" });
await api(drummer, "PUT", `/teams/${team.id}/events/${event.id}/dates/${first}/answer`, { answer: "AVAILABLE" });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  const row = () => page.locator(`[data-event-date="${first}"]`).first();

  await step("the event's dialog: drums, bass, and a new position of the team's", async () => {
    await signIn(page, admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    await row().getByRole("button", { name: /actions$/ }).click();
    await page.getByTestId("calendar-edit-event").click();
    const parts = page.getByTestId("event-team-positions");
    if ((await parts.getByTestId("event-team-ask").locator('option[value="SOUND_ENGINEER"]').count()) > 0) throw new Error("a role is offered");
    await parts.getByTestId("event-team-ask").selectOption("DRUMS");
    await parts.getByTestId("event-team-ask").selectOption("BASS_GUITAR");
    await parts.getByTestId("event-team-ask").selectOption("__new");
    await parts.getByTestId("event-team-new-position").fill("Slides");
    await parts.getByTestId("event-team-new-position-add").click();
    await parts.locator('[data-part^="position:"]').waitFor();
    await parts.locator('[data-part="DRUMS"]').getByRole("button", { name: "Drums +" }).click();
    await page.getByRole("button", { name: "Save event" }).click();
    await page.getByTestId("event-dialog").waitFor({ state: "detached" });
    const saved = await api(admin, "GET", `/teams/${team.id}/events/${event.id}`);
    const shown = saved.parts.map((part) => `${part.part ?? part.name}×${part.count}`).join();
    if (shown !== "DRUMS×2,BASS_GUITAR×1,Slides×1" || !saved.parts[2].position) throw new Error(JSON.stringify(saved.parts));
  });

  await step("the calendar shows what's short", async () => {
    await row().getByTestId("calendar-short").getByText(/Short: .*Bass guitar/).waitFor();
  });

  await step("Who can play, by part", async () => {
    await row().getByTestId("calendar-answers").click();
    const byPart = page.getByTestId("answers-by-part");
    await byPart.locator('[data-part="DRUMS"]').getByText("✓ Parts web drummer").waitFor();
    await byPart.locator('[data-part="BASS_GUITAR"]').getByText("No one signed up yet").waitFor();
  });
} finally {
  await browser.close();
}
finish();

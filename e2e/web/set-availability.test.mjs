// Who can play, on the set's page (issue #520): a member answering
// Available picks the parts they'd like to play; the admin opening the
// date's set sees the answers grouped (Available, If needed, Not
// available, No reply) with each person's wishes, and who leads the team
// that date (issue #605), who edits the set there too. The admin chooses
// that leader right there (issue #627), and can take them off.
import { chromium } from "playwright";
import { WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const shots = process.env.E2E_SHOTS;
const admin = await user("Sam Admin");
const member = await user("Lou Drums");
const leader = await user("Ana Leader");
const away = await user("Max Bass");
const quiet = await user("Zoe Keys");
sql(`update "User" set instruments='{DRUMS,PIANO}' where id='${member.id}'`);
sql(`update "User" set instruments='{LEAD_VOCALS}' where id='${leader.id}'`);
const team = await api(admin, "POST", "/teams", { name: `Who plays ${stamp}` });
[member, leader, away, quiet].forEach((who, n) =>
  sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmwp${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`),
);
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const event = await api(admin, "POST", `/teams/${team.id}/events`, {
  title: "Sunday service",
  date,
  startTime: "10:00",
  timeZone: "UTC",
  parts: [{ part: "LEAD_VOCALS", count: 1 }, { part: "DRUMS", count: 1 }],
});
const base = `/teams/${team.id}/events/${event.id}/dates/${date}`;
await api(leader, "PUT", `${base}/answer`, { answer: "AVAILABLE", wishes: ["LEAD_VOCALS"] });
await api(away, "PUT", `${base}/answer`, { answer: "UNAVAILABLE", note: "Away that weekend" });
await api(admin, "PUT", `${base}/answer`, { answer: "IF_NEEDED" });
const { setlistId } = await api(admin, "POST", `${base}/set`);

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC", deviceScaleFactor: shots ? 2 : 1 });
  const row = page.locator(`[data-event-date="${date}"]`).first();

  await step("a member joins with what they'd like to play: the piano, an extra", async () => {
    await signIn(page, member);
    await page.goto(`${WEB}/teams/${team.id}`);
    await row.getByTestId("team-answer-join").click();
    await page.getByTestId("team-join").locator("[data-join-part=PIANO]").click();
    if (shots) await page.screenshot({ path: `${shots}/answer-roles.png` });
    await page.getByTestId("team-join-confirm").click();
    await row.locator("[data-standing=JOINED]").getByTestId("team-answer-summary").getByText("Piano").waitFor();
  });

  await step("the admin opens the date's set: who can play, grouped, with what each would like", async () => {
    await page.context().clearCookies();
    await signIn(page, admin);
    await page.goto(`${WEB}/sets/${setlistId}`);
    const card = page.getByTestId("set-availability");
    await card.waitFor();
    await card.locator(`[data-group="AVAILABLE"] [data-member="${member.id}"] [data-wish="PIANO"]`).waitFor();
    await card.locator(`[data-group="AVAILABLE"] [data-member="${leader.id}"] [data-wish="LEAD_VOCALS"]`).waitFor();
    await card.locator(`[data-group="IF_NEEDED"] [data-member="${admin.id}"]`).waitFor();
    await card.locator(`[data-group="UNAVAILABLE"] [data-member="${away.id}"]`).getByText("Away that weekend").waitFor();
    await card.locator('[data-group="NONE"]').getByText("Zoe Keys").waitFor();
    await card.locator('[data-leading="LEAD"]').getByText(`Who plays ${stamp} · leads`).waitFor();
    await card.locator('[data-leading="LEAD"]').getByText("No one yet").waitFor();
    if (shots) await card.screenshot({ path: `${shots}/set-who-can-play.png` });
  });

  await step("the admin chooses the date's leader on the set's page, takes them off, and puts them on without asking", async () => {
    const lead = page.getByTestId("set-availability").locator('[data-leading="LEAD"]');
    await lead.getByTestId("set-leader-choose").selectOption(leader.id);
    await lead.locator(`[data-leader="${leader.id}"]`).getByText("Asked").waitFor();
    await lead.getByTestId("set-leader-choose").waitFor({ state: "detached" });
    await lead.locator(`[data-leader="${leader.id}"]`).getByTestId("set-leader-remove").click();
    await lead.locator(`[data-leader="${leader.id}"]`).waitFor({ state: "detached" });
    await lead.getByTestId("set-leader-without-asking").check();
    await lead.getByTestId("set-leader-choose").selectOption(leader.id);
    await lead.locator(`[data-leader="${leader.id}"]`).waitFor();
    const seen = await api(admin, "GET", `/setlists/${setlistId}/availability`);
    check("Ana leads, once, accepted without being asked", seen.lineup.filter((one) => one.partKey === "LEAD" && one.status !== "DECLINED").map((one) => `${one.userId}:${one.status}`).join() === `${leader.id}:ACCEPTED`, JSON.stringify(seen.lineup));
    if (await lead.locator(`[data-leader="${leader.id}"]`).getByText("Asked").count()) throw new Error("still shown as asked");
  });

  await step("the date's leader edits the set, without deleting it", async () => {
    await page.context().clearCookies();
    await signIn(page, leader);
    await page.goto(`${WEB}/sets/${setlistId}`);
    const card = page.getByTestId("set-availability");
    await card.locator('[data-leading="LEAD"]').getByText(`Who plays ${stamp} · leads: Ana Leader`).waitFor();
    await page.getByText("Add songs").first().waitFor();
    if (await page.getByRole("button", { name: "Delete set" }).count()) throw new Error("the date's leader can delete the set");
    if (shots) await page.screenshot({ path: `${shots}/leader-set-page.png` });
  });
} finally {
  await browser.close();
}
await finish();

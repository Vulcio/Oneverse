// Teams lead their events (issue #605). In an event's dialog the team has a
// line - its leaders, supervised or not, how many people it takes, the
// positions it asks for - kept when saved. Under a date, each member answers
// for the team on its own line: Lead takes the leading place, Join says
// they're there with a position (asked, or an extra they play) or none,
// If needed, and Can't, which asks before leaving one's places. Once
// answered the line folds to the answer, with Change. A full team takes
// nobody else. The same on a phone. Under the line, everyone in the team sees
// who joined without a position and who can if needed (issue #1079). When joining waits for confirmation
// (issue #788), Join asks, and the date's leader confirms under the date.
import { chromium, devices } from "playwright";
import { PLANIVERSE, api, check, finish, pickDay, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Event teams admin");
const leader = await user("Event teams leader");
const drummer = await user("Event teams drummer");
const late = await user("Event teams late");
sql(`update "User" set instruments='{DRUMS,PIANO}' where id='${drummer.id}'`);
sql(`update "User" set instruments='{BASS_GUITAR}' where id='${late.id}'`);
const team = await api(admin, "POST", "/teams", { name: `Worship ${stamp}` });
[leader, drummer, late].forEach((who, n) => sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmet${n}${stamp}', '${team.id}', '${who.id}', 'MEMBER', now(), now())`));
const date = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
const dateOf = async (who) => (await api(who, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).find((one) => one.title === `Sunday ${stamp}`);
const recordingOf = async (who) => (await api(who, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`)).find((one) => one.title === `Recording ${stamp}`);
const recording = () => page.getByTestId("team-calendar").locator("[data-event-date]").filter({ hasText: `Recording ${stamp}` });
const lineOf = () => page.getByTestId("team-calendar").locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` }).getByTestId("team-answer");

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });

  await step("an admin makes an event: the team's line with its leaders, people and positions", async () => {
    await signIn(page, admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    // Pressed before the page is ready, it does nothing.
    await page.waitForLoadState("networkidle");
    await page.getByTestId("calendar-new-event").click();
    const dialog = page.getByTestId("event-dialog");
    await dialog.getByLabel("Title").fill(`Sunday ${stamp}`);
    await dialog.getByTestId("event-date").click();
    await pickDay(page.locator("[data-slot=calendar]").last(), date);
    await dialog.getByLabel("Start time").fill("10:00");
    const line = dialog.getByTestId("event-team");
    // One team: its line opens, with one leader and one person by default.
    if ((await line.getByTestId("event-team-leaders-value").innerText()) !== "1" || (await line.getByTestId("event-team-people-min-value").innerText()) !== "1") throw new Error("not the defaults");
    await line.getByTestId("event-team-supervised").check();
    // People: 2 to 3, leaders included.
    await line.getByTestId("event-team-people-min").getByRole("button").last().click();
    for (let n = 0; n < 2; n++) await line.getByTestId("event-team-people-max").getByRole("button").last().click();
    await line.getByTestId("event-team-ask").selectOption("DRUMS");
    await line.getByTestId("event-team-ask").selectOption("BASS_GUITAR");
    await line.getByTestId("event-team-toggle").click();
    const summary = await line.getByTestId("event-team-summary").innerText();
    if (!summary.startsWith("1 leader ✓ · 2–3 people · Drums, Bass")) throw new Error(`folded to: ${summary}`);
    await dialog.getByRole("button", { name: "Save event" }).click();
    await dialog.waitFor({ state: "detached" });
    const saved = await dateOf(admin);
    check("saved: one supervised leader, 2 to 3 people, drums and bass", saved?.team.leaders === 1 && saved.team.leadSupervised === true && saved.team.peopleMin === 2 && saved.team.peopleMax === 3 && saved.parts.map((part) => part.part).join() === "LEAD,DRUMS,BASS_GUITAR", JSON.stringify(saved && { team: saved.team, parts: saved.parts }));
    await api(admin, "PATCH", `/teams/${team.id}/events/${saved.eventId}`, { leadSupervised: false });
  });

  await step("a member leads the date: the line folds to You lead", async () => {
    await page.context().clearCookies();
    await signIn(page, leader);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    const line = lineOf();
    await line.getByTestId("team-answer-cant").waitFor();
    if ((await line.getByRole("button").count()) < 4) throw new Error("Lead, Join, If needed, Can't");
    await line.getByTestId("team-answer-count").filter({ hasText: "Needs a leader" }).waitFor();
    await line.getByTestId("team-answer-lead").click();
    await line.and(page.locator("[data-standing=LEAD]")).waitFor();
    if (!(await line.getByTestId("team-answer-summary").innerText()).includes("You lead")) throw new Error("not folded to You lead");
    // Short of the 2 people it needs; the leader isn't listed again under their own line.
    await line.getByTestId("team-answer-count").filter({ hasText: "1 more needed" }).waitFor();
    if (await page.locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` }).locator("[data-lineup-part=LEAD]").count()) throw new Error("one's own lead listed under the line");
    const seen = await dateOf(leader);
    check("on the line-up as the team's leader, answered there", seen.lineup.some((one) => one.mine && one.partKey === "LEAD" && one.status === "ACCEPTED") && seen.myAnswer.answer === "AVAILABLE", JSON.stringify(seen));
  });

  await step("the drummer joins on the drums, with the piano as an extra: three buttons, the leading place taken, the bass not theirs", async () => {
    await page.context().clearCookies();
    await signIn(page, drummer);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    const line = lineOf();
    await line.getByTestId("team-answer-join").waitFor();
    if (await line.getByTestId("team-answer-lead").count()) throw new Error("Lead offered with no leading place free");
    await line.getByTestId("team-answer-join").click();
    const join = page.getByTestId("team-join");
    if (!(await join.locator("[data-join-part=BASS_GUITAR]").isDisabled())) throw new Error("the bass offered to a drummer");
    await join.locator("[data-join-part=DRUMS]").click();
    await join.locator("[data-join-part=PIANO]").click();
    await join.getByTestId("team-join-confirm").click();
    await line.and(page.locator("[data-standing=JOINED]")).waitFor();
    const summary = await line.getByTestId("team-answer-summary").innerText();
    if (!summary.includes("Drums") || !summary.includes("Piano")) throw new Error(`folded to: ${summary}`);
    // "2 of 3 people", and the team's "Leader", not "Leading"; one's own place reads "You".
    await line.getByTestId("team-answer-count").filter({ hasText: "2 of 3 people" }).waitFor();
    const led = await page.locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` }).locator("[data-lineup-part=LEAD]").innerText();
    if (led !== "Leader Event teams leader") throw new Error(`the leader shown as: ${led}`);
    const drums = await page.locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` }).locator("[data-lineup-part=DRUMS]").innerText();
    if (drums !== "Drums You") throw new Error(`one's own place shown as: ${drums}`);
    const seen = await dateOf(drummer);
    check("on the drums, the piano kept as a wish", seen.lineup.some((one) => one.mine && one.partKey === "DRUMS") && seen.myAnswer.wishes.join() === "PIANO", JSON.stringify(seen));
  });

  await step("Can't asks first, then leaves the drums", async () => {
    const line = lineOf();
    await line.getByTestId("team-answer-change").click();
    await line.getByTestId("team-answer-cant").click();
    await line.getByTestId("team-answer-leaving").filter({ hasText: "Drums" }).waitFor();
    await line.getByTestId("team-answer-cant").click();
    await line.and(page.locator("[data-standing=UNAVAILABLE]")).waitFor();
    const seen = await dateOf(drummer);
    check("off the line-up, not available", !seen.lineup.some((one) => one.mine) && seen.myAnswer.answer === "UNAVAILABLE", JSON.stringify(seen));
    await api(drummer, "PUT", `/teams/${team.id}/events/${seen.eventId}/dates/${date}/answer`, { answer: "AVAILABLE" });
  });

  await step("on a phone, a full team: no Join, Backup instead", async () => {
    const seen = await dateOf(admin);
    await api(admin, "PATCH", `/teams/${team.id}/events/${seen.eventId}`, { peopleMin: 1, peopleMax: 2 });
    await page.close();
    const phone = await browser.newContext({ ...devices["iPhone 13"], timezoneId: "UTC" });
    page = await phone.newPage();
    await signIn(page, late);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    const line = lineOf();
    await line.getByTestId("team-answer-count").filter({ hasText: "Full" }).waitFor();
    if (await line.getByTestId("team-answer-join").count()) throw new Error("Join offered on a full team");
    const buttons = await line.getByRole("group").boundingBox();
    if (!buttons || buttons.width > 390) throw new Error(`the answer buttons overflow the phone: ${JSON.stringify(buttons)}`);
    await line.getByTestId("team-answer-if-needed").filter({ hasText: "Backup" }).click();
    await line.and(page.locator("[data-standing=IF_NEEDED]")).waitFor();
  });

  await step("everyone who's coming is named, for the whole team: joined without a position, and if needed (issue #1079)", async () => {
    // One's own answer is on the line already, not listed under it.
    const row = page.locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` });
    await row.locator("[data-others=JOINED]").filter({ hasText: "Joined Event teams drummer" }).waitFor();
    if (await row.locator("[data-others=IF_NEEDED]").count()) throw new Error("one's own answer listed again");
    await page.close();
    page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    await signIn(page, leader);
    await page.goto(`${PLANIVERSE}/calendar`);
    const mine = page.locator("[data-event-date]").filter({ hasText: `Sunday ${stamp}` });
    await mine.locator("[data-others=JOINED]").filter({ hasText: "Joined Event teams drummer" }).waitFor();
    await mine.locator("[data-others=IF_NEEDED]").filter({ hasText: "If needed Event teams late" }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/others.png` });
    const seen = await dateOf(leader);
    check("names only", seen.others.joined.map((one) => one.userId).join() === drummer.id && Object.keys(seen.others.ifNeeded[0]).sort().join() === "displayName,mine,userId", JSON.stringify(seen.others));
    // The date's page lists them in its line-up too.
    await page.goto(`${PLANIVERSE}/events/${seen.eventId}/${date}`);
    await page.getByTestId("event-date-lineup").locator("[data-others=IF_NEEDED]").filter({ hasText: "Event teams late" }).waitFor();
  });
  await step("joining waits: ticked in the dialog, Supervised with it", async () => {
    await page.close();
    page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    await signIn(page, admin);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    // Pressed before the page is ready, it does nothing.
    await page.waitForLoadState("networkidle");
    await page.getByTestId("calendar-new-event").click();
    const dialog = page.getByTestId("event-dialog");
    await dialog.getByLabel("Title").fill(`Recording ${stamp}`);
    await dialog.getByTestId("event-date").click();
    await pickDay(page.locator("[data-slot=calendar]").last(), date);
    await dialog.getByLabel("Start time").fill("18:00");
    const line = dialog.getByTestId("event-team");
    await line.getByLabel("Joining waits for confirmation").check();
    const supervised = line.getByTestId("event-team-supervised");
    if (!(await supervised.isChecked()) || !(await supervised.isDisabled())) throw new Error("leading doesn't wait too");
    await line.getByTestId("event-team-toggle").click();
    const summary = await line.getByTestId("event-team-summary").innerText();
    if (!summary.startsWith("1 leader ✓ · 1+ person · joining confirmed")) throw new Error(`folded to: ${summary}`);
    await dialog.getByRole("button", { name: "Save event" }).click();
    await dialog.waitFor({ state: "detached" });
    const saved = await recordingOf(admin);
    check("saved: joining waits", saved?.team.joinSupervised === true, JSON.stringify(saved?.team));
    await api(admin, "POST", `/teams/${team.id}/events/${saved.eventId}/dates/${date}/lineup`, { userId: leader.id, part: "LEAD", accepted: true });
  });

  await step("a member asks to join, and waits", async () => {
    await page.context().clearCookies();
    await signIn(page, drummer);
    await page.goto(`${PLANIVERSE}/teams/${team.id}`);
    await page.waitForLoadState("networkidle");
    const line = recording().getByTestId("team-answer");
    await line.getByTestId("team-answer-join").filter({ hasText: "Ask to join" }).click();
    const join = page.getByTestId("team-join");
    await join.locator("[data-join-part=PIANO]").click();
    await join.getByTestId("team-join-confirm").filter({ hasText: "Ask to join" }).click();
    await line.and(page.locator("[data-standing=JOIN_ASKED]")).waitFor();
    await line.getByText("Asked to join, waiting for confirmation").waitFor();
    if (await page.getByTestId("join-requests").count()) throw new Error("they see who asked");
  });

  await step("the date's leader confirms them on the date's page", async () => {
    await page.context().clearCookies();
    await signIn(page, leader);
    const { eventId } = await recordingOf(leader);
    await page.goto(`${PLANIVERSE}/events/${eventId}/${date}`);
    const asked = page.getByTestId("join-requests").locator(`[data-asking="${drummer.id}"]`);
    await asked.filter({ hasText: "Piano" }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/confirm.png` });
    await asked.getByRole("button", { name: "Confirm Event teams drummer" }).click();
    await page.getByTestId("join-requests").waitFor({ state: "detached" });
    check("the drummer is in", (await recordingOf(drummer)).myAnswer.waiting === false);
  });
} finally {
  await browser.close();
}
finish();

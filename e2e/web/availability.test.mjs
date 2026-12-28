// Availability in the browser (issue #235): a member answers a date on the
// team's calendar (pressed again, the answer goes), with a note; the
// admin sees the counts and "Who can play", with the note, and answers for
// someone. My calendar (from the sidebar) lists the dates of all one's
// teams; days away read Not available, marked Away, until answered.
import { chromium } from "playwright";
import { WEB, api, finish, pickDay, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Avail admin");
const member = await user("Avail member");
const team = await api(admin, "POST", "/teams", { name: `Avail ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmv${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const plus = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const first = plus(2);
await api(admin, "POST", `/teams/${team.id}/events`, { title: "Morning service", date: first, startTime: "10:00", timeZone: "UTC", repeat: { everyWeeks: 1 } });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  const row = (date) => page.locator(`[data-event-date="${date}"]`).first();

  await step("a member joins the date on the team's line, with a note; If needed taken back with Change", async () => {
    await signIn(page, member);
    await page.goto(`${WEB}/teams/${team.id}`);
    // One line for the team (issue #605): Join, no position asked, then folded.
    await row(first).getByTestId("team-answer-join").click();
    await row(first).getByTestId("team-join-confirm").click();
    await row(first).locator('[data-standing="JOINED"]').waitFor();
    await row(first).getByTestId("answer-note").click();
    await page.getByRole("textbox", { name: "Note for the team's admins" }).fill("Keys only");
    await page.getByTestId("answer-note-save").click();
    await row(first).getByText("Keys only").waitFor();
    if (await row(first).getByTestId("calendar-answers").count()) throw new Error("a member sees the counts");
    await row(plus(9)).getByTestId("team-answer-if-needed").click();
    await row(plus(9)).locator('[data-standing="IF_NEEDED"]').waitFor();
    await row(plus(9)).getByTestId("team-answer-change").click();
    await row(plus(9)).getByTestId("team-answer-if-needed").click();
    await row(plus(9)).locator('[data-standing="NONE"]').waitFor();
  });

  await step("My calendar, from the sidebar: days away read Not available, marked Away, until answered", async () => {
    await page.getByTestId("sidebar-rail").getByRole("link", { name: "My calendar" }).click();
    await page.waitForURL(/\/calendar$/);
    await row(first).getByTestId("event-date-team").getByText(`Avail ${stamp}`).waitFor();
    // Days away on the range calendar: the first day, then the last.
    const card = page.getByTestId("away-card");
    await card.getByTestId("away-add-open").click();
    await pickDay(card, plus(8));
    await pickDay(card, plus(10));
    await card.getByLabel("Note (optional)").fill("Holidays");
    await card.getByTestId("away-save").click();
    await page.locator(`[data-away-range="${plus(8)}/${plus(10)}"]`).waitFor();
    await row(plus(9)).getByTestId("answer-away").waitFor();
    await row(plus(9)).locator('[data-standing="UNAVAILABLE"][data-away]').waitFor();
    await row(plus(16)).getByTestId("team-answer-cant").click();
    await row(plus(16)).locator('[data-standing="UNAVAILABLE"]:not([data-away])').waitFor();
  });

  await step("each date is a box of its own, saying its day (issue #1040); on small phones the answers' words are whole", async () => {
    const size = page.viewportSize();
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      const found = await page.getByTestId("my-calendar").evaluate((list) => {
        const boxes = [...list.querySelectorAll("li[data-event-date]")];
        const at = boxes.map((box) => box.getBoundingClientRect());
        return {
          count: boxes.length,
          gap: Math.min(...at.slice(1).map((box, n) => box.top - at[n].bottom)),
          ruled: boxes.every((box) => getComputedStyle(box).borderTopWidth !== "0px"),
          inside: [...list.querySelectorAll('[data-testid="team-answers"]')].some((teams) => getComputedStyle(teams).borderTopWidth !== "0px"),
          cut: [...list.querySelectorAll('[data-testid="team-answer"] button span')].filter((word) => word.scrollWidth > word.clientWidth && word.clientWidth > 0).map((word) => word.textContent),
        };
      });
      if (found.count < 2 || found.gap < 8 || !found.ruled || found.inside || found.cut.length) throw new Error(`${width}px: ${JSON.stringify(found)}`);
    }
    await page.setViewportSize(size);
  });

  await step("days away edited on the calendar: a day longer, the note kept", async () => {
    const card = page.getByTestId("away-card");
    await card.locator(`[data-away-range="${plus(8)}/${plus(10)}"]`).getByTestId("away-edit").click();
    const editor = card.getByTestId("away-editor");
    // The range shows selected; picking again starts a new one: the first day, then the last.
    await editor.locator(`td[data-day="${plus(8)}"]`).first().waitFor();
    await pickDay(editor, plus(8));
    await pickDay(editor, plus(11));
    if ((await editor.getByLabel("Note (optional)").inputValue()) !== "Holidays") throw new Error("the note wasn't kept");
    await editor.getByTestId("away-save").click();
    await card.locator(`[data-away-range="${plus(8)}/${plus(11)}"]`).waitFor();
    await row(plus(9)).getByTestId("answer-away").waitFor();
  });

  await step("the first day of the week: from the language, or as chosen in Settings", async () => {
    const firstWeekday = async () => {
      await page.goto(`${WEB}/calendar`);
      // Hydrated before the click, or the editor never opens (seen on CI).
      await page.waitForLoadState("networkidle");
      await page.getByTestId("away-add-open").click();
      return (await page.getByTestId("away-editor").locator(".rdp-weekday").first().getAttribute("aria-label")) ?? "";
    };
    // English: Sunday first.
    if (!/sunday/i.test(await firstWeekday())) throw new Error("not Sunday by default in English");
    // Settings > Calendar and availability (issue #948).
    const startOn = async (day) => {
      await page.goto(`${WEB}/settings/calendar`);
      // Hydrated before it's picked, or it's never saved (seen on CI).
      await page.waitForLoadState("networkidle");
      const saved = page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().endsWith("/users/me"));
      await page.getByTestId("week-start").selectOption(day);
      if (!(await saved).ok()) throw new Error(`not saved: ${(await saved).status()}`);
      // The page reads itself again once it's saved: left before that's over, the next one's opening is aborted.
      await page.waitForLoadState("networkidle");
      await page.waitForFunction((day) => { const select = document.querySelector('[data-testid="week-start"]'); return select?.value === day && !select.disabled; }, day);
      await page.waitForTimeout(500);
    };
    await startOn("1");
    if (!/monday/i.test(await firstWeekday())) throw new Error("not Monday once chosen");
    await startOn("auto");
  });

  await step("the admin sees the counts and who can play, with notes and days away, and answers for someone", async () => {
    await page.context().clearCookies();
    await signIn(page, admin);
    await page.goto(`${WEB}/teams/${team.id}`);
    const counts = row(first).getByTestId("calendar-answers");
    await counts.getByText("✓ 1").waitFor();
    await counts.click();
    const dialog = page.getByTestId("answers-dialog");
    const memberRow = dialog.locator(`[data-member="${member.id}"]`);
    await memberRow.getByText("Keys only").waitFor();
    const adminRow = dialog.locator(`[data-member="${admin.id}"]`);
    await adminRow.locator('[data-answer="NONE"]').waitFor();
    await page.getByRole("button", { name: "Close" }).last().click();
    // The week away: Not available, its note.
    await row(plus(9)).getByTestId("calendar-answers").click();
    await page.getByTestId("answers-dialog").locator(`[data-member="${member.id}"]`).getByText("Holidays").waitFor();
    // Answering for the member: marked as answered by the admin.
    await page.getByTestId("answers-dialog").locator(`[data-member="${member.id}"]`).getByTestId("answer-AVAILABLE").click();
    await page.getByTestId("answers-dialog").locator(`[data-member="${member.id}"]`).getByText("Answered by").waitFor();
    await page.getByRole("button", { name: "Close" }).last().click();
    await row(plus(9)).getByTestId("calendar-answers").getByText("✓ 1").waitFor();
  });
} finally {
  await browser.close();
}
finish();

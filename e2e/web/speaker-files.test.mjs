// Files from a speaker without an account (issue #526) in the browser: the
// team's admin sends the link from the date's line-up, the speaker sends a
// file on its page without signing in, and the team finds it on the date's
// page and on its set.
import { chromium } from "playwright";
import { PDFDocument } from "@pdfme/pdf-lib";
import { SLIDES, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Speakerweb admin");
const date = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
const team = await api(admin, "POST", "/teams", { name: `Speakerweb church ${stamp}` });
const event = await api(admin, "POST", `/teams/${team.id}/events`, { title: `Conference ${stamp}`, date, startTime: "10:00", timeZone: "UTC", parts: [{ name: "Speaker", count: 1 }] });
await api(admin, "POST", `/teams/${team.id}/events/${event.id}/dates/${date}/lineup`, { guestName: "Ana", guestEmail: `ana-${stamp}@example.org`, part: "name:speaker" });
const [{ setlistId }] = await api(admin, "GET", `/teams/${team.id}/event-dates?from=${date}&to=${date}`);

const browser = await chromium.launch();
try {
  const team_ = await browser.newPage({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
  const speaker = await browser.newPage({ viewport: { width: 400, height: 900 }, timezoneId: "UTC" });
  page = team_;
  const errors = [];
  for (const one of [team_, speaker]) one.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, admin);
  let link;
  const paper = await PDFDocument.create();
  paper.addPage([800, 450]);

  await step("the admin sends the link from the date's line-up", async () => {
    await page.goto(`${WEB}/events/${event.id}/${date}`);
    await page.getByTestId("event-date-edit-lineup").click();
    await page.getByTestId("speaker-link-send").click();
    link = await page.getByTestId("speaker-link").getByRole("textbox").inputValue();
    check("it's shown, to pass on another way", link.includes("/speaker/"), link);
    await page.locator('[data-testid="speaker-link-send"][data-sent="true"]').waitFor();
    check("nothing from a speaker yet: no card", (await page.getByTestId("speaker-files").count()) === 0);
  });

  await step("the speaker opens it without an account and sends a file", async () => {
    page = speaker;
    await page.goto(link);
    await page.getByTestId("speaker-event").filter({ hasText: `Conference ${stamp}` }).waitFor();
    await page.waitForLoadState("networkidle");
    await page.getByTestId("speaker-file-input").setInputFiles([
      { name: "Talk.pdf", mimeType: "application/pdf", buffer: Buffer.from(await paper.save()) },
      { name: "song.mp3", mimeType: "audio/mpeg", buffer: Buffer.from("ID3") },
    ]);
    await page.getByTestId("speaker-sent-file").filter({ hasText: "Talk.pdf" }).waitFor();
    await page.getByRole("alert").filter({ hasText: "song.mp3" }).waitFor();
    check("only what's taken is sent", (await page.getByTestId("speaker-sent-file").count()) === 1);
    check("nothing wider than the phone", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });

  await step("the team finds it on the date's page", async () => {
    page = team_;
    await page.reload();
    const file = page.getByTestId("speaker-files").getByTestId("speaker-file");
    await file.filter({ hasText: "Talk.pdf" }).filter({ hasText: "Ana" }).waitFor();
    check("it downloads", (await page.request.get(await file.getByRole("link").first().getAttribute("href"))).status() === 200);
  });

  await step("the bell says so, and opens the date", async () => {
    await page.goto(`${WEB}/notifications`);
    await page.getByText(`Ana sent files for Conference ${stamp}`).first().click();
    await page.waitForURL(`**/events/${event.id}/${date}`);
  });

  await step("one press makes it a deck, opened in Slides", async () => {
    await page.getByTestId("speaker-file-make-deck").click();
    await page.waitForURL(new RegExp(`^${SLIDES}/decks/`));
    await page.getByTestId("slide-list").getByTestId("slide-list-item").first().waitFor({ timeout: 60000 });
    await page.goto(`${WEB}/events/${event.id}/${date}`);
    const open = page.getByTestId("speaker-file-deck");
    await open.waitFor();
    check("the file then opens its deck", (await open.getAttribute("href"))?.startsWith(`${SLIDES}/decks/`) && (await page.getByTestId("speaker-file-make-deck").count()) === 0);
  });

  await step("and on its set, where an admin removes it", async () => {
    await page.goto(`${WEB}/sets/${setlistId}`);
    const card = page.getByTestId("speaker-files");
    await card.waitFor();
    await page.waitForLoadState("networkidle");
    await card.getByRole("button", { name: "Remove", exact: true }).click();
    await card.getByRole("button", { name: "Remove the file" }).click();
    await card.waitFor({ state: "detached" });
  });

  await step("a link that was replaced says so", async () => {
    await page.goto(`${WEB}/events/${event.id}/${date}`);
    await page.getByTestId("event-date-edit-lineup").click();
    await page.getByTestId("speaker-link-send").click();
    await page.getByTestId("speaker-link").waitFor();
    page = speaker;
    await page.reload();
    await page.getByTestId("speaker-link-over").waitFor();
  });

  check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
  await browser.close();
}
finish();

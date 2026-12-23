// Files from a speaker without an account (issue #526) in the browser: the
// team's admin sends the link from the date's line-up, the speaker sends a
// file on its page without signing in, and the team finds it on the date's
// page and on its set. The speaker looks at the slides made from it (issue
// #835), says they're right, or sends another instead.
import { chromium } from "playwright";
import { PDFDocument } from "@pdfme/pdf-lib";
import { htmlDeck } from "../lib/html-deck.mjs";
import { ONEVERSE, SLIDES, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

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
  for (const words of ["Grace", "Peace"]) paper.addPage([800, 450]).drawText(words, { x: 60, y: 200, size: 80 });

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

  await step("the speaker looks at the slides made from it, and says they're right", async () => {
    page = speaker;
    const sent = page.getByTestId("speaker-sent-file");
    await page.locator('[data-testid="speaker-sent-file"][data-slides="ready"]').waitFor({ timeout: 60000 });
    await page.getByTestId("speaker-see-slides").click();
    const dialog = page.getByTestId("speaker-slides");
    await dialog.getByTestId("speaker-slides-stage").locator("[data-slide-id], [data-testid]").first().waitFor();
    check("the first of its two slides", (await dialog.getByTestId("speaker-slides-count").innerText()) === "1 / 2");
    check("drawn as the screens do", await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="speaker-slides-stage"] img')].some((img) => img.naturalWidth > 0), null, { timeout: 15000 }).then(() => true, () => false));
    await dialog.getByTestId("speaker-slides-next").click();
    check("then the second", (await dialog.getByTestId("speaker-slides-count").innerText()) === "2 / 2" && (await dialog.getByTestId("speaker-slides-next").isDisabled()));
    check("it fits the phone", await dialog.evaluate((box) => box.getBoundingClientRect().right <= innerWidth && box.scrollWidth <= box.clientWidth));
    await dialog.getByTestId("speaker-slides-right").click();
    await dialog.waitFor({ state: "detached" });
    check("said beside the file", (await sent.getAttribute("data-checked")) === "true");
  });

  await step("the team sees it's checked, and opens the deck in Slides", async () => {
    page = team_;
    await page.goto(`${WEB}/events/${event.id}/${date}`);
    await page.getByTestId("speaker-file-checked").filter({ hasText: "Checked by Ana" }).waitFor();
    await page.getByTestId("speaker-file-deck").click();
    await page.waitForURL(new RegExp(`^${SLIDES}/decks/`));
    await page.getByTestId("slide-list").getByTestId("slide-list-item").first().waitFor({ timeout: 60000 });
  });

  await step("an HTML presentation sent instead: tried on the page, its buttons working", async () => {
    page = speaker;
    await page.getByTestId("speaker-see-slides").click();
    await page.getByTestId("speaker-corrected-input").setInputFiles({ name: "Guide.html", mimeType: "text/html", buffer: Buffer.from(htmlDeck(WEB)) });
    const sent = page.getByTestId("speaker-sent-file");
    await sent.filter({ hasText: "Guide.html" }).waitFor();
    check("it takes the first one's place, to check again", (await sent.count()) === 1 && (await sent.getAttribute("data-checked")) === "false");
    await page.getByTestId("speaker-see-slides").click();
    const dialog = page.getByTestId("speaker-slides");
    const frame = dialog.frameLocator('[data-element="html"]');
    await frame.locator("#net", { hasText: "blocked" }).waitFor();
    check("its pages counted", (await dialog.getByTestId("speaker-slides-count").innerText()) === "1 / 3");
    await dialog.getByTestId("speaker-slides-changes").filter({ hasText: "internet" }).waitFor();
    await frame.locator("#jump").click();
    await frame.locator(".slide.active", { hasText: "The end" }).waitFor();
    await dialog.getByTestId("speaker-slides-count").filter({ hasText: "3 / 3" }).waitFor();
    await dialog.getByTestId("speaker-slides-previous").click();
    check("and the arrows change it too", (await dialog.getByTestId("speaker-slides-count").innerText()) === "2 / 3");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  });

  await step("in the Oneverse app's running order, one press puts it in the set", async () => {
    page = team_;
    await page.goto(`${ONEVERSE}/sets/${setlistId}`);
    const card = page.getByTestId("speaker-files");
    await page.waitForLoadState("networkidle");
    check("not in it by itself", (await page.getByTestId("running-order-item").count()) === 0);
    await card.getByTestId("speaker-file-add").click();
    await page.getByTestId("running-order-item").filter({ hasText: "Guide" }).waitFor();
    await card.getByTestId("speaker-file-in-set").waitFor();
    check("nothing to press twice", (await card.getByTestId("speaker-file-add").count()) === 0);
  });

  await step("in a set with segments, in the one picked", async () => {
    const [item] = (await api(admin, "GET", `/setlists/${setlistId}`)).items;
    await api(admin, "DELETE", `/setlists/${setlistId}/items/${item.id}`);
    for (const name of ["Message", "Closing"]) await api(admin, "POST", `/setlists/${setlistId}/segments`, { name });
    await page.getByTestId("running-order-segment").filter({ hasText: "Closing" }).waitFor();
    await page.getByTestId("speaker-files").getByTestId("speaker-file-add").click();
    await page.getByTestId("speaker-file-segment").filter({ hasText: "Message" }).click();
    await page.getByTestId("speaker-file-in-set").waitFor();
    const now = await api(admin, "GET", `/setlists/${setlistId}`);
    check("the message's", now.items[0].segmentId === now.segments.find((one) => one.name === "Message").id, JSON.stringify(now.segments));
  });

  await step("a corrected file takes its place there, while the page is open", async () => {
    page = speaker;
    await page.getByTestId("speaker-see-slides").click();
    await page.getByTestId("speaker-corrected-input").setInputFiles({ name: "Better.pdf", mimeType: "application/pdf", buffer: Buffer.from(await paper.save()) });
    page = team_;
    await page.getByTestId("running-order-item").filter({ hasText: "Better" }).waitFor({ timeout: 60000 });
    check("alone in it", (await page.getByTestId("running-order-item").count()) === 1);
    await page.getByTestId("speaker-file").filter({ hasText: "Better.pdf" }).getByTestId("speaker-file-in-set").waitFor();
  });

  await step("and on its set in Songverse, where an admin removes it", async () => {
    page = team_;
    await page.goto(`${WEB}/sets/${setlistId}`);
    const card = page.getByTestId("speaker-files");
    await card.waitFor();
    await page.waitForLoadState("networkidle");
    await card.getByTestId("speaker-file-in-set").waitFor();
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

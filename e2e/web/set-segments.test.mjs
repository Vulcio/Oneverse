// Segments of a set (issue #887) in the browser: added by name on
// Songverse's set page, songs added in one and dragged between them, a whole
// one moved with what's in it, renamed and removed; the same in Oneverse's
// running order with its arrows; shown in the sidebar, the operator's view and
// the printed running order; and an event type's usual ones.
import { chromium } from "playwright";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { ONEVERSE, PLANIVERSE, WEB, addToSet, api, check, closeAddToSet, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Segmentsweb admin");
// Exporting is for admins yet.
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const member = await user("Segmentsweb member");
const team = await api(admin, "POST", "/teams", { name: `Segmentsweb church ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const song = (title) => api(admin, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], key: "G", content: "[G]Sing to the [C]Lord\n", contentFormat: "CHORDPRO", teamId: team.id });
const [opener, closer] = [await song("Opener"), await song("Closer")];
const set = await api(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
await api(admin, "POST", `/setlists/${set.id}/items`, { songVersionId: opener.id });

/** The set as the API has it: "[Worship] Opener Closer". */
const saved = async () => {
  const one = await api(admin, "GET", `/setlists/${set.id}`);
  const under = (id) => one.items.filter((item) => (item.segmentId ?? null) === id).map((item) => (item.song?.title ?? item.text.title).replace(` ${stamp}`, ""));
  return [...under(null), ...one.segments.flatMap((segment) => [`[${segment.name}]`, ...under(segment.id)])].join(" ");
};
const until = async (want) => {
  for (let tries = 0; tries < 40 && (await saved()) !== want; tries++) await page.waitForTimeout(150);
  check(want, (await saved()) === want, await saved());
};

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const rows = () => page.getByTestId("set-segment-row");
  const drag = async (name, over) => {
    const from = await page.getByTestId("set-song-list").getByRole("button", { name: `Drag to reorder ${name}` }).first().boundingBox();
    const to = await over.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 8, { steps: 3 });
    await page.mouse.move(from.x + from.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.waitForTimeout(150);
    await page.mouse.up();
  };

  await step("segments are added one after the other, from the usual names or typed", async () => {
    await signIn(page, admin);
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("set-segment-new").click();
    await page.getByTestId("segment-suggest-worship").click();
    await rows().filter({ hasText: "Worship" }).waitFor();
    await page.getByTestId("segment-new-name").fill("Coffee");
    await page.getByTestId("segment-new-name").press("Enter");
    await rows().filter({ hasText: "Coffee" }).waitFor();
    await page.keyboard.press("Escape");
    await until("Opener [Worship] [Coffee]");
  });

  await step("a song is added in one from beside its name", async () => {
    await rows().filter({ hasText: "Worship" }).getByTestId("set-segment-add").click();
    const panel = page.getByTestId("set-add-panel");
    check("it says which", (await panel.getByTestId("set-add-segment").locator("option:checked").innerText()) === "Worship");
    await panel.getByTestId("set-add-search").fill(`Closer ${stamp}`);
    await panel.getByTestId("set-add-song").filter({ hasText: `Closer ${stamp}` }).click();
    await panel.getByTestId("set-add-status").getByText("is in the set").waitFor();
    await closeAddToSet(page);
    await until("Opener [Worship] Closer [Coffee]");
  });

  await step("an empty one is put above a song, a full one moves with its songs", async () => {
    await drag("Coffee", page.getByTestId("set-song-row").first());
    await until("[Coffee] Opener [Worship] Closer");
    await drag("Worship", rows().first());
    await until("[Worship] Closer [Coffee] Opener");
    await drag(`Opener ${stamp}`, page.getByTestId("set-song-row").first());
    await until("[Worship] Opener Closer [Coffee]");
    const numbers = await page.getByTestId("set-song-row").allInnerTexts();
    check("numbered through the whole set", numbers.every((text, index) => text.trim().startsWith(String(index + 1))), JSON.stringify(numbers));
  });

  await step("with the keyboard, a screen reader hears the segment's name and its place", async () => {
    const said = () => page.locator('[id^="dnd-kit-announcement"]').allInnerTexts().then((all) => all.join(" ").trim());
    await page.getByRole("button", { name: "Drag to reorder Coffee" }).focus();
    for (const [key, words] of [["Space", "Coffee picked up, 4 of 4"], ["ArrowUp", "Coffee, now 3 of 4"], ["Escape", "Coffee left where it was, 4 of 4"]]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(250);
      check(`${key}: ${words}`, (await said()).includes(words), await said());
    }
  });

  await step("renamed, and shown in the sidebar", async () => {
    await rows().filter({ hasText: "Coffee" }).getByTestId("set-segment-more").click();
    await page.getByTestId("set-segment-rename").click();
    await page.getByTestId("set-segment-name-input").fill("Welcome");
    await page.getByTestId("set-segment-name-input").press("Enter");
    await until("[Worship] Opener Closer [Welcome]");
    await page.getByTestId("sidebar-set-segment").filter({ hasText: "Welcome" }).waitFor();
    check("both headings", (await page.getByTestId("sidebar-set-segment").allInnerTexts()).join("|") === "Worship|Welcome", (await page.getByTestId("sidebar-set-segment").allInnerTexts()).join("|"));
  });

  await step("Oneverse's running order has them, with its arrows", async () => {
    await page.goto(`${ONEVERSE}/sets/${set.id}`);
    const headings = page.getByTestId("running-order-segment");
    await headings.filter({ hasText: "Welcome" }).waitFor();
    await page.waitForLoadState("networkidle");
    const arrow = (which) => page.getByRole("button", { name: which, exact: true }).click();
    await arrow("Move up Welcome");
    await until("[Worship] Opener [Welcome] Closer");
    await arrow("Move up Welcome");
    // With something in it, past the whole segment above.
    await until("[Welcome] Closer [Worship] Opener");
    await arrow(`Move up Opener ${stamp}`);
    await until("[Welcome] Closer Opener [Worship]");
    await arrow(`Move up Opener ${stamp}`);
    await until("[Welcome] Opener Closer [Worship]");
    await arrow(`Move down Closer ${stamp}`);
    await until("[Welcome] Opener [Worship] Closer");
    // The add panel puts it where it's told.
    const panel = await addToSet(page, { query: `Notices ${stamp}` });
    check("the last one, unless told", (await panel.getByTestId("set-add-segment").locator("option:checked").innerText()) === "Worship");
    await panel.getByTestId("set-add-segment").selectOption({ label: "Welcome" });
    await panel.getByTestId("set-add-write").click();
    await panel.locator("#set-text-body").fill("Lunch after the service");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await panel.getByTestId("set-add-status").getByText("is in the set").waitFor();
    await closeAddToSet(page);
    await until("[Welcome] Opener Notices [Worship] Closer");
  });

  if (process.env.E2E_KEEP) {
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${process.env.E2E_KEEP}/set.png` });
    await page.goto(`${ONEVERSE}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: `${process.env.E2E_KEEP}/order.png` });
  }
  await step("on the printed running order", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("set-export").click();
    const download = page.waitForEvent("download");
    await page.getByTestId("set-export-pdf").click();
    const stream = await (await download).createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const doc = await getDocument({ data: new Uint8Array(Buffer.concat(chunks)), useSystemFonts: false, verbosity: 0 }).promise;
    const words = (await (await doc.getPage(1)).getTextContent()).items.map((item) => item.str).join(" ");
    check("each above what's in it", /Welcome\s.*Opener.*Notices.*Worship\s.*Closer/.test(words), words);
    await page.keyboard.press("Escape");
  });

  await step("on a phone, removed without what's in it", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    check("no sideways scroll", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.E2E_KEEP) await page.screenshot({ path: `${process.env.E2E_KEEP}/phone.png` });
    await rows().filter({ hasText: "Worship" }).getByTestId("set-segment-more").click();
    await page.getByTestId("set-segment-remove").click();
    await until("[Welcome] Opener Notices Closer");
    await page.setViewportSize({ width: 1440, height: 1000 });
  });

  await step("an event type keeps its usual segments", async () => {
    const type = await api(admin, "POST", `/teams/${team.id}/event-types`, { name: "Service", startTime: "10:00", durationMinutes: 90 });
    await page.goto(`${PLANIVERSE}/calendar`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("calendar-picker").selectOption(`team:${team.id}`);
    await page.getByTestId("calendar-tab-types").click();
    await page.getByTestId("event-type-edit").first().click();
    for (const name of ["welcome", "worship", "message", "worship"]) await page.getByTestId(`segment-suggest-${name}`).click();
    await page.getByRole("button", { name: "Move Message up" }).click();
    if (process.env.E2E_KEEP) await page.getByTestId("event-type-dialog").screenshot({ path: `${process.env.E2E_KEEP}/type.png` });
    await page.getByTestId("event-type-save").click();
    await page.getByTestId("event-type-dialog").waitFor({ state: "detached" });
    const kept = (await api(admin, "GET", `/teams/${team.id}/event-types`)).find((one) => one.id === type.id).segments.map((one) => one.name).join("|");
    check("in the order they're put", kept === "Welcome|Message|Worship|Worship", kept);
  });

  await step("in the operator's view, which leaves the set in Live", async () => {
    await page.goto(`${WEB}/sets/${set.id}/operate`);
    await page.getByTestId("operator-rundown-segment").or(page.getByTestId("sidebar-set-segment")).first().waitFor();
    const names = await page.getByTestId("operator-rundown-segment").or(page.getByTestId("sidebar-set-segment")).allInnerTexts();
    check("above its items", names[0] === "Welcome", names.join("|"));
  });

  await step("a member sees them, without what changes them", async () => {
    page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "UTC" })).newPage();
    await signIn(page, member);
    await page.goto(`${WEB}/sets/${set.id}`);
    await rows().filter({ hasText: "Welcome" }).waitFor();
    check("no tools", (await page.getByTestId("set-segment-more").count()) === 0 && (await page.getByTestId("set-segment-new").count()) === 0);
  });
  check("no page errors", errors.length === 0, errors.join("\n"));
} finally {
  await browser.close();
}
finish();

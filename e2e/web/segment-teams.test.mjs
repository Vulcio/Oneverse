// A segment that belongs to a team (issue #887) in the browser: given to it
// on the set's page, whose admin then adds to that one alone, on Songverse's
// page and in Oneverse's running order, where nothing moves out of it; and an
// event type's segments, each with its team.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, WEB, api, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Segmentteams admin");
const editor = await user("Segmentteams editor");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI" });
sql(`update "User" set "isGlobalAdmin"=false where id='${admin.id}'`);
const team = await api(admin, "POST", "/teams", { name: `Worship team ${stamp}` });
const news = await api(admin, "POST", "/teams", { name: `News team ${stamp}` });
sql(`insert into "Organization" (id, name, slug, "createdAt", "updatedAt") values ('sgt${stamp}', 'Segment teams ${stamp}', 'sgt${stamp}', now(), now())`);
sql(`update "Team" set "organizationId" = 'sgt${stamp}' where id in ('${team.id}', '${news.id}')`);
for (const [index, person] of [admin, editor].entries()) sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('sgt${index}${stamp}', 'sgt${stamp}', '${person.id}', 'MEMBER', now(), now())`);
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('sgt${stamp}', '${news.id}', '${editor.id}', 'ADMIN', now(), now())`);
const set = await api(admin, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
const base = `/setlists/${set.id}`;
const text = (title) => api(admin, "POST", `${base}/items`, { text: { title, body: title } });
await api(admin, "POST", `${base}/segments`, { name: "Welcome" });
await text("Hello");
await api(admin, "POST", `${base}/segments`, { name: "News" });
await text("Lunch");
await text("Camp");
await api(admin, "POST", `${base}/segments`, { name: "Closing" });
await text("Bye");

const saved = async () => {
  const one = await api(admin, "GET", base);
  return one.segments.map((segment) => [`[${segment.name}]`, ...one.items.filter((item) => item.segmentId === segment.id).map((item) => item.text.title)].join(" ")).join(" ");
};
const until = async (want) => {
  for (let tries = 0; tries < 40 && (await saved()) !== want; tries++) await page.waitForTimeout(150);
  check(want, (await saved()) === want, await saved());
};

const browser = await chromium.launch();
try {
  const errors = [];
  const open = async (person) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: "UTC" });
    page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await signIn(page, person);
  };
  const shot = (name) => (process.env.E2E_KEEP ? page.screenshot({ path: `${process.env.E2E_KEEP}/${name}.png` }) : null);
  const row = (name) => page.getByTestId("set-segment-row").filter({ hasText: name });

  await step("a segment is given to a team of the organisation", async () => {
    await open(admin);
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    // By its heading: the other team's name has "News" in it too.
    const heading = page.getByTestId("set-segment-row").nth(1);
    await heading.getByTestId("set-segment-more").click();
    await page.getByTestId("set-segment-team-choice").filter({ hasText: "News team" }).waitFor();
    await shot("menu");
    await page.getByTestId("set-segment-team-choice").filter({ hasText: "News team" }).click();
    await heading.getByTestId("set-segment-team").filter({ hasText: `News team ${stamp}` }).waitFor();
    check("saved", (await api(admin, "GET", base)).segments[1].team?.id === news.id);
  });

  await step("its team's admin changes that one alone", async () => {
    await open(editor);
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.getByTestId("set-segments-theirs").filter({ hasText: "News" }).waitFor();
    await page.waitForLoadState("networkidle");
    await shot("theirs");
    check("one segment to add to, none to change", (await page.getByTestId("set-segment-add").count()) === 1 && (await page.getByTestId("set-segment-more").count()) === 0 && (await page.getByTestId("set-segment-new").count()) === 0);
    const handles = await page.getByTestId("set-song-list").getByRole("button", { name: /^Drag to reorder/ }).evaluateAll((all) => all.map((one) => one.getAttribute("aria-label").replace("Drag to reorder ", "")));
    check("only what's in it is moved", handles.join() === "Lunch,Camp", handles.join());
    check("a row that can't be moved is only a row", (await page.locator('[data-testid="set-song-list"] > tbody[role], [data-testid="set-song-list"] > tbody[aria-disabled]').count()) === 0);
    await row("News").getByTestId("set-segment-add").click();
    const panel = page.getByTestId("set-add-panel");
    check("nowhere else to put it", (await panel.getByTestId("set-add-segment").locator("option").allInnerTexts()).join() === "News");
    await panel.getByTestId("set-add-search").fill("Choir");
    await panel.getByTestId("set-add-write").click();
    await panel.locator("#set-text-body").fill("Choir on Thursday");
    await panel.getByRole("button", { name: "Add", exact: true }).click();
    await until("[Welcome] Hello [News] Lunch Camp Choir [Closing] Bye");
  });

  await step("with the keyboard, a screen reader hears where it can't go", async () => {
    const said = () => page.locator('[id^="dnd-kit-announcement"]').allInnerTexts().then((all) => all.join(" ").trim());
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("set-song-list").getByRole("button", { name: "Drag to reorder Lunch" }).focus();
    for (const [key, words] of [["Space", "Lunch picked up, 4 of 8"], ["ArrowUp", "It can't go there"], ["Space", "Lunch left where it was, 4 of 8"]]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(250);
      check(`${key}: ${words}`, (await said()).includes(words), await said());
    }
    await until("[Welcome] Hello [News] Lunch Camp Choir [Closing] Bye");
  });

  await step("in the running order, nothing leaves it", async () => {
    await page.goto(`${ONEVERSE}/sets/${set.id}`);
    await page.getByTestId("set-segments-theirs").waitFor();
    await page.waitForLoadState("networkidle");
    await shot("order");
    const arrow = (name) => page.getByRole("button", { name, exact: true });
    check("arrows on its items alone", (await page.getByTestId("running-order-up").count()) === 3);
    check("…which stop at its ends", (await arrow("Move up Lunch").isDisabled()) && (await arrow("Move down Choir").isDisabled()) && (await arrow("Move up Choir").isEnabled()));
    await arrow("Move up Choir").click();
    await until("[Welcome] Hello [News] Lunch Choir Camp [Closing] Bye");
  });

  await step("an event type's segment names its team", async () => {
    await open(admin);
    const type = await api(admin, "POST", `/teams/${team.id}/event-types`, { name: "Service", startTime: "10:00", durationMinutes: 90, segments: [{ name: "Welcome" }, { name: "News" }] });
    await page.goto(`${PLANIVERSE}/calendar`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("calendar-picker").selectOption(`team:${team.id}`);
    await page.getByTestId("calendar-tab-types").click();
    await page.getByTestId("event-type-edit").first().click();
    await page.getByLabel("Team for News", { exact: true }).selectOption({ label: `News team ${stamp}` });
    if (process.env.E2E_KEEP) await page.getByTestId("event-type-segments").screenshot({ path: `${process.env.E2E_KEEP}/type.png` });
    await page.getByTestId("event-type-save").click();
    await page.getByTestId("event-type-dialog").waitFor({ state: "detached" });
    const kept = (await api(admin, "GET", `/teams/${team.id}/event-types`)).find((one) => one.id === type.id).segments;
    check("kept with it", kept[1].teamId === news.id && !kept[0].teamId, JSON.stringify(kept));
  });
  check("no page errors", errors.length === 0, errors.join("\n"));
} finally {
  await browser.close();
}
finish();

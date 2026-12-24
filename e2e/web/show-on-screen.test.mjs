// Show on a screen (issue #786): a person's own screen follows their teams' sets as well as their own, and lists
// them; Show on a screen, on the set's page and in Live, puts a set on it with one tap. A TV two people paired shows
// the pairing of whoever put a set on it last; while someone presents on it, the other is asked before taking over.
import { chromium } from "playwright";
import { SCREEN, WEB, api, call, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const owner = await user("Show owner");
const guest = await user("Show guest");
const stranger = await user("Show stranger");
const team = await api(owner, "POST", "/teams", { name: `Show team ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "updatedAt") values ('tmshow${stamp}', '${team.id}', '${stranger.id}', 'ADMIN', now())`);
const today = (() => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
})();
const teamSet = await api(owner, "POST", "/setlists", { name: `Team set ${stamp}`, teamId: team.id, eventDate: today });
const ownSet = await api(owner, "POST", "/setlists", { name: `Own set ${stamp}` });
const guestSet = await api(guest, "POST", "/setlists", { name: `Guest set ${stamp}` });
const song = await api(owner, "POST", "/song-versions", { title: `Shown song ${stamp}`, language: "en", artists: ["Someone"], content: "{start_of_verse}\nA line here\n{end_of_verse}\n", contentFormat: "CHORDPRO" });
await api(owner, "POST", `/setlists/${ownSet.id}/items`, { songVersionId: song.id });
const item = (await api(owner, "GET", `/setlists/${ownSet.id}`)).items[0];

const devices = [];
const browser = await chromium.launch();
try {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const guestPhone = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const code = async () => (await tv.getByTestId("screen-code").innerText()).replace("-", "");
  const idle = (name) => tv.getByTestId("screen-idle").getByText(name).waitFor({ timeout: 15000 });
  const row = (on, id) => on.getByTestId("show-on-screen").locator(`[data-testid="operator-borrow-screen"][data-screen="${id}"]`);
  let mine;
  let theirs;

  await step("one's own screen on the day's set: the team's set dated today", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    mine = await api(owner, "POST", `/screens/pairings/${await code()}/confirm`, { name: `Owner TV ${stamp}`, setMode: "DAY" });
    await idle(`Team set ${stamp}`);
  });

  await step("…and its list has both the team's sets and one's own, not a stranger's", async () => {
    for (let i = 0; i < 10 && !(await tv.getByTestId("screen-set-picker").isVisible()); i++) {
      await tv.keyboard.press("Enter");
      await tv.getByTestId("screen-set-picker").waitFor({ timeout: 3000 }).catch(() => {});
    }
    const names = (await tv.getByTestId("screen-pick-set").allInnerTexts()).join("|");
    check("…the team's and one's own", names.includes(`Team set ${stamp}`) && names.includes(`Own set ${stamp}`) && !names.includes(`Guest set ${stamp}`), names);
    await tv.keyboard.press("Escape");
  });

  await step("someone else who leads the team's set doesn't change that screen by leading it", async () => {
    const r = await call(stranger, "PATCH", `/screens/${mine.id}`, { setlistId: null });
    check("…not theirs", r.status === 404, String(r.status));
  });

  await step("Show on a screen, on the set's page: the TV shows one's own set", async () => {
    page = phone;
    await signIn(phone, owner);
    await phone.goto(`${WEB}/sets/${ownSet.id}`);
    await phone.getByTestId("set-show-on-screen").click();
    await row(phone, mine.id).getByTestId("operator-borrow-go").click();
    await phone.getByTestId("show-on-screen-done").getByText(`Owner TV ${stamp} shows this set.`).waitFor();
    await row(phone, mine.id).getByText("Showing this set").waitFor();
    page = tv;
    await idle(`Own set ${stamp}`);
  });

  await step("paired by someone else too: theirs shows, and the first is on, showing another pairing", async () => {
    await api(owner, "POST", `/screens/${mine.id}/pair-again`);
    theirs = await api(guest, "POST", `/screens/pairings/${await code()}/confirm`, { name: `Guest TV ${stamp}`, setlistId: guestSet.id });
    await idle(`Guest set ${stamp}`);
    let seen;
    for (let i = 0; i < 20 && !seen?.standby; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      seen = (await api(owner, "GET", "/screens")).find((one) => one.id === mine.id);
    }
    check("…standing by, not online", seen.standby && !seen.online, JSON.stringify(seen));
  });

  await step("the first person shows their set again: the TV switches to their pairing", async () => {
    page = phone;
    await phone.reload();
    await phone.getByTestId("set-show-on-screen").click();
    await row(phone, mine.id).getByText("On, showing another of its pairings").waitFor();
    await row(phone, mine.id).getByTestId("operator-borrow-go").click();
    await phone.getByTestId("show-on-screen-done").waitFor();
    page = tv;
    await idle(`Own set ${stamp}`);
  });

  await step("while they present on it, the other is asked before taking over", async () => {
    const leader = await syncDevice(owner);
    devices.push(leader);
    leader.send({ type: "join", setId: ownSet.id });
    await leader.next((m) => m.type === "session");
    leader.send({ type: "lead" });
    await leader.next((m) => m.type === "session" && m.session?.leader.id === owner.id);
    leader.send({ type: "update", presenting: { itemId: item.id, slide: 0, black: false } });
    await leader.next((m) => m.type === "session" && !!m.session?.presenting);
    page = tv;
    await tv.getByText("A line here").first().waitFor({ timeout: 15000 });
    page = guestPhone;
    await signIn(guestPhone, guest);
    await guestPhone.goto(`${WEB}/sets/${guestSet.id}`);
    await guestPhone.getByTestId("set-show-on-screen").click();
    await row(guestPhone, theirs.id).getByTestId("operator-borrow-go").click();
    const busy = row(guestPhone, theirs.id).getByTestId("operator-borrow-busy");
    await busy.waitFor();
    const words = await guestPhone.getByTestId("show-on-screen").innerText();
    check("…not told who or what", !words.includes(`Own set ${stamp}`) && !words.includes("Show owner"), words);
    const refused = await call(guest, "POST", `/screens/${theirs.id}/borrow`, { setlistId: guestSet.id });
    check("…SCREEN_BUSY", refused.status === 409 && refused.body.code === "SCREEN_BUSY", JSON.stringify(refused.body));
    check("…the TV unchanged", await tv.getByText("A line here").first().isVisible());
    await busy.getByTestId("operator-borrow-take-over").click();
    await guestPhone.getByTestId("show-on-screen-done").waitFor();
    page = tv;
    await idle(`Guest set ${stamp}`);
  });

  await step("in Live, from the Sync panel", async () => {
    page = phone;
    await phone.goto(`${WEB}/sets/${ownSet.id}/live/${item.id}`);
    // Connected, so the page has hydrated: a press before is lost.
    await phone.locator('[data-testid="sync-control"][data-state-sync="on"]').first().waitFor();
    await phone.getByTestId("sync-control").first().click();
    const screens = phone.getByTestId("sync-screens");
    await phone.getByTestId("sync-screens-row").waitFor();
    if (!(await screens.isVisible())) await phone.getByTestId("sync-screens-row").click();
    await screens.click();
    await row(phone, mine.id).getByTestId("operator-borrow-go").click();
    page = tv;
    await tv.getByText(/A line here|Own set/).first().waitFor({ timeout: 15000 });
  });
} finally {
  for (const device of devices) device.close();
  await browser.close();
}
finish();

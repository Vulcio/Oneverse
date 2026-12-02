// Songs asked for in a set (issue #621), in the browser: a host who isn't in
// a team that uses Songverse finds the organisation's song by its songbook
// number in the Oneverse app's running order, then asks for one they can't
// find; the music leader puts a song in its place in Songverse's set, and
// declines another with a note; the organisation's admin sets "Song requests
// per set", and the running order says when the set can't take more.
import { chromium } from "playwright";
import { ONEVERSE, PLANIVERSE, WEB, call, check, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const plus = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const admin = await user("Song requests web global admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const planner = await user("Song requests web planner");
const leader = await user("Song requests web leader");
const presider = await user("Song requests web presider");

await call(admin, "PUT", "/admin/organizations/settings", { mode: "MULTI", anyoneCreates: true, reviewRequests: false });
const browser = await chromium.launch();
try {
  const org = (await call(planner, "POST", "/organizations", { name: `Requests web church ${stamp}` })).body;
  const base = `/organizations/${org.id}`;
  const hosts = (await call(planner, "POST", `${base}/groups`, { name: `Hosts ${stamp}` })).body;
  const music = (await call(planner, "POST", `${base}/groups`, { name: `Music ${stamp}`, usesSongverse: true })).body;
  const join = (who, teamId, n) => {
    sql(`insert into "OrganizationMembership" (id, "organizationId", "userId", role, "joinedAt", "updatedAt") values ('omsw${n}${stamp}', '${org.id}', '${who.id}', 'MEMBER', now(), now()) on conflict do nothing`);
    sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsw${n}${stamp}', '${teamId}', '${who.id}', 'MEMBER', now(), now())`);
  };
  join(presider, hosts.id, 1);
  join(leader, music.id, 2);
  const date = plus(5);
  const event = (
    await call(planner, "POST", `${base}/events`, {
      title: "Sunday",
      date,
      startTime: "10:00",
      timeZone: "UTC",
      hostUserId: planner.id,
      needs: [
        { teamId: hosts.id, parts: [], editsSet: true },
        { teamId: music.id, parts: [{ part: "DRUMS", count: 1 }] },
      ],
    })
  ).body;
  const partOf = (teamId) => event.needs.find((one) => one.teamId === teamId).teamEventId;
  await call(planner, "POST", `/teams/${music.id}/events/${partOf(music.id)}/dates/${date}/lineup`, { userId: leader.id, part: "LEAD" });
  await call(planner, "POST", `/teams/${hosts.id}/events/${partOf(hosts.id)}/dates/${date}/lineup`, { userId: presider.id, part: "LEAD" });
  const setlistId = (await call(planner, "GET", `/teams/${music.id}/event-dates?from=${date}&to=${date}`)).body.find((one) => one.eventId === partOf(music.id))?.setlistId;
  const book = (await call(planner, "POST", "/songbooks", { name: `Church songs ${stamp}`, abbreviation: "CSW", kind: "NUMBERED", organizationId: org.id })).body;
  const orgSong = (await call(planner, "POST", "/song-versions", { title: `Great is thy faithfulness ${stamp}`, language: "en", artists: ["Chisholm"], organizationId: org.id })).body;
  await call(planner, "POST", `/songbooks/${book.id}/entries`, { songVersionId: orgSong.id, entryCode: "12" });
  const expectHint = async (card) => {
    for (let tries = 0; tries < 10; tries++) {
      await card.getByTestId("organization-song-requests-input").fill("2");
      if (await card.getByText("Each set can ask for 2 songs, every request counted.").isVisible()) return;
      await card.page().waitForTimeout(500);
    }
  };
  const kind = (who, kinds) => call(who, "GET", "/users/me/notifications?limit=100").then((r) => r.body.items.filter((item) => kinds.includes(item.kind)));

  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
  page = await hostContext.newPage();
  await signIn(page, presider);

  await step("the host finds the organisation's song by its songbook number, in the running order", async () => {
    await page.goto(`${ONEVERSE}/sets/${setlistId}`);
    await page.getByTestId("running-order-title").waitFor();
    await page.getByTestId("running-order-add-song").click();
    const dialog = page.getByTestId("running-order-song-dialog");
    await dialog.getByTestId("running-order-song-search").fill("CSW 12");
    await dialog.getByTestId("running-order-song-result").filter({ hasText: `Great is thy faithfulness ${stamp}` }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByTestId("running-order-item-title").filter({ hasText: `Great is thy faithfulness ${stamp}` }).waitFor();
  });

  await step("a song they can't find, they ask for", async () => {
    await page.getByTestId("running-order-add-song").click();
    const dialog = page.getByTestId("running-order-song-dialog");
    await dialog.getByTestId("running-order-song-search").fill(`Oceans ${stamp}`);
    await dialog.getByText("No song found.").waitFor();
    await dialog.getByTestId("running-order-request").click();
    const form = page.getByTestId("running-order-request-dialog");
    check("the title is what they typed", (await form.getByTestId("song-request-title").inputValue()) === `Oceans ${stamp}`);
    await form.getByTestId("song-request-artist").fill("Hillsong United");
    await form.getByTestId("song-request-note").fill("For the offering");
    await form.getByTestId("song-request-send").click();
    await form.waitFor({ state: "hidden" });
    const line = page.getByTestId("running-order-item").filter({ hasText: `Oceans ${stamp}` });
    await line.waitFor();
    check("a Requested line", (await line.getAttribute("data-kind")) === "REQUEST" && (await line.getByTestId("running-order-requested").count()) === 1);
    await page.getByTestId("running-order-add-song").click();
    await dialog.getByTestId("running-order-song-search").fill(`Way maker ${stamp}`);
    await dialog.getByTestId("running-order-request").click();
    await form.getByTestId("song-request-artist").fill("Sinach");
    await form.getByTestId("song-request-send").click();
    await page.getByTestId("running-order-item").filter({ hasText: `Way maker ${stamp}` }).waitFor();
    check("the music leader is told", (await kind(leader, ["SONG_REQUESTED"])).length === 2);
  });

  await step("the organisation's admin limits requests per set, and the running order says when it's reached", async () => {
    const adminContext = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    const adminPage = await adminContext.newPage();
    await signIn(adminPage, planner);
    await adminPage.goto(`${PLANIVERSE}/organizations/${org.id}`);
    await adminPage.waitForLoadState("networkidle");
    const card = adminPage.getByTestId("organization-song-requests");
    await card.getByText("Empty: no limit.").waitFor();
    // Typed until the page has taken it (hydration).
    await expectHint(card);
    await card.getByTestId("organization-song-requests-save").click();
    await card.getByText("Each set can ask for 2 songs, every request counted.").waitFor();
    await card.getByTestId("organization-song-requests-save").filter({ hasText: "Saved" }).waitFor();
    check("saved", sql(`select "songRequestsPerSet" from "Organization" where id='${org.id}'`) === "2");
    await adminContext.close();
    await page.reload();
    await page.getByTestId("running-order-add-song").click();
    const dialog = page.getByTestId("running-order-song-dialog");
    await dialog.getByTestId("running-order-requests-left").filter({ hasText: "can't take more" }).waitFor();
    check("Request a song is off", await dialog.getByTestId("running-order-request").isDisabled());
    await page.keyboard.press("Escape");
  });

  await step("the music leader puts a song in a request's place in Songverse, and declines the other", async () => {
    const leaderContext = await browser.newContext({ viewport: { width: 1280, height: 1000 }, timezoneId: "UTC" });
    const leaderPage = await leaderContext.newPage();
    await signIn(leaderPage, leader);
    await call(leader, "POST", "/song-versions", { title: `Oceans ${stamp}`, language: "en", artists: ["Hillsong United"], teamId: music.id });
    await leaderPage.goto(`${WEB}/sets/${setlistId}`);
    const oceans = leaderPage.getByTestId("set-request-row").filter({ hasText: `Oceans ${stamp}` });
    await oceans.waitFor();
    check("who asked, and their note", (await oceans.innerText()).includes("Song requests web presider") && (await oceans.innerText()).includes("For the offering"));
    await oceans.getByTestId("set-request-choose").click();
    const choose = leaderPage.getByTestId("set-request-choose-dialog");
    check("the search starts from the title asked for", (await choose.getByTestId("set-request-search").inputValue()) === `Oceans ${stamp}`);
    await choose.getByTestId("set-request-result").filter({ hasText: `Oceans ${stamp}` }).first().click();
    await choose.waitFor({ state: "hidden" });
    await leaderPage.getByTestId("set-song-list").getByRole("link", { name: `Oceans ${stamp}` }).waitFor();
    check("the request is gone", (await leaderPage.getByTestId("set-request-row").filter({ hasText: `Oceans ${stamp}` }).count()) === 0);

    const waymaker = leaderPage.getByTestId("set-request-row").filter({ hasText: `Way maker ${stamp}` });
    await waymaker.getByTestId("set-request-decline").click();
    const decline = leaderPage.getByTestId("set-request-decline-dialog");
    await decline.getByTestId("set-request-decline-note").fill("Next month");
    await decline.getByTestId("set-request-decline-send").click();
    await waymaker.waitFor({ state: "detached" });
    const told = await kind(presider, ["SONG_REQUEST_ADDED", "SONG_REQUEST_DECLINED"]);
    check("the host is told both", told.length === 2 && told.some((one) => one.kind === "SONG_REQUEST_DECLINED" && one.data?.note === "Next month"), JSON.stringify(told));
    await leaderContext.close();
  });

  await step("the running order follows", async () => {
    await page.getByTestId("running-order-item-title").filter({ hasText: `Way maker ${stamp}` }).waitFor({ state: "detached", timeout: 10000 });
    const line = page.getByTestId("running-order-item").filter({ hasText: `Oceans ${stamp}` });
    await line.waitFor();
    check("the song in its place", (await line.getAttribute("data-kind")) === "SONG");
  });
} finally {
  await browser.close();
  await call(admin, "DELETE", "/admin/organizations/settings");
}
finish();

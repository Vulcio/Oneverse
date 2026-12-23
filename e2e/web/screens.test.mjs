// Screens (issue #186), in two browsers: a big screen opens /screen with no
// sign-in and shows a code and a QR code; the set's leader pairs it from
// /screens, then presents the set from Live - the screen shows the lyrics two
// lines at a time with the line before and after, follows Next and Previous
// (buttons, keys) across songs, goes black, switches to the chart, and goes
// back to a new code when it's disconnected.
import { chromium } from "playwright";
import { SCREEN, WEB, api, call, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const leader = await user("Presenter");
const set = await api(leader, "POST", "/setlists", { name: `Sunday ${stamp}` });
// The leader runs a team: a screen can be the team's (issue #222).
const band = await api(leader, "POST", "/teams", { name: `Screen team ${stamp}` });
const first = await api(leader, "POST", "/song-versions", {
  title: `Grace ${stamp}`,
  language: "en",
  artists: ["John Newton"],
  content: "{start_of_verse}\n[G]Amazing grace\nhow [C]sweet the sound\nthat saved a wretch\nlike me\n{end_of_verse}\n{start_of_chorus}\nI once was lost\nbut now am found\n{end_of_chorus}\n",
  contentFormat: "CHORDPRO",
  ccli: "22025",
});
const second = await api(leader, "POST", "/song-versions", { title: `Second ${stamp}`, language: "en", artists: ["Band"], content: "{start_of_verse}\nOne more song\nto end the set\n{end_of_verse}\n", contentFormat: "CHORDPRO" });
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: first.id });
const { items } = await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: second.id });

const browser = await chromium.launch();
try {
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const tablet = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  // How long the tablet waits for each session the server sends (ms); its answers to commands come at once.
  let sessionDelay = 0;
  await tablet.routeWebSocket(/\/sync/, (socket) => {
    const server = socket.connectToServer();
    server.onMessage((message) => {
      if (sessionDelay && JSON.parse(message).type === "session") setTimeout(() => socket.send(message), sessionDelay);
      else socket.send(message);
    });
  });
  const errors = [];
  tv.on("pageerror", (error) => errors.push(error.message));
  tablet.on("pageerror", (error) => errors.push(error.message));
  const screen = () => tv.getByTestId("screen-display");
  const lines = async () => (await tv.getByTestId("screen-lines").innerText()).replace(/\s*\n\s*/g, " / ");
  let code;

  await step("the screen, signed in nowhere, shows a code and a QR code to pair it", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    await tv.getByTestId("screen-pairing").waitFor();
    code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error(code);
    const link = await tv.getByTestId("screen-qr").getAttribute("data-link");
    if (link !== `${WEB}/screens?code=${code}`) throw new Error(link);
    if (!(await tv.getByTestId("screen-qr").locator("svg").count())) throw new Error("no QR code");
  });

  await step("no screen yet (issue #357): a card asks what the first one is for; Stage picked, the pairing form starts on it", async () => {
    page = tablet;
    await signIn(tablet, leader);
    await tablet.goto(`${WEB}/screens`);
    await tablet.getByTestId("screen-first").getByTestId("theme-preview").first().waitFor();
    await tablet.getByTestId("screen-first-stage").click();
    await tablet.locator('[data-testid="screen-role"] [data-value="stage"][aria-pressed="true"]').waitFor();
    await tablet.getByTestId("screen-role").getByText("Stage display", { exact: false }).first().waitFor();
  });

  await step("the leader opens the QR code's link, names the screen and picks the set: paired", async () => {
    page = tablet;
    await tablet.goto(`${WEB}/screens?code=${code}&setlistId=${set.id}`);
    await tablet.getByLabel("Code on the screen").waitFor();
    if ((await tablet.getByLabel("Code on the screen").inputValue()) !== `${code.slice(0, 3)}-${code.slice(3)}`) throw new Error("code not filled in");
    await tablet.getByLabel("Name").first().fill("Front TV");
    // For the stage (issue #637): Black won't cover it.
    await tablet.locator('[data-testid="screen-role"] [data-value="stage"]').click();
    await tablet.getByTestId("screen-owner").selectOption({ label: `Team: Screen team ${stamp}` });
    await tablet.getByTestId("screen-pair-form").getByRole("button", { name: "Pair screen" }).click();
    await tablet.getByTestId("screen-paired").getByText(`Front TV is paired: it shows Sunday ${stamp}`).waitFor();
    await tablet.getByTestId("screens-list").getByTestId("screen-Front TV").waitFor();
    // Screens, under Tools (issue #267): a tile, among the team's when filtered.
    await tablet.getByTestId("rail-screens").click();
    await tablet.waitForURL(`${WEB}/screens`);
    await tablet.getByTestId("screen-add").waitFor();
    await tablet.getByTestId("screens-list").getByTestId("screen-Front TV").waitFor();
    await tablet.getByTestId("screens-filter-user").click();
    await tablet.getByTestId("screens-list").getByTestId("screen-Front TV").waitFor({ state: "detached" });
    await tablet.getByTestId(`screens-filter-team:${band.id}`).click();
    await tablet.getByTestId("screens-list").getByTestId("screen-Front TV").waitFor();
    // The other tabs: the templates, and in them the widgets a template can place (issues #267, #431).
    if ((await tablet.getByTestId("screens-tabs").getByRole("tab").count()) !== 3) throw new Error("Screens should have three tabs");
    await tablet.getByTestId("screens-tab-templates").click();
    await tablet.getByTestId("builtin-themes").waitFor();
    // A template put on a screen in one tap (issue #357): Classic, the look it has anyway.
    await tablet.getByTestId("builtin-theme-classic").getByTestId("use-on").click();
    await tablet.getByTestId("use-on-Front TV").click();
    await tablet.getByText("Now on Front TV").waitFor();
    const [front] = await api(leader, "GET", `/screens?setlistId=${set.id}`);
    if (front.themeTemplate !== "classic") throw new Error(`template: ${front.themeTemplate}`);
    // Paired as a stage display (issue #637): Black leaves it showing.
    check("a stage display isn't covered by Black", front.blackOut === false, String(front.blackOut));
    await tablet.getByTestId("templates-view-widgets").click();
    await tablet.getByTestId("widgets-list").getByTestId("widget-countdown").getByText("Countdown").waitFor();
    await tablet.getByTestId("screens-tab-screens").click();
    await tablet.getByTestId("screen-add").waitFor();
    page = tv;
    // The screen claims its token and waits on the set.
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    await tv.getByTestId("screen-idle").getByText(`Sunday ${stamp}`).waitFor();
  });

  await step("presenting from Live: the screen shows the first slide, the title and the credits, only the lines being sung (issue #431)", async () => {
    page = tablet;
    await tablet.evaluate(() => localStorage.setItem("songverse.mode", "live"));
    await tablet.goto(`${WEB}/sets/${set.id}/live/${items[0].id}`);
    const control = tablet.getByTestId("sync-control").first();
    // In the live session by default (issue #561).
    await tablet.locator('[data-testid="sync-control"][data-state-sync="on"]').first().waitFor();
    await control.click();
    await tablet.getByTestId("sync-menu").getByRole("button", { name: "Lead the set", exact: true }).click();
    await tablet.locator('[data-testid="sync-control"][data-state-sync="leading"]').first().waitFor();
    await control.click();
    await tablet.getByTestId("sync-menu").getByText("Front TV (screen)").waitFor();
    await tablet.getByTestId("sync-present").click();
    await tablet.getByTestId("present-panel").waitFor();
    await tablet.getByTestId("present-slide").getByText("Slide 1 of 3 · 1 screen").waitFor();
    page = tv;
    await tv.getByTestId("screen-lyrics").waitFor({ timeout: 10000 });
    if ((await lines()) !== "Amazing grace / how sweet the sound") throw new Error(await lines());
    if ((await tv.getByTestId("screen-after").count()) !== 0) throw new Error("the default look shows the next line");
    await tv.getByText(`Grace ${stamp}`, { exact: false }).first().waitFor();
    await tv.locator('[data-testid="widget-credits"], [data-testid="screen-credits"]').getByText("CCLI song 22025", { exact: false }).waitFor();
  });

  await step("Next, then the down arrow (a pedal's key): the screen follows", async () => {
    page = tablet;
    await tablet.getByTestId("present-next").click();
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="1"]').waitFor();
    if ((await lines()) !== "that saved a wretch / like me") throw new Error(await lines());
    if ((await tv.getByTestId("screen-before").count()) !== 0) throw new Error("the default look shows the line before");
    page = tablet;
    await tablet.keyboard.press("ArrowDown");
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="2"]').waitFor();
    if ((await lines()) !== "I once was lost / but now am found") throw new Error(await lines());
  });

  await step("past the song's last slide: the next song; back past its first: the last slide of the one before", async () => {
    page = tablet;
    await tablet.keyboard.press("PageDown");
    await tablet.waitForURL(`**/live/${items[1].id}`);
    page = tv;
    await tv.locator(`[data-testid="screen-showing"][data-item="${items[1].id}"][data-slide="0"]`).waitFor();
    if ((await lines()) !== "One more song / to end the set") throw new Error(await lines());
    page = tablet;
    await tablet.keyboard.press("ArrowUp");
    await tablet.waitForURL(`**/live/${items[0].id}`);
    page = tv;
    await tv.locator(`[data-testid="screen-showing"][data-item="${items[0].id}"][data-slide="2"]`).waitFor();
  });

  await step("pressed twice before the session with the first comes back: two slides (issue #813)", async () => {
    page = tablet;
    sessionDelay = 500;
    await tablet.keyboard.press("ArrowUp");
    // Answered by now, the session with it still to come.
    await tablet.waitForTimeout(250);
    await tablet.keyboard.press("ArrowUp");
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="0"]').waitFor();
    sessionDelay = 0;
    page = tablet;
    await tablet.locator('[data-testid="present-panel"][data-slide="0"]').waitFor();
    await tablet.waitForTimeout(700);
  });

  await step("a key right as the Sync panel closes is Live's, not the panel's (issue #813)", async () => {
    page = tablet;
    await tablet.getByTestId("sync-control").first().click();
    await tablet.getByTestId("sync-menu").waitFor();
    // As soon as it starts closing: a slow frame could be longer than the time it takes to go.
    const closing = await tablet.evaluate(async () => {
      const panel = document.querySelector('[data-testid="sync-menu"]');
      const started = new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          if (panel.isConnected && !panel.hasAttribute("data-closed")) return;
          observer.disconnect();
          const still = panel.isConnected;
          document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
          resolve(still);
        });
        observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-closed"] });
      });
      document.querySelector('[data-testid="sync-control"]').click();
      return started;
    });
    if (!closing) throw new Error("the panel was gone already");
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="1"]').waitFor();
  });

  await step("a section picked on the tablet, then Black: the screen shows nothing", async () => {
    // Front TV now faces the room (Classic): Black covers it (issue #637).
    const [front] = await api(leader, "GET", `/screens?setlistId=${set.id}`);
    await api(leader, "PATCH", `/screens/${front.id}`, { blackOut: true });
    await tv.reload();
    page = tablet;
    await tablet.getByTestId("present-section").first().click();
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="0"]').waitFor();
    page = tablet;
    await tablet.getByTestId("present-black").click();
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-black="true"]').waitFor();
    // Faded to black, then nothing left to read (issue #194).
    await tv.getByTestId("screen-lyrics").waitFor({ state: "detached", timeout: 3000 }).catch(() => {
      throw new Error("lyrics while black");
    });
    page = tablet;
    await tablet.getByTestId("present-black").click();
    page = tv;
    await tv.getByTestId("screen-lyrics").waitFor();
  });

  await step("switched to the chart from the phone: the band's chart, the pass being sung marked, the slide's lines lit", async () => {
    const [mine] = await api(leader, "GET", `/screens?setlistId=${set.id}`);
    await api(leader, "PATCH", `/screens/${mine.id}`, { mode: "CHART" });
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-mode="CHART"]').waitFor({ timeout: 10000 });
    await tv.getByTestId("screen-chart").locator("[data-pass][data-current]").getByText("Amazing grace", { exact: false }).waitFor();
    await tv.getByTestId("screen-chart").getByText("G", { exact: true }).first().waitFor();
    // The slide's two lines lit, the rest of the section dimmed (issue #431).
    const lit = await tv.locator('[data-testid="screen-chart"][data-highlight] [data-current] [data-line][data-now]').count();
    if (lit !== 2) throw new Error(`lit lines: ${lit}`);
  });

  await step("the line sung tapped on the tablet (issue #561): the stage chart lights it alone, Live marks it", async () => {
    page = tablet;
    await tablet.getByTestId("present-line").nth(1).click();
    await tablet.locator('[data-testid="present-line"][aria-current="true"]').getByText("how sweet the sound").waitFor();
    page = tv;
    const now = tv.locator('[data-testid="screen-chart"][data-highlight] [data-current] [data-line][data-now]');
    // (Its chords between the words.)
    await now.filter({ hasText: /sweet the sound/ }).waitFor();
    if ((await now.count()) !== 1) throw new Error(`lit lines: ${await now.count()}`);
    page = tablet;
    // (Its chord in the words, between zero-width spaces.)
    await tablet.locator("[data-live-line]").filter({ hasText: /sound/ }).waitFor();
    // Next: the slide's lines again, until someone says which is sung.
    await tablet.getByTestId("present-next").click();
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="1"]').waitFor();
    await tv.locator('[data-testid="screen-chart"] [data-line][data-now]').nth(1).waitFor();
  });

  await step("disconnected from the phone: the screen goes back to a new code", async () => {
    page = tablet;
    await tablet.goto(`${WEB}/screens?setlistId=${set.id}`);
    const row = tablet.getByTestId("screens-list").getByTestId("screen-Front TV");
    // Connected: its tile says so (issue #267).
    if ((await row.getAttribute("data-online")) !== "true") throw new Error(`not shown as connected: ${await row.getByTestId("screen-status").innerText()}`);
    // Disconnect, on the tile itself (issue #288).
    await row.getByRole("button", { name: "Disconnect" }).click();
    await row.getByRole("button", { name: "Disconnect it" }).click();
    await row.waitFor({ state: "detached" });
    page = tv;
    await tv.getByTestId("screen-pairing").waitFor({ timeout: 10000 });
    const again = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    if (again === code) throw new Error("the same code");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

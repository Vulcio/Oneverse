// YouTube videos on slides (issue #688): pasted into the editor as an address, a YouTube video goes on the
// slide in the middle at 16:9, its picture standing in for it while it's edited; its panel changes where it
// starts and ends, its sound and loop, and says it plays only online. A template's video place takes one too.
// In Play it plays in YouTube's privacy-enhanced player, as the slide says; offline, its picture shows with the
// network crossed out. No page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck YouTube");
const deck = await api(maker, "POST", "/decks", { name: `YouTube ${stamp}` });
const place = { id: "el_place", kind: "shape", shape: "rect", holds: "video", x: 1200, y: 600, w: 640, h: 360 };
const slides = [
  { id: "sld_one", background: { color: "#203040" }, elements: [] },
  { id: "sld_two", background: { color: "#402030" }, elements: [place] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
const current = async () => (await api(maker, "GET", `/decks/${deck.id}`)).document;

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, the deck open", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    // YouTube itself isn't reached from the tests: its player and pictures answered with nothing (routed once signed
    // in: routed from the start, the sign-in's last redirect was aborted here).
    await page.route(/^https:\/\/([\w-]+\.)?(youtube-nocookie\.com|ytimg\.com|youtube\.com)\//, (route) => route.fulfill({ status: 204, body: "" }));
  });

  await step("YouTube: a link that isn't one is refused, a real one shows the video's picture", async () => {
    await page.getByTestId("insert-youtube").click();
    const dialog = page.getByTestId("youtube-dialog");
    await dialog.getByTestId("youtube-link").fill("https://vimeo.com/12345");
    await dialog.getByTestId("youtube-not-a-link").waitFor();
    if (!(await dialog.getByTestId("youtube-put").isDisabled())) throw new Error("a link that isn't YouTube's can be put on the slide");
    await dialog.getByTestId("youtube-link").fill("https://youtu.be/dQw4w9WgXcQ?t=42");
    const picture = await dialog.getByTestId("youtube-picture").getAttribute("src");
    if (picture !== "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg") throw new Error(picture);
  });

  let id;
  await step("…put on the slide: in the middle at 16:9, its picture in the editor rather than the player", async () => {
    await page.getByTestId("youtube-put").click();
    await page.getByTestId("youtube-dialog").waitFor({ state: "detached" });
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const element = (await current()).slides[0].elements.find((one) => one.kind === "youtube");
    if (!element || element.video !== "dQw4w9WgXcQ" || element.start !== 42 || Math.abs(element.w / element.h - 16 / 9) > 0.01 || Math.abs(element.x + element.w / 2 - 960) > 1 || Math.abs(element.y + element.h / 2 - 540) > 1) throw new Error(JSON.stringify(element));
    id = element.id;
    await page.locator(`[data-testid="deck-stage"] [data-element="youtube"][data-still]`).waitFor();
    if (await page.locator('[data-testid="deck-stage"] iframe').count()) throw new Error("the editor plays the video");
  });

  await step("its panel: where it starts and ends, sound, loop, and that it plays only online", async () => {
    const panel = page.getByTestId("element-panel");
    await panel.getByText("YouTube video", { exact: true }).first().waitFor();
    await panel.getByTestId("youtube-online-only").waitFor();
    if ((await panel.getByTestId("youtube-start").inputValue()) !== "0:42") throw new Error(await panel.getByTestId("youtube-start").inputValue());
    await panel.getByTestId("youtube-start").fill("1:05");
    await panel.getByTestId("youtube-start").press("Enter");
    await panel.getByTestId("youtube-end").fill("2:00");
    await panel.getByTestId("youtube-end").press("Enter");
    await panel.getByTestId("video-sound").uncheck();
    await panel.getByTestId("video-loop").check();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const element = (await current()).slides[0].elements.find((one) => one.id === id);
    if (element?.start !== 65 || element.end !== 120 || element.muted !== true || element.loop !== true) throw new Error(JSON.stringify(element));
  });

  await step("a template's video place takes a YouTube video, where the place was", async () => {
    await page.getByTestId("slide-list").locator('[data-slide-id="sld_two"]').first().click();
    await page.locator('[data-testid="slide-element"][data-element-id="el_place"]').click();
    await page.getByTestId("holder-youtube").click();
    await page.getByTestId("youtube-dialog").getByTestId("youtube-link").fill("https://www.youtube.com/watch?v=jNQXAC9IVRw");
    await page.getByTestId("youtube-put").click();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    await page.waitForTimeout(800);
    const element = (await current()).slides[1].elements.find((one) => one.id === "el_place");
    if (element?.kind !== "youtube" || element.video !== "jNQXAC9IVRw" || element.x !== 1200 || element.w !== 640) throw new Error(JSON.stringify(element));
  });

  await step("Play: it plays in YouTube's privacy-enhanced player, from where it starts to its end, looped, without sound", async () => {
    await page.getByTestId("slide-list").locator('[data-slide-id="sld_one"]').first().click();
    await page.getByTestId("deck-play").click();
    const frame = page.locator('[data-testid="deck-player-stage"] iframe[data-element="youtube"]');
    await frame.waitFor({ state: "attached" });
    const src = new URL(await frame.getAttribute("src"));
    if (src.origin !== "https://www.youtube-nocookie.com" || src.pathname !== "/embed/dQw4w9WgXcQ" || src.searchParams.get("start") !== "65" || src.searchParams.get("end") !== "120" || src.searchParams.get("mute") !== "1" || src.searchParams.get("playlist") !== "dQw4w9WgXcQ") throw new Error(src.href);
  });

  await step("offline: its picture, with the network crossed out, rather than a player that can't load", async () => {
    await context.setOffline(true);
    await page.locator('[data-testid="deck-player-stage"] [data-testid="youtube-offline"]').waitFor();
    if (await page.locator('[data-testid="deck-player-stage"] iframe').count()) throw new Error("the player is still there offline");
    await context.setOffline(false);
    await page.locator('[data-testid="deck-player-stage"] iframe[data-element="youtube"]').waitFor({ state: "attached" });
    await page.keyboard.press("Escape");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

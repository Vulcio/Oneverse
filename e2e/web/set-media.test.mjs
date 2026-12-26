// Videos and photos straight into a set (issue #906) in the browser: Add to the set's Photos takes
// several at once, a HEIC among them, in the order one puts them; Video takes a file or a YouTube link;
// audio, a track after the other (issue #909); photos cropped, a gallery's length and style, a video's in and out points;
// all changed with their pencil, on the set's page and in the Oneverse app's running order; on a paired
// screen, the photos go round by themselves and the video plays its part; a gallery turned into a presentation.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { ONEVERSE, SCREEN, WEB, addToSet, api, closeAddToSet, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

// 64 x 48, its left half red and its right half blue, as an iPhone writes them (HEVC in HEIF).
const HEIC =
  "AAAAHGZ0eXBoZWljAAAAAG1pZjFoZWljbWlhZgAAAX1tZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAABoQABAAAAAAAAAGUAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABodmMxAAAAAA5waXRtAAAAAAABAAAA/WlwcnAAAADdaXBjbwAAAHZodmNDAQNwAAAAkAAAAAAAHvAA/P34+AAADwNgAAEAGEABDAH//wNwAAADAJAAAAMAAAMAHroCQGEAAQAqQgEBA3AAAAMAkAAAAwAAAwAeoCCBBZbq5Ka5uAhoMCAAAAMDIAAAAwAhYgABAAZEAcFzwIkAAAATY29scm5jbHgAAQANAAaAAAAAFGlzcGUAAAAAAAAAQAAAAEAAAAAoY2xhcAAAAEAAAAABAAAAMAAAAAEAAAAAAAAAAv////AAAAACAAAAEHBpeGkAAAAAAwgICAAAABhpcG1hAAAAAAAAAAEAAQWBAgMFhAAAAG1tZGF0AAAAYSgBrwngOSMkv//5BH//+MRuQ/gUZcF//HTh9/h2cf/79X9RGNYssf4K3Ob5i2gqxGOY6p8pXymcDUtb3x7NpSFZpAgS8B005Sybj3rnvPEaiqYA/7XMJG+rRO5wMeGuDGA=";
const tmp = mkdtempSync("/tmp/set-media-web-");
writeFileSync(`${tmp}/phone.heic`, Buffer.from(HEIC, "base64"));
for (const color of ["green", "yellow"]) execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=${color}:size=64x48`, "-frames:v", "1", `${tmp}/${color}.png`]);
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "3", `${tmp}/welcome.webm`]);
for (const [name, frequency] of [["one", 330], ["two", 550]]) execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${frequency}`, "-t", "2", `${tmp}/${name}.wav`]);
writeFileSync(`${tmp}/old.aiff`, "not one we take");
writeFileSync(`${tmp}/old.mkv`, "not one we take");
writeFileSync(`${tmp}/broken.mp4`, "nothing plays this");

let page;
const step = stepper(() => page);
const leader = await user("Setmediaweb leader");
const set = await api(leader, "POST", "/setlists", { name: `Media web ${stamp}` });
const itemNamed = async (name) => (await api(leader, "GET", `/setlists/${set.id}`)).items.find((item) => item.deck?.name === name);
const slidesOf = async (item) => (await api(leader, "GET", `/setlists/${set.id}/items/${item.id}/song`)).deck;
const row = (name) => page.getByTestId("set-song-row").filter({ hasText: name });

const browser = await chromium.launch();
try {
  page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, leader);
  await page.goto(`${WEB}/sets/${set.id}`);

  await step("several photos at once, a HEIC among them, one moved first", async () => {
    const panel = await addToSet(page, { filter: "photos" });
    await panel.getByTestId("set-media-photos").setInputFiles([`${tmp}/green.png`, `${tmp}/yellow.png`, `${tmp}/phone.heic`, `${tmp}/old.mkv`]);
    await panel.locator('[data-testid="set-media-photo"][data-name="phone.heic"]').waitFor({ timeout: 30_000 });
    await panel.getByTestId("set-media-error").getByText("old.mkv").waitFor();
    // Drawn as it was taken: red on the left, blue on the right.
    const [left, right] = await panel.locator('[data-name="phone.heic"] img').evaluate(async (img) => {
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight });
      const context = canvas.getContext("2d");
      context.drawImage(img, 0, 0);
      return [8, 56].map((x) => [...context.getImageData(x, 24, 1, 1).data]);
    });
    if (!(left[0] > 180 && left[2] < 90 && right[2] > 180 && right[0] < 90)) throw new Error(JSON.stringify([left, right]));
    await panel.locator('[data-name="phone.heic"]').getByTestId("set-media-earlier").click();
    await panel.locator('[data-name="phone.heic"]').getByTestId("set-media-earlier").click();
    await panel.getByTestId("set-media-name").fill("Camp");
    await panel.getByTestId("set-media-seconds").selectOption("5");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/photos.png` });
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Camp is in the set.").waitFor();
    const deck = await slidesOf(await itemNamed("Camp"));
    const names = deck.document.slides.map((slide) => slide.name).join();
    if (names !== "phone,green,yellow" || deck.files.some((file) => file.filename.startsWith("phone") && file.mimeType !== "image/jpeg")) throw new Error(`${names} ${JSON.stringify(deck.files)}`);
  });

  await step("a video: an MKV refused, one that can't be played said, then a WebM", async () => {
    const panel = await addToSet(page, { filter: "video" });
    await panel.getByTestId("set-media-video").setInputFiles(`${tmp}/old.mkv`);
    await panel.getByTestId("set-media-error").getByText("old.mkv isn't an MP4").waitFor();
    await panel.getByTestId("set-media-video").setInputFiles(`${tmp}/broken.mp4`);
    await panel.getByTestId("set-media-unplayable").waitFor();
    await panel.getByTestId("set-media-video").setInputFiles(`${tmp}/welcome.webm`);
    await panel.getByTestId("set-media-unplayable").waitFor({ state: "detached" });
    await panel.getByTestId("set-media-file").getByText("0:03").waitFor();
    await panel.getByTestId("set-media-start").fill("0:01");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/video.png` });
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("welcome is in the set.").waitFor();
    const { document } = await slidesOf(await itemNamed("welcome"));
    if (document.slides[0].seconds !== 2 && document.slides[0].seconds !== 3) throw new Error(JSON.stringify(document));
  });

  await step("a YouTube link, starting where it was shared", async () => {
    const panel = await addToSet(page, { filter: "video" });
    await panel.getByTestId("set-media-youtube").fill("https://youtu.be/dQw4w9WgXcQ?t=65");
    await panel.getByTestId("set-media-youtube-picture").waitFor();
    if ((await panel.getByTestId("set-media-start").inputValue()) !== "1:05") throw new Error("not where it was shared");
    await panel.getByTestId("set-media-name").fill("Song clip");
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Song clip is in the set.").waitFor();
    await closeAddToSet(page);
    await row("Song clip").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/set.png` });
  });

  await step("the photos changed with their pencil: one added between, one taken out", async () => {
    await row("Camp").getByText("3 photos").waitFor();
    await row("Camp").getByTestId("set-media-edit").click();
    const dialog = page.getByTestId("set-media-dialog");
    await dialog.locator('[data-name="yellow"]').waitFor();
    await dialog.getByTestId("set-media-photos").setInputFiles(`${tmp}/green.png`);
    const added = dialog.locator('[data-name="green.png"]');
    await added.getByTestId("set-media-earlier").click();
    await dialog.locator('[data-name="phone"]').getByTestId("set-media-remove").click();
    await dialog.getByTestId("set-media-loop").check();
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    const deck = await slidesOf(await itemNamed("Camp"));
    const names = deck.document.slides.map((slide) => slide.name).join();
    if (names !== "green,green,yellow" || !deck.media.loop) throw new Error(`${names} ${JSON.stringify(deck.media)}`);
  });

  await step("a gallery given 2 seconds for 3 photos is said to be too short; one cropped, its point of interest set (issue #909)", async () => {
    await row("Camp").getByTestId("set-media-edit").click();
    const dialog = page.getByTestId("set-media-dialog");
    await dialog.locator('[data-name="yellow"]').waitFor();
    await dialog.getByTestId("set-media-seconds").selectOption("total");
    await dialog.getByTestId("set-media-total").fill("soon");
    if (await dialog.getByTestId("set-media-save").isEnabled()) throw new Error("saved without a time");
    await dialog.getByTestId("set-media-total").fill("2");
    await dialog.getByTestId("set-media-too-short").getByText("0:03").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/too-short.png` });
    await dialog.getByTestId("set-media-total").fill("3:40");
    await dialog.getByTestId("set-media-lasts").getByText("73.3 seconds").waitFor();
    await dialog.getByTestId("set-media-style").selectOption("canvas");
    await dialog.locator('[data-name="yellow"]').getByTestId("set-media-crop").click();
    await dialog.getByTestId("photo-crop-part").waitFor();
    const area = await dialog.getByTestId("photo-cropper-area").boundingBox();
    // `grab`: where on it, away from the point of interest in its middle.
    const dragTo = async (testId, x, y, grab = 0.5) => {
      const from = await dialog.getByTestId(testId).boundingBox();
      await page.mouse.move(from.x + from.width * grab, from.y + from.height * grab);
      await page.mouse.down();
      await page.mouse.move(area.x + area.width * x, area.y + area.height * y, { steps: 4 });
      await page.mouse.up();
    };
    await dialog.getByTestId("photo-shape").selectOption("1:1");
    await dragTo("photo-crop-part", 0, 0.2, 0.2);
    await dragTo("photo-focus", 0.2, 0.25);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/crop.png` });
    await dialog.getByTestId("photo-crop-done").click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gallery.png` });
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    const { media, document } = await slidesOf(await itemNamed("Camp"));
    const use = media.photos?.[document.slides[2].id];
    if (media.total !== 220 || use?.crop.l !== 0 || Math.abs(use.crop.r - 0.25) > 0.01 || Math.abs(use.focus.x - 0.2) > 0.02 || Math.abs(use.focus.y - 0.25) > 0.02) throw new Error(JSON.stringify(media));
  });

  await step("two tracks, one renamed and moved first; an AIFF refused", async () => {
    const panel = await addToSet(page, { filter: "audio" });
    await panel.getByTestId("set-media-audio").setInputFiles([`${tmp}/one.wav`, `${tmp}/two.wav`, `${tmp}/old.aiff`]);
    await panel.getByTestId("set-media-error").getByText("old.aiff").waitFor();
    await panel.locator('[data-testid="set-media-track"][data-name="two"]').getByTestId("set-media-earlier").click();
    await panel.locator('[data-testid="set-media-track"][data-name="two"]').getByTestId("set-media-track-name").fill("Welcome");
    // Its in and out points, typed (picked while it plays, as the video's).
    const [second] = [panel.locator('[data-testid="set-media-track"][data-name="one"]')];
    await second.getByTestId("set-media-trim").click();
    await second.getByTestId("set-media-start").fill("0:00.5");
    await second.getByTestId("set-media-end").fill("0:00.2");
    if (await panel.getByTestId("set-media-save").isEnabled()) throw new Error("a track that ends before it starts");
    await second.getByTestId("set-media-end").fill("0:01.5");
    await panel.getByTestId("set-media-title").check();
    await panel.getByTestId("set-media-name").fill("Walk-in");
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/audio.png` });
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Walk-in is in the set.").waitFor();
    await closeAddToSet(page);
    await row("Walk-in").getByText("2 tracks").waitFor();
    const { document } = await slidesOf(await itemNamed("Walk-in"));
    if (document.slides.map((slide) => `${slide.name} ${slide.seconds}`).join() !== "Welcome 2,one 1" || document.slides[1].elements[0].start !== 0.5 || document.slides[1].elements[0].end !== 1.5) throw new Error(JSON.stringify(document));
    await row("Walk-in").getByRole("link", { name: "Walk-in" }).click();
    await page.getByTestId("set-audio-tracks").locator("audio").nth(1).waitFor();
    await page.goBack();
  });

  await step("the video's in and out points picked while it's watched", async () => {
    await row("welcome").getByTestId("set-media-edit").click();
    const dialog = page.getByTestId("set-media-dialog");
    const film = dialog.getByTestId("set-media-trimmer").locator("video");
    await page.waitForFunction(() => document.querySelector('[data-testid="set-media-trimmer"] video')?.readyState >= 1);
    const go = (to) => film.evaluate((video, to) => new Promise((resolve) => ((video.onseeked = resolve), (video.currentTime = to))), to);
    await go(2.5);
    await dialog.getByTestId("set-media-out").click();
    await go(1.2);
    await dialog.getByTestId("set-media-in").click();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/trim.png` });
    await dialog.getByTestId("set-media-play-part").click();
    await page.waitForFunction(() => {
      const video = document.querySelector('[data-testid="set-media-trimmer"] video');
      return video.paused && video.currentTime >= 2.5;
    });
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    const element = (await slidesOf(await itemNamed("welcome"))).document.slides[0].elements[0];
    if (element.start !== 1.2 || element.end !== 2.5) throw new Error(JSON.stringify(element));
  });

  await step("the video plays from its start in the set's page of it", async () => {
    await row("welcome").getByRole("link", { name: "welcome" }).click();
    const video = page.getByTestId("set-deck-slides").locator("video");
    await video.waitFor();
    await page.waitForFunction(() => (document.querySelector('[data-testid="set-deck-slides"] video')?.currentTime ?? 0) >= 1);
    if (!(await video.evaluate((one) => one.muted))) throw new Error("heard in a preview");
    await page.goBack();
  });

  await step("the same in the Oneverse app's running order", async () => {
    const songverse = page;
    page = await songverse.context().newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(`${ONEVERSE}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("running-order-item").filter({ hasText: "Song clip" }).getByTestId("set-media-edit").click();
    const dialog = page.getByTestId("set-media-dialog");
    await dialog.getByTestId("set-media-name").fill("Clip");
    await dialog.getByTestId("set-media-end").fill("0:30");
    if (await dialog.getByTestId("set-media-save").isEnabled()) throw new Error("ends before it starts");
    await dialog.getByTestId("set-media-end").fill("2:00");
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    await page.getByTestId("running-order-item").filter({ hasText: "Clip" }).waitFor();
    await page.close();
    page = songverse;
  });

  await step("on a screen: the photos follow one another, the last back to the first; the video plays, without sound until a click", async () => {
    const camp = await itemNamed("Camp");
    await api(leader, "PATCH", `/setlists/${set.id}/items/${camp.id}`, { media: { shown: { kind: "photos", seconds: 1, loop: true } } });
    const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    // As a TV's browser is: no sound on a page nobody has clicked. (Playwright's own calls count as clicks, so it's said here.)
    await tv.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      let clicked = false;
      addEventListener("pointerdown", () => (clicked = true), true);
      HTMLMediaElement.prototype.play = function () {
        return this.muted || clicked ? play.call(this) : Promise.reject(new DOMException("Nobody clicked", "NotAllowedError"));
      };
    });
    tv.setDefaultTimeout(10_000);
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").textContent()).replace(/\W/g, "");
    await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `TV ${stamp}`, setlistId: set.id });
    const desk = await syncDevice(leader);
    try {
      desk.send({ type: "join", setId: set.id, deviceId: `media-${stamp}` });
      await desk.next((m) => m.type === "session");
      const command = async (op) => {
        const id = `media-${op.kind}-${Date.now()}`;
        desk.send({ type: "command", id, op });
        const answer = await desk.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);
        if (answer?.type !== "ack") throw new Error(JSON.stringify(answer));
      };
      const present = (itemId) => command({ kind: "present", presenting: { itemId, slide: 0, black: false } });
      await command({ kind: "lead" });
      desk.drain();
      await present(camp.id);
      await tv.waitForFunction(() => [...document.querySelectorAll(".sv-deck img")].some((img) => img.complete && img.naturalWidth === 64));
      const { slides } = (await slidesOf(camp)).document;
      if (slides.length !== 3) throw new Error(JSON.stringify(slides));
      const seen = [];
      let rev = 0;
      while (seen.length < 4) {
        const { session } = await desk.next((m) => m.type === "session" && !!m.session?.presenting && m.session.presentingRev > rev, 6000);
        rev = session.presentingRev;
        seen.push(session.presenting.slide);
      }
      if (seen.join() !== "0,1,2,0") throw new Error(seen.join());
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/tv-photos.png` });
      await present((await itemNamed("welcome")).id);
      await tv.waitForFunction(() => (document.querySelector(".sv-deck video")?.currentTime ?? 0) > 1.2);
      if (!(await tv.locator(".sv-deck video").evaluate((video) => video.muted))) throw new Error("a page nobody clicked can't have sound");
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/tv-video.png` });
      await tv.mouse.click(600, 300);
      await tv.waitForFunction(() => document.querySelector(".sv-deck video")?.muted === false);
      // Prints on a canvas: a slow zoom that goes on as the view leaves for the next.
      await api(leader, "PATCH", `/setlists/${set.id}/items/${camp.id}`, { media: { shown: { kind: "photos", seconds: 3, style: "canvas" } } });
      // The screen had it already: it's told that its set changed.
      await present(camp.id);
      const zoomed = () => tv.evaluate(() => [...document.querySelectorAll(".sv-deck [data-zoom]")].map((one) => new DOMMatrix(getComputedStyle(one).transform).a));
      await tv.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector(".sv-deck [data-zoom]") ?? document.body).transform).a > 1.02);
      const before = Math.max(...(await zoomed()));
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/tv-canvas.png` });
      await tv.waitForFunction(() => document.querySelectorAll('.sv-deck[data-phase="out"] [data-zoom]').length === 1);
      if (process.env.SHOTS) await tv.screenshot({ path: `${process.env.SHOTS}/tv-canvas-flight.png` });
      if (Math.max(...(await zoomed())) < before) throw new Error(`the zoom began again: ${await zoomed()}`);
      // Audio: one track, then the next by itself, its name on the screen.
      await present((await itemNamed("Walk-in")).id);
      await tv.getByText("Welcome").waitFor();
      await tv.waitForFunction(() => (document.querySelector(".sv-deck audio")?.currentTime ?? 0) > 0.3 && !document.querySelector(".sv-deck audio").muted);
      await tv.locator(".sv-deck").getByText("one", { exact: true }).waitFor();
    } finally {
      desk.close();
      await tv.close();
    }
  });

  await step("a YouTube link pasted in Add to the set's search, then in the search box (issue #997)", async () => {
    await page.route("https://i.ytimg.com/**", (route) => route.fulfill({ status: 204, body: "" }));
    const tubes = async () => (await api(leader, "GET", `/setlists/${set.id}`)).items.filter((item) => item.deck?.media?.youtube);
    const before = (await tubes()).length;
    const panel = await addToSet(page);
    await panel.getByTestId("set-add-search").fill("https://youtu.be/dQw4w9WgXcQ?t=42");
    await panel.getByTestId("set-add-youtube").getByText("YouTube, from 0:42").waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/add-link.png` });
    await page.keyboard.press("Enter");
    await panel.getByTestId("set-add-status").getByText("YouTube video is in the set.").waitFor();
    let now = await tubes();
    if (now.length !== before + 1 || now.at(-1).deck.media.youtube !== "dQw4w9WgXcQ" || now.at(-1).deck.media.start !== 42) throw new Error(JSON.stringify(now.map((item) => item.deck)));
    await closeAddToSet(page);
    // From anywhere: the sets it can go in, not a search of its letters.
    await page.goto(`${WEB}/library`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await page.getByTestId("search-youtube-video").waitFor();
    const choice = page.getByTestId("search-youtube").getByText(`Media web ${stamp}`);
    await choice.waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/search-link.png` });
    await choice.click();
    await page.waitForURL(`${WEB}/sets/${set.id}`);
    await row("YouTube video").nth(1).waitFor();
    now = await tubes();
    if (now.length !== before + 2) throw new Error(`${now.length}`);
  });

  await step("a gallery turned into a presentation, to open in Oneverse Slides", async () => {
    await row("Camp").getByRole("link", { name: "Camp" }).click();
    await page.getByTestId("turn-into-slides").click();
    await page.getByRole("link", { name: "Open in Oneverse Slides" }).waitFor();
    if ((await itemNamed("Camp")).deck.media) throw new Error("still the set's own");
  });
  if (errors.length) throw new Error(errors.join("\n"));
} finally {
  await browser.close();
}
finish();

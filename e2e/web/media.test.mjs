// Media (issue #910) in the browser: files and a YouTube video added on Oneverse's Media page, searched,
// cropped, named; picked from "Add to the set" with how they're usually shown, and what's added there
// kept in the team's Media when it's asked for; deleting one a set to come shows says so, and the bin
// gives it back; what images are kept as, chosen for the server.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { ONEVERSE, WEB, addToSet, api, closeAddToSet, dragFiles, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

const tmp = mkdtempSync("/tmp/media-web-");
const ffmpeg = (name, ...args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, `${tmp}/${name}`]);
// A shade of this run's own: no other suite's file is the same one.
const shade = (stamp % 0xffffff).toString(16).padStart(6, "0");
ffmpeg("Sunset.png", "-f", "lavfi", "-i", `gradients=size=960x540:c0=0x${shade}:c1=orange`, "-frames:v", "1");
ffmpeg("Lake.png", "-f", "lavfi", "-i", `gradients=size=960x540:c0=0x${shade}:c1=green`, "-frames:v", "1");
ffmpeg("Stage.png", "-f", "lavfi", "-i", `gradients=size=2400x1350:c0=0x${shade}:c1=purple`, "-frames:v", "1");
ffmpeg("Loop.webm", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-t", "3");
ffmpeg("Welcome music.wav", "-f", "lavfi", "-i", `sine=frequency=${300 + (stamp % 400)}`, "-t", "2");
writeFileSync(`${tmp}/notes.docx`, "not one we take");

ffmpeg("Dropped.png", "-f", "lavfi", "-i", `gradients=size=640x360:c0=0x${shade}:c1=white`, "-frames:v", "1");
ffmpeg("Mine.png", "-f", "lavfi", "-i", `gradients=size=640x360:c0=0x${shade}:c1=black`, "-frames:v", "1");
const file = (name, mime = "") => ({ name, mime, base64: readFileSync(`${tmp}/${name}`).toString("base64") });

let page;
const step = stepper(() => page);
const leader = await user("Mediaweb leader");
const member = await user("Mediaweb member");
const team = await api(leader, "POST", "/teams", { name: `Media band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('mw${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const set = await api(leader, "POST", "/setlists", { name: `Christmas ${stamp}`, teamId: team.id, eventDate: soon });
const inMedia = async (who, query) => (await api(who, "GET", `/media?${query}`)).items;
const card = (name) => page.locator(`[data-testid="media-item"][data-name="${name}"]`);
const shot = async (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(process.env.SHOTS && { deviceScaleFactor: 2 }) });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, leader);

  await step("Media is in Oneverse's sidebar, empty, one's own first", async () => {
    await page.goto(`${ONEVERSE}/`);
    await page.getByTestId("media-link").click();
    await page.getByTestId("media-empty").getByText("Nothing here yet").waitFor();
    if ((await page.getByTestId("media-place-me").getAttribute("aria-current")) !== "page") throw new Error("not one's own");
  });

  await step("a photo, a video and a sound added to the team's at once; what can't be shown is said", async () => {
    await page.getByTestId(`media-place-team:${team.id}`).click();
    await page.getByTestId("media-add").click();
    const dialog = page.getByTestId("media-add-dialog");
    await dialog.getByTestId("media-limits").getByText("larger than 4K").waitFor();
    await dialog.getByTestId("media-files").setInputFiles(["Sunset.png", "Lake.png", "Loop.webm", "Welcome music.wav", "notes.docx"].map((name) => `${tmp}/${name}`));
    await dialog.getByText("notes.docx").waitFor({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    for (const name of ["Sunset", "Lake", "Loop", "Welcome music"]) await card(name).waitFor();
    const sound = (await inMedia(leader, `teamId=${team.id}&kind=sound`))[0];
    if (Math.round(sound.seconds) !== 2) throw new Error(`lasts ${sound.seconds}`);
  });

  await step("files dropped anywhere on the page go in the Media shown, which it says first (issue #943)", async () => {
    const files = [file("Dropped.png", "image/png"), file("notes.docx")];
    const cover = page.getByTestId("drop-cover");
    await dragFiles(page, "dragover", files);
    await cover.getByText(`They'll be in Media band ${stamp}'s Media.`).waitFor();
    await shot("drop");
    await dragFiles(page, "drop", files, "body");
    await card("Dropped").waitFor();
    await cover.waitFor({ state: "detached" });
    await page.getByTestId("media-add-dialog").getByText("notes.docx").waitFor();
    // The dialog's own zone still takes them; the page behind it doesn't.
    await dragFiles(page, "dragover", files);
    if (await cover.count()) throw new Error("taken behind the dialog");
    await page.keyboard.press("Escape");
    await page.getByTestId("media-place-all").click();
    await dragFiles(page, "dragover", files);
    await cover.getByText("They'll be in your own Media.").waitFor();
    await dragFiles(page, "drop", [file("Mine.png", "image/png")]);
    await card("Mine").waitFor();
    await page.getByTestId("media-add-dialog").waitFor({ state: "detached" });
    if ((await inMedia(leader, "")).map((one) => one.name).join() !== "Mine") throw new Error("not in one's own");
  });

  await step("nothing is taken in the bin; a picture of the page's own dragged isn't a file", async () => {
    await page.getByTestId("media-place-bin").click();
    await page.getByTestId("media-empty").waitFor();
    const cover = page.getByTestId("drop-cover");
    await dragFiles(page, "dragover", [file("Mine.png", "image/png")]);
    await cover.getByText("Files can't be added here").waitFor();
    await dragFiles(page, "drop", [file("Mine.png", "image/png")]);
    await cover.waitFor({ state: "detached" });
    if (await page.getByTestId("media-add-dialog").count()) throw new Error("taken in the bin");
    await page.getByTestId(`media-place-team:${team.id}`).click();
    const from = await card("Lake").locator("img").boundingBox();
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    for (const at of [60, 120, 200]) {
      await page.mouse.move(from.x + at, from.y + at);
      if (await cover.count()) throw new Error("the page's own picture is taken for a file");
    }
    await page.mouse.up();
  });

  await step("a YouTube video, by its link", async () => {
    await page.getByTestId("media-add").click();
    await page.getByTestId("media-youtube").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    await page.getByTestId("media-youtube-name").fill("Advent film");
    await page.getByTestId("media-youtube-add").click();
    await card("Advent film").waitFor();
  });

  await step("found by kind and by name", async () => {
    await page.getByTestId("media-kind-video").click();
    await card("Sunset").waitFor({ state: "detached" });
    if ((await page.getByTestId("media-item").count()) !== 2) throw new Error("not the two videos");
    await page.getByTestId("media-kind-all").click();
    await page.getByTestId("media-search").fill("suns");
    await card("Lake").waitFor({ state: "detached" });
    await card("Sunset").waitFor();
    await page.getByTestId("media-search").fill("");
    await card("Lake").waitFor();
  });

  await step("small previews made by the server", async () => {
    for (let tries = 0; ; tries++) {
      const all = await inMedia(leader, `teamId=${team.id}`);
      if (all.every((one) => (one.kind === "sound" ? one.peaks.length > 0 : one.preview))) break;
      if (tries > 40) throw new Error(JSON.stringify(all.map((one) => [one.name, one.preview, one.peaks.length])));
      await page.waitForTimeout(500);
    }
    await page.reload();
    await card("Welcome music").getByTestId("media-peaks").waitFor();
    if (!(await card("Loop").locator("img").evaluate((img) => img.decode().then(() => img.naturalWidth > 0)))) throw new Error("the video has no picture");
  });

  await step("one opened: named, and its usual crop and point of interest chosen", async () => {
    await card("Sunset").click();
    const detail = page.getByTestId("media-detail");
    await detail.getByText("960 × 540").waitFor();
    await detail.getByText("Nothing you can see uses it.").waitFor();
    await detail.getByTestId("media-name").fill("Camp, first evening");
    await detail.getByTestId("media-rename").click();
    await card("Camp, first evening").waitFor();
    await detail.getByTestId("media-change-use").click();
    const cropper = page.getByTestId("media-use-dialog");
    await cropper.getByTestId("photo-crop-part").waitFor();
    await cropper.getByTestId("photo-shape").selectOption("1:1");
    await cropper.getByTestId("photo-crop-done").click();
    await detail.getByText("Cropped, or with a point of interest").waitFor();
    const { use } = (await inMedia(leader, `teamId=${team.id}&q=Camp`))[0];
    if (Math.abs(use.crop.l + use.crop.r - 7 / 16) > 0.01) throw new Error(JSON.stringify(use));
    await shot("page");
  });

  await step("downloaded under its file's name", async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("media-download").click()]);
    if (download.suggestedFilename() !== "Sunset.png") throw new Error(download.suggestedFilename());
  });

  await step("two photos from Media in a set, in the order picked, with the crop; a new one kept in the team's", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    const panel = await addToSet(page, { filter: "photos" });
    await panel.getByTestId("set-media-from").click();
    const picker = panel.getByTestId("media-picker");
    if ((await picker.getByTestId("media-picker-place").inputValue()) !== `team:${team.id}`) await page.waitForFunction((id) => document.querySelector('[data-testid="media-picker-place"]')?.value === `team:${id}`, team.id);
    await picker.locator('[data-name="Lake"]').click();
    await picker.locator('[data-name="Camp, first evening"]').click();
    await picker.getByText("2 chosen, in this order").waitFor();
    await shot("picker");
    await picker.getByTestId("media-picker-add").click();
    await panel.locator('[data-testid="set-media-photo"][data-name="Lake"]').waitFor();
    // Nothing new yet, nothing to keep.
    if (await panel.getByTestId("set-media-keep").count()) throw new Error("offers to keep what's kept");
    await panel.getByTestId("set-media-photos").setInputFiles(`${tmp}/Stage.png`);
    const keep = panel.getByTestId("set-media-keep");
    await keep.waitFor();
    if (await keep.isChecked()) throw new Error("kept without being asked");
    await panel.getByText(`Keep in Media band ${stamp}'s Media`).waitFor();
    await keep.check();
    await panel.getByTestId("set-media-name").fill("Carols");
    await shot("form");
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Carols is in the set.").waitFor();
    const item = (await api(leader, "GET", `/setlists/${set.id}`)).items.find((one) => one.deck?.name === "Carols");
    const { deck } = await api(leader, "GET", `/setlists/${set.id}/items/${item.id}/song`);
    const names = deck.document.slides.map((slide) => slide.name).join();
    if (names !== "Lake,Sunset,Stage" && names !== "Lake,Camp, first evening,Stage") throw new Error(names);
    if (!deck.media.photos?.[deck.document.slides[1].id]?.crop) throw new Error(JSON.stringify(deck.media));
    if ((await inMedia(leader, `teamId=${team.id}&q=stage`)).length !== 1) throw new Error("the new one isn't kept");
  });

  await step("a video of Media's; one not kept isn't in Media", async () => {
    const panel = await addToSet(page, { filter: "video" });
    await panel.getByTestId("set-media-from").click();
    await panel.locator('[data-testid="media-picker-item"][data-name="Loop"]').click();
    await panel.getByTestId("set-media-taken").getByText("Loop").waitFor();
    await panel.getByTestId("set-media-end").fill("0:02");
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Loop is in the set.").waitFor();
    const item = (await api(leader, "GET", `/setlists/${set.id}`)).items.find((one) => one.deck?.name === "Loop");
    if (item.deck.media.end !== 2) throw new Error(JSON.stringify(item.deck.media));
    await addToSet(page, { filter: "audio" });
    ffmpeg("Not kept.wav", "-f", "lavfi", "-i", "sine=frequency=222", "-t", "1");
    await panel.getByTestId("set-media-audio").setInputFiles(`${tmp}/Not kept.wav`);
    await panel.getByTestId("set-media-track").waitFor();
    await panel.getByTestId("set-media-save").click();
    await panel.getByTestId("set-add-status").getByText("Not kept is in the set.").waitFor();
    await closeAddToSet(page);
    if ((await inMedia(leader, `teamId=${team.id}&q=not kept`)).length) throw new Error("kept without being asked");
  });

  await step("…and kept later, with its pencil", async () => {
    await page.getByTestId("set-song-row").filter({ hasText: "Not kept" }).getByRole("button", { name: "Edit Not kept" }).click();
    const dialog = page.getByTestId("set-media-dialog");
    await dialog.getByTestId("set-media-keep").check();
    await dialog.getByTestId("set-media-save").click();
    await dialog.waitFor({ state: "detached" });
    if ((await inMedia(leader, `teamId=${team.id}&q=not kept`)).length !== 1) throw new Error("not kept");
  });

  await step("deleting what a set to come shows says so; it's undone", async () => {
    await page.goto(`${ONEVERSE}/media?of=team:${team.id}`);
    await card("Lake").click();
    await page.getByTestId("media-uses").getByText(`Christmas ${stamp}`).waitFor();
    await page.getByTestId("media-delete").click();
    const dialog = page.getByTestId("media-remove-dialog");
    await dialog.getByTestId("media-remove-soon").getByText(`Christmas ${stamp}`).waitFor();
    await shot("warning");
    await dialog.getByRole("button", { name: "Delete anyway" }).click();
    await card("Lake").waitFor({ state: "detached" });
    await page.getByTestId("media-undo").click();
    await card("Lake").waitFor();
  });

  await step("what no set shows goes without a warning, and comes back from the bin", async () => {
    await page.getByTestId("media-unused").click();
    await card("Lake").waitFor({ state: "detached" });
    await card("Welcome music").click();
    await page.getByTestId("media-delete").click();
    await page.getByTestId("media-remove-dialog").waitFor();
    if (await page.getByTestId("media-remove-soon").count()) throw new Error("warned for nothing");
    await page.getByTestId("media-remove-confirm").click();
    await page.getByTestId("media-removed").waitFor();
    await page.getByTestId("media-place-bin").click();
    const binned = page.locator('[data-testid="media-binned"][data-name="Welcome music"]');
    await binned.getByText("Deleted for good on").waitFor();
    await shot("bin");
    await binned.getByTestId("media-restore").click();
    await binned.waitFor({ state: "detached" });
    if ((await inMedia(leader, `teamId=${team.id}&kind=sound&q=welcome`)).length !== 1) throw new Error("not back");
  });

  await step("on a phone: whose in a menu, one opened over the others", async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(`${ONEVERSE}/media`);
    await page.getByTestId("media-place").selectOption(`team:${team.id}`);
    await card("Lake").click();
    await page.getByTestId("media-detail").waitFor();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (wide > 0) throw new Error(`${wide}px too wide`);
    await shot("phone");
    await page.getByTestId("media-close").click();
    await page.getByTestId("media-detail").waitFor({ state: "detached" });
    await shot("phone-grid");
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await step("a member sees the team's, and can't add to it or delete from it", async () => {
    const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const their = await other.newPage();
    await signIn(their, member);
    await their.goto(`${ONEVERSE}/media?of=team:${team.id}`);
    await their.locator('[data-testid="media-item"][data-name="Lake"]').click();
    await their.getByText("Its admins and whoever added it can change it.").waitFor();
    if ((await their.getByTestId("media-add").count()) || (await their.getByTestId("media-delete").count())) throw new Error("may change it");
    await dragFiles(their, "dragover", [file("Mine.png", "image/png")]);
    await their.getByTestId("drop-cover").getByText(`Only its admins add to Media band ${stamp}'s Media.`).waitFor();
    await other.close();
  });

  await step("the server's limits, in Admin > Storage; empty again, the usual ones", async () => {
    sql(`update "User" set "isGlobalAdmin"=true where id='${leader.id}'`);
    await page.goto(`${ONEVERSE}/admin/storage`);
    // Chosen again until it stays: chosen before the page has hydrated, it goes back.
    const side = page.getByTestId("media-limits-side");
    for (let tries = 0; (await side.inputValue()) !== "1920" || tries < 2; tries++) {
      await side.selectOption("1920");
      await page.waitForTimeout(250);
    }
    await page.getByTestId("media-limits-video").fill("120");
    await page.getByTestId("media-limits-save").click();
    await page.getByTestId("media-limits-save").getByText("Saved").waitFor();
    await shot("admin");
    const limits = await api(leader, "GET", `/media/limits`);
    if (limits.maxSide !== 1920 || limits.maxVideoMb !== 120 || limits.maxPictureMb !== 20) throw new Error(JSON.stringify(limits));
    await page.getByTestId("media-limits-side").selectOption("");
    await page.getByTestId("media-limits-video").fill("");
    await page.getByTestId("media-limits-save").click();
    await page.getByTestId("media-limits-save").getByText("Saved").waitFor();
    if ((await api(leader, "GET", `/media/limits`)).maxSide !== 3840) throw new Error("not back to the usual ones");
  });

  await step("nothing broke on the way", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

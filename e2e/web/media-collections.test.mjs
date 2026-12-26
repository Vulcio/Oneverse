// Collections in Media (issue #910) in the browser: made on the Media page, filled from it, put in order and
// told how it's shown; added whole to a set from "Add to the set" and from the collection; and once it changed,
// the set says so, to be updated or left.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { API, ONEVERSE, WEB, addToSet, api, dragFiles, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

const tmp = mkdtempSync("/tmp/collections-web-");
const shade = (stamp % 0xffffff).toString(16).padStart(6, "0");
const NAMES = { Arrival: "orange", Lake: "green", Cross: "purple", Campfire: "red" };
let page;
const step = stepper(() => page);
const leader = await user("Colweb leader");
const member = await user("Colweb member");
const team = await api(leader, "POST", "/teams", { name: `Camp band ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('cw${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const upload = async (name, args, type) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, `${tmp}/${name}`]);
  const form = new FormData();
  form.append("file", new Blob([readFileSync(`${tmp}/${name}`)], { type }), name);
  const answer = await fetch(`${API}/media?teamId=${team.id}&seconds=2`, { method: "POST", headers: { Authorization: `Bearer ${leader.bearer}` }, body: form });
  if (!answer.ok) throw new Error(await answer.text());
};
for (const [name, color] of Object.entries(NAMES)) await upload(`${name}.png`, ["-f", "lavfi", "-i", `gradients=size=960x540:c0=0x${shade}:c1=${color}`, "-frames:v", "1"], "image/png");
await upload("Pad.wav", ["-f", "lavfi", "-i", `sine=frequency=${300 + (stamp % 400)}`, "-t", "2"], "audio/wav");
const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const set = await api(leader, "POST", "/setlists", { name: `Youth evening ${stamp}`, teamId: team.id, eventDate: soon });
const named = (id, name) => page.locator(`[data-testid="${id}"][data-name="${name}"]`);
const order = () => page.getByTestId("collection-item").evaluateAll((all) => all.map((one) => one.dataset.name).join());
const until = async (read, want) => {
  for (let i = 0, got; ; i++) {
    if ((got = await read()) === want) return;
    if (i > 40) throw new Error(`${got}, not ${want}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};
const kept = async () => (await api(leader, "GET", `/media/collections?teamId=${team.id}&has=photos`))[0];
const held = async () => (await api(leader, "GET", `/media/collections/${(await kept()).id}`)).items.map((item) => item.name).join();
const items = async () => (await api(leader, "GET", `/setlists/${set.id}`)).items;
const slides = async (index) => (await api(leader, "GET", `/setlists/${set.id}/items/${(await items())[index].id}/song`)).deck;
const shot = async (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...(process.env.SHOTS && { deviceScaleFactor: 2 }) });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, leader);

  await step("a collection is made in the team's Media, and opens empty", async () => {
    await page.goto(`${ONEVERSE}/media?of=team:${team.id}`);
    await named("media-item", "Lake").waitFor();
    await page.getByTestId("collection-new").click();
    await page.getByTestId("collection-new-name").fill("Camp 2026");
    await page.getByTestId("collection-create").click();
    await page.getByTestId("collection-empty").waitFor();
  });

  await step("photos and a sound of the team's Media go in it, in the order they're picked, each with its kind", async () => {
    await page.getByTestId("collection-add").click();
    const dialog = page.getByTestId("collection-add-dialog");
    if (await dialog.getByTestId("media-picker-place").count()) throw new Error("other places offered");
    for (const name of ["Lake", "Pad", "Arrival", "Cross"]) await dialog.locator(`[data-testid="media-picker-item"][data-name="${name}"]`).click();
    await dialog.getByTestId("media-picker-add").click();
    await until(order, "Lake,Arrival,Cross,Pad");
    if ((await page.getByTestId("collection-sounds").getByTestId("collection-item").count()) !== 1) throw new Error("the sound isn't with the sounds");
  });

  await step("put in order with the buttons, and by dragging", async () => {
    await named("collection-item", "Arrival").getByTestId("collection-earlier").click();
    await until(held, "Arrival,Lake,Cross,Pad");
    await named("collection-item", "Cross").dragTo(named("collection-item", "Arrival"));
    await until(held, "Cross,Arrival,Lake,Pad");
    await until(order, "Cross,Arrival,Lake,Pad");
  });

  await step("a file dropped on it goes in the team's Media and in it (issue #943)", async () => {
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `gradients=size=640x360:c0=0x${shade}:c1=white`, "-frames:v", "1", `${tmp}/Tents.png`]);
    const files = [{ name: "Tents.png", mime: "image/png", base64: readFileSync(`${tmp}/Tents.png`).toString("base64") }];
    await dragFiles(page, "dragover", files);
    await page.getByTestId("drop-cover").getByText("They'll also be in the collection Camp 2026.").waitFor();
    await shot("drop-collection");
    await dragFiles(page, "drop", files);
    await until(held, "Cross,Arrival,Lake,Pad,Tents");
    await until(order, "Cross,Arrival,Lake,Tents,Pad");
    // Taken out again: the steps below count the others.
    await named("collection-item", "Tents").getByTestId("collection-take-out").click();
    await until(held, "Cross,Arrival,Lake,Pad");
    await page.getByTestId("collection-back").click();
    await named("media-item", "Tents").waitFor();
    await named("collection-card", "Camp 2026").click();
    await page.getByTestId("collection-gallery").waitFor();
  });

  await step("how sets show it at first", async () => {
    await page.getByTestId("set-media-style").selectOption("canvas");
    await page.getByTestId("set-media-seconds").selectOption("5");
    await page.getByTestId("collection-gallery").getByTestId("collection-save-look").click();
    await until(async () => (await kept()).shown.photos.style, "canvas");
    await page.getByTestId("collection-audio-loop").click();
    await page.getByTestId("collection-playlist").getByTestId("collection-save-look").click();
    await until(async () => (await kept()).shown.audio.loop, true);
    if ((await kept()).shown.photos.style !== "canvas") throw new Error("the gallery's look was lost");
    await page.getByTestId("collection-save-look").waitFor({ state: "detached" });
    await shot("collection");
  });

  await step("listed at the left and above the rest of Media, found by its name", async () => {
    await page.getByTestId("collection-back").click();
    await named("collection-card", "Camp 2026").getByText("3 photos").waitFor();
    await named("collection-link", "Camp 2026").waitFor();
    await shot("media");
    await page.getByTestId("media-kind-video").click();
    await named("collection-card", "Camp 2026").waitFor({ state: "detached" });
    await page.getByTestId("media-kind-all").click();
    await page.getByTestId("media-search").fill("camp");
    await named("collection-card", "Camp 2026").waitFor();
  });

  await step("all of it added to a set at once, as it's usually shown", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    await addToSet(page, { filter: "photos" });
    await page.getByTestId("set-media-from").click();
    await named("media-picker-collection", "Camp 2026").click();
    await shot("picker");
    await page.getByTestId("media-picker-take").click();
    await until(async () => (await items()).length, 1);
    await until(async () => (await slides(0)).document.slides.map((slide) => slide.name).join(), "Cross,Arrival,Lake");
    const { name, media } = await slides(0);
    if (name !== "Camp 2026" || media.style !== "canvas" || media.seconds !== 5) throw new Error(JSON.stringify([name, media]));
  });

  await step("the set says it when the collection changes, and takes it when it's told to", async () => {
    const { id } = await kept();
    const all = (await api(leader, "GET", `/media?teamId=${team.id}&kind=picture`)).items;
    const idOf = (name) => all.find((one) => one.name === name).id;
    await api(leader, "PATCH", `/media/collections/${id}`, { add: [idOf("Campfire")], remove: [idOf("Arrival")] });
    await page.goto(`${WEB}/sets/${set.id}/songs/${(await items())[0].id}`);
    const notice = page.getByTestId("collection-changes");
    await notice.getByText("1 added. 1 taken out.").waitFor();
    await page.getByText("(taken out of the collection)").waitFor();
    await shot("changes");
    await notice.getByTestId("collection-take").click();
    await notice.waitFor({ state: "detached" });
    await until(async () => (await slides(0)).document.slides.map((slide) => slide.name).join(), "Cross,Lake,Campfire");
  });

  await step("…or is left as it is", async () => {
    const { id } = await kept();
    await api(leader, "PATCH", `/media/collections/${id}`, { remove: [(await api(leader, "GET", `/media/collections/${id}`)).items[0].id] });
    await page.reload();
    await page.getByTestId("collection-leave").click();
    await page.getByTestId("collection-changes").waitFor({ state: "detached" });
    if ((await slides(0)).document.slides.length !== 3) throw new Error("the set changed");
  });

  await step("from the collection, to a set to come, each part as an item; it says where it's used", async () => {
    const film = await api(leader, "POST", "/media/youtube", { teamId: team.id, youtube: "dQw4w9WgXcQ", name: "Film" });
    await api(leader, "PATCH", `/media/collections/${(await kept()).id}`, { add: [film.id] });
    await page.goto(`${ONEVERSE}/media?of=team:${team.id}&collection=${(await kept()).id}`);
    await page.getByTestId("collection-to-set").click();
    await page.getByTestId("collection-take-photos").waitFor();
    await shot("to-set");
    await page.getByTestId("collection-set").filter({ hasText: `Youth evening ${stamp}` }).click();
    await page.getByTestId("collection-set-added").waitFor();
    // Its photos, its video, then its sounds.
    if ((await items()).length !== 4) throw new Error("not in the set");
    if ((await slides(2)).media.youtube !== "dQw4w9WgXcQ") throw new Error("the video isn't there");
    const sounds = await slides(3);
    if (sounds.media.kind !== "audio" || !sounds.media.loop || sounds.document.slides.length !== 1) throw new Error(JSON.stringify(sounds.media));
    await page.keyboard.press("Escape");
    await page.getByTestId("media-use-set").getByText(`Youth evening ${stamp}`).waitFor();
  });

  await step("a member sees it and changes nothing", async () => {
    const other = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const seen = await other.newPage();
    seen.setDefaultTimeout(10_000);
    await signIn(seen, member);
    await seen.goto(`${ONEVERSE}/media?of=team:${team.id}`);
    await seen.locator('[data-testid="collection-card"]').click();
    await seen.getByTestId("collection-photos").waitFor();
    if (process.env.SHOTS) await seen.screenshot({ path: `${process.env.SHOTS}/phone.png` });
    if (await seen.getByTestId("collection-add").or(seen.getByTestId("collection-take-out")).count()) throw new Error("can change it");
    if (await seen.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("wider than the phone");
    await other.close();
  });

  await step("deleted, its photos stay in Media", async () => {
    await page.getByRole("button", { name: "Delete the collection" }).click();
    await page.getByRole("button", { name: "Delete it, and keep what it holds in Media" }).click();
    await named("media-item", "Lake").waitFor();
    if (await kept()) throw new Error("still there");
  });

  await step("nothing broke on the way", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

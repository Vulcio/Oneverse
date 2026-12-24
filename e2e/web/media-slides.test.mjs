// Media (issue #910) in Oneverse Slides: a photo with its usual crop, a sound and a YouTube video picked under the
// slide, a video filling it behind everything, a photo in a template's place, from the Media panel; what the
// presentation shows is its own; a quiz's question picks a photo, never a YouTube video.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { chromium } from "playwright";
import { API, ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

const tmp = mkdtempSync("/tmp/media-slides-");
const made = (name, ...args) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args, `${tmp}/${name}`]);
  return readFileSync(`${tmp}/${name}`);
};
const shade = (stamp % 0xffffff).toString(16).padStart(6, "0");

let page;
const step = stepper(() => page);
const maker = await user("Media slides");
const team = await api(maker, "POST", "/teams", { name: `Slides band ${stamp}` });
const keep = async (bytes, type, name, query = `?teamId=${team.id}`) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const answer = await fetch(`${API}/media${query}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  if (!answer.ok) throw new Error(await answer.text());
  return answer.json();
};
const lake = await keep(made("Lake.png", "-f", "lavfi", "-i", `gradients=size=960x540:c0=0x${shade}:c1=green`, "-frames:v", "1"), "image/png", "Lake.png");
await api(maker, "PATCH", `/media/${lake.id}`, { use: { crop: { l: 0.4375, t: 0, r: 0, b: 0 } } });
const loop = await keep(made("Loop.webm", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-t", "3", "-metadata", `title=${stamp}`), "video/webm", "Loop.webm", `?teamId=${team.id}&seconds=3`);
await api(maker, "PATCH", `/media/${loop.id}`, { use: { start: 1 } });
await keep(made("Bell.wav", "-f", "lavfi", "-i", `sine=frequency=${300 + (stamp % 400)}`, "-t", "1"), "audio/wav", "Bell.wav");
await api(maker, "POST", "/media/youtube", { teamId: team.id, youtube: "dQw4w9WgXcQ", name: "Advent film" });
const place = { id: "el_place", kind: "shape", shape: "rect", holds: "picture", x: 1200, y: 600, w: 300, h: 300 };
const words = { id: "el_words", kind: "text", x: 100, y: 100, w: 800, h: 100, paragraphs: [{ runs: [{ text: "Welcome" }] }], size: 60, color: "#ffffff" };
const deck = await api(maker, "POST", "/decks", { name: `From Media ${stamp}`, teamId: team.id });
await api(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_one", background: { color: "#203040" }, elements: [words] }, { id: "sld_two", background: { color: "#402030" }, elements: [place] }] } });
const quiz = await api(maker, "POST", "/quizzes", { name: `Media quiz ${stamp}`, teamId: team.id });
await api(maker, "PATCH", `/quizzes/${quiz.id}`, { document: { ...quiz.document, questions: [{ id: "qst_media", kind: "single", prompt: "Which lake?", choices: [{ id: "qch_a", text: "This", correct: true }, { id: "qch_b", text: "That" }], seconds: 20 }] } });
/** The slide's elements once `done` of them, saved. */
const elements = async (slide, done) => {
  for (let tries = 0; ; tries++) {
    const now = (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[slide].elements;
    if (done(now)) return now;
    if (tries > 40) throw new Error(JSON.stringify(now));
    await page.waitForTimeout(250);
  }
};
const shot = async (name) => process.env.SHOTS && page.screenshot({ path: `${process.env.SHOTS}/slides-${name}.png` });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, ...(process.env.SHOTS && { deviceScaleFactor: 2 }) });
  page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const dialog = page.getByTestId("media-dialog");
  const take = (name) => dialog.locator(`[data-testid="media-picker-item"][data-name="${name}"]`).click();

  await step("From Media, under the slide: the team's first, by kind", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.route(/^https:\/\/([\w-]+\.)?(youtube-nocookie\.com|ytimg\.com|youtube\.com)\//, (route) => route.fulfill({ status: 204, body: "" }));
    await page.getByTestId("insert-from-media").click();
    await page.waitForFunction((id) => document.querySelector('[data-testid="media-picker-place"]')?.value === `team:${id}`, team.id);
    await dialog.locator('[data-name="Advent film"]').waitFor();
    await shot("picker");
    await dialog.getByTestId("media-picker-kind").selectOption("picture");
    await dialog.locator('[data-name="Bell"]').waitFor({ state: "detached" });
    await take("Lake");
    await dialog.waitFor({ state: "detached" });
    const [, photo] = await elements(0, (now) => now.length === 2);
    if (photo.kind !== "picture" || photo.crop?.l !== 0.4375 || photo.w !== photo.h || Math.abs(photo.x + photo.w / 2 - 960) > 1) throw new Error(JSON.stringify(photo));
    await page.getByTestId("deck-stage").locator("img").first().waitFor();
    await shot("photo");
  });

  await step("a sound and a YouTube video", async () => {
    for (const [name, count] of [["Bell", 3], ["Advent film", 4]]) {
      await page.getByTestId("insert-from-media").click();
      await take(name);
      await elements(0, (now) => now.length === count);
    }
    const now = await elements(0, () => true);
    if (now[2].kind !== "sound" || now[3].kind !== "youtube" || now[3].video !== "dQw4w9WgXcQ") throw new Error(JSON.stringify(now));
  });

  await step("a video filling the slide, behind everything, from where it usually starts, without sound", async () => {
    await page.getByTestId("insert-from-media").click();
    await dialog.getByTestId("media-fill").check();
    await take("Loop");
    const [video] = await elements(0, (now) => now.length === 5);
    if (video.kind !== "video" || video.start !== 1 || video.w !== 1920 || !video.loop || !video.muted) throw new Error(JSON.stringify(video));
    await shot("fill");
  });

  await step("a template's place takes a photo, only photos offered", async () => {
    await page.getByTestId("slide-list").locator('[data-slide-id="sld_two"]').first().click();
    await page.locator('[data-testid="slide-element"][data-element-id="el_place"]').click();
    await shot("holder");
    await page.getByTestId("holder-from-media").click();
    if (await dialog.getByTestId("media-picker-kind").count()) throw new Error("offers other kinds");
    await take("Lake");
    const [photo] = await elements(1, (now) => now[0].kind === "picture");
    if (photo.id !== "el_place" || photo.x !== 1200 || photo.w !== 300 || photo.crop?.l !== 0.4375) throw new Error(JSON.stringify(photo));
  });

  await step("the Media panel has it too, and the presentation's pictures", async () => {
    await page.getByTestId("rail-media").click();
    await page.getByTestId("media-panel").getByTestId("media-file").first().waitFor();
    if ((await page.getByTestId("media-panel").getByTestId("media-file").count()) !== 1) throw new Error("the photo picked twice is there twice");
    await page.getByTestId("media-from-library").click();
    await dialog.waitFor();
    await shot("panel");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
  });

  await step("Oneverse's Media says the presentation uses it", async () => {
    const { uses } = await api(maker, "GET", `/media/${lake.id}`);
    if (uses.decks.length !== 1 || uses.decks[0].id !== deck.id) throw new Error(JSON.stringify(uses));
  });

  await step("a quiz's question picks one, never a YouTube video", async () => {
    await page.goto(`${SLIDES}/quizzes/${quiz.id}`);
    await page.getByTestId("question-media-from").click();
    await dialog.locator('[data-name="Loop"]').waitFor();
    if (await dialog.locator('[data-name="Advent film"]').count()) throw new Error("offers a YouTube video");
    await take("Lake");
    await page.locator('[data-testid="question-media"][data-kind="picture"]').getByText("Lake.png").waitFor();
    await page.getByTestId("quiz-preview").locator('[data-element="media"][data-kind="picture"]').waitFor();
    await shot("quiz");
    for (let tries = 0; !(await api(maker, "GET", `/quizzes/${quiz.id}`)).document.questions[0].media; tries++) {
      if (tries > 40) throw new Error("not saved on the question");
      await page.waitForTimeout(250);
    }
  });

  await step("nothing broke on the way", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

// A PowerPoint's own videos and sounds in Oneverse Slides (issue #722): a deck holding a video and a looping sound
// brought in; the editor shows the video and the sound as a speaker, its panel saying it plays over and over; Play
// plays the sound without showing it; "Download as PowerPoint" puts it back in the file; no page errors.
import { execFileSync } from "node:child_process";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck media");
const deck = await api(maker, "POST", "/decks", { name: `Media ${stamp}` });

const tmp = `/tmp/deck-media-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
// A second of picture and a second of tone, as PowerPoint would hold them.
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10", "-t", "1", "-pix_fmt", "yuv420p", `${tmp}/clip.mp4`]);
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "1", `${tmp}/bell.mp3`]);
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
const slide = pptx.addSlide();
slide.addText("With sound", { x: 1, y: 0.5, w: 11, h: 1, fontSize: 40 });
slide.addMedia({ type: "video", data: `video/mp4;base64,${fs.readFileSync(`${tmp}/clip.mp4`).toString("base64")}`, x: 1, y: 2, w: 6, h: 3.375, objectName: "Clip" });
slide.addMedia({ type: "audio", data: `audio/mp3;base64,${fs.readFileSync(`${tmp}/bell.mp3`).toString("base64")}`, x: 12, y: 6.5, w: 0.6, h: 0.6, objectName: "Bell" });
const files = unzipSync(new Uint8Array(await pptx.write({ outputType: "nodebuffer" })));
// The sound set to play over and over, as PowerPoint's "Loop until stopped" writes it.
const xml = strFromU8(files["ppt/slides/slide1.xml"]);
const bellId = /<p:cNvPr id="(\d+)" name="Bell"/.exec(xml)[1];
files["ppt/slides/slide1.xml"] = strToU8(
  xml.replace("</p:sld>", `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:audio><p:cMediaNode vol="80000"><p:cTn id="2" fill="hold" display="0" repeatCount="indefinite"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${bellId}"/></p:tgtEl></p:cMediaNode></p:audio></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing></p:sld>`),
);
fs.writeFileSync(`${tmp}/media.pptx`, zipSync(files));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));

  await step("signed in, a PowerPoint holding a video and a sound imported", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/media.pptx`);
    await page.locator('[data-testid="deck-importing"][data-state="done"]').waitFor({ timeout: 60000 });
    const { importing } = await api(maker, "GET", `/decks/${deck.id}`);
    if (importing.leftOut?.media) throw new Error(JSON.stringify(importing.leftOut));
  });

  await step("the editor shows the video, and the sound as a speaker that plays over and over", async () => {
    const stage = page.getByTestId("deck-stage");
    await stage.locator("video").waitFor();
    if (await stage.locator("audio").count()) throw new Error("the editor plays the sound");
    const speaker = stage.locator('div[data-element="sound"]');
    await speaker.waitFor();
    const doc = await api(maker, "GET", `/decks/${deck.id}`);
    const bell = doc.document.slides[0].elements.find((element) => element.kind === "sound");
    await page.locator(`[data-testid="slide-element"][data-element-id="${bell.id}"]`).click();
    if (!(await page.getByTestId("sound-loop").isChecked())) throw new Error("not looping");
  });

  await step("Play plays the sound, unseen", async () => {
    await page.getByTestId("deck-play").click();
    const player = page.getByTestId("deck-player");
    await player.waitFor();
    const audio = player.locator('audio[data-element="sound"]');
    await audio.waitFor({ state: "attached" });
    if (!(await audio.evaluate((element) => element.loop && element.autoplay && !!element.src))) throw new Error("not playing over and over");
    await page.keyboard.press("Escape");
    await player.waitFor({ state: "detached" });
  });

  await step("Download as PowerPoint puts the video and the sound back in the file", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    const out = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    const media = Object.keys(out).filter((name) => name.startsWith("ppt/media/"));
    if (!media.some((name) => name.endsWith(".mp4")) || !media.some((name) => name.endsWith(".mp3"))) throw new Error(media.join(", "));
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

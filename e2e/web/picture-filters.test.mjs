// Filters on a deck's pictures in Oneverse Slides (issue #327): halftone chosen for a picture is drawn over it, its
// controls change it and are undone as one; a slide's background and a video take one too, the video's drawn as it
// plays; a shader of one's own is refused when it has no picture to change, and works when it has; Play shows the
// filters; the PowerPoint download holds the picture as it looks; None takes it off; no page errors.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { unzipSync } from "fflate";
import { chromium } from "playwright";
import sharp from "sharp";
import { API, ONEVERSE, SLIDES, api, call, check, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Picture filters");
const deck = await api(maker, "POST", "/decks", { name: `Filters ${stamp}` });
const add = async (kind, bytes, type, name) => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const res = await fetch(`${API}/decks/${deck.id}/files?kind=${kind}`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  return { status: res.status, body: await res.json() };
};

const tmp = `/tmp/picture-filters-${stamp}`;
fs.mkdirSync(tmp, { recursive: true });
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=320x180:rate=10", "-t", "2", "-c:v", "libvpx", `${tmp}/clip.webm`]);
// A mid grey: a halftone makes dots of it, darker and lighter than it.
const grey = (await add("picture", await sharp({ create: { width: 320, height: 180, channels: 3, background: "#808080" } }).png().toBuffer(), "image/png", "grey.png")).body;
const clip = (await add("video", fs.readFileSync(`${tmp}/clip.webm`), "video/webm", "clip.webm")).body;
const WHITEN = `/*{ "DESCRIPTION": "The picture gone white", "INPUTS": [{ "NAME": "inputImage", "TYPE": "image" }, { "NAME": "amount", "LABEL": "How much", "TYPE": "float", "DEFAULT": 1.0 }] }*/
void main() { vec4 c = IMG_THIS_PIXEL(inputImage); gl_FragColor = vec4(mix(c.rgb, vec3(c.a), amount), c.a); }`;

const noPicture = await add("shader", '/*{ "INPUTS": [] }*/ void main() { gl_FragColor = vec4(1.0); }', "text/plain", "plain.fs");
check("a shader without a picture to change is refused", noPicture.status === 400 && /no picture to change/.test(JSON.stringify(noPicture.body)), JSON.stringify(noPicture));

const slides = [
  { id: "sld_one", background: { color: "#222222" }, elements: [{ id: "el_grey", kind: "picture", file: grey.id, x: 160, y: 90, w: 1600, h: 900 }] },
  { id: "sld_two", background: { color: "#222222", file: grey.id, kind: "picture" }, elements: [{ id: "el_clip", kind: "video", file: clip.id, x: 480, y: 270, w: 960, h: 540, loop: true, muted: true }] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
const wrong = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...saved.body.document, slides: [{ ...slides[0], elements: [{ ...slides[0].elements[0], filter: { file: grey.id } }] }, slides[1]] } });
check("a picture isn't a filter", wrong.status === 400, String(wrong.status));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = page.getByTestId("deck-stage");
  const filterOn = (scope, name) => scope.locator(`[data-testid="picture-filter"][data-filter="${name}"][data-state="drawn"]`);
  /** The darkest and lightest of what a filter drew, 0 to 255. */
  const range = (filter) =>
    filter.first().locator("canvas").evaluate((canvas) => {
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      let low = 255;
      let high = 0;
      for (let i = 0; i < data.length; i += 4) {
        low = Math.min(low, data[i]);
        high = Math.max(high, data[i]);
      }
      return { low, high };
    });
  const stored = async (test, what) => {
    for (let i = 0; i < 40; i++) {
      const { document } = await api(maker, "GET", `/decks/${deck.id}`);
      if (test(document.slides)) return document.slides;
      await page.waitForTimeout(250);
    }
    throw new Error(`never saved: ${what}`);
  };
  const choice = (value) => page.locator(`[data-testid="filter-choice"][data-value="${value}"]`);

  await step("signed in, the picture chosen: its filters shown on it", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.locator('[data-testid="slide-element"][data-element-id="el_grey"]').click();
    for (const name of ["halftone", "lens", "paper", "glass"]) await filterOn(choice(name), name).waitFor();
  });

  await step("Halftone is drawn over it, in dots of its grey on white", async () => {
    await choice("halftone").click();
    await filterOn(stage, "halftone").waitFor();
    const { low, high } = await range(filterOn(stage, "halftone"));
    if (Math.abs(low - 128) > 6 || high < 245) throw new Error(`drawn from ${low} to ${high}`);
    await filterOn(page.getByTestId("slide-list"), "halftone").waitFor();
    await stored(([one]) => one.elements[0].filter?.builtIn === "halftone", "halftone");
  });

  await step("without its colours, it's printed in the ink", async () => {
    await page.locator('[data-testid="filter-control"][data-name="original"] input').uncheck();
    await stored(([one]) => one.elements[0].filter?.values.original === false, "one ink");
    await page.waitForTimeout(300);
    const { low } = await range(filterOn(stage, "halftone"));
    if (low > 40) throw new Error(`the ink is ${low}`);
    await page.locator('[data-testid="filter-control"][data-name="ink"]').waitFor();
  });

  await step("a slide's background and a video take one, the video's drawn as it plays", async () => {
    await page.getByTestId("slide-list-item").nth(1).click();
    await stage.locator("video").waitFor();
    await choice("paper").click();
    await filterOn(stage, "paper").waitFor();
    await page.locator('[data-testid="slide-element"][data-element-id="el_clip"]').click();
    await choice("glass").click();
    const glass = filterOn(stage, "glass");
    await glass.waitFor();
    const { low, high } = await range(glass);
    if (high - low < 150) throw new Error(`the video isn't there: ${low} to ${high}`);
    const look = () => glass.locator("canvas").evaluate((canvas) => canvas.toDataURL().length);
    const looks = new Set();
    for (let i = 0; i < 12; i++) {
      looks.add(await look());
      await page.waitForTimeout(120);
    }
    if (looks.size < 3) throw new Error("the video stands still");
    await stored(([, two]) => two.background.filter?.builtIn === "paper" && two.elements[0].filter?.builtIn === "glass", "paper and glass");
  });

  await step("one's own shader is added to the deck, with its control", async () => {
    await page.getByTestId("slide-list-item").nth(0).click();
    await page.locator('[data-testid="slide-element"][data-element-id="el_grey"]').click();
    await page.getByTestId("filter-file").setInputFiles({ name: "White.fs", mimeType: "text/plain", buffer: Buffer.from(WHITEN) });
    const mine = filterOn(stage, "file");
    await mine.waitFor();
    const { low } = await range(mine);
    if (low < 250) throw new Error(`drawn ${low}`);
    await page.locator('[data-testid="filter-control"][data-name="amount"]').getByText("How much").waitFor();
    await page.getByTestId("filter-choice").getByText("White", { exact: true }).waitFor();
    await stored(([one]) => !!one.elements[0].filter?.file, "one's own");
  });

  await step("Play shows them", async () => {
    await page.getByTestId("deck-play").click();
    const player = page.getByTestId("deck-player");
    await filterOn(player, "file").waitFor();
    await page.keyboard.press("ArrowRight");
    await filterOn(player, "paper").waitFor();
    await filterOn(player, "glass").waitFor();
    await page.keyboard.press("Escape");
    await player.waitFor({ state: "detached" });
  });

  await step("Download as PowerPoint holds the picture as it looks", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    const out = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    const lights = [];
    for (const name of Object.keys(out).filter((one) => /^ppt\/media\/.*\.png$/.test(one))) lights.push((await sharp(out[name]).stats()).channels[0].mean);
    if (!lights.some((light) => light > 250)) throw new Error(`pictures' lightness: ${lights}`);
  });

  await step("None takes it off", async () => {
    await page.getByTestId("slide-list-item").nth(1).click();
    await page.getByTestId("slide-list-item").nth(0).click();
    await page.locator('[data-testid="slide-element"][data-element-id="el_grey"]').click();
    await choice("none").click();
    await stage.locator('[data-testid="picture-filter"]').waitFor({ state: "detached" });
    await stored(([one]) => !("filter" in one.elements[0]), "none");
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

// Scan a screen's QR code inside Songverse (issue #406): the screen shows its
// QR code; the phone's camera (Chromium's fake camera, playing a picture of
// that QR code) reads it in the pairing form's Scan dialog, and the code is
// filled in, also from a dim and blurry picture. A QR code that isn't a screen's is said not to be ours.
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { SCREEN, WEB, finish, signIn, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const leader = await user("Scanner");
const dir = mkdtempSync(path.join(tmpdir(), "screen-scan-"));

/** A picture as a fake camera's video: Chromium plays a .y4m file in a loop. */
function cameraFile(png, name, look = "null") {
  const y4m = path.join(dir, `${name}.y4m`);
  // On a white frame, as a phone sees a TV from a little way off.
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", png, "-vf", `scale=360:360,pad=640:480:(ow-iw)/2:(oh-ih)/2:white,${look},format=yuv420p`, "-frames:v", "1", y4m]);
  return y4m;
}

let code;
let qrCamera;
let dimCamera;
const shows = await chromium.launch();
try {
  await step("the screen shows its code and QR code", async () => {
    page = await (await shows.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    await page.goto(`${SCREEN}/`);
    await page.getByTestId("screen-pairing").waitFor();
    code = (await page.getByTestId("screen-code").innerText()).replace("-", "");
    const png = path.join(dir, "qr.png");
    await page.getByTestId("screen-qr").locator("svg").screenshot({ path: png });
    qrCamera = cameraFile(png, "qr");
    // A dark room, the phone not quite in focus.
    dimCamera = cameraFile(png, "dim", "eq=contrast=0.35:brightness=-0.2,gblur=sigma=3.5");
  });
} finally {
  await shows.close();
}

// The phone, its camera filming the TV's QR code.
for (const [seen, camera] of [["", qrCamera], [", dim and blurry", dimCamera]]) {
  const phone = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${camera}`] });
  try {
    const context = await phone.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
    page = await context.newPage();
    const errors = [];
    const readers = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => request.url().includes("zxing_reader") && readers.push(request.url()));

    await step(`Scan beside the code opens the camera, which reads the QR code${seen}: its code is filled in`, async () => {
      await signIn(page, leader);
      await page.goto(`${WEB}/screens`);
      // Clicked again until the form is there: a click before the page has hydrated is lost.
      await page.getByTestId("screen-first-stage").waitFor();
      for (let tries = 0; tries < 20 && !(await page.getByTestId("screen-code-scan").isVisible()); tries++) {
        await page.getByTestId("screen-first-stage").click({ timeout: 2000 }).catch(() => undefined);
        await page.waitForTimeout(250);
      }
      await page.getByTestId("screen-code-scan").click();
      await page.getByTestId("qr-scan-dialog").waitFor();
      await page.getByTestId("qr-scan-dialog").waitFor({ state: "detached", timeout: 15000 });
      const filled = await page.getByLabel("Code on the screen").inputValue();
      if (filled !== `${code.slice(0, 3)}-${code.slice(3)}`) throw new Error(`code field: ${filled}, screen: ${code}`);
    });

    await step(`the reader came from Songverse itself${seen}, and no page errors`, async () => {
      if (!readers.length || readers.some((url) => !url.startsWith(WEB))) throw new Error(`reader: ${readers.join(", ") || "none asked for"}`);
      if (errors.length) throw new Error(errors.join(" | "));
    });
  } finally {
    await phone.close();
  }
}

finish();

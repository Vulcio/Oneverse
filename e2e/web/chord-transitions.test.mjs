// Chord transitions (issue #1003), a tool of its own in the sidebar's Tools:
// the ways from one key into another without a set - the first one shown at
// once with its diagrams, another chosen, its variations, the chords on each
// side, chords typed - and the last keys kept on the device.
import { chromium } from "playwright";
import { WEB, finish, sidebarGo, signIn, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Pianist");
const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, me);

const shown = () => page.getByTestId("transitions-shown");
/** Waits for the row of chords, from the one it leaves to the one it lands on. */
async function chords(expected) {
  const read = () => shown().locator("[data-step]").evaluateAll((all) => all.map((one) => one.getAttribute("data-chord") ?? "…").join(" "));
  for (let i = 0; i < 50 && (await read()) !== expected; i++) await page.waitForTimeout(100);
  if ((await read()) !== expected) throw new Error(`${await read()}, not ${expected}`);
}

await step("from the sidebar's Tools: a way from one key into another at once, drawn", async () => {
  await sidebarGo(page, "Chord transitions");
  await page.waitForURL(`${WEB}/transitions`);
  await page.getByTestId("transition-from-key").selectOption("C");
  await page.getByTestId("transition-to-key").selectOption("D");
  await chords("C A7 D");
  if ((await shown().locator("[data-step] svg").count()) < 3) throw new Error("no diagrams");
  await page.getByTestId("transitions-instrument").selectOption("PIANO");
  await shown().getByRole("button", { name: /A7/ }).click();
});

await step("another way in, its variations, and one's own chords", async () => {
  const twoFive = page.locator('[data-testid="transition-suggestion"][data-kind="two-five"]');
  await twoFive.getByTestId("transition-suggestion-use").click();
  await chords("C Em7 A7 D");
  await shown().getByTestId("transition-variation-next").click();
  await chords("C Em9 A13 D");
  await page.getByTestId("transition-chords-typed").fill("G A7sus4");
  await page.getByTestId("transition-chords-typed-use").click();
  await chords("C G A7sus4 D");
  // Nothing to leave without chords here.
  if (await page.getByTestId("transition-chords-clear").count()) throw new Error("No chords offered");
});

await step("the chords on each side: another first chord leads there", async () => {
  await page.getByTestId("transition-to-chord").selectOption("Bm");
  await chords("C F#7 Bm");
  await page.getByTestId("transition-from-chord").selectOption("F");
  await chords("F F#7 Bm");
  // Another key starts from its own chord again.
  await page.getByTestId("transition-to-key").selectOption("Em");
  await chords("F B7 Em");
});

await step("the last keys are kept on the device, and it fits a phone", async () => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.reload();
  await chords("F B7 Em");
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (over > 0) throw new Error(`${over}px too wide`);
  // The header, with the metronome in it: the app's name whole or not at all, and room for every button on a small phone.
  for (const width of [390, 375, 360]) {
    await page.setViewportSize({ width, height: 740 });
    const cut = await page.locator("header [data-app-name]").evaluate((name) => name.clientWidth > 2 && name.scrollWidth > name.clientWidth);
    if (cut) throw new Error(`the app's name is cut off at ${width}px`);
  }
  await page.setViewportSize({ width: 320, height: 640 });
  const button = await page.getByTestId("metronome-button").boundingBox();
  const cut = await page.locator("header button:visible").evaluateAll((all) => all.filter((one) => one.getBoundingClientRect().right > innerWidth || one.getBoundingClientRect().width < 20).length);
  if (!button || cut) throw new Error(`${cut} buttons cut off`);
});

await browser.close();
finish();

// Widgets on a slide (issue #911): a countdown to an hour, one that starts as its slide comes up, a QR code and a date
// put on from the editor's Widgets menu and set there; played, the countdown runs through the slide's steps and starts
// again when it's come back to; on a screen in a set, what's next and the operator's timer show; without an account,
// from the public link, they work too; on paper and in a PowerPoint they're still; no page errors.
import { strFromU8, unzipSync } from "fflate";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { SCREEN, SLIDES, api, call, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck widgets");
const deck = await api(maker, "POST", "/decks", { name: `Widgets ${stamp}` });
const other = await api(maker, "POST", "/decks", { name: `Announcements ${stamp}` });
const words = (id, text) => ({ id, kind: "text", x: 160, y: 60, w: 900, h: 120, paragraphs: [{ runs: [{ text }] }] });
const widget = (id, kind, y, options = {}) => ({ id, kind: "widget", widget: kind, x: 160, y, w: 900, h: 220, options });
const slides = [
  { id: "sld_empty", background: { color: "#203040" }, elements: [] },
  {
    id: "sld_break",
    background: { color: "#ffffff" },
    elements: [words("el_title", "Back soon"), { ...widget("el_break", "countdown", 240, { duration: 600, label: "Back in" }), color: "#101010" }],
    animations: [{ id: "anm_title", target: "el_title", kind: "entrance", effect: "fade", duration: 0.1 }],
  },
  { id: "sld_live", background: { color: "#402030" }, elements: [widget("el_next", "next-item", 60), widget("el_timer", "countdown", 320, { source: "operator" }), widget("el_count", "count-up", 580)] },
];
for (const [one, own] of [[deck, slides], [other, [{ id: "sld_other", elements: [words("el_other", "Notices")] }]]]) {
  const saved = await call(maker, "PATCH", `/decks/${one.id}`, { document: { ...one.document, slides: own } });
  if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));
}
const bad = await call(maker, "PATCH", `/decks/${other.id}`, { document: { ...other.document, revision: 1, slides: [{ id: "sld_other", elements: [widget("el_bad", "song-structure", 0)] }] } });

async function until(read, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
const same = (what, is, wanted) => {
  if (JSON.stringify(is) !== JSON.stringify(wanted)) throw new Error(`${what}: ${JSON.stringify(is)}, not ${JSON.stringify(wanted)}`);
};
/** A timer's text as seconds. */
const seconds = async (locator) => (await locator.innerText()).trim().split(":").reduce((sum, part) => sum * 60 + Number(part), 0);

const browser = await chromium.launch();
let leading;
try {
  page = await (await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true })).newPage();
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    window.print = () => {
      window.__printed = true;
    };
  });
  const stored = async () => (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements;
  const insert = async (kind) => {
    await page.getByTestId("insert-widgets").click();
    await page.getByTestId(`insert-widget-${kind}`).click();
    await page.locator(`[data-testid="widget-options"][data-widget="${kind}"]`).waitFor();
  };

  await step("a song's widget is refused on a slide", async () => same("status", bad.status, 400));

  await step("the Widgets menu puts a countdown on the slide, set to an hour, with a label", async () => {
    await signIn(page, maker);
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await insert("countdown");
    const drawn = page.getByTestId("deck-stage").getByTestId("widget-countdown");
    // Standing at its start in the editor.
    await drawn.getByText("5:00", { exact: true }).waitFor();
    await page.getByTestId("widget-minutes").fill("7");
    await page.getByTestId("widget-seconds").fill("30");
    await drawn.getByText("7:30", { exact: true }).waitFor();
    await page.getByTestId("widget-source").selectOption("until");
    await page.getByTestId("widget-until").fill("23:59");
    await page.getByTestId("widget-label-text").fill("We start in");
    await drawn.getByText("We start in").waitFor();
    const saved = await until(async () => (await stored()).find((one) => one.options?.label === "We start in"));
    same("options", Object.entries(saved?.options ?? {}).sort(), Object.entries({ duration: 450, label: "We start in", source: "until", until: "23:59" }));
    // In ink that reads on the slide.
    same("colour", saved.color, "#ffffff");
  });

  await step("a QR code: a sample until it holds an address", async () => {
    await insert("qr-code");
    const code = page.getByTestId("deck-stage").getByTestId("widget-qr-code");
    await code.waitFor();
    await page.getByTestId("widget-qr-empty").waitFor();
    await page.getByTestId("theme-widget-qr-url").fill("https://example.org/sign-up");
    await page.locator('[data-testid="widget-qr-code"][data-payload="https://example.org/sign-up"]').first().waitFor();
    await page.getByTestId("widget-qr-empty").waitFor({ state: "detached" });
  });

  await step("a date, written another way; undone, it's as before", async () => {
    await insert("date");
    const drawn = page.getByTestId("deck-stage").getByTestId("widget-date");
    const long = await drawn.innerText();
    await page.getByTestId("widget-date-format").selectOption("iso");
    await drawn.getByText(/^\d{4}-\d{2}-\d{2}$/).waitFor();
    await page.keyboard.press("Escape");
    await page.locator("body").press("Control+z");
    await drawn.getByText(long, { exact: true }).waitFor();
    if (!(await until(async () => (await stored()).length === 3))) throw new Error("not saved");
  });

  const stage = page.getByTestId("deck-player-stage");
  const onSlide = (id, at) => page.locator(`[data-testid="deck-player-stage"][data-slide-id="${id}"]${at === undefined ? "" : `[data-step="${at}"]`}`).waitFor();
  await step("in Play: a set time runs from its slide coming up, through its steps, and again when it's come back to", async () => {
    await page.getByTestId("deck-play").click();
    await onSlide("sld_empty");
    if ((await seconds(stage.getByTestId("widget-countdown").locator("p").last())) > 86_400) throw new Error("until");
    // Longer on this slide than the next one's countdown is checked for.
    await page.waitForTimeout(1500);
    await page.keyboard.press("ArrowRight");
    await onSlide("sld_break", 0);
    const count = stage.locator('[data-slide-id="sld_break"]:not([data-phase="out"])').getByTestId("widget-countdown").locator("p").last();
    const first = await seconds(count);
    if (first < 599) throw new Error(`it had started already: ${first}`);
    await page.waitForTimeout(2500);
    await page.keyboard.press("ArrowRight");
    await onSlide("sld_break", 1);
    const later = await seconds(count);
    if (later > 598 || later < 590) throw new Error(`after a step: ${later}`);
    await page.keyboard.press("ArrowRight");
    await onSlide("sld_live");
    await stage.getByTestId("widget-count-up").waitFor();
    if (await stage.getByTestId("widget-next-item").count()) throw new Error("something comes next, in Play");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await onSlide("sld_break", 0);
    const again = await seconds(count);
    if (again < 599) throw new Error(`come back to: ${again}`);
    await page.keyboard.press("Escape");
  });

  await step("on paper: a set time's length, and the hour one counts to", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-print-pdf").click();
    await page.waitForFunction(() => window.__printed);
    const pages = await page.getByTestId("deck-print-page").allInnerTexts();
    if (!pages[0].includes("23:59")) throw new Error(pages[0]);
    if (!pages[1].includes("10:00")) throw new Error(pages[1]);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  });

  await step("in a PowerPoint: their words, and the code's picture", async () => {
    await page.getByTestId("deck-more").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("deck-export-pptx").click()]);
    const files = unzipSync(new Uint8Array(readFileSync(await download.path())));
    const first = strFromU8(files["ppt/slides/slide1.xml"]);
    if (!first.includes("We start in") || !first.includes("23:59") || !first.includes("<p:pic>")) throw new Error("slide 1");
    if (!strFromU8(files["ppt/slides/slide2.xml"]).includes("10:00")) throw new Error("slide 2");
  });

  const { link } = await api(maker, "PUT", `/decks/${deck.id}/link`, { expiresAt: null });
  await step("without an account, from its public link", async () => {
    const editor = page;
    page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${SLIDES}/view/${link.token}`);
    await page.locator('[data-testid="public-deck-stage"] [data-payload="https://example.org/sign-up"]').waitFor();
    await page.keyboard.press("ArrowRight");
    const count = page.locator('[data-testid="public-deck-stage"] [data-slide-id="sld_break"]').getByTestId("widget-countdown").locator("p").last();
    await count.waitFor();
    if (!(await until(async () => (await seconds(count)) < 600))) throw new Error("it doesn't count");
    await page.context().close();
    page = editor;
  });

  const set = await api(maker, "POST", "/setlists", { name: `Widgets ${stamp}` });
  for (const id of [deck.id, other.id]) await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: id });
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items[0].id;
  await step("on a screen: what's next in the set, and the operator's timer once it's started", async () => {
    page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`${SCREEN}/`);
    const code = (await page.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await page.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    leading = await syncDevice(maker);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    // The third slide: the second has two steps.
    leading.send({ type: "update", presenting: { itemId, slide: 3, black: false } });
    const live = page.locator('[data-testid="deck-slide"][data-slide-id="sld_live"]');
    await live.getByTestId("widget-next-item").getByText(`Announcements ${stamp}`).waitFor();
    await live.getByTestId("widget-countdown").getByText("–:––").waitFor();
    leading.send({ type: "stage", timer: { kind: "countdown", duration: 125 }, run: true });
    const count = live.getByTestId("widget-countdown").locator("p").last();
    if (!(await until(async () => (await seconds(count)) < 125))) throw new Error(await count.innerText());
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
}
finish();

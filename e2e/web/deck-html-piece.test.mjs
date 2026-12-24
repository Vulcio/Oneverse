// An HTML piece on a slide (issue #832): put on it from a file, the slide showing through; touched in Play without
// moving on, making no sound in the editor; on the operator's console what's tapped, slid and gone to with a key in
// it the screen does too, still so after the slide's next step, and on a screen that comes back later; an imported
// presentation turned into a piece; no page errors.
import { chromium } from "playwright";
import { API, ONEVERSE, SCREEN, SLIDES, WEB, api, call, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const PIECE = `<!DOCTYPE html><html><head><title>Mixer</title><style>section{display:none}section.active{display:block}button,input{font-size:40px}</style></head><body>
<section class="slide active"><button id="more" onclick="count.textContent=+count.textContent+1">More</button> <b id="count">0</b>
<input id="key" type="range" min="0" max="10" value="0" oninput="tone.textContent=value"> <b id="tone">0</b></section>
<section class="slide">Second page</section>
<audio id="sound"></audio>
<script>addEventListener("keydown",e=>{if(e.key==="ArrowRight"){const all=[...document.querySelectorAll(".slide")];all[0].classList.remove("active");all[1].classList.add("active");e.preventDefault()}});
window.muted=()=>{const a=document.getElementById("sound");a.play().catch(()=>{});return a.muted}</script></body></html>`;

let page;
const step = stepper(() => page);
const maker = await user("Deck piece");
const deck = await api(maker, "POST", "/decks", { name: `Piece ${stamp}` });
const words = (id, y, text) => ({ id, kind: "text", x: 160, y, w: 600, h: 120, paragraphs: [{ runs: [{ text }] }] });
const slides = [
  { id: "sld_demo", background: { color: "#203040" }, elements: [words("el_title", 60, "Try it"), words("el_later", 900, "And you?")], animations: [{ id: "anm_later", target: "el_later", kind: "entrance", effect: "fade", duration: 0.2 }] },
  { id: "sld_end", background: { color: "#402030" }, elements: [words("el_end", 400, "The end")] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

async function until(read, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

/** The piece inside `where`, once it says `count` and `tone`. */
const piece = (where) => where.frameLocator('[data-element="html"]').first();
async function says(where, count, tone) {
  await piece(where).locator("#count", { hasText: new RegExp(`^${count}$`) }).waitFor({ timeout: 10000 });
  await piece(where).locator("#tone", { hasText: new RegExp(`^${tone}$`) }).waitFor({ timeout: 10000 });
}
const muted = (where) => piece(where).locator("body").evaluate(() => window.muted());

const browser = await chromium.launch();
let leading;
try {
  const editing = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  page = await editing.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = page.getByTestId("deck-player-stage");
  let element;

  await step("in the editor: put on the slide from a file, nothing drawn behind it, silent", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("insert-html").waitFor();
    await page.getByTestId("insert-html-file").setInputFiles({ name: "Mixer.html", mimeType: "text/html", buffer: Buffer.from(PIECE) });
    element = await until(async () => (await api(maker, "GET", `/decks/${deck.id}`)).document.slides[0].elements.find((one) => one.kind === "html"));
    if (!element?.box || element.w !== 1152) throw new Error(JSON.stringify(element));
    await page.getByTestId("element-panel").getByRole("heading", { name: "HTML piece" }).first().waitFor();
    const editor = page.getByTestId("deck-stage");
    await says(editor, 0, 0);
    const ground = await editor.locator('[data-element="html"]').first().evaluate((node) => getComputedStyle(node).backgroundColor);
    if (ground !== "rgba(0, 0, 0, 0)") throw new Error(ground);
    if (!(await muted(editor))) throw new Error("it sounds in the editor");
  });

  await step("a file that isn't HTML is refused", async () => {
    const form = new FormData();
    form.append("file", new Blob(["just words"], { type: "text/html" }), "words.html");
    const { status } = await fetch(`${API}/decks/${deck.id}/files?kind=html`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
    if (status !== 400) throw new Error(`${status}`);
  });

  await step("in Play: touched, it answers and the slide stays; the next step leaves it as it is", async () => {
    await page.getByTestId("deck-play").click();
    await stage.waitFor();
    await piece(stage).locator("#more").click();
    await piece(stage).locator("#more").click();
    await says(stage, 2, 0);
    if (await muted(stage)) throw new Error("it's silent in Play");
    await page.locator('[data-testid="deck-player-stage"][data-step="0"][data-slide-id="sld_demo"]').waitFor({ timeout: 1000 });
    // A clicker's key it doesn't use, pressed with it touched last.
    await page.keyboard.press("PageDown");
    await page.locator('[data-testid="deck-player-stage"][data-step="1"][data-slide-id="sld_demo"]').waitFor();
    await says(stage, 2, 0);
    await page.keyboard.press("Escape");
    await stage.waitFor({ state: "detached" });
  });

  const set = await api(maker, "POST", "/setlists", { name: `Piece ${stamp}` });
  await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items.find((one) => one.kind === "DECK")?.id;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  tv.on("pageerror", (error) => errors.push(error.message));

  await step("a screen in a set shows it, not to be touched there", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Hall ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    leading = await syncDevice(maker);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    leading.send({ type: "update", presenting: { itemId, slide: 0, black: false } });
    await says(tv, 0, 0);
    if (await tv.locator('[data-element="html"][data-interactive]').count()) throw new Error("the screen can be touched");
  });

  const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  desk.on("pageerror", (error) => errors.push(error.message));
  const panel = desk.getByTestId("operator-links");
  await step("the operator's console: what's tapped and slid there, the screen does too", async () => {
    page = desk;
    await signIn(desk, maker);
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    await says(panel, 0, 0);
    if (!(await muted(panel))) throw new Error("it sounds on the console");
    for (let i = 0; i < 4; i++) await piece(panel).locator("#more").click();
    await piece(panel).locator("#key").focus();
    for (let i = 0; i < 7; i++) await desk.keyboard.press("ArrowUp");
    await says(panel, 4, 7);
    await says(tv, 4, 7);
    await piece(panel).locator("#more").click();
    await says(tv, 5, 7);
  });

  await step("still so after Next, and on the screen opened again", async () => {
    await desk.getByTestId("operator-next").click();
    await tv.locator('[data-testid="deck-slide"][data-step="1"]').first().waitFor();
    await says(tv, 5, 7);
    await says(panel, 5, 7);
    await tv.reload();
    await says(tv, 5, 7);
  });

  await step("a page of its own gone to with a key is gone to on the screen", async () => {
    await piece(panel).locator("#more").click();
    await says(tv, 6, 7);
    // Later than what a tap does.
    await desk.waitForTimeout(900);
    await desk.keyboard.press("ArrowRight");
    await piece(tv).locator(".slide.active", { hasText: "Second page" }).waitFor({ timeout: 5000 });
    await desk.keyboard.press("PageDown");
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_end"]').first().waitFor({ timeout: 5000 });
  });

  await step("a presentation imported whole becomes a piece: its pages are its slide's steps no more", async () => {
    const whole = await api(maker, "POST", "/decks", { name: `Whole ${stamp}` });
    const form = new FormData();
    form.append("file", new Blob([PIECE], { type: "text/html" }), "Whole.html");
    await fetch(`${API}/decks/${whole.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
    page = await editing.newPage();
    await page.goto(`${SLIDES}/decks/${whole.id}`);
    await page.getByTestId("deck-stage").locator('[data-element="html"]').first().waitFor();
    await page.getByTestId("slide-canvas").click({ position: { x: 200, y: 200 } });
    await page.getByTestId("html-box").check();
    if (!(await until(async () => (await api(maker, "GET", `/decks/${whole.id}`)).document.slides[0].elements[0].box))) throw new Error("it isn't saved");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
}
finish();

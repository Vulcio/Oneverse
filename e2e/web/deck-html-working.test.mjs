// What works in an HTML presentation goes on working on the slides made from it (issue #897): a page's counter counts,
// its title is text to edit, a button that only does what Next does works beside the others, what's pressed doesn't bring the title in again, a window it opens covers the
// slide, Next does its steps; on the operator's console what's pressed in it the screen does too; the still version is
// what thumbnails and the editor draw, and what's left once the part is deleted, or when it isn't kept; no page errors.
import { chromium } from "playwright";
import { API, ONEVERSE, SCREEN, SLIDES, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const SHOW = `<!DOCTYPE html><html><head><title>Shop</title><style>body{margin:0;font:40px sans-serif}section{display:none;position:absolute;inset:0;padding:60px;background:#f4f4f0}section.active{display:block}
.card{position:absolute;left:200px;top:300px;width:700px;height:300px;background:#ffffff;border:2px solid #888888}.late{display:none}@keyframes rise{from{opacity:0;transform:translateY(40px)}}.active h1{animation:rise .5s both}.on .late{display:block}button{font-size:40px}</style></head><body>
<section class="slide active"><h1>Plain page</h1><p>Only words</p></section>
<section class="slide" id="shop"><h1>Our shop</h1><div class="card"><button id="more">More</button> <b id="count">0</b><p class="late">Open today</p></div>
<button id="next" style="position:absolute;left:1200px;top:300px">Open it</button><button id="see" style="position:absolute;left:1200px;top:500px">See the picture</button></section>
<section class="slide"><h1>The end</h1></section>
<dialog id="box"><p>A real picture</p></dialog>
<script>const all=[...document.querySelectorAll(".slide")],shop=document.getElementById("shop"),card=shop.querySelector(".card"),count=document.getElementById("count");let at=0;
function show(n){n=Math.max(0,Math.min(all.length-1,n));all.forEach((s,i)=>s.classList.toggle("active",i===n));at=n;card.classList.remove("on");count.textContent="0"}
function next(){if(at===1&&!card.classList.contains("on"))card.classList.add("on");else show(at+1)}
document.getElementById("more").onclick=()=>count.textContent=+count.textContent+1;document.getElementById("next").onclick=()=>card.classList.add("on");
document.getElementById("see").onclick=()=>document.getElementById("box").showModal();
addEventListener("keydown",e=>{if(e.key==="ArrowRight"){next();e.preventDefault()}if(e.key==="ArrowLeft")show(at-1)})</script></body></html>`;

let page;
const step = stepper(() => page);
const maker = await user("Deck shop");

async function until(read, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value || Date.now() > end) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
const saved = async (id) => (await api(maker, "GET", `/decks/${id}`)).document;
async function imported(name) {
  const deck = await api(maker, "POST", "/decks", { name: `${name} ${stamp}` });
  const form = new FormData();
  form.append("file", new Blob([SHOW], { type: "text/html" }), "Shop.html");
  await fetch(`${API}/decks/${deck.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
  return deck.id;
}
const works = (where) => where.locator('[data-element="html-part"][data-works]').first();
const inside = (where) => where.frameLocator('[data-element="html-part"] iframe').first();
const counts = (where, count) => inside(where).locator("#count", { hasText: new RegExp(`^${count}$`) }).waitFor({ timeout: 10000 });

const browser = await chromium.launch();
let leading;
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const stage = page.getByTestId("deck-player-stage");
  const deckId = await imported("Shop");
  let shop;
  const making = async () => {
    await page.getByTestId("html-to-slides-start").click();
    await page.getByText("3 slides added").first().waitFor({ timeout: 60000 });
  };

  await step("turned into slides: the counter's card and the picture's button work, the rest is to edit", async () => {
    await page.goto(`${SLIDES}/decks/${deckId}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deckId}`);
    await making();
    await page.getByText("Buttons and demos still work on 1 slide.").first().waitFor();
    const { slides } = await until(async () => { const document = await saved(deckId); return document.slides.length === 4 && document; });
    if (slides.map((slide) => slide.elements.filter((one) => one.part).length).join() !== "0,0,1,0") throw new Error("parts on the wrong slides");
    shop = slides[2];
    if (!shop.animations?.length) throw new Error("the title doesn't come in");
    const { part } = shop.elements.find((one) => one.part);
    const over = shop.elements.filter((one) => part.over.includes(one.id)).map((one) => (one.kind === "text" ? one.paragraphs[0].runs[0].text : one.kind)).join();
    if (!over.includes("More") || !over.includes("See the picture") || !over.includes("Open it") || over.includes("Our shop")) throw new Error(over);
  });

  await step("in the editor the still version shows, the part only marked", async () => {
    await page.getByTestId("slide-list-item").nth(2).click();
    const editor = page.getByTestId("deck-stage");
    await editor.locator('[data-element="html-part"]').first().waitFor();
    await editor.getByText("More", { exact: true }).first().waitFor();
    if (await editor.locator("iframe").count()) throw new Error("it runs in the editor");
  });

  await step("in Play: it counts, and Next does its step without starting it again", async () => {
    await page.getByTestId("deck-play").click();
    await works(stage).waitFor();
    if (await stage.locator("[data-under]").getByText("More", { exact: true }).first().isVisible()) throw new Error("the still version shows under it");
    if (!(await stage.getByText("Our shop").first().isVisible())) throw new Error("the title is gone");
    await until(() => stage.evaluate((one) => !one.getAnimations({ subtree: true }).some((animation) => animation.playState === "running")));
    await inside(stage).locator("#more").click();
    await counts(stage, 1);
    if (await stage.evaluate((one) => one.getAnimations({ subtree: true }).some((animation) => animation.playState === "running" && animation.effect.target.closest("[data-element]")?.textContent.includes("Our shop")))) throw new Error("the title comes in again");
    await inside(stage).locator("#more").click();
    await counts(stage, 2);
    if (await inside(stage).locator("h1", { hasText: "Our shop" }).isVisible()) throw new Error("the page's own title shows too");
    // Pressed with it touched last: the slide's steps go on, not the page's.
    await page.keyboard.press("ArrowRight");
    await page.locator('[data-testid="deck-player-stage"][data-step="1"]').waitFor();
    await inside(stage).locator(".late").waitFor();
    await counts(stage, 2);
  });

  await step("a button that does what Next does, pressed", async () => {
    await page.keyboard.press("ArrowLeft");
    await inside(stage).locator(".late").waitFor({ state: "hidden" });
    await inside(stage).locator("#next").click();
    await inside(stage).locator(".late").waitFor();
    await page.keyboard.press("ArrowRight");
    await page.locator('[data-testid="deck-player-stage"][data-step="1"]').waitFor();
  });

  await step("a window it opens covers the slide, and is closed", async () => {
    await inside(stage).locator("#see").click();
    await stage.locator('[data-element="html-part"][data-open]').waitFor();
    const [open, slide] = [await stage.locator('[data-element="html-part"]').boundingBox(), await stage.locator('[data-testid="deck-slide"]').first().boundingBox()];
    if (Math.abs(open.width - slide.width) > 2 || Math.abs(open.x - slide.x) > 2) throw new Error(JSON.stringify({ open, slide }));
    await inside(stage).getByText("A real picture").waitFor();
    await page.keyboard.press("Escape");
    await stage.locator('[data-element="html-part"]:not([data-open])').waitFor();
    await page.keyboard.press("ArrowRight");
    await stage.getByText("The end").first().waitFor();
    await page.keyboard.press("Escape");
    await stage.waitFor({ state: "detached" });
  });

  const set = await api(maker, "POST", "/setlists", { name: `Shop ${stamp}` });
  await api(maker, "POST", `/setlists/${set.id}/items`, { deckId });
  const itemId = (await api(maker, "GET", `/setlists/${set.id}`)).items.find((one) => one.kind === "DECK")?.id;
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  for (const one of [tv, desk]) one.on("pageerror", (error) => errors.push(error.message));

  await step("on the operator's console, what's pressed in it the screen does too", async () => {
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
    page = desk;
    await signIn(desk, maker);
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    leading.send({ type: "update", presenting: { itemId, slide: 1, black: false } });
    await works(tv).waitFor({ timeout: 15000 });
    const panel = desk.getByTestId("operator-links");
    await works(panel).waitFor({ timeout: 15000 });
    for (let i = 0; i < 3; i++) await inside(panel).locator("#more").click();
    await counts(panel, 3);
    await counts(tv, 3);
    await tv.reload();
    await counts(tv, 3);
  });

  await step("deleted, the still version is what's shown; left out of an import, there's none", async () => {
    page = browser.contexts()[0].pages()[0];
    const { document } = await api(maker, "GET", `/decks/${deckId}`);
    const slides = document.slides.map((slide) => ({ ...slide, elements: slide.elements.filter((one) => !one.part) }));
    await api(maker, "PATCH", `/decks/${deckId}`, { document: { ...document, slides } });
    await page.goto(`${SLIDES}/decks/${deckId}`);
    await page.getByTestId("slide-list-item").nth(2).click();
    await page.getByTestId("deck-play").click();
    await stage.getByText("More", { exact: true }).first().waitFor();
    if (await stage.locator("iframe").count()) throw new Error("something still runs");
    const other = await imported("Still shop");
    await page.goto(`${SLIDES}/decks/${other}`);
    await page.getByTestId("html-to-slides-working").uncheck();
    await making();
    const made = await until(async () => { const document = await saved(other); return document.slides.length === 4 && document; });
    if (made.slides.slice(1).some((slide) => slide.elements.some((one) => one.kind === "html"))) throw new Error("it was kept");
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close();
  await browser.close();
}
finish();

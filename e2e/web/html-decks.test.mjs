// HTML presentations played as they are (issue #768). In Play: the page runs walled off (nothing from the
// network, what it keeps lasting while it's shown), its own button jumping to another of its pages moves
// Play there, a key it doesn't use (a clicker's Page Up) moves the slides. In a set: the operator's
// console shows the page on the screens live; what's tapped and typed there the paired screen does too, a
// jump from its own button is presented, a clicker key pressed in it moves the slides. Turned into editable
// slides: one a page, its jump still jumping in Play and the console, to a hidden slide too (issue #844). One
// whose view flies, its light behind its pages (issue #833): each page read once it's there, with what's behind
// it, its tilt, shadow, outline and wash of colour, the one with nothing seen counted; no page errors.
import { chromium } from "playwright";
import { API, ONEVERSE, SCREEN, SLIDES, WEB, api, finish, stamp, stepper, user } from "../lib/harness.mjs";
import { flyingHtmlDeck, htmlDeck, movingHtmlDeck } from "../lib/html-deck.mjs";

let page;
const step = stepper(() => page);
const maker = await user("HTML deck presenter");
const deck = await api(maker, "POST", "/decks", { name: `Guide ${stamp}` });
const form = new FormData();
form.append("file", new Blob([htmlDeck(API)], { type: "text/html" }), "Guide.html");
const imported = await (await fetch(`${API}/decks/${deck.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form })).json();
if (imported.document?.slides?.[0]?.elements?.[0]?.pages !== 3) throw new Error(`not imported: ${JSON.stringify(imported).slice(0, 300)}`);
const set = await api(maker, "POST", "/setlists", { name: `Guide night ${stamp}` });
await api(maker, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });

// Another, to be made into slides.
const editable = await api(maker, "POST", "/decks", { name: `Editable guide ${stamp}` });
const again = new FormData();
again.append("file", new Blob([htmlDeck(API)], { type: "text/html" }), "Guide.html");
await fetch(`${API}/decks/${editable.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: again });
const linkedSet = await api(maker, "POST", "/setlists", { name: `Editable night ${stamp}` });
await api(maker, "POST", `/setlists/${linkedSet.id}/items`, { deckId: editable.id });
// And one whose view flies from page to page.
const flown = await api(maker, "POST", "/decks", { name: `Flying guide ${stamp}` });
const flying = new FormData();
flying.append("file", new Blob([flyingHtmlDeck()], { type: "text/html" }), "Flying.html");
await fetch(`${API}/decks/${flown.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: flying });
// And one that moves, turned into slides with its movement and without.
const [moved, calm] = await Promise.all(
  ["Moving", "Calm"].map(async (name) => {
    const deck = await api(maker, "POST", "/decks", { name: `${name} guide ${stamp}` });
    const file = new FormData();
    file.append("file", new Blob([movingHtmlDeck()], { type: "text/html" }), "Moving.html");
    await fetch(`${API}/decks/${deck.id}/import`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: file });
    return deck;
  }),
);
/** What `read` gives once it gives something, within ten seconds (or `ms`). */
async function until(read, ms = 10000) {
  for (let i = 0; i < ms / 250; i++) {
    const found = await read();
    if (found) return found;
    await new Promise((done) => setTimeout(done, 250));
  }
  return null;
}

const browser = await chromium.launch();
try {
  const desk = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page = desk;
  const errors = [];
  for (const [name, one] of [
    ["desk", desk],
    ["tv", tv],
  ])
    one.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  const shown = (where, text) => where.frameLocator('[data-element="html"]').first().locator(".slide.active", { hasText: text }).waitFor({ timeout: 10000 });

  await step("Play: the presentation runs walled off, on its first page", async () => {
    await desk.goto(`${SLIDES}/decks/${deck.id}`);
    await desk.waitForURL(`${ONEVERSE}/sign-in**`);
    await desk.waitForLoadState("networkidle");
    await desk.fill("#signin-email", maker.email);
    await desk.fill("#signin-password", "hunter2pass");
    await desk.getByRole("button", { name: "Sign in", exact: true }).click();
    await desk.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await desk.getByTestId("deck-play").click();
    const stage = desk.getByTestId("deck-player-stage");
    await stage.waitFor();
    const frame = stage.frameLocator('[data-element="html"]');
    await shown(stage, "Welcome");
    await frame.locator("#net", { hasText: "blocked" }).waitFor({ timeout: 10000 });
    await frame.locator("#kept", { hasText: "kept" }).waitFor();
  });

  await step("Play: its own button jumps to its last page, a clicker's Page Up comes back one", async () => {
    const stage = desk.getByTestId("deck-player-stage");
    await stage.frameLocator('[data-element="html"]').locator("#jump").click();
    await desk.locator('[data-testid="deck-player-stage"][data-step="2"]').waitFor({ timeout: 5000 });
    await desk.keyboard.press("PageUp");
    await desk.locator('[data-testid="deck-player-stage"][data-step="1"]').waitFor({ timeout: 5000 });
    await shown(stage, "Middle");
    await desk.keyboard.press("Escape");
    await desk.getByTestId("deck-player").waitFor({ state: "detached" });
  });

  await step("one more imported into the open deck shows at once, and what's changed next is saved", async () => {
    await desk.getByTestId("deck-import-file").setInputFiles({ name: "Second.html", mimeType: "text/html", buffer: Buffer.from(htmlDeck(API)) });
    await desk.getByTestId("slide-list-item").nth(1).click();
    await desk.getByTestId("deck-slide").first().waitFor();
    await desk.getByTestId("slide-notes").fill("Said here");
    let kept;
    for (let i = 0; i < 40 && !kept; i++) {
      await desk.waitForTimeout(250);
      const { document } = await api(maker, "GET", `/decks/${deck.id}`);
      kept = document.slides.length === 2 && document.slides[1].notes === "Said here" ? document : null;
    }
    if (!kept) throw new Error("the second presentation's notes weren't saved");
    // Back to the one presentation the set presents.
    await api(maker, "PATCH", `/decks/${deck.id}`, { document: { ...kept, slides: kept.slides.slice(0, 1) } });
  });

  await step("a screen paired to the set", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(maker, "POST", `/screens/pairings/${code}/confirm`, { name: `Guide TV ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.getByTestId("screen-code").waitFor({ state: "detached", timeout: 15000 });
  });

  const tiles = desk.getByTestId("operator-slide");
  const panel = desk.getByTestId("operator-html");
  await step("the console: a tile a page, the one presented live above them", async () => {
    page = desk;
    await desk.goto(`${WEB}/sets/${set.id}/operate`);
    await desk.waitForURL(`${WEB}/sets/${set.id}/operate`);
    await desk.getByTestId("operator-tab-slides").click();
    await tiles.nth(2).waitFor();
    await desk.getByTestId("operator-take-shared").click();
    await desk.locator('[data-testid="operator-control"][data-control="shared"]').waitFor();
    await tiles.first().click();
    await panel.waitFor({ timeout: 10000 });
    await shown(panel, "Welcome");
    page = tv;
    await shown(tv, "Welcome");
  });

  await step("what's tapped and typed in the console, the screen does too", async () => {
    page = desk;
    const live = panel.frameLocator('[data-element="html"]');
    await live.locator("#open").click();
    await live.locator("#box").waitFor();
    page = tv;
    await tv.frameLocator('[data-element="html"]').locator("#box").waitFor({ timeout: 10000 });
  });

  await step("its own button's jump is presented: the screen goes there", async () => {
    page = desk;
    await panel.frameLocator('[data-element="html"]').locator("#jump").click();
    await desk.locator('[data-testid="operator-slide"][data-current]').nth(0).waitFor({ timeout: 5000 }).catch(() => undefined);
    page = tv;
    await shown(tv, "The end");
    await tv.locator('[data-testid="screen-showing"][data-slide="2"]').waitFor({ timeout: 10000 });
  });

  await step("a clicker's Page Up pressed in the page moves the slides back", async () => {
    page = desk;
    const live = panel.frameLocator('[data-element="html"]');
    await live.locator("h1", { hasText: "The end" }).click();
    await desk.keyboard.press("PageUp");
    page = tv;
    await tv.locator('[data-testid="screen-showing"][data-slide="1"]').waitFor({ timeout: 10000 });
    await shown(tv, "Middle");
  });

  await step("typed on the presenter's page, shown on the screen", async () => {
    page = desk;
    await panel.frameLocator('[data-element="html"]').locator("#name").fill("Ada");
    page = tv;
    await tv.frameLocator('[data-element="html"]').locator("#echo", { hasText: "Ada" }).waitFor({ timeout: 10000 });
  });

  await step("turned into editable slides: one a page, the presentation kept hidden, undone in one go", async () => {
    page = desk;
    await desk.goto(`${SLIDES}/decks/${editable.id}`);
    await desk.getByTestId("html-to-slides-start").click();
    await desk.getByTestId("slide-list-item").nth(3).waitFor({ timeout: 30000 });
    await desk.keyboard.press("ControlOrMeta+z");
    await desk.getByTestId("slide-list-item").nth(1).waitFor({ state: "detached" });
    await desk.keyboard.press("ControlOrMeta+Shift+z");
    await desk.getByTestId("slide-list-item").nth(3).waitFor();
    const slides = await until(async () => {
      const { document } = await api(maker, "GET", `/decks/${editable.id}`);
      return document.slides.length === 4 ? document.slides : null;
    });
    if (!slides) throw new Error("its slides weren't saved");
    if (!slides[0].hidden || slides[0].elements[0].kind !== "html") throw new Error("the presentation wasn't kept hidden");
    if (slides.slice(1).map((slide) => slide.name).join() !== "Welcome,Middle,The end") throw new Error(`named ${slides.map((slide) => slide.name)}`);
    const said = slides[1].elements.flatMap((element) => (element.kind === "text" ? [element.paragraphs.flatMap((one) => one.runs.map((run) => run.text)).join("")] : []));
    for (const words of ["Welcome", "To the end", "Open"]) if (!said.includes(words)) throw new Error(`no "${words}" in ${JSON.stringify(said)}`);
    if (said.includes("Opened box")) throw new Error("a hidden box was brought in");
    const linked = slides[1].elements.filter((element) => element.goTo);
    if (!linked.length || linked.some((element) => element.goTo !== slides[3].id)) throw new Error(`its jump goes to ${JSON.stringify(linked.map((element) => element.goTo))}`);
  });

  await step("one whose view flies: every page read once it's there, with the light behind it, the one with nothing seen counted", async () => {
    await desk.goto(`${SLIDES}/decks/${flown.id}`);
    await desk.getByTestId("html-to-slides-start").click();
    await desk.getByText("1 page couldn't be read.").waitFor({ timeout: 40000 });
    const slides = await until(async () => {
      const { document } = await api(maker, "GET", `/decks/${flown.id}`);
      return document.slides.length === 4 ? document.slides : null;
    });
    if (!slides) throw new Error("its slides weren't saved");
    const [bright, dark, dusk] = slides.slice(1);
    const words = (slide) => slide.elements.flatMap((element) => (element.kind === "text" ? [element.paragraphs.flatMap((one) => one.runs.map((run) => run.text)).join("")] : []));
    if (JSON.stringify([bright, dark, dusk].map(words)) !== JSON.stringify([["Bright", "Two lines,tilted"], ["Dark"], ["Dusk"]])) throw new Error(`read ${JSON.stringify([bright, dark, dusk].map(words))}`);
    for (const slide of [bright, dark, dusk]) {
      const heading = slide.elements.find((element) => element.kind === "text");
      if (Math.abs(heading.x - 80) > 3 || Math.abs(heading.y - 60) > 25) throw new Error(`a heading at ${heading.x}, ${heading.y}`);
    }
    if (bright.background.color !== "#f0f2f4" || bright.background.file) throw new Error(`behind the first: ${JSON.stringify(bright.background)}`);
    if (dark.background.color !== "#101216" || dark.background.file) throw new Error(`behind the second: ${JSON.stringify(dark.background)}`);
    if (!dusk.background.file || dusk.background.kind !== "picture") throw new Error(`behind the third: ${JSON.stringify(dusk.background)}`);
    const shape = (fill) => bright.elements.find((element) => element.kind === "shape" && element.fill === fill);
    const card = shape("#c03030");
    if (card?.rotate !== -5 || Math.abs(card.w - 400) > 2 || Math.abs(card.h - 200) > 2) throw new Error(`the tilted card: ${JSON.stringify(card)}`);
    const tilted = bright.elements.find((element) => element.kind === "text" && element.rotate);
    if (tilted?.nowrap || Math.abs(tilted?.h - 96) > 2) throw new Error(`its words, on two lines: ${JSON.stringify(tilted)}`);
    // In the card's own width, not their widest line's: they break where they did.
    if (Math.abs(tilted.w - card.w) > 3) throw new Error(`its words' room: ${JSON.stringify([tilted, card])}`);
    const { shadow } = shape("#306090") ?? {};
    if (shadow?.y !== 20 || shadow.blur !== 40 || Math.abs(shadow.alpha - 0.4) > 0.02) throw new Error(`the shadow: ${JSON.stringify(shadow)}`);
    if (!bright.elements.some((element) => element.stroke === "#00aa55" && element.strokeWidth === 4 && !element.fill)) throw new Error("no outline");
    if (!bright.elements.some((element) => element.kind === "picture" && Math.abs(element.x - 900) < 2 && Math.abs(element.y - 640) < 2)) throw new Error("no wash of colour");
  });

  await step("one that moves: its flight, its arrivals, what never stops and what Next shows come in, and play", async () => {
    await desk.goto(`${SLIDES}/decks/${moved.id}`);
    await desk.getByTestId("html-to-slides-start").click();
    const slides = await until(async () => {
      const { document } = await api(maker, "GET", `/decks/${moved.id}`);
      return document.slides.length === 3 ? document.slides : null;
    }, 40000);
    if (!slides) throw new Error("its slides weren't saved");
    const [quiz, thanks] = slides.slice(1);
    if (thanks.transition?.effect !== "canvas" || Math.abs(thanks.place.x - quiz.place.x - 0.95) > 0.01 || Math.abs(thanks.place.y - quiz.place.y - 1.05) > 0.01 || thanks.place.scale !== 0.5) throw new Error(`the flight: ${JSON.stringify([quiz.place, thanks.place, thanks.transition])}`);
    const { curve, lean, duration } = thanks.transition;
    if (!(curve > 0.3 && curve < 3) || Math.abs(lean + 8) > 1.5 || Math.abs(duration - 1.2) > 0.25) throw new Error(`how it flies: ${JSON.stringify(thanks.transition)}`);
    const beside = thanks.elements.filter((element) => element.depth);
    const word = beside.find((element) => element.kind === "text");
    if (word?.paragraphs[0].runs[0].text !== "Later" || word.y + word.h > 0) throw new Error(`the word above it: ${JSON.stringify(word)}`);
    if (beside.filter((element) => element.kind === "shape").length !== 1) throw new Error(`the line to it: ${JSON.stringify(beside)}`);
    const sons = quiz.animations.find(({ target }) => quiz.elements.find((element) => element.id === target)?.paragraphs?.[0].runs[0].text === "And his sons");
    if (Math.abs(sons.delay - 0.7) > 0.3) throw new Error(`the second answer after ${sons.delay} s`);
    if (!quiz.transition?.overlap) throw new Error("its things wait for the slide to be in");
    const said = quiz.animations.map(({ target, kind, effect, direction, start }) => {
      const on = quiz.elements.find((element) => element.id === target);
      return [on.kind === "text" ? on.paragraphs[0].runs[0].text : on.fill, kind, effect, direction, start].filter(Boolean).join(" ");
    });
    const wanted = ["#c03030 entrance fly right with", "#306090 loop float with", "Noah entrance fade click", "And his sons entrance fade with", "Who built the ark? exit fade click"];
    if (JSON.stringify(said) !== JSON.stringify(wanted)) throw new Error(`its movements: ${JSON.stringify(said)}`);
    await desk.getByTestId("deck-play").click();
    const stage = desk.getByTestId("deck-player-stage");
    await stage.and(desk.locator('[data-step="0"]')).waitFor();
    await desk.keyboard.press("PageDown");
    await stage.and(desk.locator('[data-step="1"]')).waitFor();
    await desk.keyboard.press("Escape");
  });

  await step("its own font: kept and drawn with, but the one its maker doesn't allow and the one it doesn't use", async () => {
    const { document, files } = await api(maker, "GET", `/decks/${moved.id}`);
    if (document.fonts?.map((face) => face.family).join() !== "Pixel Own") throw new Error(JSON.stringify(document.fonts));
    if (files.filter((file) => file.kind === "font").length !== 1) throw new Error("more than its font was kept");
    await desk.reload();
    await desk.waitForFunction(() => [...globalThis.document.fonts].some((face) => face.family.replace(/"/g, "") === "Pixel Own" && face.status === "loaded"), null, { timeout: 15000 });
  });

  await step("the same one without its movement: still slides", async () => {
    await desk.goto(`${SLIDES}/decks/${calm.id}`);
    await desk.getByRole("checkbox", { name: "Keep its movement" }).uncheck();
    await desk.getByTestId("html-to-slides-start").click();
    const slides = await until(async () => {
      const { document } = await api(maker, "GET", `/decks/${calm.id}`);
      return document.slides.length === 3 ? document.slides : null;
    }, 40000);
    if (!slides) throw new Error("its slides weren't saved");
    if (slides.slice(1).some((slide) => slide.transition || slide.place || slide.animations?.length)) throw new Error("they move");
  });

  await step("Play: its button still jumps to its last page, on the new slides", async () => {
    await desk.goto(`${SLIDES}/decks/${editable.id}`);
    await desk.getByTestId("slide-list-item").nth(1).click();
    await desk.getByTestId("deck-play").click();
    const stage = desk.getByTestId("deck-player-stage");
    await stage.getByTestId("deck-go-to").last().click();
    await stage.getByText("The end", { exact: true }).waitFor({ timeout: 5000 });
    await stage.getByTestId("deck-go-to").first().waitFor({ state: "detached" });
    await desk.keyboard.press("Escape");
  });

  await step("the console: pressed on the slide there, the slide it goes to is presented", async () => {
    await desk.goto(`${WEB}/sets/${linkedSet.id}/operate`);
    await desk.getByTestId("operator-tab-slides").click();
    await tiles.nth(2).waitFor();
    await desk.getByTestId("operator-take-shared").click();
    await desk.locator('[data-testid="operator-control"][data-control="shared"]').waitFor();
    await tiles.first().click();
    const links = desk.getByTestId("operator-links");
    await links.getByTestId("deck-go-to").last().click({ timeout: 10000 });
    await tiles.nth(2).and(desk.locator('[aria-current="true"]')).waitFor({ timeout: 10000 });
    await links.waitFor({ state: "detached" });
  });

  await step("the console: a hidden slide comes last, reached by the button and not by Next, which goes back from it", async () => {
    const { document } = await api(maker, "GET", `/decks/${editable.id}`);
    document.slides[3].hidden = true;
    await api(maker, "PATCH", `/decks/${editable.id}`, { document });
    await desk.reload();
    await desk.getByTestId("operator-tab-slides").click();
    const current = desk.locator('[aria-current="true"]');
    await desk.locator('[data-testid="operator-slide"][data-hidden]').waitFor();
    await desk.getByText("Hidden slides, opened by a button").waitFor();
    if ((await tiles.count()) !== 3) throw new Error(`${await tiles.count()} tiles`);
    if ((await desk.getByTestId("operator-control").getAttribute("data-control")) !== "shared") await desk.getByTestId("operator-take-shared").click();
    await tiles.nth(1).click();
    await tiles.nth(1).and(current).waitFor();
    if (!(await desk.getByTestId("operator-next").isDisabled())) throw new Error("Next goes on to the hidden slide");
    await tiles.first().click();
    await desk.getByTestId("operator-links").getByTestId("deck-go-to").last().click({ timeout: 10000 });
    await tiles.nth(2).and(current).waitFor({ timeout: 10000 });
    await desk.getByTestId("operator-next").click();
    await tiles.nth(1).and(current).waitFor({ timeout: 10000 });
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

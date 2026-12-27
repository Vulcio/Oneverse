// Decks of slides in a set (Oneverse Slides, issue #646), in two browsers: the leader adds a deck from the
// set's page ("Add to the set"), reads it in the set as the screens show it, each slide with its notes; a paired
// screen draws a presented slide as it was made (its words, its picture, its colours) over the template, the
// next coming in when it's presented; the operator's page shows the deck's slides as tiles, their sections' names
// (issue #690) and their notes.
// A text item turned into slides from its page shows the deck made from it.
import { chromium } from "playwright";
import sharp from "sharp";
import { API, SCREEN, WEB, addToSet, api, closeAddToSet, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";
import { operatorAdvanced } from "../lib/operator.mjs";

let page;
const step = stepper(() => page);
const leader = await user("Deck web leader");
const set = await api(leader, "POST", "/setlists", { name: `Decks ${stamp}` });
const deck = await api(leader, "POST", "/decks", { name: `Notices ${stamp}` });
// A 2x2 red PNG, for a slide's picture.
const png = new Blob([await sharp({ create: { width: 2, height: 2, channels: 3, background: "#ff0000" } }).png().toBuffer()], { type: "image/png" });
const form = new FormData();
form.append("file", png, "red.png");
const picture = await (await fetch(`${API}/decks/${deck.id}/files?kind=picture`, { method: "POST", headers: { Authorization: `Bearer ${leader.bearer}` }, body: form })).json();
const text = (id, words, y, size = 96) => ({ id, kind: "text", x: 160, y, w: 1600, h: 200, size, paragraphs: [{ runs: [{ text: words }], align: "center" }] });
await api(leader, "PATCH", `/decks/${deck.id}`, {
  document: {
    $schema: "deck-document/v1",
    revision: 0,
    slides: [
      { id: "sld_welcome", background: { color: "#123456" }, elements: [text("el_title", "Welcome home", 300), text("el_sub", "Coffee after the service", 600, 56)], notes: "Mention the new families" },
      { id: "sld_photo", section: "dsec_notices", background: { color: "#000000" }, elements: [{ id: "el_photo", kind: "picture", x: 0, y: 0, w: 960, h: 1080, file: picture.id, fit: "cover" }, text("el_caption", "Youth night Friday", 440)] },
      { id: "sld_hidden", hidden: true, elements: [text("el_x", "Not shown", 400)] },
    ],
    // A section from the second slide (issue #690): its name over its tiles in Live.
    sections: [{ id: "dsec_notices", name: "This week" }],
  },
});

const browser = await chromium.launch();
let leading;
try {
  const desk = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await operatorAdvanced(desk);
  const tv = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors = [];
  for (const one of [desk, tv]) one.on("pageerror", (error) => errors.push(error.message));
  let itemId;

  await step("the leader adds a deck from the set's page", async () => {
    page = desk;
    await signIn(desk, leader);
    await desk.goto(`${WEB}/sets/${set.id}`);
    await desk.waitForLoadState("networkidle");
    await (await addToSet(desk, { filter: "decks" })).getByTestId("set-add-deck").filter({ hasText: `Notices ${stamp}` }).click();
    await desk.getByTestId("set-deck-row").getByText(`Notices ${stamp}`).waitFor();
    await desk.getByTestId("set-deck-row").getByText("3 slides").waitFor();
    await closeAddToSet(desk);
    itemId = (await api(leader, "GET", `/setlists/${set.id}`)).items.find((item) => item.kind === "DECK")?.id;
    if (!itemId) throw new Error("no deck item");
  });

  await step("opened in the set, its shown slides as the screens draw them, with their notes", async () => {
    await desk.getByTestId("set-deck-row").getByRole("link", { name: `Notices ${stamp}` }).click();
    await desk.waitForURL(`${WEB}/sets/${set.id}/songs/${itemId}`);
    const slides = desk.getByTestId("set-deck-slides");
    await slides.getByTestId("deck-slide").first().getByText("Welcome home").waitFor();
    await slides.getByText("Mention the new families").waitFor();
    const count = await slides.getByTestId("deck-slide").count();
    if (count !== 2) throw new Error(`${count} slides shown, the hidden one too?`);
    const image = slides.locator('[data-slide-id="sld_photo"] img');
    await image.waitFor();
    if (!(await image.evaluate((img) => img.complete && img.naturalWidth === 2))) throw new Error("the slide's picture didn't load");
  });

  await step("a screen on the set draws a presented slide as it was made", async () => {
    page = tv;
    await tv.goto(`${SCREEN}/`);
    const code = (await tv.getByTestId("screen-code").innerText()).replace("-", "");
    await api(leader, "POST", `/screens/pairings/${code}/confirm`, { name: `Lobby ${stamp}`, mode: "LYRICS", setlistId: set.id });
    await tv.locator('[data-testid="screen-display"][data-state="showing"]').waitFor({ timeout: 15000 });
    leading = await syncDevice(leader);
    leading.send({ type: "join", setId: set.id });
    await leading.next((m) => m.type === "session");
    leading.send({ type: "lead" });
    await leading.next((m) => m.type === "session" && m.leading);
    leading.send({ type: "update", presenting: { itemId, slide: 0, black: false } });
    const slide = tv.locator('[data-testid="deck-slide"][data-slide-id="sld_welcome"]');
    await slide.getByText("Welcome home").waitFor({ timeout: 10000 });
    const look = await slide.evaluate((element) => {
      const canvas = element.firstElementChild;
      const box = canvas.getBoundingClientRect();
      return { background: getComputedStyle(canvas).backgroundColor, width: Math.round(box.width), height: Math.round(box.height) };
    });
    // 1920×1080 scaled into 1280×720.
    if (look.background !== "rgb(18, 52, 86)" || look.width !== 1280 || look.height !== 720) throw new Error(JSON.stringify(look));
  });

  await step("…and the next one when it's presented, its picture too", async () => {
    leading.send({ type: "update", presenting: { itemId, slide: 1, black: false } });
    const slide = tv.locator('[data-testid="deck-slide"][data-slide-id="sld_photo"]');
    await slide.getByText("Youth night Friday").waitFor({ timeout: 10000 });
    await slide.locator("img").waitFor();
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_welcome"]').waitFor({ state: "detached", timeout: 5000 });
  });

  await step("the operator's page: the deck's slides as tiles, the one on the screens marked, its notes", async () => {
    page = desk;
    await desk.goto(`${WEB}/sets/${set.id}/operate?item=${itemId}`);
    const tiles = desk.getByTestId("operator-slides").getByTestId("operator-slide");
    await tiles.nth(0).getByTestId("operator-deck-slide").getByText("Welcome home").waitFor({ timeout: 10000 });
    if ((await tiles.count()) !== 2) throw new Error(`${await tiles.count()} tiles`);
    // The deck's section named where it starts (issue #690), once.
    const sections = desk.getByTestId("operator-slides").getByTestId("operator-deck-section");
    if ((await sections.allInnerTexts()).map((one) => one.trim().toLowerCase()).join() !== "this week") throw new Error(`sections: ${await sections.allInnerTexts()}`);
    await desk.locator('[data-testid="operator-slide"][aria-current="true"]').getByText("Youth night Friday").waitFor({ timeout: 10000 });
    await desk.getByTestId("operator-notes").check();
    await desk.getByTestId("operator-deck-notes").getByText("Mention the new families").waitFor();
    await tiles.nth(0).click();
    await tv.locator('[data-testid="deck-slide"][data-slide-id="sld_welcome"]').getByText("Welcome home").waitFor({ timeout: 10000 });
  });

  await step("a text turned into slides from its page: the item shows the new deck (issue #648)", async () => {
    page = desk;
    const notices = await api(leader, "POST", "/setlists", { name: `Turned ${stamp}` });
    const textItem = (await api(leader, "POST", `/setlists/${notices.id}/items`, { text: { title: "Notices", body: "Coffee after\n\nKids: room 2" } })).items[0];
    await desk.goto(`${WEB}/sets/${notices.id}/songs/${textItem.id}`);
    await desk.getByTestId("set-text-slides").getByText("Kids: room 2").waitFor();
    await desk.getByTestId("turn-into-slides").click();
    const slides = desk.getByTestId("set-deck-slides");
    await slides.getByTestId("deck-slide").nth(1).getByText("Kids: room 2").waitFor();
    await slides.getByRole("link", { name: "Open in Oneverse Slides" }).waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  leading?.close?.();
  await browser.close();
}

finish();

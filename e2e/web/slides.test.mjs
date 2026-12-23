// Oneverse Slides (issue #646), the app: signed out, off to sign in at Oneverse and back; a new deck,
// its slides added (a title slide, a blank one, a picture), written on, coloured, given notes, moved,
// duplicated, hidden and deleted, every change saved; a PDF turned into slides by the Worker; a team's
// deck made for the team; the deck in a Songverse set opening here; no page errors.
import { chromium } from "playwright";
import { PDFDocument, StandardFonts } from "@pdfme/pdf-lib";
import PptxGenJS from "pptxgenjs";
import sharp from "sharp";
import { ONEVERSE, SLIDES, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides maker");
const team = await api(maker, "POST", "/teams", { name: `Slides team ${stamp}` });
const set = await api(maker, "POST", "/setlists", { name: `Slides set ${stamp}` });

const tmp = `/tmp/slides-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
await sharp({ create: { width: 4, height: 4, channels: 3, background: "#00ff00" } }).png().toFile(`${tmp}/green.png`);
const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (const words of ["Harvest supper", "Prayer night"]) pdf.addPage([800, 450]).drawText(words, { x: 50, y: 220, size: 36, font });
fs.writeFileSync(`${tmp}/notices.pdf`, await pdf.save());
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
const talk = pptx.addSlide();
talk.background = { color: "1F3A5F" };
talk.addText("Sermon notes", { x: 1, y: 1, w: 11.33, h: 1.5, fontSize: 54, bold: true, color: "FFFFFF", align: "center" });
talk.addNotes("Pause after the reading");
fs.writeFileSync(`${tmp}/talk.pptx`, await pptx.write({ outputType: "nodebuffer" }));

/** The deck as saved, once the page says it's saved. */
async function saved(deckId) {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  return api(maker, "GET", `/decks/${deckId}`);
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let deckId;

  await step("signed out: off to sign in at Oneverse, to come back to the decks", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    if (!decodeURIComponent(page.url()).includes(`redirect_uri=${SLIDES}/auth/callback`)) throw new Error(page.url());
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks`);
    await page.getByText("No presentations yet").waitFor();
  });

  await step("a new deck of one's own opens empty", async () => {
    await page.getByTestId("new-deck").click();
    await page.getByTestId("new-deck-name").fill(`Welcome ${stamp}`);
    await page.getByTestId("new-deck-create").click();
    await page.waitForURL(`${SLIDES}/decks/**`);
    deckId = page.url().split("/decks/")[1];
    await page.getByText("No slides yet").waitFor();
    const deck = await api(maker, "GET", `/decks/${deckId}`);
    if (deck.ownerScope !== "USER" || deck.name !== `Welcome ${stamp}`) throw new Error(JSON.stringify(deck));
  });

  await step("a title slide, written on, coloured, given notes: drawn as the screens draw it, and saved", async () => {
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-title-slide").click();
    // Typed on the slide itself: a double click into the title's box (issue #648).
    await page.getByTestId("slide-element").first().dblclick();
    await page.getByTestId("text-editor").press("ControlOrMeta+a");
    await page.keyboard.type("Welcome home");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.getByTestId("slide-background-color").fill("#224466");
    await page.getByTestId("slide-notes").fill("Greet the visitors");
    await page.getByTestId("deck-stage").getByText("Welcome home").waitFor();
    const deck = await saved(deckId);
    const [slide] = deck.document.slides;
    // Typed over, the title keeps its centring.
    if (deck.document.slides.length !== 1 || slide.elements[0].paragraphs[0].runs[0].text !== "Welcome home" || slide.elements[0].paragraphs[0].align !== "center" || slide.background.color !== "#224466" || slide.notes !== "Greet the visitors") throw new Error(JSON.stringify(deck.document));
    const background = await page.getByTestId("deck-stage").getByTestId("deck-slide").evaluate((element) => getComputedStyle(element.firstElementChild).backgroundColor);
    if (background !== "rgb(34, 68, 102)") throw new Error(background);
  });

  await step("a blank slide after it, moved up, duplicated, hidden, then deleted", async () => {
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-blank-slide").click();
    await page.getByTestId("slide-name").fill("Blank one");
    await page.getByTestId("slide-up").click();
    let deck = await saved(deckId);
    if (deck.document.slides.map((slide) => slide.name).join() !== "Blank one,") throw new Error(JSON.stringify(deck.document.slides));
    await page.getByTestId("slide-duplicate").click();
    await page.getByTestId("slide-hide").click();
    deck = await saved(deckId);
    const [first, copy] = deck.document.slides;
    if (deck.document.slides.length !== 3 || copy.name !== "Blank one" || copy.id === first.id || !copy.hidden || first.hidden) throw new Error(JSON.stringify(deck.document.slides));
    await page.getByTestId("slide-delete").click();
    await page.getByTestId("slide-list-item").first().click();
    await page.getByTestId("slide-delete").click();
    deck = await saved(deckId);
    if (deck.document.slides.length !== 1 || deck.document.slides[0].notes !== "Greet the visitors") throw new Error(JSON.stringify(deck.document.slides));
  });

  await step("a picture slide: the picture fills it", async () => {
    // "Picture slide" opens the picker; the file is given to it here.
    await page.getByTestId("add-picture-slide-file").setInputFiles(`${tmp}/green.png`);
    await page.getByTestId("deck-stage").locator("img").waitFor();
    const deck = await saved(deckId);
    const slide = deck.document.slides[1];
    if (deck.document.slides.length !== 2 || slide?.background.kind !== "picture" || !deck.files.some((file) => file.id === slide.background.file)) throw new Error(JSON.stringify(deck));
  });

  await step("a PDF imported: its pages come in as slides, while the page shows how far it got", async () => {
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/notices.pdf`);
    await page.getByTestId("deck-importing").waitFor();
    // Done, it says how many came in until it's closed.
    await page.locator('[data-testid="deck-importing"][data-state="done"]').getByText("2 slides made from notices.pdf").waitFor({ timeout: 60000 });
    await page.getByTestId("slide-list-item").nth(3).waitFor();
    await page.getByTestId("deck-import-close").click();
    await page.getByTestId("deck-importing").waitFor({ state: "detached" });
    const deck = await api(maker, "GET", `/decks/${deckId}`);
    if (deck.document.slides.length !== 4 || !deck.document.slides[2].words.includes("Harvest supper")) throw new Error(JSON.stringify(deck.document.slides.map((slide) => slide.words)));
  });

  await step("a PowerPoint imported as a new deck: its slides editable", async () => {
    await page.getByTestId("rail-decks").click();
    await page.getByTestId("import-file").click();
    await page.getByTestId("new-deck-file").setInputFiles(`${tmp}/talk.pptx`);
    await page.getByTestId("new-deck-create").click();
    // Shown once imported (issue #876), then edited.
    await page.getByTestId("deck-preview-stage").getByText("Sermon notes").waitFor({ timeout: 60000 });
    await page.getByTestId("deck-preview-edit").click();
    await page.waitForURL(`${SLIDES}/decks/**`);
    await page.getByTestId("deck-stage").getByText("Sermon notes").waitFor();
    if ((await page.getByTestId("slide-notes").inputValue()) !== "Pause after the reading") throw new Error("no notes");
    await page.locator('[data-testid="slide-element"][data-kind="text"]').first().dblclick();
    if ((await page.getByTestId("text-editor").innerText()).trim() !== "Sermon notes") throw new Error("not editable");
    await page.keyboard.press("Escape");
    if ((await page.getByTestId("deck-name").inputValue()) !== "talk") throw new Error(await page.getByTestId("deck-name").inputValue());
    await page.goto(`${SLIDES}/decks/${deckId}`);
  });

  await step("the deck's card on the list, its first slide drawn", async () => {
    await page.getByTestId("rail-decks").click();
    const card = page.getByTestId("deck-card").filter({ hasText: `Welcome ${stamp}` });
    await card.getByText("Welcome home").waitFor();
    await card.getByText("4 slides").waitFor();
  });

  await step("a deck made for a team one runs", async () => {
    await page.getByTestId("new-deck").click();
    await page.getByTestId("new-deck-name").fill(`Team notices ${stamp}`);
    await page.getByTestId("new-deck-owner").selectOption(`team:${team.id}`);
    await page.getByTestId("new-deck-create").click();
    await page.waitForURL(`${SLIDES}/decks/**`);
    const deck = await api(maker, "GET", `/decks/${page.url().split("/decks/")[1]}`);
    if (deck.ownerScope !== "TEAM" || deck.ownerTeamId !== team.id) throw new Error(JSON.stringify(deck));
  });

  await step("in a Songverse set, the deck opens here", async () => {
    const item = await api(maker, "POST", `/setlists/${set.id}/items`, { deckId });
    const itemId = item.items.find((one) => one.deck?.id === deckId).id;
    const songverse = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    songverse.on("pageerror", (error) => errors.push(error.message));
    await signIn(songverse, maker);
    await songverse.goto(`${WEB}/sets/${set.id}/songs/${itemId}`);
    await songverse.getByRole("link", { name: "Open in Oneverse Slides" }).click();
    await songverse.waitForURL(`${SLIDES}/decks/${deckId}`);
    await songverse.getByTestId("deck-stage").getByText("Welcome home").waitFor();
    await songverse.close();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

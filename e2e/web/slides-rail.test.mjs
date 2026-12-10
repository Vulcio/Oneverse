// Oneverse Slides on its rail (issue #690), closer to Figma Slides: the decks browsed from the rail (all,
// recent, shared) and filtered by whose they are; a deck opened, its rail of panels (slides, layers,
// layouts, media, brand), the toolbar at the foot of the stage and the notes under it; the design panel
// Simple by default (the brand's text styles, S/M/L/XL) or Advanced (every value), kept on the device;
// sections in the slide list (started, renamed, a slide dragged into one, removed) and the whole deck
// zoomed out by section, a slide added to one; every change saved; no page errors.
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides rail");
const team = await api(maker, "POST", "/teams", { name: `Rail team ${stamp}` });
const mine = await api(maker, "POST", "/decks", { name: `Mine ${stamp}` });
const shared = await api(maker, "POST", "/decks", { name: `Shared ${stamp}`, teamId: team.id });
const text = (id, words, y) => ({ id, kind: "text", x: 160, y, w: 1600, h: 160, size: 60, color: "#ffffff", paragraphs: [{ runs: [{ text: words }] }] });
await api(maker, "PATCH", `/decks/${mine.id}`, {
  document: {
    $schema: "deck-document/v1",
    revision: mine.document.revision,
    slides: ["One", "Two", "Three", "Four"].map((words, index) => ({ id: `sld_${words.toLowerCase()}`, background: { color: "#1d2b4f" }, elements: [text(`el_${index}a`, words, 200), ...(index === 0 ? [{ id: "el_box", kind: "shape", shape: "rect", x: 100, y: 600, w: 300, h: 200, fill: "#e8a33d" }] : [])] })),
  },
});

/** The deck as saved, once the page says it's saved. */
async function saved() {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  return (await api(maker, "GET", `/decks/${mine.id}`)).document;
}
/** The slide list's sections, as "Name: n n" ("-" for the slides before the first). */
async function listed() {
  return page.getByTestId("slide-list").evaluate((list) =>
    [...list.querySelectorAll(":scope > section")].map((section) => {
      const name = section.querySelector('[data-testid="section-name"]')?.textContent?.trim() ?? "-";
      const numbers = [...section.querySelectorAll('[data-testid="slide-list-item"]')].map((item) => item.textContent.trim().match(/^\d+/)?.[0]);
      return `${name}: ${numbers.join(" ")}`;
    }),
  );
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("the decks on the rail: all, then whose, then shared and recent", async () => {
    await page.goto(`${SLIDES}/decks`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks`);
    await page.getByTestId("slides-rail").getByTestId("rail-all").waitFor();
    const cards = page.getByTestId("deck-card");
    await cards.filter({ hasText: `Mine ${stamp}` }).waitFor();
    await cards.filter({ hasText: `Shared ${stamp}` }).waitFor();
    // One team's decks.
    await page.getByTestId(`decks-owner-team-${team.id}`).click();
    await page.getByTestId("decks-title").getByText(`Rail team ${stamp}`).waitFor();
    await cards.filter({ hasText: `Mine ${stamp}` }).waitFor({ state: "detached" });
    // Shared: the teams' and organisations', never one's own.
    await page.getByTestId("rail-shared").click();
    await cards.filter({ hasText: `Shared ${stamp}` }).waitFor();
    await cards.filter({ hasText: `Mine ${stamp}` }).waitFor({ state: "detached" });
    // Recent: the last changed first.
    await page.getByTestId("rail-recent").click();
    await page.getByTestId("decks-title").getByText("Recent").waitFor();
    if (!(await cards.first().innerText()).includes(`Mine ${stamp}`)) throw new Error(await cards.first().innerText());
    // Searched by name.
    await page.getByTestId("rail-all").click();
    await page.getByTestId("decks-search").fill(`Shared ${stamp}`);
    await cards.filter({ hasText: `Mine ${stamp}` }).waitFor({ state: "detached" });
  });

  await step("a deck opened: the rail's panels, the toolbar under the stage, the notes under it", async () => {
    await page.goto(`${SLIDES}/decks/${mine.id}`);
    await page.getByTestId("deck-stage").getByText("One").waitFor();
    await page.getByTestId("panel-slides").waitFor();
    const stage = await page.getByTestId("deck-stage").boundingBox();
    const bar = await page.getByTestId("insert-bar").boundingBox();
    const notes = await page.getByTestId("slide-notes").boundingBox();
    if (!(bar.y >= stage.y + stage.height && notes.y >= bar.y + bar.height)) throw new Error(`stage ends ${stage.y + stage.height}, toolbar at ${bar.y}, notes at ${notes.y}`);
    // Each rail item its panel; the one open, pressed again, closes it.
    for (const [item, panel] of [
      ["rail-layouts", "panel-layouts"],
      ["rail-media", "panel-media"],
      ["rail-brand", "panel-brand"],
      ["rail-layers", "panel-layers"],
    ]) {
      await page.getByTestId(item).click();
      await page.getByTestId(panel).waitFor();
    }
    await page.getByTestId("rail-layers").click();
    await page.getByTestId("panel-layers").waitFor({ state: "detached" });
    await page.getByTestId("rail-layers").click();
  });

  await step("the layers, the top first: one chosen there is chosen on the slide; dragged, restacked", async () => {
    const layers = page.getByTestId("layer");
    if ((await layers.allInnerTexts()).map((one) => one.trim()).join("|") !== "Rectangle|One") throw new Error((await layers.allInnerTexts()).join("|"));
    await layers.filter({ hasText: "One" }).click();
    await page.getByTestId("element-panel").waitFor();
    await page.getByTestId("layer-row").nth(1).dragTo(page.getByTestId("layer-row").nth(0));
    const slide = (await saved()).slides[0];
    if (slide.elements.map((element) => element.id).join() !== "el_box,el_0a") throw new Error(slide.elements.map((element) => element.id).join());
  });

  await step("Simple by default: the brand's text styles and sizes; Advanced, every value, kept on the device", async () => {
    await page.getByTestId("layer").filter({ hasText: "One" }).click();
    const panel = page.getByTestId("element-panel");
    await panel.and(page.locator('[data-mode="simple"]')).waitFor();
    if (await panel.getByTestId("element-x").count()) throw new Error("numbers in Simple");
    await page.getByTestId("text-style-title").click();
    let box = (await saved()).slides[0].elements.find((element) => element.id === "el_0a");
    if (box.size !== Math.round(1080 * 0.09) || !box.paragraphs[0].runs.every((run) => run.bold)) throw new Error(JSON.stringify(box));
    await page.getByTestId("text-size-s").click();
    box = (await saved()).slides[0].elements.find((element) => element.id === "el_0a");
    if (box.size !== Math.round(1080 * 0.035)) throw new Error(String(box.size));
    await page.getByTestId("panel-advanced").click();
    await panel.getByTestId("element-x").waitFor();
    await page.reload();
    await page.getByTestId("rail-layers").click();
    await page.getByTestId("layer").filter({ hasText: "One" }).click();
    await page.getByTestId("element-panel").getByTestId("element-x").waitFor();
    await page.getByTestId("panel-simple").click();
    await page.keyboard.press("Escape");
  });

  await step("notes typed under the slide are saved with it", async () => {
    await page.getByTestId("slide-notes").fill("Welcome everyone");
    if ((await saved()).slides[0].notes !== "Welcome everyone") throw new Error("notes not saved");
  });

  await step("sections: one started at a slide, renamed; another; a slide dragged into one; one removed", async () => {
    await page.getByTestId("rail-slides").click();
    const items = page.getByTestId("slide-list-item");
    await items.nth(0).click();
    await page.getByTestId("slide-section").click();
    await page.getByTestId("section-name-input").fill("Welcome");
    await page.getByTestId("section-name-input").press("Enter");
    await items.nth(2).click();
    await page.getByTestId("slide-section").click();
    await page.getByTestId("section-name-input").fill("Message");
    await page.getByTestId("section-name-input").press("Enter");
    if ((await listed()).join(" / ") !== "Welcome: 1 2 / Message: 3 4") throw new Error((await listed()).join(" / "));
    let document = await saved();
    if (document.sections?.map((one) => one.name).join() !== "Welcome,Message" || document.slides[3].section !== document.sections[1].id) throw new Error(JSON.stringify(document.sections));
    // Slide 4 dragged onto slide 1: before it, in Welcome.
    await items.nth(3).dragTo(items.nth(0));
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="slide-list-section"]')[0]?.querySelectorAll('[data-testid="slide-list-item"]').length === 3);
    document = await saved();
    if (document.slides.map((slide) => slide.id).join() !== "sld_four,sld_one,sld_two,sld_three" || document.slides[0].section !== document.sections[0].id) throw new Error(document.slides.map((slide) => `${slide.id}:${slide.section}`).join());
    // Message folded, then removed: its slide joins Welcome.
    const message = page.getByTestId("section-header").filter({ hasText: "Message" });
    await message.getByTestId("section-fold").click();
    if ((await listed()).join(" / ") !== "Welcome: 1 2 3 / Message: ") throw new Error((await listed()).join(" / "));
    await message.getByTestId("section-menu").click();
    await page.getByTestId("section-remove").click();
    document = await saved();
    if (document.sections?.map((one) => one.name).join() !== "Welcome" || !document.slides.every((slide) => slide.section === document.sections[0].id)) throw new Error(JSON.stringify(document));
  });

  await step("zoomed out: a row for each section; a slide added to one from its layouts; a slide opened", async () => {
    await page.getByTestId("slide-list-item").nth(2).click();
    await page.getByTestId("slide-section").click();
    await page.getByTestId("section-name-input").fill("Closing");
    await page.getByTestId("section-name-input").press("Enter");
    await page.getByTestId("view-grid").click();
    const rows = page.getByTestId("grid-section");
    await rows.nth(1).getByText("Closing").waitFor();
    if ((await rows.count()) !== 2) throw new Error(`${await rows.count()} rows`);
    await rows.nth(0).getByTestId("grid-add-slide").click();
    await page.getByTestId("panel-layouts").getByTestId("template-title").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="grid-section"]')[0]?.querySelectorAll('[data-testid="grid-slide"]').length === 3);
    const document = await saved();
    const welcome = document.sections.find((one) => one.name === "Welcome").id;
    if (document.slides.length !== 5 || document.slides[2].layout !== "title" || document.slides[2].section !== welcome) throw new Error(document.slides.map((slide) => `${slide.layout}:${slide.section}`).join());
    await rows.nth(1).getByTestId("grid-slide").first().click();
    await page.getByTestId("deck-stage").waitFor();
    await page.getByTestId("stage-caption").getByText("Closing").waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

// A PowerPoint's design in Oneverse Slides (issue #720): its slide layout offered first when adding a slide ("This
// deck"), a slide added from it with its background and its placeholder's prompt; the theme's colours offered beside a
// text's colour and one picked; the theme's fonts in the font list; no page errors.
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Deck design");
const deck = await api(maker, "POST", "/decks", { name: `Design ${stamp}` });

const tmp = `/tmp/deck-design-${stamp}`;
const fs = await import("node:fs");
fs.mkdirSync(tmp, { recursive: true });
const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
pptx.defineSlideMaster({
  title: "Notices master",
  background: { color: "1F3A5F" },
  objects: [{ rect: { x: 0, y: 6.8, w: "100%", h: 0.7, fill: { color: "FFCC00" } } }, { placeholder: { options: { name: "notice", type: "body", x: 1, y: 1, w: 11, h: 4, fontSize: 40, color: "FFFFFF" }, text: "Write the notice" } }],
});
pptx.addSlide({ masterName: "Notices master" }).addText("Coffee after the service", { placeholder: "notice" });
fs.writeFileSync(`${tmp}/design.pptx`, await pptx.write({ outputType: "nodebuffer" }));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  // Every value in the panel: the font list among them.
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await step("signed in, a PowerPoint with a design imported", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
    await page.getByTestId("deck-import-file").setInputFiles(`${tmp}/design.pptx`);
    await page.locator('[data-testid="deck-importing"][data-state="done"]').waitFor({ timeout: 60000 });
    await page.getByTestId("deck-import-close").click();
  });

  await step("its layout offered first when adding a slide", async () => {
    await page.getByTestId("add-slide").click();
    await page.getByTestId("template-group-deck").waitFor();
    if ((await page.getByTestId("template-group-deck").getAttribute("aria-pressed")) !== "true") throw new Error("This presentation isn't the group shown");
    await page.locator('[data-testid="deck-layout"][data-layout="Notices master"]').click();
    await page.getByTestId("slide-list-item").nth(1).waitFor();
  });

  await step("the slide added has the layout's background, shapes and prompt", async () => {
    await page.getByTestId("deck-stage").getByText("Write the notice").waitFor();
    const saved = await waitForSaved();
    const added = saved.document.slides[1];
    if (added?.background.color !== "#1f3a5f" || !added.elements.some((element) => element.kind === "shape" && element.fill === "#ffcc00") || !added.elements.some((element) => element.placeholder === "Write the notice")) throw new Error(JSON.stringify(added));
  });

  await step("the theme's colours beside a text's colour, one picked", async () => {
    const holderId = (await waitForSaved()).document.slides[1].elements.find((element) => element.placeholder === "Write the notice").id;
    await page.locator(`[data-testid="slide-element"][data-element-id="${holderId}"]`).click();
    await page.locator('[data-testid="text-box-color-theme-color"][data-color="#ed7d31"]').click();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const saved = await waitForSaved();
    const holder = saved.document.slides[1].elements.find((element) => element.placeholder === "Write the notice");
    if (holder?.color !== "#ed7d31") throw new Error(JSON.stringify(holder));
  });

  await step("the theme's fonts in the font list", async () => {
    const options = await page.getByTestId("text-font").locator("option").allTextContents();
    if (!options.some((one) => one.includes("Calibri Light")) || !options.some((one) => one.includes("(Calibri)"))) throw new Error(JSON.stringify(options));
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
finish();

/** The deck once the editor's last change is saved. */
async function waitForSaved() {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  return api(maker, "GET", `/decks/${deck.id}`);
}

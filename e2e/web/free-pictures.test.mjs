// Free pictures (issue #648): the Pexels key saved in Admin > Free pictures,
// then in Oneverse Slides a search, a picture put on the slide with its
// credit shown in its corner (and changed in the panel), another from Pixabay
// filling the slide behind everything; no page errors. Against the suites'
// stand-ins (lib/fake-providers.mjs).
import { chromium } from "playwright";
import { ONEVERSE, SLIDES, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { freePictures, startFakeProviders } from "../lib/fake-providers.mjs";

let page;
const step = stepper(() => page);
const fake = await startFakeProviders();
const admin = await user("Free pictures page admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: "", pixabayKey: "" });
const deck = await api(admin, "POST", "/decks", { name: `Free pictures ${stamp}` });

/** The deck's first slide as saved, once the page says it's saved. */
async function saved() {
  await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
  return (await api(admin, "GET", `/decks/${deck.id}`)).document.slides[0];
}

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, admin);

  await step("Admin > Free pictures: no key yet, the Pexels key saved and tested", async () => {
    await page.goto(`${ONEVERSE}/admin/free-pictures`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("free-pictures-pexels-source").getByText("no API key").waitFor();
    await page.getByTestId("setup-pexels").waitFor();
    const card = page.getByTestId("free-pictures-pexels");
    await card.getByLabel("API key").fill(freePictures.keys.pexels);
    await card.getByRole("button", { name: "Save configuration" }).click();
    await page.getByTestId("free-pictures-pexels-source").getByText("the API key saved here").waitFor();
    await card.getByRole("button", { name: "Test connection" }).click();
    await card.getByText(/Pexels answered/).waitFor();
    // Pixabay's through the API, to search it in the editor too.
    await api(admin, "PUT", "/admin/free-pictures", { pixabayKey: freePictures.keys.pixabay });
  });

  await step("in Slides: a search, a picture put on the slide with its credit", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-blank-slide").click();
    await page.getByTestId("insert-free-picture").click();
    await page.getByTestId("free-pictures-query").fill("sunrise");
    await page.getByTestId("free-pictures-search").click();
    await page.getByTestId("free-picture").first().waitFor();
    if ((await page.getByTestId("free-picture").count()) !== 24) throw new Error(`${await page.getByTestId("free-picture").count()} pictures`);
    await page.getByTestId("free-pictures-more").click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="free-picture"]').length === 30);
    await page.getByTestId("free-picture").first().click();
    await page.getByTestId("free-pictures").waitFor({ state: "detached" });
    await page.locator('[data-testid="deck-stage"] [data-element="credit"]').getByText("Pexels Taker 100 / Pexels").waitFor();
    const [picture] = (await saved()).elements;
    if (picture?.kind !== "picture" || picture.credit !== "Pexels Taker 100 / Pexels") throw new Error(JSON.stringify(picture));
  });

  await step("its credit changed in the panel", async () => {
    await page.getByTestId("picture-credit").fill("Photo: Pexels Taker");
    await page.locator('[data-testid="deck-stage"] [data-element="credit"]').getByText("Photo: Pexels Taker").waitFor();
    const [picture] = (await saved()).elements;
    if (picture.credit !== "Photo: Pexels Taker") throw new Error(JSON.stringify(picture));
  });

  await step("one from Pixabay fills the slide, behind everything", async () => {
    await page.keyboard.press("Escape");
    await page.getByTestId("insert-free-picture").click();
    await page.getByTestId("free-pictures-provider-pixabay").click();
    await page.getByTestId("free-pictures-query").fill("crowd");
    await page.getByTestId("free-pictures-fill").check();
    await page.getByTestId("free-pictures-search").click();
    await page.locator('[data-testid="free-picture"][data-picture-id="103"]').click();
    await page.getByTestId("free-pictures").waitFor({ state: "detached" });
    const slide = await saved();
    const [back, front] = slide.elements;
    if (slide.elements.length !== 2 || back.credit !== "PixabayTaker103 / Pixabay" || back.x !== 0 || back.y !== 0 || back.w !== 1920 || back.h !== 1080 || front.credit !== "Photo: Pexels Taker") throw new Error(JSON.stringify(slide.elements));
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  await api(admin, "PUT", "/admin/free-pictures", { pexelsKey: "", pixabayKey: "" });
  fake.close();
}
finish();

// A presentation's public link (issue #905) in the browser: made from the
// editor's menu, opened by someone without an account, gone through with the
// keys and full screen; its last day changed, then turned off from the list.
import { chromium } from "playwright";
import { SLIDES, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Decklinkweb maker");
const deck = await api(maker, "POST", "/decks", { name: `Talk ${stamp}` });
const words = (id, text) => ({ id, kind: "text", x: 100, y: 100, w: 1600, h: 300, size: 120, paragraphs: [{ runs: [{ text }] }] });
await api(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: ["Welcome", "Second", "Goodbye"].map((text, at) => ({ id: `sld_${at}`, elements: [words(`el_${at}`, text)] })) } });

const browser = await chromium.launch();
const slide = (at, testId = "public-deck-stage") => visitor.locator(`[data-testid="${testId}"][data-slide-id="sld_${at}"]`).waitFor();
let visitor;
try {
  page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  await signIn(page, maker);
  let url;
  await step("the editor's menu makes the link", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-share").click();
    await page.getByTestId("deck-link-until").selectOption("week");
    await page.getByTestId("deck-link-create").click();
    url = await page.getByTestId("deck-link-address").inputValue();
    if (!url.startsWith(`${SLIDES}/view/`)) throw new Error(url);
    await page.getByTestId("deck-link-state").getByText("It works until").waitFor();
    const { link } = await api(maker, "GET", `/decks/${deck.id}/link`);
    const days = (Date.parse(link.expiresAt) - Date.now()) / 86_400_000;
    if (days < 6.9 || days > 7) throw new Error(`${days} days`);
  });
  await step("someone without an account opens it", async () => {
    visitor = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    visitor.setDefaultTimeout(10_000);
    const response = await visitor.goto(url);
    if ((await response.text()).includes(`Talk ${stamp}`)) throw new Error("its name is in the page a chat app previews");
    await visitor.getByRole("heading", { name: `Talk ${stamp}` }).waitFor();
    await visitor.getByTestId("public-deck-stage").getByText("Welcome").waitFor();
    if ((await visitor.locator('meta[name="robots"]').getAttribute("content")) !== "noindex, nofollow") throw new Error("search engines may list it");
  });
  await step("goes through it with the keys, the buttons and a press", async () => {
    await visitor.keyboard.press("ArrowRight");
    await slide(1);
    await visitor.getByTestId("public-deck-next").click();
    await slide(2);
    await visitor.getByTestId("public-deck-previous").click();
    await slide(1);
    await visitor.keyboard.press("ArrowLeft");
    await slide(0);
    await visitor.getByTestId("public-deck-stage").click();
    await slide(1);
  });
  await step("full screen, from the slide it's on and back on the one it stopped at", async () => {
    await visitor.getByTestId("public-deck-full").click();
    await slide(1, "deck-player-stage");
    await visitor.waitForFunction(() => !!document.fullscreenElement);
    if (await visitor.getByTestId("deck-player-presenter-toggle").count()) throw new Error("the presenter's view is offered");
    await visitor.keyboard.press("ArrowRight");
    await slide(2, "deck-player-stage");
    await visitor.keyboard.press("Escape");
    await slide(2);
  });
  await step("on a phone, in French, it fits the screen", async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fr-FR", hasTouch: true, isMobile: true });
    const phone = await context.newPage();
    await phone.goto(url);
    await phone.getByRole("button", { name: "Plein écran" }).waitFor();
    if (await phone.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight + 1)) throw new Error("it scrolls");
    await context.close();
  });
  await step("the list shows it has a link; turned off there, the address stops", async () => {
    await page.goto(`${SLIDES}/decks`);
    const card = page.locator("li").filter({ hasText: `Talk ${stamp}` });
    await card.getByTestId("deck-card-link").waitFor();
    await card.getByTestId("deck-card-more").click();
    await page.getByTestId("deck-menu-share").click();
    await page.getByTestId("deck-link-until").selectOption("forever");
    await page.getByText("It works until you turn it off.").waitFor();
    if ((await page.getByTestId("deck-link-address").inputValue()) !== url) throw new Error("its address changed");
    await page.getByTestId("deck-link-off").getByRole("button", { name: "Turn it off" }).click();
    await page.getByTestId("deck-link-off").getByRole("button", { name: "Turn off for good" }).click();
    await page.getByTestId("deck-link-create").waitFor();
    await page.keyboard.press("Escape");
    await card.getByTestId("deck-card-link").waitFor({ state: "detached" });
    await visitor.reload();
    await visitor.getByTestId("public-deck-gone").waitFor();
  });
} finally {
  await browser.close();
}
finish();

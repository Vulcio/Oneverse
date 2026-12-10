// Text contrast on slides in Oneverse Slides (issue #686): a text that's hard to read against the
// slide's colour says so in the panel, with colours that pass (the brand's first) and one fixes it;
// words over a picture are measured from the picture's pixels under them; Check contrast lists the
// deck's texts that fall short, goes to one, and says all is well once they're fixed; no page errors.
import { chromium } from "playwright";
import sharp from "sharp";
import { API, ONEVERSE, SLIDES, api, call, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slide contrast");
const deck = await api(maker, "POST", "/decks", { name: `Contrast ${stamp}` });

// A dark picture, kept with the deck.
const dark = await sharp({ create: { width: 160, height: 90, channels: 3, background: "#1a1a1a" } }).png().toBuffer();
const form = new FormData();
form.append("file", new Blob([dark], { type: "image/png" }), "night.png");
const res = await fetch(`${API}/decks/${deck.id}/files?kind=picture`, { method: "POST", headers: { Authorization: `Bearer ${maker.bearer}` }, body: form });
const picture = await res.json();
if (!res.ok) throw new Error(JSON.stringify(picture));

const words = (id, text, color, y = 300) => ({ id, kind: "text", x: 160, y, w: 1600, h: 160, size: 48, color, paragraphs: [{ runs: [{ text }] }] });
const slides = [
  { id: "sld_light", background: { color: "#ffffff" }, elements: [words("el_pale", "Pale words", "#bbbbbb"), words("el_fine", "Fine words", "#111111", 600)] },
  { id: "sld_night", background: { color: "#ffffff", file: picture.id, kind: "picture" }, elements: [words("el_night", "Words at night", "#333333")] },
];
const saved = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
if (saved.status !== 200) throw new Error(JSON.stringify(saved.body));

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const choose = async (id) => {
    await page.locator(`[data-element-id="${id}"]`).first().click();
    await page.getByTestId("element-panel").waitFor();
  };

  await step("signed in, the deck open", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${ONEVERSE}/sign-in**`);
    await page.waitForLoadState("networkidle");
    await page.fill("#signin-email", maker.email);
    await page.fill("#signin-password", "hunter2pass");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("slide-list").waitFor();
  });

  await step("a pale text says it's hard to read, a dark one doesn't", async () => {
    await choose("el_pale");
    await page.getByTestId("contrast-notice").getByText("Hard to read: 1.9:1 against what's under it, where words need 4.5:1.").waitFor();
    await choose("el_fine");
    await page.getByTestId("element-panel").waitFor();
    if (await page.getByTestId("contrast-notice").count()) throw new Error("the dark text was flagged");
  });

  await step("a colour offered fixes it, saved", async () => {
    await choose("el_pale");
    await page.getByTestId("contrast-fix").first().click();
    await page.getByTestId("contrast-notice").waitFor({ state: "detached" });
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const now = await api(maker, "GET", `/decks/${deck.id}`);
    const pale = now.document.slides[0].elements.find((element) => element.id === "el_pale");
    if (pale.color === "#bbbbbb") throw new Error(JSON.stringify(pale));
  });

  await step("Check contrast lists the text over the dark picture, and goes to it", async () => {
    await page.getByTestId("deck-more").click();
    await page.getByTestId("deck-contrast").click();
    await page.getByTestId("contrast-check").getByText("1 text is hard to read against what's under it.").waitFor();
    await page.locator('[data-testid="contrast-issue"][data-element-id="el_night"]').click();
    await page.locator('[data-testid="slide-list-item"][data-slide-id="sld_night"][aria-current="true"]').waitFor();
    await page.getByTestId("contrast-notice").waitFor();
  });

  await step("fixed, all is well", async () => {
    await page.getByTestId("contrast-fix").first().click();
    await page.getByTestId("contrast-check").getByText("Every text stands out enough from what's under it.").waitFor();
    await page.getByTestId("contrast-check-close").click();
    await page.getByTestId("contrast-check").waitFor({ state: "detached" });
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}
finish();

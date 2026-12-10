// Bible passages on slides (issue #648): in Oneverse Slides, a passage read
// from an imported Bible and cut into slides (a long verse on over two),
// shown on the stage with its verse numbers and the Bible's copyright, the
// reference under it; the deck saved with references only, and the verses
// back when it's opened again; their look changed in the panel. A Bible not
// allowed on screens is said so. No page errors.
import { chromium } from "playwright";
import { SLIDES, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { uploadBible, importedBible } from "../lib/bibles.mjs";

let page;
const step = stepper(() => page);
const admin = await user("Deck passages page");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
// John 3:16-17, the second verse long enough to go on over two slides.
const long = Array.from({ length: 25 }, (_, i) => `word${i + 1}`).join(" ");
const file = `<?xml version="1.0" encoding="utf-8"?>
<XMLBIBLE biblename="Slides Bible ${stamp}">
  <INFORMATION><identifier>SLB</identifier><language>en</language><rights>Public Domain</rights></INFORMATION>
  <BIBLEBOOK bnumber="43" bname="John">
    <CHAPTER cnumber="3">
      <VERS vnumber="16">For God so loved the world.</VERS>
      <VERS vnumber="17">${long}. The end.</VERS>
    </CHAPTER>
  </BIBLEBOOK>
</XMLBIBLE>`;
const bible = await importedBible(admin, (await (await uploadBible(admin, file)).json()).id);
const deck = await api(admin, "POST", "/decks", { name: `Passages ${stamp}` });

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  // The panel in Advanced mode, every value shown (issue #690).
  await page.addInitScript(() => localStorage.setItem("slides.panelMode", "advanced"));
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, admin);

  await step("Bible passage: read, cut into slides, said not to be shown on screens", async () => {
    await page.goto(`${SLIDES}/decks/${deck.id}`);
    await page.waitForURL(`${SLIDES}/decks/${deck.id}`);
    await page.getByTestId("add-slide").click();
    await page.getByTestId("add-blank-slide").click();
    await page.getByTestId("insert-passage").click();
    await page.getByTestId("passage-version").locator("option", { hasText: `Slides Bible ${stamp}` }).waitFor({ state: "attached" });
    await page.getByTestId("passage-version").selectOption({ label: `Slides Bible ${stamp} (SLB)` });
    await page.getByTestId("passage-reference-input").fill("Jn 3:16-17");
    await page.getByTestId("passage-read").click();
    await page.getByTestId("passage-preview").getByText("John 3:16-17").waitFor();
    await page.getByTestId("passage-count").getByText("3 slides").waitFor();
    await page.getByTestId("passage-not-projected").waitFor();
    await page.getByTestId("passage-split").selectOption("fill");
    await page.getByTestId("passage-count").getByText("1 slide").waitFor();
    await page.getByTestId("passage-split").selectOption("1");
    await page.getByTestId("passage-insert").click();
    await page.getByTestId("passage-dialog").waitFor({ state: "detached" });
  });

  await step("on the slides: the verses, the reference under them, the Bible's copyright", async () => {
    const stage = page.getByTestId("deck-stage");
    await stage.locator('[data-element="passage"][data-reference="John 3:16"]').getByText("For God so loved the world.").waitFor();
    await stage.locator('[data-passage-credit]').getByText("Public Domain").waitFor();
    await stage.locator('[data-element="text"]').getByText("John 3:16").waitFor();
    if ((await page.getByTestId("slide-list-item").count()) !== 4) throw new Error(`${await page.getByTestId("slide-list-item").count()} slides`);
    // The long verse's second part, on the last slide.
    await page.getByTestId("slide-list-item").nth(3).click();
    await stage.locator('[data-element="passage"][data-reference="John 3:17"]').getByText(/The end\./).waitFor();
  });

  await step("saved with references only; opened again, the verses are back", async () => {
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const stored = sql(`select document::text from "Deck" where id='${deck.id}'`);
    if (stored.includes("loved the world")) throw new Error("the verses were stored");
    const saved = (await api(admin, "GET", `/decks/${deck.id}`)).document.slides;
    const parts = saved.flatMap((slide) => slide.elements.filter((element) => element.kind === "passage").map((element) => `${element.reference}#${element.part}`));
    if (parts.join() !== "John 3:16#0,John 3:17#0,John 3:17#1") throw new Error(parts.join());
    await page.reload();
    await page.getByTestId("slide-list-item").nth(1).click();
    await page.getByTestId("deck-stage").locator('[data-element="passage"]').getByText("For God so loved the world.").waitFor();
  });

  await step("its look changed in the panel", async () => {
    await page.getByTestId("deck-stage").locator('[data-kind="passage"]').click();
    await page.getByTestId("passage-reference").getByText("John 3:16").waitFor();
    await page.getByTestId("passage-size").fill("90");
    await page.getByTestId("passage-align-left").click();
    await page.locator('[data-testid="deck-saved"][data-state="saved"]').waitFor({ timeout: 10000 });
    const element = (await api(admin, "GET", `/decks/${deck.id}`)).document.slides[1].elements.find((one) => one.kind === "passage");
    if (element.size !== 90 || element.align !== "left") throw new Error(JSON.stringify(element));
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
  await api(admin, "DELETE", `/admin/scriptures/bibles/${bible.id}`).catch(() => undefined);
}
finish();

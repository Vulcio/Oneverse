// The list of presentations as a place for files (issue #876): files dropped on it imported, a lock on one's own,
// and a presentation looked through without the editor.
import { chromium } from "playwright";
import PptxGenJS from "pptxgenjs";
import { ONEVERSE, SLIDES, api, finish, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const maker = await user("Slides files");
const member = await user("Slides reader");
const team = await api(maker, "POST", "/teams", { name: `Files team ${stamp}` });
const link = await api(maker, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${link.token}`);
const talk = async (words) => {
  const pptx = new PptxGenJS();
  for (const word of words) pptx.addSlide().addText(word, { x: 1, y: 1, w: 8, h: 2, fontSize: 54 });
  return Buffer.from(await pptx.write({ outputType: "nodebuffer" })).toString("base64");
};
const sermon = await talk(["Grace", "Mercy", "Peace"]);
const html = Buffer.from('<!doctype html><title>x</title><section class="slide active"><h1>One</h1></section><section class="slide"><h1>Two</h1></section>').toString("base64");
const expect = (got, wanted) => {
  if (got !== wanted) throw new Error(`${got} (not ${wanted})`);
};

const signIn = async (who, on) => {
  await on.goto(`${SLIDES}/decks`);
  await on.waitForURL(`${ONEVERSE}/sign-in**`);
  await on.waitForLoadState("networkidle");
  await on.fill("#signin-email", who.email);
  await on.fill("#signin-password", "hunter2pass");
  await on.getByRole("button", { name: "Sign in", exact: true }).click();
  await on.waitForURL(`${SLIDES}/decks`);
  await on.getByTestId("decks-title").waitFor();
};
/** Files held over the page; the drop is another call, with `type` "drop". */
const drag = (type, files) =>
  page.evaluate(
    ({ type, files }) => {
      const transfer = new DataTransfer();
      for (const { name, base64 } of files) transfer.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name));
      document.querySelector("main").dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }));
    },
    { type, files },
  );

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const card = (name) => page.getByTestId("deck-card").filter({ hasText: `${name} ${stamp}` });

  await step("files held over the page say where they'd go; dropped, each becomes a presentation of one's own, and what can't be is named", async () => {
    await signIn(maker, page);
    // The list read: the page is running.
    await page.getByText("No presentations yet").waitFor();
    const files = [
      { name: `Sermon ${stamp}.pptx`, base64: sermon },
      { name: `Works ${stamp}.html`, base64: html },
      { name: "budget.xlsx", base64: html },
    ];
    await drag("dragover", files);
    await page.getByTestId("drop-cover").getByText("only you can open them").waitFor();
    await drag("drop", files);
    await page.getByText("Slides can't open this file: budget.xlsx").first().waitFor();
    await page.getByTestId("drop-cover").waitFor({ state: "detached" });
    await card("Sermon").getByText("3 slides").waitFor();
    await card("Works").waitFor();
    await page.getByTestId("deck-sending").first().waitFor({ state: "detached" });
    const mine = await api(maker, "GET", "/decks");
    expect(mine.map((deck) => `${deck.name} ${deck.ownerScope}`).sort().join(", "), `Sermon ${stamp} USER, Works ${stamp} USER`);
  });

  await step("one that's refused leaves no empty presentation behind", async () => {
    await drag("drop", [{ name: `Broken ${stamp}.pptx`, base64: Buffer.from("not a file").toString("base64") }]);
    await page.getByText(`Broken ${stamp}.pptx couldn't be imported`).first().waitFor();
    await page.getByTestId("deck-sending").waitFor({ state: "detached" });
    expect((await api(maker, "GET", "/decks")).length, 2);
  });

  await step("one's own have a lock; dropped on a team's list, it's the team's and has none", async () => {
    await card("Sermon").getByTestId("private-mark").getByText("only you can open it").waitFor({ state: "attached" });
    const { id } = (await api(maker, "GET", "/decks")).find((deck) => deck.name.startsWith("Works"));
    await api(maker, "PUT", `/decks/${id}/owner`, { teamId: team.id });
    await page.reload();
    await page.getByTestId(`decks-owner-team-${team.id}`).click();
    await card("Sermon").waitFor({ state: "detached" });
    const files = [{ name: `Notices ${stamp}.pptx`, base64: sermon }];
    await drag("dragover", files);
    await page.getByTestId("drop-cover").getByText(`They'll be Files team ${stamp}'s.`).waitFor();
    await drag("drop", files);
    await card("Notices").getByText("3 slides").waitFor();
    expect(await card("Notices").getByTestId("private-mark").count(), 0);
    expect((await api(maker, "GET", `/decks?teamId=${team.id}`)).length, 2);
  });

  await step("the preview goes through the slides, by its arrows, keys and thumbnails; Back closes it", async () => {
    await page.getByTestId("rail-all").click();
    await card("Sermon").hover();
    await page.getByRole("button", { name: `Preview: Sermon ${stamp}` }).click();
    const preview = page.getByTestId("deck-preview");
    await preview.getByTestId("deck-preview-stage").getByText("Grace").waitFor();
    expect(await preview.getByTestId("deck-preview-count").innerText(), "1 / 3");
    await preview.getByTestId("deck-preview-next").click();
    await preview.getByTestId("deck-preview-stage").getByText("Mercy").waitFor();
    await page.keyboard.press("ArrowRight");
    await preview.getByTestId("deck-preview-count").getByText("3 / 3").waitFor();
    await preview.getByRole("button", { name: "Slide 1", exact: true }).click();
    await preview.getByTestId("deck-preview-count").getByText("1 / 3").waitFor();
    await page.goBack();
    await preview.waitFor({ state: "detached" });
    expect(new URL(page.url()).search, "");
  });

  await step("Space on a card opens it too; Play shows it full screen and comes back where it stopped, Edit opens the editor", async () => {
    await card("Sermon").focus();
    await page.keyboard.press("Space");
    const preview = page.getByTestId("deck-preview");
    await preview.getByTestId("deck-preview-play").click();
    await page.getByTestId("deck-player").waitFor();
    await page.keyboard.press("ArrowRight");
    await page.getByTestId("deck-player-stage").getByText("Mercy").waitFor();
    await page.keyboard.press("Escape");
    await page.getByTestId("deck-player").waitFor({ state: "detached" });
    await preview.getByTestId("deck-preview-count").getByText("2 / 3").waitFor();
    await preview.getByTestId("deck-preview-edit").click();
    await page.getByTestId("deck-play").waitFor();
  });

  await step("someone who can't change a presentation gets the preview when pressing its card", async () => {
    await page.context().close();
    page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.on("pageerror", (error) => errors.push(error.message));
    await signIn(member, page);
    await card("Notices").click();
    const preview = page.getByTestId("deck-preview");
    await preview.getByTestId("deck-preview-stage").getByText("Grace").waitFor();
    expect(await preview.getByTestId("deck-preview-edit").innerText(), "Open");
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "detached" });
    await card("Notices").waitFor();
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await browser.close();
}

finish();

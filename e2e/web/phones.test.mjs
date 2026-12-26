// A set's public page (issues #818, #933): one press on the set gives its link, which anyone opens on their
// phone without an account. The whole set is there, in large words on each song's colour, light or dark; it's
// scrolled by hand, and goes along with whoever presents until its reader scrolls, with nothing past what they've
// shown unless the link lets people read ahead. A quiz is played on it.
import { chromium } from "playwright";
import { SCREEN, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

let page;
const step = stepper(() => page);
const lead = await user("Phones leader");
const song = await api(lead, "POST", "/song-versions", {
  artists: ["John Newton"], title: "Amazing Grace", language: "en", copyright: "Public domain", contentFormat: "CHORDPRO",
  content: "{start_of_verse}\n[G]Amazing grace, how [C]sweet the [G]sound\nThat saved a wretch like me\nI once was lost, but now am found\nWas blind, but now I see\n{end_of_verse}\n",
});
const name = `Prayer evening ${stamp}`;
const set = await api(lead, "POST", "/setlists", { name });
const deck = await api(lead, "POST", "/decks", { name: `Talk ${stamp}` });
const slide = { id: "sld_talk", background: { color: "#1d3557" }, elements: [{ id: "el_talk", kind: "text", x: 160, y: 380, w: 1600, h: 300, size: 120, paragraphs: [{ align: "center", runs: [{ text: "Three small steps" }] }] }] };
await api(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [slide] } });
const quiz = await api(lead, "POST", "/quizzes", {
  name: `Phones quiz ${stamp}`,
  document: { $schema: "quiz-document/v1", revision: 0, questions: [{ id: "qst_sea", kind: "single", prompt: "Which sea is saltiest?", choices: [{ id: "qch_dead", text: "The Dead Sea", correct: true }, { id: "qch_north", text: "The North Sea" }], seconds: 60 }] },
});
let items;
for (const item of [{ songVersionId: song.id }, { deckId: deck.id }, { quizId: quiz.id }]) ({ items } = await api(lead, "POST", `/setlists/${set.id}/items`, item));
const [songItem, deckItem, quizItem] = items;

// What's presented comes from a device leading the set, as Live or the operator view would.
const desk = await syncDevice(lead);
desk.send({ type: "join", setId: set.id, deviceId: `phones-${stamp}` });
await desk.next((m) => m.type === "session");
let sent = 0;
const command = async (op) => {
  const id = `c-${sent++}-${stamp}`;
  desk.send({ type: "command", id, op });
  const answer = await desk.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);
  if (answer?.type !== "ack") throw new Error(`refused: ${JSON.stringify(answer)}`);
};
let basedOn = 0;
const present = (item, at = 0, more = {}) => command({ kind: "present", presenting: { itemId: item.id, slide: at, black: false, ...more }, basedOn: basedOn++ });
await command({ kind: "lead" });

const browser = await chromium.launch();
try {
  const laptop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true, colorScheme: "light" });
  // Its connections, to cut one as a network does.
  const sockets = [];
  await context.routeWebSocket(/\/sync$/, (socket) => {
    socket.connectToServer();
    sockets.push(socket);
  });
  const phone = await context.newPage();
  const errors = [];
  for (const [who, one] of [["laptop", laptop], ["phone", phone]]) one.on("pageerror", (error) => errors.push(`${who}: ${error.message}`));
  const kind = (value) => phone.locator(`[data-testid="meeting"][data-kind="${value}"]`).waitFor({ timeout: 10000 });
  const luminance = () => phone.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d");
    canvas.fillStyle = getComputedStyle(document.querySelector("main")).backgroundColor;
    canvas.fillRect(0, 0, 1, 1);
    return canvas.getImageData(0, 0, 1, 1).data[0];
  });
  let url;

  const inView = (locator) => locator.evaluate((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return top >= 0 && bottom <= window.innerHeight;
  });
  const until = async (test, what) => {
    for (const end = Date.now() + 8000; Date.now() < end; await phone.waitForTimeout(100)) if (await test()) return;
    throw new Error(what);
  };
  /** Scrolled with a finger. */
  const swipe = async (by) => {
    await phone.evaluate((dy) => {
      document.querySelector("main").dispatchEvent(new TouchEvent("touchmove", { bubbles: true }));
      window.scrollBy(0, dy);
    }, by);
  };

  await step("one press on the set's page: its link, to copy, and its QR code", async () => {
    page = laptop;
    await laptop.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await signIn(laptop, lead);
    await laptop.goto(`${WEB}/sets/${set.id}`);
    await laptop.waitForLoadState("networkidle");
    await laptop.getByRole("button", { name: "Public link" }).click();
    await laptop.getByTestId("phones-qr").locator("svg").waitFor();
    url = await laptop.getByTestId("phones-url").inputValue();
    if (!url.startsWith(`${SCREEN}/m/`)) throw new Error(url);
    await laptop.getByTestId("phones-copy").click();
    await laptop.getByRole("button", { name: "Copied" }).waitFor();
    if ((await laptop.evaluate(() => navigator.clipboard.readText())) !== url) throw new Error("not copied");
  });

  await step("its code fills the screen, to be scanned from afar", async () => {
    await laptop.getByTestId("phones-enlarge").click();
    const box = await laptop.getByTestId("phones-large").getByTestId("phones-qr").boundingBox();
    if (box.width < 600) throw new Error(`only ${box.width} wide`);
    await laptop.getByTestId("phones-reduce").click();
    await laptop.getByTestId("phones-dialog").waitFor();
  });

  await step("a phone opens it signed out, nobody presenting: the whole set", async () => {
    page = phone;
    await phone.goto(url);
    await kind("set");
    await phone.getByTestId("meeting-title").getByText(name).waitFor();
    if ((await phone.getByTestId("meeting-item").count()) !== 3) throw new Error("not every item");
    for (const line of ["Amazing grace, how sweet the sound", "Was blind, but now I see"]) await phone.getByText(line).waitFor();
    if (!(await phone.getByTestId("meeting-credit").innerText()).includes("Public domain")) throw new Error("no copyright");
    if (await phone.getByText("Which sea").count()) throw new Error("the quiz's question is out");
    if (await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) throw new Error("it scrolls sideways");
    await phone.getByTestId("meeting-slide").scrollIntoViewIfNeeded();
    await phone.getByTestId("meeting-slide").getByText("Three small steps").waitFor();
  });

  await step("whoever made the link sees a phone has it open", async () => {
    page = laptop;
    await laptop.locator('[data-testid="phones-followers"][data-count="1"]').waitFor({ timeout: 15000 });
  });

  await step("someone presents: the page goes to the line sung, which stands out", async () => {
    page = phone;
    await present(songItem, 0, { line: 1 });
    const line = phone.locator('[data-testid="meeting-words"] [aria-current="true"]');
    await line.waitFor();
    if ((await line.innerText()) !== "That saved a wretch like me") throw new Error("another line");
    await until(() => inView(line), "it isn't in view");
    await until(async () => (await phone.getByText("Was blind, but now I see").evaluate((node) => Number(getComputedStyle(node).opacity))) < 0.7, "the others stand out as much");
    if (await phone.getByTestId("meeting-slide").count()) throw new Error("the talk is there before it's presented");
    await phone.getByTestId("meeting-rest").waitFor();
    await present(deckItem);
    await until(async () => (await phone.getByTestId("meeting-slide").count()) === 1 && inView(phone.getByTestId("meeting-slide")), "the slide isn't in view");
    if (await phone.getByTestId("meeting-quiz").count()) throw new Error("the quiz is named before it's reached");
  });

  await step("scrolled by hand, it lets go; one press, it's back to live", async () => {
    await swipe(-2000);
    await phone.getByTestId("meeting-along").waitFor();
    await present(songItem, 0, { line: 0 });
    await phone.locator('[data-testid="meeting-words"] [aria-current="true"]').waitFor();
    await swipe(3000);
    const held = await phone.evaluate(() => window.scrollY);
    await present(songItem, 1, { line: 0 });
    await phone.locator('[aria-current="true"]:has-text("I once was lost")').waitFor();
    await phone.waitForTimeout(800);
    if (Math.abs((await phone.evaluate(() => window.scrollY)) - held) > 2) throw new Error("it was moved under the reader's hand");
    await phone.getByTestId("meeting-along").click();
    await until(() => inView(phone.getByText("I once was lost")), "not back");
    await phone.getByTestId("meeting-along").waitFor({ state: "detached" });
  });

  await step("straight to another item, from what's in the set", async () => {
    await phone.getByTestId("meeting-contents").click();
    await phone.getByRole("button", { name: `Talk ${stamp}` }).click();
    await until(() => inView(phone.getByTestId("meeting-slide")), "not there");
    await phone.getByTestId("meeting-along").click();
  });

  await step("people let read ahead: the rest is there; no longer, it isn't", async () => {
    page = laptop;
    const ahead = laptop.getByTestId("phones-read-ahead");
    if (await ahead.isChecked()) throw new Error("let by default");
    await ahead.check();
    await phone.getByTestId("meeting-quiz").waitFor();
    if (await phone.getByTestId("meeting-rest").count()) throw new Error("it says there's more");
    await laptop.locator('[data-testid="phones-read-ahead"]:enabled').uncheck();
    await phone.getByTestId("meeting-quiz").waitFor({ state: "detached" });
    page = phone;
  });

  await step("light as the phone is, then dark, and larger, kept when it's opened again", async () => {
    if ((await luminance()) < 200) throw new Error("not light");
    const size = () => phone.getByTestId("meeting-words").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
    const before = await size();
    await phone.getByTestId("meeting-reading").click();
    await phone.getByTestId("theme-dark").click();
    await phone.getByTestId("meeting-size-large").click();
    await phone.keyboard.press("Escape");
    if ((await luminance()) > 60) throw new Error("not dark");
    if ((await size()) <= before) throw new Error("not larger");
    await phone.reload();
    await phone.locator('[data-testid="meeting-words"][data-size="large"]').waitFor();
    if ((await luminance()) > 60) throw new Error("light again");
    await until(() => inView(phone.getByText("I once was lost")), "opened in the middle: not where it is");
  });

  await step("its connection lost: the set stays, and it's back by itself where it is now", async () => {
    await sockets.at(-1).close();
    await phone.getByTestId("meeting-offline").waitFor();
    await phone.getByText("I once was lost").waitFor();
    await present(songItem, 1, { line: 1 });
    await phone.locator('[aria-current="true"]:has-text("Was blind")').waitFor({ timeout: 15000 });
    await phone.getByTestId("meeting-offline").waitFor({ state: "detached" });
  });

  await step("a quiz joined and answered on the same page, without a screen", async () => {
    await present(quizItem);
    await phone.getByTestId("quiz-phone-nickname").fill("Ruth", { timeout: 10000 });
    await phone.getByTestId("quiz-phone-join").click();
    await phone.getByTestId("quiz-phone-in").waitFor();
    if (/screen/i.test(await phone.locator("main").innerText())) throw new Error("it speaks of a screen");
    await present(quizItem, 1);
    await phone.getByTestId("quiz-phone-choice").filter({ hasText: "The Dead Sea" }).click({ timeout: 10000 });
    await phone.getByTestId("quiz-phone-sent").waitFor();
    await present(quizItem, 2);
    await phone.locator('[data-testid="quiz-phone-result"][data-result="right"]').waitFor({ timeout: 10000 });
    await phone.getByTestId("quiz-phone-said").getByText("The Dead Sea").waitFor();
  });

  await step("Live ended: the set is still there to read", async () => {
    desk.send({ type: "end" });
    await kind("set");
    await phone.locator('[data-testid="meeting"][data-along="false"]').waitFor();
    if ((await phone.getByTestId("meeting-item").count()) !== 3) throw new Error("not every item");
    if (await phone.locator('main [aria-current="true"]').count()) throw new Error("something still stands out");
    if (await phone.getByTestId("meeting-along").isVisible()) throw new Error("live, with nobody presenting");
  });

  await step("the operator view has the same link; turned off, the phone is told", async () => {
    page = laptop;
    await laptop.goto(`${WEB}/sets/${set.id}/operate`);
    await laptop.getByTestId("phones-open").click();
    if ((await laptop.getByTestId("phones-url").inputValue()) !== url) throw new Error("another link");
    await laptop.getByRole("button", { name: "Turn off" }).click();
    await laptop.getByRole("button", { name: "Turn off for everyone" }).click();
    await laptop.getByTestId("phones-dialog").waitFor({ state: "detached" });
    page = phone;
    await phone.getByTestId("meeting-ended").waitFor();
    await phone.reload();
    await phone.getByTestId("meeting-missing").waitFor();
  });

  await step("no errors on the pages", async () => {
    if (errors.length > 0) throw new Error(errors.join(" | "));
  });
} finally {
  desk.close();
  await browser.close();
}

finish();

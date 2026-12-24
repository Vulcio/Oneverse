// A meeting followed on phones (issue #818): shared from the set's page with a QR code and a link; a phone
// opens it without an account and shows what's presented - words, a slide, a quiz answered on the same page -
// light or dark, at the size its reader chose; it comes back by itself after losing the network, and is told
// when sharing stops. The code can be typed where a quiz's is.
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

  await step("shared from the set's page: a QR code, its link", async () => {
    page = laptop;
    await signIn(laptop, lead);
    await laptop.goto(`${WEB}/sets/${set.id}`);
    await laptop.waitForLoadState("networkidle");
    await laptop.getByTestId("phones-open").click();
    await laptop.getByTestId("phones-start").click();
    await laptop.getByTestId("phones-qr").locator("svg").waitFor();
    url = await laptop.getByTestId("phones-url").inputValue();
    if (!url.startsWith(`${SCREEN}/m/`)) throw new Error(url);
  });

  await step("its code fills the screen, to be scanned from afar", async () => {
    await laptop.getByTestId("phones-enlarge").click();
    const box = await laptop.getByTestId("phones-large").getByTestId("phones-qr").boundingBox();
    if (box.width < 600) throw new Error(`only ${box.width} wide`);
    await laptop.getByTestId("phones-reduce").click();
    await laptop.getByTestId("phones-dialog").waitFor();
  });

  await step("a phone opens the link, signed out: the set's name, waiting", async () => {
    page = phone;
    await phone.goto(url);
    await kind("waiting");
    await phone.getByTestId("meeting-waiting").getByText(name).waitFor();
    await phone.waitForLoadState("networkidle");
  });

  await step("whoever shares it sees a phone follow", async () => {
    page = laptop;
    await laptop.locator('[data-testid="phones-followers"][data-count="1"]').waitFor({ timeout: 15000 });
  });

  await step("a song's words, its line sung standing out, its copyright", async () => {
    page = phone;
    await present(songItem, 0, { line: 1 });
    await kind("words");
    const words = phone.getByTestId("meeting-words");
    await words.getByText("That saved a wretch like me").waitFor();
    if ((await words.locator('[aria-current="true"]').innerText()) !== "That saved a wretch like me") throw new Error("another line");
    if (!(await phone.getByTestId("meeting-credit").innerText()).includes("Public domain")) throw new Error("no copyright");
    const wide = await phone.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    if (wide) throw new Error("it scrolls sideways");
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
    await kind("words");
    await phone.locator('[data-testid="meeting-words"][data-size="large"]').waitFor();
    if ((await luminance()) > 60) throw new Error("light again");
  });

  await step("a presentation's slide, as wide as the phone", async () => {
    await present(deckItem);
    await kind("slide");
    await phone.getByTestId("meeting-slide").getByText("Three small steps").waitFor();
    const box = await phone.getByTestId("meeting-slide").getByText("Three small steps").boundingBox();
    if (box.x < 0 || box.x + box.width > 391) throw new Error(`cut: ${JSON.stringify(box)}`);
  });

  await step("its connection lost: the slide stays, and it's back by itself on what's on now", async () => {
    await sockets.at(-1).close();
    await phone.getByTestId("meeting-offline").waitFor();
    await phone.getByTestId("meeting-slide").waitFor();
    await present(songItem);
    await kind("words");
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

  await step("after the quiz, the meeting goes on", async () => {
    await present(songItem);
    await kind("words");
  });

  await step("the code typed where a quiz's is opens it too", async () => {
    const typed = await context.newPage();
    page = typed;
    await typed.goto(`${SCREEN}/j`);
    await typed.waitForLoadState("networkidle");
    await typed.getByTestId("quiz-phone-code").fill(url.split("/").pop());
    await typed.getByTestId("quiz-phone-open").click();
    await typed.waitForURL(url);
    await typed.locator('[data-testid="meeting"][data-kind="words"]').waitFor();
    await typed.close();
  });

  await step("the operator view shares it too; stopped, the phone is told", async () => {
    page = laptop;
    await laptop.goto(`${WEB}/sets/${set.id}/operate`);
    await laptop.getByTestId("phones-open").click();
    if ((await laptop.getByTestId("phones-url").inputValue()) !== url) throw new Error("another link");
    await laptop.getByRole("button", { name: "Stop sharing" }).click();
    await laptop.getByRole("button", { name: "Stop for everyone" }).click();
    await laptop.getByTestId("phones-start").waitFor();
    page = phone;
    await kind("ended");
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

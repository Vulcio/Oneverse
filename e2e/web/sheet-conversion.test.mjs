// A song's PDF made into sheet music (issue #1062): sent to the Sonic server with the song's chart, the sheet
// brought into the song's files with its report, what went wrong said, and offered again when the converter has
// improved - a sheet someone checked never replaced. The converter is played by lib/fake-demucs.mjs.
import { chromium } from "playwright";
import { API, ONEVERSE, WEB, api, call, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { FAKE_DEMUCS_KEY, FAKE_DEMUCS_URL, startFakeDemucs } from "../lib/fake-demucs.mjs";

let page;
const step = stepper(() => page);
const sheet = (words) => `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><syllabic>single</syllabic><text>${words}</text></lyric></note></measure></part></score-partwise>`;

const demucs = await startFakeDemucs();
const admin = await user("Sheet maker");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const reader = await user("Sheet reader");
const song = await api(admin, "POST", "/song-versions", { title: `Made from a PDF ${stamp}`, language: "en", artists: ["Someone"], content: "[C]One happy day\n", contentFormat: "CHORDPRO", key: "C" });
const browser = await chromium.launch();
const printer = await browser.newPage();
await printer.setContent("The printed music");
const pdf = await printer.pdf();
await printer.close();
const form = new FormData();
form.append("type", "PDF");
form.append("file", new Blob([pdf], { type: "application/pdf" }), "0217 Nous.pdf");
const added = await (await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${admin.bearer}` }, body: form })).json();
const sheets = async () => (await api(admin, "GET", `/song-versions/${song.id}/attachments`)).filter((file) => file.type === "MUSICXML");
const connect = () => api(admin, "PUT", "/admin/stem-separation", { apiUrl: FAKE_DEMUCS_URL, apiKey: FAKE_DEMUCS_KEY });
const makes = (version, words, places = []) => {
  demucs.scores.version = version;
  // What a server says of someone's work on the sheet isn't believed.
  demucs.scores.make = () => ({ musicxml: sheet(words), review: { version: 1, source: "picture", checked: true, converter: { name: "jem2xml", version }, bars: [{ bar: 0, page: 1 }], places } });
};
/** Another version of the converter: the API remembers a server's for a minute, by its address. */
let turn = 0;
const converterIs = async (version, words, places) => {
  makes(version, words, places);
  await api(admin, "PUT", "/admin/stem-separation", { apiUrl: FAKE_DEMUCS_URL.replace("localhost", `127.0.0.${++turn}`) });
};

try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const line = page.getByTestId("sheet-conversion");
  const button = page.getByTestId("make-sheet-music");
  const files = () => page.goto(`${WEB}/library/${song.id}?tab=files`);

  await step("a Sonic server without the converter: not offered, and refused", async () => {
    await connect();
    await signIn(page, admin);
    await files();
    await page.getByText("0217 Nous.pdf").first().waitFor();
    await page.waitForTimeout(1000);
    if (await button.count()) throw new Error("offered without a converter");
    const refused = await call(admin, "POST", `/song-versions/${song.id}/attachments/${added.id}/sheet-conversion`);
    if (refused.status !== 400) throw new Error(`${refused.status}`);
  });

  await step("Admin > Songverse Sonic: Test connection says which converter it has", async () => {
    await converterIs(14, "One");
    await page.goto(`${ONEVERSE}/admin/sonic`);
    await page.getByTestId("sonic-sheets").getByText("Ready", { exact: true }).waitFor();
    await page.getByTestId("stem-test").click();
    await page.getByTestId("stem-test-result").getByText("Sheet music converter: version 14").waitFor();
  });

  await step("what the converter can't do is said, to try again", async () => {
    demucs.scores.make = () => ({ error: "This PDF is protected by a password" });
    await files();
    await button.click();
    await line.getByText(/Waiting to be converted|Making the sheet music/).waitFor();
    await line.getByText("It couldn't be converted: This PDF is protected by a password").waitFor({ timeout: 30_000 });
    await button.getByText("Try again").waitFor();
  });

  await step("the sheet comes in with its places to check, made with the song's chart", async () => {
    makes(14, "One", [{ kind: "syllables", check: true, message: "verse 1", verse: 1, page: 1 }]);
    await button.click();
    await page.getByTestId("sheet-report").getByText("1 place to check").waitFor({ timeout: 30_000 });
    await page.getByText("0217 Nous.musicxml").first().waitFor();
    const sent = demucs.scores.received.at(-1);
    if (sent.filename !== "0217 Nous.pdf" || !sent.pdf.equals(Buffer.from(pdf)) || !sent.chordpro.includes("[C]One happy day")) throw new Error(JSON.stringify({ ...sent, pdf: sent.pdf.length }));
    const [made, ...more] = await sheets();
    if (more.length || made.sheetReport.converterVersion !== "14" || made.sheetReport.checked) throw new Error(JSON.stringify(made));
    // Nothing more to do with this PDF until the converter improves.
    if (await button.count()) throw new Error("still offered");
  });

  await step("a newer converter: offered again, the new sheet in the earlier one's place", async () => {
    await converterIs(15, "Two");
    await files();
    await button.getByText("Convert again").click();
    await line.waitFor({ state: "detached", timeout: 30_000 });
    const made = await sheets();
    if (made.length !== 1 || made[0].sheetReport.converterVersion !== "15") throw new Error(JSON.stringify(made));
  });

  await step("a sheet someone checked stays: the new one is put beside it", async () => {
    const [before] = await sheets();
    await api(admin, "PATCH", `/song-versions/${song.id}/attachments/${before.id}/sheet-report`, { checked: true });
    await converterIs(16, "Three");
    await files();
    await button.click();
    await page.getByText("0217 Nous (16).musicxml").first().waitFor({ timeout: 30_000 });
    const made = await sheets();
    if (made.length !== 2 || !made.find(({ id }) => id === before.id)?.sheetReport.checked) throw new Error(JSON.stringify(made));
    if (await button.count()) throw new Error("still offered");
  });

  await step("someone who can't see the song can't make its sheet music", async () => {
    const refused = await call(reader, "POST", `/song-versions/${song.id}/attachments/${added.id}/sheet-conversion`);
    if (refused.status !== 403 && refused.status !== 404) throw new Error(`${refused.status}`);
  });
} finally {
  await call(admin, "DELETE", "/admin/stem-separation");
  await browser.close();
  await demucs.close();
}
finish();

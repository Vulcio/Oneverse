// A whole songbook's PDFs made into sheet music (issue #1086): how many there are to convert, sent a few at a time,
// how far it is, those that couldn't be, stopping, a converter that's away, and an improved one - a sheet someone
// checked or that came from elsewhere left alone. The converter is played by lib/fake-demucs.mjs.
import { chromium } from "playwright";
import { API, WEB, api, call, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { FAKE_DEMUCS_KEY, FAKE_DEMUCS_URL, startFakeDemucs } from "../lib/fake-demucs.mjs";

let page;
const step = stepper(() => page);
const sheet = (words) => `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><voice>1</voice><type>whole</type><lyric number="1"><syllabic>single</syllabic><text>${words}</text></lyric></note></measure></part></score-partwise>`;

const demucs = await startFakeDemucs();
const { scores } = demucs;
const admin = await user("Songbook converter");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const reader = await user("Songbook reader");
const browser = await chromium.launch();
const printer = await browser.newPage();
await printer.setContent("The printed music");
const pdf = await printer.pdf();
await printer.close();

const book = await api(admin, "POST", "/songbooks", { name: `Printed ${stamp}`, kind: "NUMBERED", abbreviation: `P${stamp}`.slice(0, 8) });
const upload = async (song, type, name, bytes) => {
  const form = new FormData();
  form.append("type", type);
  form.append("file", new Blob([bytes]), name);
  const response = await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${admin.bearer}` }, body: form });
  if (!response.ok) throw new Error(`${name}: ${response.status} ${await response.text()}`);
};
const songs = [];
for (let n = 1; n <= 7; n++) {
  const song = await api(admin, "POST", "/song-versions", { title: `Printed ${n} ${stamp}`, language: "en", artists: ["Someone"], content: "[C]One happy day\n", contentFormat: "CHORDPRO", key: "C" });
  await api(admin, "POST", `/songbooks/${book.id}/entries`, { songVersionId: song.id, entryCode: String(n) });
  await upload(song, "PDF", `000${n} Printed.pdf`, pdf);
  songs.push(song);
}
// The seventh's sheet music came from a hymnal's publisher.
await upload(songs[6], "MUSICXML", "From the publisher.musicxml", sheet("Mine"));

const state = () => api(admin, "GET", `/songbooks/${book.id}/sheet-conversions`);
const sheetsOf = async (song) => (await api(admin, "GET", `/song-versions/${song.id}/attachments`)).filter((file) => file.type === "MUSICXML");
let turn = 0;
/** Another version of the converter: the API remembers a server's for a minute, by its address. */
const converterIs = async (version) => {
  scores.version = version;
  await api(admin, "PUT", "/admin/stem-separation", { apiUrl: FAKE_DEMUCS_URL.replace("localhost", `127.0.1.${++turn}`), apiKey: FAKE_DEMUCS_KEY });
};
const makes = (refused = () => false) => {
  scores.make = ({ filename }) =>
    refused(filename) ? { error: "This PDF is protected by a password" } : { musicxml: sheet("One"), review: { version: 1, source: "picture", converter: { name: "jem2xml", version: scores.version }, bars: [{ bar: 0, page: 1 }], places: filename.startsWith("0001") ? [{ kind: "syllables", check: true, message: "verse 1", verse: 1, page: 1 }] : [] } };
};

try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const card = page.getByTestId("songbook-sheets");
  const open = () => page.goto(`${WEB}/songbooks/${book.id}`);

  await step("the songbook's page says how many PDFs have no sheet; one with its publisher's isn't counted", async () => {
    await converterIs(16);
    await signIn(page, admin);
    await open();
    await card.getByRole("button", { name: "Make sheet music from 6 PDFs" }).waitFor();
  });

  await step("they're converted a few at a time, and the one that couldn't be says why", async () => {
    makes((name) => name.startsWith("0003"));
    await card.getByRole("button", { name: "Make sheet music from 6 PDFs" }).click();
    await card.getByText(/\d of 6 converted/).waitFor();
    let most = 0;
    for (const until = Date.now() + 60_000; ; await new Promise((resolve) => setTimeout(resolve, 200))) {
      most = Math.max(most, [...scores.jobs.values()].filter(({ status }) => status === "queued").length);
      if (scores.received.length === 6 && !(await state()).progress) break;
      if (Date.now() > until) throw new Error(JSON.stringify(await state()));
    }
    if (most > 4) throw new Error(`${most} at once`);
    await card.getByText("5 sheets made from PDFs. 1 has places to check.").waitFor({ timeout: 15_000 });
    await card.getByText("1 PDF couldn't be converted.").waitFor();
    await card.getByText("This PDF is protected by a password").waitFor();
    if ((await sheetsOf(songs[6])).length !== 1) throw new Error("the publisher's song was converted");
  });

  await step("Try again converts it", async () => {
    makes();
    await card.getByRole("button", { name: "Try again" }).click();
    await card.getByText("6 sheets made from PDFs.").waitFor({ timeout: 40_000 });
    await page.getByTestId("songbook-conversions").waitFor({ state: "detached" });
  });

  await step("an improved converter: the sheets are made again, but the one someone checked", async () => {
    const [checked] = await sheetsOf(songs[0]);
    await api(admin, "PATCH", `/song-versions/${songs[0].id}/attachments/${checked.id}/sheet-report`, { checked: true });
    await converterIs(17);
    await open();
    await card.getByRole("button", { name: "Convert 5 sheets again" }).waitFor();
    // Its converter goes away just then: they wait for it.
    scores.version = null;
    await card.getByRole("button", { name: "Convert 5 sheets again" }).click();
    await card.getByText(/Waiting for the Sonic server: .*no longer has its sheet music converter/).waitFor({ timeout: 20_000 });
    if ((await state()).progress.waiting !== 5) throw new Error(JSON.stringify(await state()));
  });

  await step("Stop drops those not sent yet", async () => {
    await card.getByRole("button", { name: "Stop" }).click();
    await card.getByRole("button", { name: "Convert 5 sheets again" }).waitFor();
  });

  await step("once it's back they come in, each in the earlier one's place", async () => {
    scores.version = 17;
    await card.getByRole("button", { name: "Convert 5 sheets again" }).click();
    await page.getByTestId("songbook-conversions").waitFor({ state: "detached", timeout: 60_000 });
    for (const [n, song] of songs.entries()) {
      const made = await sheetsOf(song);
      const version = [16, 17, 17, 17, 17, 17, undefined][n];
      if (made.length !== 1 || made[0].sheetReport?.converterVersion != version) throw new Error(`${n}: ${JSON.stringify(made)}`);
    }
  });

  await step("someone who can't edit the songbook can't convert it", async () => {
    for (const method of ["GET", "POST", "DELETE"]) {
      const refused = await call(reader, method, `/songbooks/${book.id}/sheet-conversions`, method === "POST" ? { which: "missing" } : undefined);
      if (refused.status !== 403 && refused.status !== 404) throw new Error(`${method} ${refused.status}`);
    }
  });
} finally {
  await call(admin, "DELETE", "/admin/stem-separation");
  await browser.close();
  await demucs.close();
}
finish();

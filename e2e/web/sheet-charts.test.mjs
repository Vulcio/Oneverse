// A whole songbook's charts from its songs' sheet music (issue #1099): a song's own words and chords kept, with the
// sheet's bars; the chords over words alone; the chart of a song without one; those that can't be, said; and all of it
// taken back, but for a song changed since.
import { chromium } from "playwright";
import { API, WEB, api, call, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
/** A bar a word pair: "[C]One happy" | "[G]day is" | ... */
const sheet = (bars) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">${bars
    .map(([chord, ...words], index) => `<measure number="${index + 1}">${index ? "" : "<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>"}<harmony><root><root-step>${chord}</root-step></root><kind>major</kind></harmony>${words.map((word) => `<note><pitch><step>C</step><octave>4</octave></pitch><duration>${4 / words.length}</duration><voice>1</voice><lyric number="1"><syllabic>single</syllabic><text>${word}</text></lyric></note>`).join("")}</measure>`)
    .join("")}</part></score-partwise>`;
const SHEET = sheet([["C", "One", "happy"], ["G", "day", "is"], ["F", "here", "to"], ["C", "stay,", "friend"]]);

const admin = await user("Chart filler");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const reader = await user("Chart reader");
const book = await api(admin, "POST", "/songbooks", { name: `Charted ${stamp}`, kind: "NUMBERED", abbreviation: `C${stamp}`.slice(0, 8) });
const add = async (number, title, content, music = SHEET) => {
  const song = await api(admin, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], ...(content && { content, contentFormat: "CHORDPRO" }), key: "C" });
  await api(admin, "POST", `/songbooks/${book.id}/entries`, { songVersionId: song.id, entryCode: String(number) });
  const form = new FormData();
  form.append("type", "MUSICXML");
  form.append("file", new Blob([music]), `${number}.musicxml`);
  const response = await fetch(`${API}/song-versions/${song.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${admin.bearer}` }, body: form });
  if (!response.ok) throw new Error(`${title}: ${response.status} ${await response.text()}`);
  return song.id;
};
const own = await add(1, "Own chords", "[Am]One happy [G]day is\n[F]here to [C]stay, friend");
const touched = await add(2, "Changed later", "[C]One happy day is\nhere to [C]stay, friend");
const words = await add(3, "Words alone", "One happy day is\nhere to stay, friend");
const bare = await add(4, "No chart", "");
const other = await add(5, "Other words", "[C]Nothing like it\n[G]at all, truly");
const ready = await add(6, "Has bars", "[|][C]One happy [|][G]day is\n[|][F]here to [|][C]stay, friend");

const song = async (id) => (await api(admin, "GET", `/song-versions/${id}`)).documentJson;
const chart = async (id) => (await song(id)).sections.map((section) => `${section.lines.map((line) => `${line.text}/${line.chords.map((chord) => `${chord.raw}@${chord.at}`).join(" ")}`).join("|")} ${section.rhythm?.bars.length ?? 0}`).join("; ");
const is = async (id, expected) => {
  const found = await chart(id);
  if (found !== expected) throw new Error(`${found}\nnot ${expected}`);
};
const OWN = "One happy day is/Am@0 G@10|here to stay, friend/F@0 C@8";

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const card = page.getByTestId("songbook-sheet-charts");
  const before = Object.fromEntries(await Promise.all([own, touched, words, bare, other, ready].map(async (id) => [id, await chart(id)])));

  await step("the songbook's page says what each song would take", async () => {
    await signIn(page, admin);
    await page.goto(`${WEB}/songbooks/${book.id}`);
    await card.getByText("3 songs keep their words and chords, and take only their bars from their sheet music.").waitFor();
    await card.getByText("1 song keeps its words, and takes the chords and bars.").waitFor();
    await card.getByText("1 song without a chart takes its sheet music's.").waitFor();
    await card.screenshot({ path: ".artifacts/sheet-charts.png" });
  });

  await step("they take it, in the background; the one with other words is left, and said", async () => {
    await card.getByRole("button", { name: "Fill in 5 songs" }).click();
    // Said like any background task's end (issue #1098).
    await page.getByText("Charts filled in from sheet music").first().waitFor({ timeout: 30_000 });
    await card.getByText("4 songs were filled in from their sheet music.").waitFor({ timeout: 30_000 });
    await card.getByText("Its words and its sheet music's are too different.").waitFor();
    await card.getByRole("link", { name: `5 Other words ${stamp}` }).waitFor();
    await card.getByRole("button", { name: /Fill in/ }).waitFor({ state: "detached" });
  });

  await step("own words and chords are as they were, with the sheet's bars", async () => {
    await is(own, `${OWN} 4`);
    await is(words, "One happy day is/C@0 G@10|here to stay, friend/F@0 C@8 4");
    if (!/One happy day is.* 4$/.test(await chart(bare))) throw new Error(await chart(bare));
    await is(other, before[other]);
    await is(ready, before[ready]);
  });

  await step("its history says who, and it's asked for once only", async () => {
    const again = await api(admin, "POST", `/songbooks/${book.id}/sheet-charts`);
    if (again.run.status !== "done" || again.bars + again.chords + again.chart) throw new Error(JSON.stringify(again));
    const history = await api(admin, "GET", `/song-versions/${own}/history`);
    if (!JSON.stringify(history).includes("Chart filler")) throw new Error(JSON.stringify(history).slice(0, 400));
  });

  await step("taken back, each song is as it was, but the one changed since", async () => {
    await api(admin, "PATCH", `/song-versions/${touched}`, { content: "[C]One happy day is mine", contentFormat: "CHORDPRO" });
    const mine = await chart(touched);
    await card.getByRole("button", { name: "Take it back" }).click();
    await card.getByRole("button", { name: "Put them back as they were?" }).click();
    await card.getByText("3 songs are as they were before.").waitFor({ timeout: 30_000 });
    await card.getByText("1 song was changed since, and stays as it is.").waitFor();
    for (const id of [own, words, bare]) await is(id, before[id]);
    await is(touched, mine);
    // And they can be filled in again.
    await card.getByRole("button", { name: "Fill in 4 songs" }).waitFor();
    await card.screenshot({ path: ".artifacts/sheet-charts-undone.png" });
  });

  await step("whoever asked was told once, with how many; taking it back says nothing", async () => {
    const { items } = await api(admin, "GET", "/users/me/notifications");
    const told = items.filter((item) => item.data.task === "SHEET_CHARTS");
    const [one] = told;
    if (told.length !== 1 || one.kind !== "TASK_DONE" || one.data.done !== 4 || one.data.failed !== 1 || one.data.subject !== book.name || one.url !== `/songbooks/${book.id}`) throw new Error(JSON.stringify(told));
    const { running } = await api(admin, "GET", "/users/me/tasks");
    if (running.length) throw new Error(JSON.stringify(running));
  });

  await step("someone who can't edit the songbook can't", async () => {
    for (const [method, path] of [["GET", ""], ["POST", ""], ["DELETE", ""], ["POST", "/undo"]]) {
      const refused = await call(reader, method, `/songbooks/${book.id}/sheet-charts${path}`);
      if (refused.status !== 403 && refused.status !== 404) throw new Error(`${method}${path} ${refused.status}`);
    }
  });
} finally {
  await browser.close();
}
finish();

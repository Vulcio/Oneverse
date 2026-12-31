// Going over a converted sheet beside its PDF (issue #1054): a songbook's songs to check, each place shown on the
// PDF's page and on the sheet, found right, ignored or corrected - words, chords, a note's length, a bar line - and
// saved as the song's sheet; nobody else's corrections written over. The score and its PDF are made here.
// Screenshots go to e2e/.artifacts.
import { chromium, devices } from "playwright";
import { API, SP, WEB, api, call, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const note = (step, duration, type, word) => `<note>${step === "R" ? "<rest/>" : `<pitch><step>${step}</step><octave>4</octave></pitch>`}<duration>${duration}</duration><voice>1</voice><type>${type}</type>${word ? `<lyric number="1"><syllabic>single</syllabic><text>${word}</text></lyric>` : ""}</note>`;
const score = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list><part id="P1">
<measure number="1"><attributes><divisions>2</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>${note("C", 2, "quarter", "One")}${note("D", 2, "quarter", "hapy")}${note("E", 2, "quarter", "day")}${note("F", 2, "quarter")}</measure>
<measure number="2">${note("G", 2, "quarter", "we")}${note("A", 2, "quarter", "sang")}${note("G", 2, "quarter", "it")}</measure>
<measure number="3">${note("C", 4, "half", "all")}${note("D", 4, "half", "of")}${note("E", 4, "half", "us")}${note("F", 4, "half", "here")}</measure></part></score-partwise>`;
const report = {
  version: 1,
  source: "picture",
  bars: [0, 1, 2].map((bar) => ({ bar, page: 1, box: [0.1 + 0.27 * bar, 0.1, 0.27, 0.1] })),
  places: [
    { kind: "bar-length", check: true, message: "bar 3: adds up to 8 beats, not 4", values: { beats: 8, expected: 4 }, part: "P1", bar: 2, page: 1 },
    { kind: "syllables", check: true, message: "verse 1", values: { near: "hapy" }, verse: 1, part: "P1", bars: [0, 0], page: 1, box: [0.1, 0.17, 0.27, 0.02] },
    { kind: "bar-length", check: true, message: "bar 2: adds up to 3 beats, not 4", values: { beats: 3, expected: 4 }, part: "P1", bar: 1, page: 1 },
    { kind: "other", check: false, message: "only so you know" },
  ],
};

const admin = await user("Sheet reviewer");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const other = await user("Someone else");
const songbook = await api(admin, "POST", "/songbooks", { name: `Review book ${stamp}`, kind: "NUMBERED", abbreviation: "RB" });
const browser = await chromium.launch();
const printer = await browser.newPage();
await printer.setContent('<div style="position:absolute;left:10%;top:10%;width:81%;height:10%;border:1px solid">The printed music</div>');
const pdf = await printer.pdf({ width: "210mm", height: "297mm" });
await printer.close();

const upload = (path, fields, files) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  for (const [field, name, body, type] of files) form.append(field, new Blob([body], { type }), name);
  return fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${admin.bearer}` }, body: form });
};
const songs = [];
for (const [code, places] of [["1", report.places], ["2", report.places.slice(0, 1)]]) {
  const song = await api(admin, "POST", "/song-versions", { title: `Review ${code} ${stamp}`, language: "en", artists: ["Someone"], content: "[C]One happy day\n", contentFormat: "CHORDPRO", key: "C" });
  await api(admin, "POST", `/songbooks/${songbook.id}/entries`, { songVersionId: song.id, entryCode: code });
  await upload(`/song-versions/${song.id}/attachments`, { type: "PDF" }, [["file", `${code}-song.pdf`, pdf, "application/pdf"]]);
  await upload(`/songbooks/${songbook.id}/bulk-upload`, { type: "MUSICXML" }, [["files", `${code}-song.musicxml`, score], ["files", `${code}-song.review.json`, JSON.stringify({ ...report, places })]]);
  songs.push(song);
}
const sheets = async () => api(admin, "GET", `/songbooks/${songbook.id}/sheets`);
for (let i = 0; i < 80 && (await sheets()).sheets < 2; i++) await new Promise((resolve) => setTimeout(resolve, 250));
const sheetOf = async (song) => (await api(admin, "GET", `/song-versions/${song.id}/attachments`)).find((file) => file.type === "MUSICXML");
const textOf = async (song) => (await fetch(`${API}/song-versions/${song.id}/attachments/${(await sheetOf(song)).id}/download`, { headers: { Authorization: `Bearer ${admin.bearer}` } })).text();
const reportOf = async (song) => api(admin, "GET", `/song-versions/${song.id}/attachments/${(await sheetOf(song)).id}/sheet-report`);
const until = async (what, ok) => {
  for (let i = 0; i < 40; i++) {
    if (await ok()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`never: ${what}`);
};

const place = () => page.getByTestId("review-place");
const typed = (label) => page.getByRole("textbox", { name: label, exact: true });
const drawn = async () => {
  await page.locator('[data-testid="review-sheet"][data-state="drawn"]').waitFor({ state: "attached" });
  await page.locator('[data-testid="pdf-page"][data-state="drawn"]').first().waitFor({ state: "attached" });
};

try {
  page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  await signIn(page, admin);

  await step("from the songbook's list, the song opens beside its PDF, at its first place", async () => {
    await page.goto(`${WEB}/songbooks/${songbook.id}`);
    await page.getByTestId("songbook-sheet").first().getByRole("link").click();
    await drawn();
    await page.getByText("3 places left to check").waitFor();
    // In the song's order, not the report's.
    await place().getByText("Bar 1 · verse 1").waitFor();
    await place().getByText('The syllables and the notes don\'t match, near "hapy".').waitFor();
    const lit = await page.locator("[data-picked]").evaluateAll((all) => all.map((one) => one.dataset.testid).sort());
    if (lit.join() !== "review-pdf-bar,review-sheet-bar") throw new Error(`lit: ${lit}`);
    await page.screenshot({ path: `${SP}/sheet-review.png` });
  });

  await step("a word typed over is on the sheet at once, and saved as the song's sheet", async () => {
    const before = (await sheetOf(songs[0])).id;
    await typed("Verse 1 under note 2, bar 1").fill("hap-");
    await typed("Verse 1 under note 3, bar 1").fill("py");
    await typed("Verse 1 under note 4, bar 1").fill("day");
    await typed("Verse 1 under note 4, bar 1").press("Enter");
    await page.getByTestId("review-sheet").getByText("hap", { exact: true }).waitFor();
    await page.getByText("3 corrections not saved").waitFor();
    await page.getByTestId("review-save").click();
    await page.getByText("2 places left to check").waitFor();
    // On to the next one.
    await place().getByText("This bar lasts 3 beats, not 4.").waitFor();
    const text = await textOf(songs[0]);
    if (!/<syllabic>begin<\/syllabic><text>hap<\/text>/.test(text) || !/<syllabic>end<\/syllabic><text>py<\/text>/.test(text)) throw new Error("the words aren't in the file");
    const now = await sheetOf(songs[0]);
    if (now.id === before || !now.sheetReport.corrected || now.sheetReport.toCheck !== 2) throw new Error(JSON.stringify(now.sheetReport));
    await page.waitForURL((url) => url.pathname.endsWith(now.id));
  });

  await step("a note made longer makes the bar add up; undo takes it back", async () => {
    await page.getByTestId("editor-bar").getByText("3 of 4 beats").waitFor();
    await page.getByRole("button", { name: /^Note 3, bar 2/ }).click();
    await page.getByTestId("note-length").selectOption("half");
    await page.getByTestId("editor-bar").getByText("4 of 4 beats").waitFor();
    await page.getByTestId("review-undo").click();
    await page.getByTestId("editor-bar").getByText("3 of 4 beats").waitFor();
    await page.getByRole("button", { name: "Redo" }).click();
    await typed("Chord over note 1, bar 2").fill("Hello");
    await typed("Chord over note 1, bar 2").press("Enter");
    await page.getByText("This chord can't be read").waitFor();
    await typed("Chord over note 1, bar 2").fill("G7/B");
    await typed("Chord over note 1, bar 2").press("Enter");
    await page.getByTestId("review-save").click();
    await page.getByText("1 place left to check").waitFor();
    if (!/<kind text="7">dominant<\/kind><bass><bass-step>B<\/bass-step><\/bass>/.test(await textOf(songs[0]))) throw new Error("no chord in the file");
  });

  await step("a missing bar line put in: the bar is two, on both sides", async () => {
    await place().getByText("This bar lasts 8 beats, not 4.").waitFor();
    await page.getByRole("button", { name: /^Note 3, bar 3/ }).click();
    await page.getByTestId("note-split").click();
    await page.getByTestId("editor-bar").nth(1).getByText("Bar 4").waitFor();
    await until("four bars on both sides", async () => (await page.getByTestId("review-pdf-bar").count()) === 4 && (await page.getByTestId("review-sheet-bar").count()) === 4);
    await page.screenshot({ path: `${SP}/sheet-review-split.png` });
    await page.getByTestId("review-save").click();
    await page.getByText("No place left to check.").waitFor();
    const saved = await reportOf(songs[0]);
    if (saved.revision !== 3 || saved.bars.length !== 4 || saved.places.filter((one) => one.mark === "corrected").length !== 3) throw new Error(JSON.stringify(saved));
  });

  await step("saved corrections are taken back, the last ones first", async () => {
    const before = await reportOf(songs[0]);
    if (before.undo !== 3) throw new Error(`${before.undo} to take back`);
    const press = async () => {
      await page.getByTestId("review-undo-saved").getByRole("button", { name: "Take back the last corrections" }).click();
      await page.getByTestId("review-undo-saved").getByRole("button", { name: "Take back what was saved last" }).click();
    };
    await press();
    await page.getByText("1 place left to check").waitFor();
    await until("three bars on both sides", async () => (await page.getByTestId("review-pdf-bar").count()) === 3 && (await page.getByTestId("review-sheet-bar").count()) === 3);
    await press();
    await page.getByText("2 places left to check").waitFor();
    if (/>dominant</.test(await textOf(songs[0]))) throw new Error("the chord is still there");
    await press();
    await page.getByText("3 places left to check").waitFor();
    await page.getByTestId("review-undo-saved").waitFor({ state: "detached" });
    const now = await sheetOf(songs[0]);
    const report = await reportOf(songs[0]);
    if (now.sheetReport.corrected || report.undo !== 0 || report.revision !== 6) throw new Error(JSON.stringify(report));
    const none = await call(admin, "POST", `/song-versions/${songs[0].id}/attachments/${now.id}/sheet-corrections/undo`, { revision: 6 });
    if (none.status !== 404) throw new Error(`answered ${none.status}`);
  });

  await step("the song is marked as checked, and the next one is a press away", async () => {
    await page.getByTestId("review-check").click();
    await page.getByTestId("review-checked").waitFor();
    if (!(await sheetOf(songs[0])).sheetReport.checked) throw new Error("not kept");
    await page.getByTestId("review-next-song").click();
    await page.getByRole("heading", { name: songs[1].title }).waitFor();
    await drawn();
    await page.getByText("1 place left to check").waitFor();
  });

  await step("a place found right, then to check again, then ignored", async () => {
    await page.getByTestId("review-right").click();
    await page.getByText("No place left to check.").waitFor();
    if ((await sheets()).toCheck !== 0) throw new Error("still in the songbook's list");
    await page.getByTestId("review-next-place").click();
    await page.getByText("Marked as right").waitFor();
    await page.getByTestId("review-again").click();
    await page.getByText("1 place left to check").waitFor();
    await page.getByTestId("review-ignore").click();
    await page.getByText("No place left to check.").waitFor();
    if ((await reportOf(songs[1])).places[0].mark !== "ignored") throw new Error("not kept");
  });

  await step("a bar added like another, one removed and the key signature changed, on both sides", async () => {
    await page.getByTestId("review-sheet-bar").nth(1).click();
    const bars = await page.getByTestId("review-sheet-bar").count();
    const shown = (count) => until(`${count} bars on both sides`, async () => (await page.getByTestId("review-sheet-bar").count()) === count && (await page.getByTestId("review-pdf-bar").count()) === count);
    const notes = () => page.getByTestId("editor-bar").first().getByTestId("editor-note").count();
    const before = await notes();
    await page.getByTestId("editor-copy-bar").click();
    await shown(bars + 1);
    await page.getByTestId("editor-bar").nth(1).getByText("Bar 3").waitFor();
    if ((await page.getByTestId("editor-bar").nth(1).getByTestId("editor-note").count()) !== before) throw new Error("not the same notes");
    // A bar on its own is what's removed.
    await page.getByTestId("review-sheet-bar").nth(2).click();
    await page.getByTestId("editor-remove-bar").getByText("Remove bar 3").waitFor();
    await page.getByTestId("editor-key").selectOption("-2");
    await page.getByTestId("editor-remove-bar").click();
    await shown(bars);
    await page.screenshot({ path: `${SP}/sheet-review-bars.png` });
    await page.getByTestId("review-undo").click();
    await shown(bars + 1);
    await page.getByTestId("review-undo").click();
    await page.getByTestId("review-undo").click();
    await shown(bars);
    await page.getByText(/not saved/).waitFor({ state: "detached" });
  });

  await step("any bar pressed can be corrected; leaving without saving asks first", async () => {
    await page.getByTestId("review-sheet-bar").nth(1).click();
    await typed("Verse 1 under note 1, bar 2").fill("they");
    await typed("Verse 1 under note 1, bar 2").press("Enter");
    await page.getByText("1 correction not saved").waitFor();
    await page.getByRole("link", { name: "Back to the song" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Keep editing" }).click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    await page.getByText("1 correction not saved").waitFor();
  });

  await step("someone else's corrections aren't written over", async () => {
    const { id } = await sheetOf(songs[1]);
    await api(admin, "POST", `/song-versions/${songs[1].id}/attachments/${id}/sheet-corrections`, { revision: 0, edits: [{ do: "rest", part: 0, bar: 0, note: 0 }] });
    await page.getByTestId("review-save").click();
    await page.getByTestId("review-error").waitFor();
    if (/>they</.test(await textOf(songs[1]))) throw new Error("written over");
    const now = await sheetOf(songs[1]);
    const late = await call(admin, "POST", `/song-versions/${songs[1].id}/attachments/${now.id}/sheet-corrections`, { revision: 0, edits: [{ do: "rest", part: 0, bar: 0, note: 1 }] });
    if (late.status !== 409) throw new Error(`answered ${late.status}`);
  });

  await step("a correction that can't be made is refused, and only who may change the song makes one", async () => {
    const now = await sheetOf(songs[1]);
    const address = `/song-versions/${songs[1].id}/attachments/${now.id}`;
    const bad = await call(admin, "POST", `${address}/sheet-corrections`, { revision: 1, edits: [{ do: "words", part: 0, bar: 99, note: 0, verse: "1", text: "x" }] });
    if (bad.status !== 400) throw new Error(`answered ${bad.status}`);
    for (const [method, path, body] of [["POST", "sheet-corrections", { revision: 1, edits: [{ do: "rest", part: 0, bar: 0, note: 1 }] }], ["PATCH", "sheet-report", { checked: true }]]) {
      const refused = await call(other, method, `${address}/${path}`, body);
      if (![403, 404].includes(refused.status)) throw new Error(`${path} answered ${refused.status}`);
    }
  });

  await step("on a phone, one side at a time, without a sideways scroll", async () => {
    const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
    await signIn(phone, admin);
    await phone.goto(`${WEB}/library/${songs[1].id}/sheet-review/${(await sheetOf(songs[1])).id}`);
    await phone.getByTestId("review-pdf").waitFor();
    if (await phone.getByTestId("review-sheet").isVisible()) throw new Error("both sides shown");
    await phone.getByTestId("review-side-sheet").click();
    await phone.locator('[data-testid="review-sheet"][data-state="drawn"]').waitFor();
    if (await phone.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) throw new Error("scrolls sideways");
    await phone.screenshot({ path: `${SP}/sheet-review-phone.png`, fullPage: true });
  });
} finally {
  await browser.close();
}
finish();

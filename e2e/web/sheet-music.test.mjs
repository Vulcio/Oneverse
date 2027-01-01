// The Sheet music view (issue #1043): a song's MusicXML file read by core and drawn on its page - four voices on two
// staves, in the key it's played in, for the voices, the instrument and the verse someone chose - with the bar the
// metronome has reached lit, once per verse, and its notes played with it (issue #1044). Live shows it too, and only where the feature is open. The score is the
// shared cases' home-made hymn (packages/core/conformance/sheet-music.json). Screenshots go to e2e/.artifacts.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { API, SP, WEB, api, chooseView, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";

/** Some seconds of silence, as a WAV (8 kHz, 16-bit, mono). */
function wav(seconds, rate = 8000) {
  const buffer = Buffer.alloc(44 + seconds * rate * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + seconds * rate * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(seconds * rate * 2, 40);
  return buffer;
}

let page;
const step = stepper(() => page);
const cases = JSON.parse(readFileSync(new URL("../../packages/core/conformance/sheet-music.json", import.meta.url), "utf8")).functions;
const hymn = cases.readSheetMusic.cases[0].args[0];

const admin = await user("Sheet admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const me = await user("Sheet reader");
const makeSong = (title) => api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], content: "[G]Happy [D]day\n", contentFormat: "CHORDPRO", key: "G", tempo: 200, timeSignature: "3/4" });
const attach = async (songId, name, text, owner = me) => {
  const form = new FormData();
  form.append("type", "MUSICXML");
  form.append("file", new Blob([text]), name);
  const response = await fetch(`${API}/song-versions/${songId}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${owner.bearer}` }, body: form });
  if (!response.ok) throw new Error(`attach: ${response.status} ${await response.text()}`);
};
const song = await makeSong("Sheet hymn");
await attach(song.id, "Hymn.musicxml", hymn);
const plain = await makeSong("Sheet none");
// Sheet music with verses and a chorus, in G, on a song in B flat without a chart (issue #1045).
const verses = cases.sheetMusicChart.cases[0].args[0];
const chartless = await api(me, "POST", "/song-versions", { title: `Sheet chartless ${stamp}`, language: "en", artists: ["Someone"], content: "", contentFormat: "CHORDPRO", key: "Bb" });
await attach(chartless.id, "Bells.musicxml", verses);
const worded = await api(me, "POST", "/song-versions", { title: `Sheet worded ${stamp}`, language: "en", artists: ["Someone"], content: "Chorus\nRing the bells again -\nRing them loud & long!\n\nVerse 1\nMorning-light comes 'round,\nBirds sing out.\nAnd a line of our own\n", contentFormat: "RAW_TEXT", key: "G" });
await attach(worded.id, "Bells.musicxml", verses);
// A recording of it that isn't sung as written: two bars before, the second verse, a bar of nothing, the first verse. Three beats a bar of 0.6 s.
const recorded = await api(me, "POST", "/song-versions", { title: `Sheet recorded ${stamp}`, language: "en", artists: ["Someone"], content: "{start_of_verse}\n[G]One happy day sung\n{end_of_verse}\n\n{start_of_verse}\n[G]Two days\n{end_of_verse}\n", contentFormat: "CHORDPRO", key: "G", tempo: 100, timeSignature: "3/4" });
await attach(recorded.id, "Hymn.musicxml", hymn);
const stem = new FormData();
stem.append("type", "AUDIO");
stem.append("stemPart", "DRUMS");
stem.append("file", new Blob([wav(16)], { type: "audio/wav" }), "Drums.wav");
const drums = await (await fetch(`${API}/song-versions/${recorded.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: stem })).json();
await api(me, "PATCH", `/song-versions/${recorded.id}/attachments/${drums.id}`, { recordingTempo: 100, recordingFirstBeat: 0.6, recordingTimeSignature: "3/4" });
const beats = Array.from({ length: 24 }, (_, index) => Math.round((0.6 + index * 0.6) * 10) / 10);
sql(`update "Attachment" set "recordingBeats" = '{${beats.join(",")}}', "recordingDownbeats" = '{${beats.filter((_, index) => index % 3 === 0).join(",")}}' where id = '${drums.id}'`);
const [first, second] = (await api(me, "GET", `/song-versions/${recorded.id}`)).documentJson.sections.map((section) => section.id);
const broken = await makeSong("Sheet broken");
await attach(broken.id, "Broken.musicxml", "<html>not a score</html>");

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page, me);
  await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  const sheet = page.getByTestId("sheet-page");
  const drawn = () => page.locator('[data-testid="sheet-page"][data-state="drawn"]').waitFor();
  /** The words and chord symbols on the sheet: what's text in the drawing. */
  const has = (words, there = true) =>
    page.waitForFunction(([words, there]) => [...document.querySelectorAll('[data-testid="sheet-page"] svg text')].some((text) => text.textContent.trim() === words) === there, [words, there], { timeout: 10_000 });
  const staves = () => page.evaluate(() => document.querySelectorAll('[data-testid="sheet-page"] svg .vf-stave').length);
  const options = async (choose) => {
    await page.getByTestId("sheet-options").click();
    await choose();
    await page.keyboard.press("Escape");
  };

  await step("a song without a MusicXML file has no Sheet music view", async () => {
    await page.goto(`${WEB}/library/${plain.id}`);
    await page.getByTestId("song-chart").waitFor();
    if (await page.getByTestId("chart-view-sheet").count()) throw new Error("the view is offered");
  });

  await step("four voices on two staves, with their words and chords, inside a phone's width", async () => {
    await page.goto(`${WEB}/library/${song.id}`);
    await chooseView(page, "sheet");
    await drawn();
    await has("G");
    await has("days");
    if ((await sheet.getAttribute("data-bars")) !== "3") throw new Error(`${await sheet.getAttribute("data-bars")} bars`);
    // Three bars, on two staves.
    if ((await staves()) !== 6) throw new Error(`${await staves()} bars of a staff`);
    if (JSON.stringify(await page.getByTestId("sheet-voice").allInnerTexts()) !== JSON.stringify(["Soprano", "Alto", "Ténor", "Basse"])) throw new Error("the voices aren't named");
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("the page scrolls sideways");
    if (await page.getByTestId("bars-row").count()) throw new Error("the bars row shows over it");
    await page.screenshot({ path: `${SP}/sheet-music.png` });
  });

  await step("in the key it's practised in", async () => {
    await page.getByTestId("practice-key-up").click();
    await page.getByTestId("practice-key-up").click();
    await has("A");
    await page.getByTestId("practice-key-down").click();
    await page.getByTestId("practice-key-down").click();
    await has("A", false);
  });

  await step("the tenor for a clarinet: its key, the words with it, kept for the next visit", async () => {
    for (const voice of ["Soprano", "Alto", "Basse"]) await page.getByTestId("sheet-voice").filter({ hasText: voice }).click();
    if (!(await page.getByTestId("sheet-voice").filter({ hasText: "Ténor" }).isDisabled())) throw new Error("the last voice can be hidden");
    await options(() => page.getByTestId("sheet-instrument").selectOption("CLARINET"));
    await has("A");
    await has("days");
    if ((await staves()) !== 3) throw new Error(`${await staves()} bars of a staff`);
    if (!/same key as everyone/.test(await page.getByTestId("sheet-notice").innerText())) throw new Error(await page.getByTestId("sheet-notice").innerText());
    await page.reload();
    await drawn();
    await has("A");
    if ((await page.locator('[data-testid="sheet-voice"][aria-pressed="true"]').allInnerTexts()).join() !== "Ténor") throw new Error("the voice isn't kept");
    await page.screenshot({ path: `${SP}/sheet-music-clarinet.png` });
  });

  await step("the bass for a flute goes up, and says so", async () => {
    await page.getByTestId("sheet-voice").filter({ hasText: "Basse" }).click();
    await page.getByTestId("sheet-voice").filter({ hasText: "Ténor" }).click();
    await options(() => page.getByTestId("sheet-instrument").selectOption("FLUTE"));
    await page.getByText("Basse is 2 octaves higher.").waitFor();
    await options(() => page.getByTestId("sheet-instrument").selectOption(""));
    await page.getByTestId("sheet-notice").waitFor({ state: "detached" });
    for (const voice of ["Soprano", "Alto", "Ténor"]) await page.getByTestId("sheet-voice").filter({ hasText: voice }).click();
  });

  await step("one verse at a time", async () => {
    await options(() => page.getByTestId("sheet-verse").selectOption("2"));
    await has("day", false);
    await has("days");
    await options(() => page.getByTestId("sheet-verse").selectOption("sung"));
    await has("day");
    await has("days", false);
  });

  await step("with the metronome, the bar being played is lit, and the second time through shows the second verse", async () => {
    await page.getByTestId("practice-metronome").click();
    const now = page.getByTestId("sheet-now");
    await now.waitFor();
    await page.locator('[data-testid="sheet-now"][data-pass="2"]').waitFor({ timeout: 10_000 });
    await has("days");
    await has("day", false);
    // After the third time through, nothing's lit.
    await now.waitFor({ state: "hidden", timeout: 15_000 });
    await page.getByTestId("practice-metronome").click();
    await options(() => page.getByTestId("sheet-verse").selectOption(""));
  });

  /** The sheet's notes placed on the audio clock, and the clicks. */
  const probe = () => page.evaluate(() => ({ notes: window.songverseMetronome.band.filter((note) => note.voices), clicks: window.songverseMetronome.clicks }));
  const clear = () => page.evaluate(() => {
    if (window.songverseMetronome) window.songverseMetronome.band.length = window.songverseMetronome.clicks.length = 0;
  });
  const near = (a, b) => Math.abs(a - b) < 0.002;

  await step("Play: every voice's notes, each on its beat of the click, the tied and the repeated ones too", async () => {
    await clear();
    await page.getByTestId("sheet-play").click();
    await page.getByTestId("sheet-now").waitFor();
    await page.waitForFunction(() => window.songverseMetronome.band.filter((note) => note.voices?.includes("4") && note.midi === 43).length === 2, null, { timeout: 15_000 });
    const { notes, clicks } = await probe();
    // Without a count-in, the note before the first bar has a bar of its own to be in.
    const start = notes.find((note) => note.midi === 71);
    const first = clicks.find((click) => click.beat === 0 && near(click.time, start.time));
    if (!first) throw new Error("no click on the first bar's first beat");
    const together = notes.filter((note) => near(note.time, first.time)).map((note) => note.midi).sort((a, b) => a - b);
    if (together.join() !== "55,62,67,71") throw new Error(`on the first beat: ${together}`);
    if (!notes.some((note) => note.midi === 74 && near(note.time, clicks.find((click) => click.position === first.position - 1).time))) throw new Error("the note before the first bar isn't on the beat before");
    const stray = notes.filter((note) => Number.isInteger(note.position) && clicks.some((click) => click.position === note.position) && !clicks.some((click) => near(click.time, note.time)));
    if (stray.length) throw new Error(`off the beat: ${JSON.stringify(stray)}`);
  });

  await step("another key as it plays: the notes follow", async () => {
    await clear();
    await page.getByTestId("practice-key-up").click();
    await page.waitForFunction(() => window.songverseMetronome.band.some((note) => note.voices?.includes("4") && [44, 51, 56].includes(note.midi)), null, { timeout: 10_000 });
    await page.getByTestId("practice-key-down").click();
  });

  await step("it stops at the end, the click with it", async () => {
    await page.getByTestId("sheet-play").filter({ hasText: "Play" }).waitFor({ timeout: 15_000 });
    await page.getByTestId("sheet-now").waitFor({ state: "hidden" });
  });

  await step("a voice made silent, kept for the next visit", async () => {
    await page.getByTestId("sheet-volumes").click();
    await page.getByRole("button", { name: "Mute Basse" }).click();
    await page.screenshot({ path: `${SP}/sheet-music-volumes.png` });
    await page.keyboard.press("Escape");
    await page.reload();
    await drawn();
    await page.getByTestId("sheet-volumes").click();
    if ((await page.getByRole("slider", { name: "Basse" }).inputValue()) !== "0") throw new Error("the volume isn't kept");
    if ((await page.getByRole("slider", { name: "Alto" }).inputValue()) !== "100") throw new Error("another voice changed");
    await page.keyboard.press("Escape");
  });

  const lit = (bar, pass) => page.locator(`[data-testid="sheet-now"][data-bar="${bar}"]${pass ? `[data-pass="${pass}"]` : ""}:not([hidden])`).waitFor({ timeout: 8_000 });
  // The middle of a bar's note on the sheet, by how far right it is: the last bar's, or one before it.
  const noteFromRight = async (nth) => {
    const notes = await sheet.locator(".vf-stavenote").evaluateAll((all) => all.map((note) => note.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })));
    const across = [...new Set(notes.map(({ x }) => Math.round(x / 8)))].sort((a, b) => b - a);
    return notes.find(({ x }) => Math.round(x / 8) === across[nth]);
  };
  const tap = async (nth) => {
    const { x, y } = await noteFromRight(nth);
    await page.mouse.click(x, y);
  };

  await step("Loop bars: the last bar goes round and round, its notes and the click with it, until told to go on", async () => {
    await clear();
    await page.getByTestId("sheet-loop").click();
    await page.getByTestId("sheet-loop-bar").getByText("Tap the first bar to loop").waitFor();
    await tap(0);
    await page.getByTestId("sheet-loop-bar").getByText("now tap the last bar").waitFor();
    await tap(0);
    await page.getByTestId("sheet-loop-bar").getByText("Looping bars 2–2").waitFor();
    await page.screenshot({ path: `${SP}/sheet-music-loop.png` });
    await page.waitForFunction(() => window.songverseMetronome?.band.filter((note) => note.midi === 43).length >= 4, null, { timeout: 15_000 });
    const { notes, clicks } = await probe();
    const lows = notes.filter((note) => note.midi === 43);
    if (lows.some((note, index) => index && Math.abs(note.position - lows[index - 1].position - 3) > 1e-6)) throw new Error(`not every three beats: ${lows.map((note) => note.position)}`);
    if (notes.some((note) => note.bar !== 2)) throw new Error("another bar's notes");
    if (lows.some((note) => !clicks.some((click) => click.beat === 0 && near(click.time, note.time)))) throw new Error("the click's first beat isn't the bar's");
    await lit(3);
    await page.getByTestId("sheet-loop-stop").click();
    await page.getByTestId("sheet-loop-bar").waitFor({ state: "hidden" });
    // On into the next verse, or to the end.
    await page.waitForFunction(() => document.querySelector('[data-testid="sheet-now"]').dataset.bar !== "3" || document.querySelector('[data-testid="sheet-now"]').hidden, null, { timeout: 10_000 });
    await page.getByTestId("sheet-play").filter({ hasText: "Play" }).waitFor({ timeout: 15_000 });
  });

  await step("a bar tapped plays from there; another view stops it", async () => {
    const notes = await sheet.locator(".vf-stavenote").evaluateAll((all) => all.map((note) => note.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })));
    // The furthest right is the last bar's.
    const last = notes.sort((a, b) => b.x - a.x)[0];
    await page.mouse.click(last.x, last.y);
    await page.locator('[data-testid="sheet-now"][data-bar="3"][data-pass="1"]').waitFor({ timeout: 5_000 });
    const [first] = (await probe()).notes;
    if (![43, 59, 62, 67].includes(first.midi)) throw new Error(`starts on ${first.midi}`);
    await chooseView(page, "chart");
    await page.waitForFunction(() => document.querySelector('[data-testid="practice-metronome"]').getAttribute("aria-pressed") === "false");
    await chooseView(page, "sheet");
    await drawn();
  });

  const stems = () => page.getByTestId("stem-player");

  await step("a recording whose sections aren't placed isn't followed, and the page says so", async () => {
    await page.goto(`${WEB}/library/${recorded.id}`);
    await chooseView(page, "sheet");
    await drawn();
    await page.locator('[data-testid="stem-player"][data-state="ready"]').waitFor({ timeout: 20_000 });
    await stems().getByRole("button", { name: "Play", exact: true }).click();
    await page.getByTestId("sheet-unfollowed").waitFor();
    if (await page.getByTestId("sheet-now").isVisible()) throw new Error("a bar is lit");
  });

  await step("with its sections placed, the sheet follows the order it's sung in", async () => {
    await api(me, "PATCH", `/song-versions/${recorded.id}/attachments/${drums.id}`, { cuePoints: [{ at: 4.1, sectionId: second }, { at: 9.6, sectionId: first }] });
    await page.reload();
    await drawn();
    await page.locator('[data-testid="stem-player"][data-state="ready"]').waitFor({ timeout: 20_000 });
    await stems().getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForTimeout(1_500);
    if (await page.getByTestId("sheet-now").isVisible()) throw new Error("a bar is lit before the first section");
    await lit(2, 2);
    await lit(3, 2);
    await lit(2, 1);
    if (await page.getByTestId("sheet-unfollowed").count()) throw new Error("it says it can't follow");
    await page.screenshot({ path: `${SP}/sheet-music-recording.png` });
  });

  await step("a bar tapped takes the recording there", async () => {
    const notes = await sheet.locator(".vf-stavenote").evaluateAll((all) => all.map((note) => note.getBoundingClientRect()).map(({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 })));
    const last = notes.sort((a, b) => b.x - a.x)[0];
    await page.mouse.click(last.x, last.y);
    await lit(3, 1);
    await page.getByTestId("sheet-play").click();
    await stems().getByRole("button", { name: "Play", exact: true }).waitFor();
    await page.getByTestId("sheet-play").click();
  });

  await step("Live shows it too", async () => {
    await page.goto(`${WEB}/library/${song.id}/live`);
    await drawn();
    await has("days");
    if (await page.getByTestId("sheet-play").count()) throw new Error("Live plays it");
    await page.screenshot({ path: `${SP}/sheet-music-live.png` });
  });

  /** What Songverse shows around the music. */
  const around = () => page.locator("header:visible, [data-testid=chart-view]:visible, [data-testid=sheet-voice]:visible").count();
  const leave = page.getByTestId("pdf-leave-full-screen");
  const inverted = () => sheet.getByRole("img", { name: /^Sheet music/ }).evaluate((drawing) => getComputedStyle(drawing).filter.includes("invert"));
  const paper = () => page.locator("[data-sheet-paper]").evaluate((element) => getComputedStyle(element).backgroundColor);

  await step("full screen in Live: the music and its title, light in the dark, and back (issue #1095)", async () => {
    if (!(await inverted())) throw new Error("black notes in the dark");
    await page.getByTestId("pdf-full-screen").click();
    await leave.waitFor();
    if (await around()) throw new Error("Songverse still there");
    if ((await page.getByTestId("sheet-full-screen-title").innerText()).trim() !== song.title) throw new Error("the song isn't named");
    await page.getByTestId("sheet-full-screen-paper").click();
    await page.locator('[data-sheet-paper="light"]').waitFor();
    if ((await inverted()) || (await paper()) !== "rgb(255, 255, 255)") throw new Error(`not black on white: ${await paper()}`);
    await page.screenshot({ path: `${SP}/sheet-music-full-screen-live.png` });
    await leave.click();
    await leave.waitFor({ state: "detached" });
    if (!(await around())) throw new Error("Songverse isn't back");
  });

  await step("full screen in Practice: light there too, played from there, left with Escape; dark again", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    await page.goto(`${WEB}/library/${song.id}`);
    await drawn();
    await page.locator('[data-sheet-paper="light"]').waitFor();
    await page.getByTestId("pdf-full-screen").click();
    await leave.waitFor();
    if (await around()) throw new Error("Songverse still there");
    if (await page.getByTestId("pdf-reading").count()) throw new Error("a PDF's page turning is offered");
    await page.getByTestId("sheet-full-screen-play").click();
    await page.getByTestId("sheet-now").waitFor();
    await page.screenshot({ path: `${SP}/sheet-music-full-screen.png` });
    await page.getByTestId("sheet-full-screen-play").click();
    await page.keyboard.press("Escape");
    await leave.waitFor({ state: "detached" });
    await page.getByTestId("sheet-paper-switch").click();
    await page.locator('[data-sheet-paper="dark"]').waitFor();
    if (!(await inverted())) throw new Error("black on black");
    await page.screenshot({ path: `${SP}/sheet-music-dark.png` });
  });

  await step("its chords in do ré mi, whatever the charts say, then as they say", async () => {
    await options(() => page.getByTestId("sheet-chord-names").selectOption("SOLFEGE"));
    await has("Sol");
    await has("G", false);
    await page.reload();
    await drawn();
    await has("Sol");
    await options(() => page.getByTestId("sheet-chord-names").selectOption(""));
    await has("G");
  });

  await step("full screen keeps the line being read, there and back", async () => {
    await page.setViewportSize({ width: 390, height: 520 });
    await page.goto(`${WEB}/library/${chartless.id}`);
    await chooseView(page, "sheet");
    await drawn();
    // Bigger, for more lines than the screen shows.
    for (let size = 0; size < 4; size++) await page.getByTestId("chart-bigger").click();
    /** The first bar whose staff is whole under what's over the music. */
    const firstBar = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="sheet-page"] svg .vf-stave')].findIndex((stave) => stave.getBoundingClientRect().top >= 56));
    // To the sheet's first lines, then past them.
    for (let turn = 0; turn < 2; turn++) {
      await page.keyboard.press("PageDown");
      await page.waitForTimeout(900);
    }
    const read = await firstBar();
    if (read < 1) throw new Error(`the page isn't turned: bar ${read}`);
    await page.getByTestId("pdf-full-screen").evaluate((button) => button.click());
    await leave.waitFor();
    await page.waitForTimeout(700);
    if ((await firstBar()) !== read) throw new Error(`bar ${await firstBar()}, not ${read}`);
    await leave.click();
    await page.waitForTimeout(700);
    if ((await firstBar()) !== read) throw new Error(`back: bar ${await firstBar()}, not ${read}`);
    for (let size = 0; size < 4; size++) await page.getByTestId("chart-smaller").click();
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await step("Loop bars with the recording: it goes over them", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    await page.goto(`${WEB}/library/${recorded.id}`);
    await drawn();
    await page.locator('[data-testid="stem-player"][data-state="ready"]').waitFor({ timeout: 20_000 });
    await stems().getByRole("button", { name: "Play", exact: true }).click();
    await lit(2, 2);
    await page.getByTestId("sheet-loop").click();
    await tap(0);
    await tap(0);
    await page.getByTestId("sheet-loop-bar").getByText("Looping bars 2–2").waitFor();
    // Longer than the bar lasts, twice: still there.
    await page.waitForTimeout(4_500);
    await lit(3, 2);
    await page.getByTestId("sheet-loop-stop").click();
    await page.getByTestId("sheet-loop-bar").waitFor({ state: "hidden" });
  });

  await step("the bar lit is brought into view as the recording plays", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    const size = page.viewportSize();
    await page.setViewportSize({ width: size.width, height: 480 });
    await page.goto(`${WEB}/library/${recorded.id}`);
    await drawn();
    await page.locator('[data-testid="stem-player"][data-state="ready"]').waitFor({ timeout: 20_000 });
    // The page comes back to where it was left by the step before.
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForFunction(() => scrollY === 0);
    await stems().getByRole("button", { name: "Play", exact: true }).click();
    await page.waitForFunction(() => {
      const lit = document.querySelector('[data-testid="sheet-now"]:not([hidden])')?.getBoundingClientRect();
      return scrollY > 0 && lit && lit.top >= 0 && lit.top < innerHeight / 2;
    }, null, { timeout: 8_000 });
    await page.setViewportSize(size);
  });

  await step("the recording goes on into Live, the sheet with it", async () => {
    // Live, visited just before, is a mode of its own.
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    await page.goto(`${WEB}/library/${recorded.id}`);
    await drawn();
    await page.locator('[data-testid="stem-player"][data-state="ready"]').waitFor({ timeout: 20_000 });
    await stems().getByRole("button", { name: "Play", exact: true }).click();
    await page.getByTestId("practice-more").click();
    await page.getByTestId("practice-menu-live").click();
    await page.getByTestId("live-view").waitFor();
    await lit(2, 2);
  });

  // Someone who plays the trumpet and reads chords in solfège, on a device of their own.
  const player = await user("Sheet trumpet");
  await api(player, "PATCH", "/users/me", { instruments: ["TRUMPET"], chordNotation: "SOLFEGE" });
  const theirs = await api(player, "POST", "/song-versions", { title: `Sheet for trumpet ${stamp}`, language: "en", artists: ["Someone"], content: "[G]Happy [D]day\n", contentFormat: "CHORDPRO", key: "G" });
  await attach(theirs.id, "Hymn.musicxml", hymn, player);
  const mine = page;

  await step("someone who plays the trumpet has it written for one, with chords as they read them", async () => {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    // Its print dialog, opened and not closed.
    await context.addInitScript(() => {
      window.print = () => void (window.printed = (window.printed ?? 0) + 1);
    });
    page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await signIn(page, player);
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
    await page.goto(`${WEB}/library/${theirs.id}`);
    await chooseView(page, "sheet");
    await drawn();
    await page.getByTestId("sheet-options").getByText("Trumpet (B♭)").waitFor();
    // In G, written in A for them.
    await has("La");
  });

  await step("printed as shown: on paper, with its title, credits and instrument", async () => {
    await page.getByTestId("sheet-print").click();
    await page.waitForFunction(() => window.printed === 1);
    const pages = page.getByTestId("sheet-print-pages");
    const text = await pages.locator("svg text").allTextContents();
    for (const words of [theirs.title, "Someone", "Trumpet (B♭)", "La"]) if (!text.some((one) => one.trim() === words)) throw new Error(`"${words}" isn't printed: ${text.join(" | ")}`);
    const size = await pages.locator("svg").first().evaluate((svg) => [svg.width.baseVal.value, svg.height.baseVal.value].map(Math.round).join("x"));
    // The browser speaks American English: Letter.
    if (size !== "816x1056") throw new Error(`the page is ${size}`);
    const drawnPages = await pages.locator("svg").count();
    const pdf = await page.pdf({ path: `${SP}/sheet-music-print.pdf`, preferCSSPageSize: true });
    const printed = pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length;
    if (printed !== drawnPages) throw new Error(`${printed} pages printed, ${drawnPages} drawn`);
    // Printed, as when the dialog closes: gone from the page.
    await pages.waitFor({ state: "detached" });
  });

  await step("down for the piano on a set's date, they have the voices as written; chords as numbers count from its key", async () => {
    const team = await api(player, "POST", "/teams", { name: `Sheet team ${stamp}` });
    const date = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    const event = await api(player, "POST", `/teams/${team.id}/events`, { title: "Sunday", date, timeZone: "UTC", withSet: true, startTime: "10:00", parts: [{ part: "PIANO", count: 1 }] });
    await api(player, "POST", `/teams/${team.id}/events/${event.id}/dates/${date}/lineup`, { userId: player.id, part: "PIANO", accepted: true });
    const { setlistId } = await api(player, "POST", `/teams/${team.id}/events/${event.id}/dates/${date}/set`);
    const { items } = await api(player, "POST", `/setlists/${setlistId}/items`, { songVersionId: theirs.id, teamAccess: "share" });
    await page.goto(`${WEB}/sets/${setlistId}/songs/${items[0].id}`);
    await chooseView(page, "sheet");
    await drawn();
    await has("Sol");
    await page.getByTestId("sheet-options").getByText("Options").waitFor();
    await api(player, "PATCH", "/users/me", { chordNotation: "NASHVILLE" });
    await page.goto(`${WEB}/library/${theirs.id}`);
    await drawn();
    // A bar is numbered too: the chord is the only other one.
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="sheet-page"] svg .osmd-chord-symbol')].some((chord) => chord.textContent.trim() === "1"));
  });
  await page.context().close();
  page = mine;

  /** A song's sections as saved: their kind, and their first line with its chords. */
  const saved = async (id) => {
    const { documentJson } = await api(me, "GET", `/song-versions/${id}`);
    return JSON.stringify([documentJson.defaults.key, documentJson.defaults.tempo, documentJson.defaults.timeSignature, documentJson.flow.length, ...documentJson.sections.map(({ type, lines }) => `${type}: ${lines[0].text} (${lines[0].chords.map((chord) => chord.raw).join(" ")})`)]);
  };
  await step("a song with no chart has one made from its sheet music, in its key, looked over first", async () => {
    await page.evaluate(() => localStorage.setItem("songverse.mode", "edit"));
    await page.goto(`${WEB}/library/${chartless.id}?tab=editor`);
    await page.getByTestId("chart-from-sheet-make").click();
    const dialog = page.getByTestId("replace-chart");
    await dialog.locator('[data-testid="pdf-state"][data-state="read"]').waitFor();
    await dialog.getByText("Taken from the file: Tempo (BPM), Time signature.").waitFor();
    const text = await dialog.locator("#song-content").inputValue();
    if (!text.startsWith("Verse 1\n[|][Bb]Morning light [|][F/A]comes [Gm]round,")) throw new Error(text);
    if (await dialog.getByText("Also keep this file under Files").count()) throw new Error("it asks about keeping the song's own file");
    await page.screenshot({ path: `${SP}/sheet-chart.png` });
    await page.getByTestId("replace-chart-confirm").click();
    await page.getByTestId("chart-from-sheet").waitFor({ state: "detached" });
    await page.locator('button[type="submit"]:visible').first().click();
    await page.getByText("All changes saved").first().waitFor();
    const now = await saved(chartless.id);
    if (now !== JSON.stringify(["Bb", 96, { numerator: 3, denominator: 4 }, 4, "verse: Morning light comes round, (Bb F/A Gm)", "chorus: Ring the bells again, (Bb F Bb)", "verse: Evening falls on down, (Bb F/A Gm)"])) throw new Error(now);
    // Already the song's own file: not added again.
    if ((await api(me, "GET", `/song-versions/${chartless.id}/attachments`)).length !== 1) throw new Error("the file is there twice");
  });

  await step("a new song from a MusicXML file: its chart, key and tempo, the file kept as its sheet music", async () => {
    await page.goto(`${WEB}/library/new`);
    await page.getByTestId("source-file-input").setInputFiles({ name: "Ring the bells.musicxml", mimeType: "application/octet-stream", buffer: Buffer.from(verses) });
    await page.getByTestId("file-details-filled").waitFor();
    await page.locator('button[type="submit"]:visible').first().click();
    await page.waitForURL(/\/library\/(?!new)[^/]+/);
    const id = new URL(page.url()).pathname.split("/").pop();
    const now = await saved(id);
    if (!now.startsWith('["G",96,{"numerator":3,"denominator":4},4,"verse: Morning light')) throw new Error(now);
    if ((await api(me, "GET", `/song-versions/${id}/attachments`))[0]?.type !== "MUSICXML") throw new Error("the file isn't kept");
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  });

  await step("a song with words and no chords keeps them as they are, with the sheet's chords and bars", async () => {
    const before = (await api(me, "GET", `/song-versions/${worded.id}`)).documentJson;
    await page.evaluate(() => localStorage.setItem("songverse.mode", "edit"));
    await page.goto(`${WEB}/library/${worded.id}?tab=editor`);
    await page.getByText("This song has sheet music, and no chords yet.").waitFor();
    await page.getByTestId("chart-from-sheet-make").click();
    const dialog = page.getByTestId("replace-chart");
    const result = dialog.getByTestId("sheet-lyrics-result");
    await result.waitFor();
    // What the two don't share, before anything changes.
    const said = await result.innerText();
    for (const one of ["1 line of the lyrics isn't on the sheet", "And a line of our own", "2 lines of the sheet aren't in the lyrics", "Evening falls on down,"]) if (!said.includes(one)) throw new Error(said);
    await page.screenshot({ path: `${SP}/sheet-lyrics.png`, animations: "disabled" });
    // Or the sheet's own words.
    const text = dialog.locator("#song-content");
    await dialog.getByTestId("sheet-lyrics-keep").uncheck();
    if (!(await text.inputValue()).startsWith("Verse 1\n[|][G]Morning light")) throw new Error(await text.inputValue());
    await dialog.getByTestId("sheet-lyrics-keep").check();
    await page.getByTestId("replace-chart-confirm").click();
    await page.getByTestId("chart-from-sheet").waitFor({ state: "detached" });
    await page.locator('button[type="submit"]:visible').first().click();
    await page.getByText("All changes saved").first().waitFor();
    const after = (await api(me, "GET", `/song-versions/${worded.id}`)).documentJson;
    const words = (song) => JSON.stringify([song.flow.map((item) => item.sectionId), song.sections.map((section) => [section.id, section.type, section.lines.map((line) => [line.id, line.text])])]);
    if (words(after) !== words(before)) throw new Error(`${words(before)}\n${words(after)}`);
    const chords = after.sections.map((section) => `${section.rhythm?.bars.length}: ${section.lines.map((line) => line.chords.map((chord) => `${chord.at}${chord.raw}`).join(" ")).join(" / ")}`);
    if (chords.join("\n") !== "4: 0G 15D 16G / 0C 15D 17G\n4: 0G 14D/F# 20Em / 0C / ") throw new Error(chords.join("\n"));
  });

  await step("a new song from a MusicXML file takes the lyrics pasted for it", async () => {
    await page.goto(`${WEB}/library/new`);
    await page.getByTestId("source-file-input").setInputFiles({ name: "Ring the bells.musicxml", mimeType: "application/octet-stream", buffer: Buffer.from(verses) });
    await page.getByTestId("file-details-filled").waitFor();
    const text = page.locator("#song-content");
    const sheets = await text.inputValue();
    await page.getByLabel("Lyrics as written (optional)").fill("Morning-light comes round,\nbirds sing out.\n\nRing the bells again,\nring them loud and long!\n\nEvening falls on down,\nstars shine out.");
    await page.getByText("Every line is on the sheet.").waitFor();
    const now = await text.inputValue();
    if (now !== "Verse 1\n[|][G]Morning-light [|][D/F#]comes [Em]round,\n[|][C]birds sing [|]out.\n\nChorus\n[|][G]Ring the bells [|][D]a[G]gain,\n[|][C]ring them loud [|][D]and [G]long!\n\nVerse 2\n[|][G]Evening falls [|][D/F#]on [Em]down,\n[|][C]stars shine [|]out.\n\nChorus") throw new Error(now);
    await page.getByLabel("Lyrics as written (optional)").fill("");
    if ((await text.inputValue()) !== sheets) throw new Error("the sheet's words aren't back");
    await page.evaluate(() => localStorage.setItem("songverse.mode", "practice"));
  });

  /** Where a bar of the first line, then the lines after, are on the screen: from the lit bar's height, as each is reached. */
  const reached = (lines) =>
    page.evaluate(
      (lines) =>
        new Promise((done) => {
          const seen = [];
          let at = "";
          requestAnimationFrame(function look() {
            const lit = document.querySelector('[data-testid="sheet-now"]');
            if (lit && !lit.hidden && lit.style.top !== at) {
              at = lit.style.top;
              const box = lit.getBoundingClientRect();
              seen.push({ top: box.top, bottom: box.bottom });
            }
            if (seen.length < lines) requestAnimationFrame(look);
            else done(seen);
          });
        }),
      lines,
    );
  await step("a page pedal turns whole lines of music, and back", async () => {
    await api(me, "PATCH", `/song-versions/${chartless.id}`, { tempo: 150 });
    await page.setViewportSize({ width: 390, height: 520 });
    await page.goto(`${WEB}/library/${chartless.id}`);
    await chooseView(page, "sheet");
    await drawn();
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForFunction(() => scrollY === 0);
    /** The page at rest, somewhere past or before `from`. */
    const settled = async (from, by) => {
      await page.waitForFunction(([from, by]) => (by > 0 ? scrollY > from : scrollY < from), [from, by]);
      return page.evaluate(() => new Promise((done) => {
        let last = -1;
        const timer = setInterval(() => {
          if (scrollY === last) {
            clearInterval(timer);
            done(scrollY);
          }
          last = scrollY;
        }, 150);
      }));
    };
    await page.keyboard.press("PageDown");
    const second = await settled(0, 1);
    // A line of music starts just under the header, none cut.
    const cut = await page.evaluate(() => [...document.querySelectorAll('[data-testid="sheet-page"] svg .vf-stave')].filter((stave) => {
      const { top, bottom } = stave.getBoundingClientRect();
      return top < 56 && bottom > 56;
    }).length);
    if (cut) throw new Error(`a line is cut in half at the top, at ${second}`);
    await page.keyboard.press("PageUp");
    await settled(second, -1);
  });

  await step("the pages turn ahead of the music: each line is on the screen as it's reached", async () => {
    // The pedal has the page for a few seconds.
    await page.waitForTimeout(4_100);
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByTestId("sheet-play").click();
    const lines = await reached(4);
    const dock = await page.evaluate(() => innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--stem-dock-height")) || 0));
    if (lines.some(({ top, bottom }, index) => index > 0 && (top < 50 || bottom > dock))) throw new Error(JSON.stringify({ lines, dock }));
    if (!(await page.evaluate(() => scrollY))) throw new Error("the page never turned");
    await page.getByTestId("sheet-play").click();
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await step("a file that isn't a score says so", async () => {
    await page.goto(`${WEB}/library/${broken.id}`);
    await chooseView(page, "sheet");
    await page.getByText("Broken.musicxml couldn't be read as sheet music.").waitFor();
  });

  await step("for admins only, the song shows its chart", async () => {
    await api(admin, "PUT", "/admin/features", { sheetMusic: "admins" });
    await page.goto(`${WEB}/library/${song.id}`);
    await page.getByTestId("song-chart").waitFor();
    if (await page.getByTestId("chart-view-sheet").count()) throw new Error("the view is offered");
  });

  await step("no errors on the page", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });
} finally {
  await api(admin, "PUT", "/admin/features", { sheetMusic: null });
  await browser.close();
}
finish();

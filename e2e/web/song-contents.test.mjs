// What each song has (issue #1102), in the Library: icons in the Contents column, under the title on a phone, on the home's cards; the Contents filter, kept in a smart list.
import { chromium } from "playwright";
import { API, SP, WEB, api, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Contents");
const song = (title, content) => api(me, "POST", "/song-versions", { title: `${title} ${stamp}`, language: "en", artists: ["Someone"], ...(content && { content }) });
const full = await song("Chorded", "[G]Happy [D]day\n");
const attach = async (type, name, text) => {
  const form = new FormData();
  form.append("type", type);
  form.append("file", new Blob([text], { type: type === "PDF" ? "application/pdf" : "application/xml" }), name);
  const response = await fetch(`${API}/song-versions/${full.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form });
  if (!response.ok) throw new Error(`attach ${name}: ${response.status} ${await response.text()}`);
};
await attach("PDF", "song.pdf", "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
await attach("MUSICXML", "song.musicxml", '<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1"><note><rest/><duration>4</duration></note></measure></part></score-partwise>');
await api(me, "POST", `/song-versions/${full.id}/references`, { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "Live" });
await song("Worded", "Only words\n");
await song("Bare");

const browser = await chromium.launch();
page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await signIn(page, me);
const row = (title) => page.getByTestId("library-song-row").filter({ hasText: `${title} ${stamp}` });
const icons = (scope) => scope.getByTestId("song-contents").filter({ visible: true });
const named = async (scope, name) => {
  const label = await icons(scope).getAttribute("aria-label");
  if (label !== name) throw new Error(`${label}, not ${name}`);
};

await step("a Contents column says what each song has", async () => {
  await page.goto(`${WEB}/library/songs?q=${stamp}`);
  await page.waitForLoadState("networkidle");
  await named(row("Chorded"), "Lyrics, Chords, PDF, Sheet music, Video");
  await named(row("Worded"), "Lyrics");
  await named(row("Bare"), "Nothing yet");
  await page.screenshot({ path: `${SP}/song-contents.png` });
});

await step("the Contents filter narrows the list, and a smart list keeps it", async () => {
  await page.getByTestId("library-contents-filter").selectOption("lyricsOnly");
  await page.waitForURL(/contents=lyricsOnly/);
  await row("Chorded").waitFor({ state: "detached" });
  if ((await page.getByTestId("library-song-row").count()) !== 1) throw new Error("not only the song with words alone");
  await page.getByRole("button", { name: "Save as a smart list" }).click();
  await page.getByTestId("smart-list-bar").getByRole("textbox").fill("Needs chords");
  await page.getByTestId("smart-list-bar").getByRole("button", { name: "Save" }).click();
  await page.waitForURL(/list=/);
  if (!/contents=lyricsOnly/.test(page.url())) throw new Error(page.url());
  await row("Worded").waitFor();
});

await step("on the home's cards, only what a song has", async () => {
  await page.goto(`${WEB}/library`);
  await page.waitForLoadState("networkidle");
  const card = (title) => page.getByTestId("shelf-newest").getByTestId("song-card").filter({ hasText: `${title} ${stamp}` });
  await named(card("Chorded"), "Lyrics, Chords, PDF, Sheet music, Video");
  if (await icons(card("Bare")).count()) throw new Error("icons on a song with nothing");
  await page.screenshot({ path: `${SP}/song-contents-cards.png` });
});

await step("on a phone, under the title; gone when the column is hidden", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${WEB}/library/songs?q=${stamp}`);
  await page.waitForLoadState("networkidle");
  await named(row("Chorded").locator("td").first(), "Lyrics, Chords, PDF, Sheet music, Video");
  await page.screenshot({ path: `${SP}/song-contents-phone.png` });
  await page.getByTestId("library-columns").click();
  await page.getByTestId("library-columns-list").locator('[data-column="contents"]').getByRole("checkbox").uncheck();
  await page.keyboard.press("Escape");
  await icons(row("Chorded")).waitFor({ state: "detached" });
});

await browser.close();
finish();

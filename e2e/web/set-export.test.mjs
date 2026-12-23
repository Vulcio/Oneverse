// Exporting a set (issue #34): from the set's page, Export > PDF makes one file - the running order first,
// then each item as picked: a song's chart in the set's key (chords over its words), a text, a passage, and
// a song changed to print its own PDF file, whose pages come in as they are. Print prints that same file.
// Export > ChordPro downloads a .zip with one ChordPro file per song, in the set's key. No page errors.
// A page opened before an update still exports, its code kept on the device; without it, it says to reload (issue #805).
import { strFromU8, unzipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "@pdfme/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { API, WEB, api, finish, signIn, sql, stamp, stepper, user } from "../lib/harness.mjs";
import { importBible } from "../lib/bibles.mjs";

// With this, a route also sees the service worker's own requests: the server's files can be "gone" for it too.
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = "1";
const { chromium } = await import("playwright");

let page;
const step = stepper(() => page);
const admin = await user("Export admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const abbreviation = `X${stamp % 10000}`;
const bible = await importBible(admin, `Export Bible ${stamp}`, abbreviation);
const leader = await user("Export leader");

const grace = await api(leader, "POST", "/song-versions", {
  title: `Amazing Grace ${stamp}`,
  language: "en",
  artists: ["John Newton"],
  key: "G",
  tempo: 80,
  timeSignature: "3/4",
  content:
    "{start_of_verse}\nA[G]mazing [G7]grace how [C]sweet the [G]sound\nThat [G]saved a wretch like [D]me\n{end_of_verse}\n\n{start_of_verse}\n'Twas [G]grace that [G7]taught my [C]heart to [G]fear\nAnd [G]grace my fears re[D]lieved\n{end_of_verse}\n",
  contentFormat: "CHORDPRO",
});
const holy = await api(leader, "POST", "/song-versions", { title: `Holy Holy ${stamp}`, language: "en", artists: ["Heber"], content: "{key: D}\n[D]Holy, holy, [G]holy\n", contentFormat: "CHORDPRO" });
// The second song's own PDF: two pages a bass player reads.
const sheet = await PDFDocument.create();
const helvetica = await sheet.embedFont(StandardFonts.Helvetica);
for (const n of [1, 2]) sheet.addPage([595, 842]).drawText(`Bass part page ${n}`, { x: 60, y: 760, size: 36, font: helvetica, color: rgb(0, 0, 0) });
const form = new FormData();
form.append("type", "PDF");
form.append("file", new Blob([await sheet.save()], { type: "application/pdf" }), "Bass.pdf");
await fetch(`${API}/song-versions/${holy.id}/attachments`, { method: "POST", headers: { Authorization: `Bearer ${leader.bearer}` }, body: form });

const set = await api(leader, "POST", "/setlists", { name: `Export ${stamp}` });
await api(leader, "POST", `/setlists/${set.id}/items`, { text: { title: "Welcome", body: "Good morning, everyone\n\nPhones on silent" } });
// Two semitones up: played in A.
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: grace.id, transposeSteps: 2 });
await api(leader, "POST", `/setlists/${set.id}/items`, { passage: { bibleId: bible.id, reference: "Psalm 23:1-2" } });
await api(leader, "POST", `/setlists/${set.id}/items`, { songVersionId: holy.id });

/** The PDF's pages' words, page by page. */
async function pdfText(bytes) {
  const doc = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.map((item) => item.str).join(" "));
  return pages;
}

const fs = await import("node:fs");
const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // The print dialog can't be answered here: the frame the PDF is printed from is noted as it's added.
  await page.addInitScript(() => {
    window.__printFrames = [];
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) if (node instanceof HTMLIFrameElement && node.dataset.testid === "set-export-print-frame") window.__printFrames.push(node.src);
    }).observe(document, { childList: true, subtree: true });
  });

  await step("the song's Files: Bass.pdf is for the bass, written in C", async () => {
    await signIn(page, leader);
    await page.goto(`${WEB}/library/${holy.id}?tab=files`);
    // Hydrated first: typed into before, the field forgets it.
    await page.waitForLoadState("networkidle");
    const row = page.getByTestId("files-list").locator("li").filter({ hasText: "Bass.pdf" });
    const patched = (field) => page.waitForResponse((response) => response.request().method() === "PATCH" && response.url().includes("/attachments/") && (response.request().postData() ?? "").includes(field));
    const saved = patched("instrument");
    await row.getByTestId("file-instrument-input").fill("Bass");
    await row.getByTestId("file-instrument-input").press("Enter");
    await saved;
    const keySaved = patched("writtenKey");
    await row.getByTestId("file-written-key").selectOption("C");
    await keySaved;
    const [file] = await api(leader, "GET", `/song-versions/${holy.id}/attachments`);
    if (file.instrument !== "Bass" || file.writtenKey !== "C") throw new Error(JSON.stringify({ instrument: file.instrument, writtenKey: file.writtenKey }));
  });

  await step("Export on the set's page: PDF, everything folded, each fold saying what it's set to", async () => {
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("set-export").click();
    const dialog = page.getByTestId("set-export-dialog");
    await dialog.getByTestId("set-export-items-summary").getByText("All 4").waitFor();
    await dialog.getByTestId("set-export-content-summary").getByText("Chord charts, in the set's keys").waitFor();
    if (!(await dialog.getByTestId("set-export-pages-summary").innerText()).includes("running order first")) throw new Error("pages summary");
  });

  await step("the second song changed to print its own file instead of its chart", async () => {
    const dialog = page.getByTestId("set-export-dialog");
    await dialog.getByTestId("set-export-items-toggle").click();
    const holyRow = dialog.getByTestId("set-export-item").filter({ hasText: `Holy Holy ${stamp}` });
    await holyRow.getByTestId("set-export-item-choice").click();
    await page.getByTestId("set-export-source-file").check();
    await page.getByTestId("set-export-source-chart").uncheck();
    await page.keyboard.press("Escape");
    await holyRow.getByTestId("set-export-item-choice").getByText("Bass · Bass.pdf").waitFor();
    await dialog.getByTestId("set-export-items-summary").getByText("All 4 · 1 changed").waitFor();
  });

  let pages;
  await step("Create PDF: the running order, the text, the chart in A, the passage and the song's file", async () => {
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("set-export-pdf").click()]);
    if (download.suggestedFilename() !== `Export ${stamp}.pdf`) throw new Error(download.suggestedFilename());
    // To look at it: E2E_KEEP=/some/folder keeps a copy.
    if (process.env.E2E_KEEP) fs.copyFileSync(await download.path(), `${process.env.E2E_KEEP}/set-export.pdf`);
    pages = await pdfText(fs.readFileSync(await download.path()));
    // Running order, Welcome, Amazing Grace, Psalm 23, and the two pages of Bass.pdf.
    if (pages.length !== 6) throw new Error(`${pages.length} pages: ${JSON.stringify(pages)}`);
    const order = pages[0];
    for (const words of [`Export ${stamp}`, "Welcome", `Amazing Grace ${stamp}`, `Holy Holy ${stamp}`, "Psalms 23:1-2", "80 · 3/4"]) if (!order.includes(words)) throw new Error(`running order lacks ${words}: ${order}`);
    if (!pages[1].includes("Good morning, everyone")) throw new Error(`text: ${pages[1]}`);
    const chart = pages[2].replace(/\s+/g, " ");
    // In A: G -> A, G7 -> A7, C -> D.
    if (!/\bA7\b/.test(chart) || !/\bD\b/.test(chart) || !chart.includes("Key A") || !chart.includes("80 BPM")) throw new Error(`chart: ${chart}`);
    if (!chart.includes("mazing")) throw new Error(`chart words: ${chart}`);
    if (!pages[3].includes("The LORD is my shepherd")) throw new Error(`passage: ${pages[3]}`);
    if (!pages[4].includes("Bass part page 1") || !pages[5].includes("Bass part page 2") || !pages[4].includes("Bass.pdf")) throw new Error(`file pages: ${pages[4]} | ${pages[5]}`);
    // Its instrument, and the key it's written in beside the one the set plays.
    if (!pages[4].includes("Bass") || !pages[4].includes("Written in C · Played in D")) throw new Error(`file header: ${pages[4]}`);
    if (!pages.every((one, index) => one.includes(`${index + 1} / 6`))) throw new Error("page numbers");
  });

  await step("for the bass, in Nashville numbers: Bass.pdf for its song, the chart for a song without one", async () => {
    const dialog = page.getByTestId("set-export-dialog");
    await dialog.getByTestId("set-export-items-toggle").click();
    await dialog.getByTestId("set-export-content-toggle").click();
    await dialog.getByTestId("set-export-content-files").check();
    await dialog.getByTestId("set-export-instrument").selectOption("Bass");
    await dialog.getByTestId("set-export-content-summary").getByText("The songs' own files (PDF, pictures) · Bass").waitFor();
    await dialog.getByTestId("set-export-pages-toggle").click();
    await dialog.getByTestId("set-export-notation").selectOption("NASHVILLE");
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("set-export-pdf").click()]);
    const bass = await pdfText(fs.readFileSync(await download.path()));
    if (bass.length !== 6 || !bass[4].includes("Bass part page 1")) throw new Error(`${bass.length} pages: ${JSON.stringify(bass)}`);
    // In A, A7 is 1⁷-ish and D is 4: Nashville numbers, no letters.
    const chart = bass[2].replace(/\s+/g, " ");
    if (!/\b4\b/.test(chart) || /\bA7\b/.test(chart)) throw new Error(`Nashville chart: ${chart}`);
    await dialog.getByTestId("set-export-notation").selectOption("own");
  });

  await step("Print prints the same file", async () => {
    await page.getByTestId("set-export-print").click();
    await page.waitForFunction(() => window.__printFrames.length > 0, null, { timeout: 60000 });
    const [src] = await page.evaluate(() => window.__printFrames);
    if (!src.startsWith("blob:")) throw new Error(`not the PDF: ${src}`);
  });

  await step("ChordPro: a .zip with a file per song, in the set's key", async () => {
    const dialog = page.getByTestId("set-export-dialog");
    await dialog.getByTestId("set-export-format-chordpro").click();
    await dialog.getByTestId("set-export-songs-summary").getByText("2 songs", { exact: false }).waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), dialog.getByTestId("set-export-zip").click()]);
    if (download.suggestedFilename() !== `Export ${stamp}.zip`) throw new Error(download.suggestedFilename());
    const files = unzipSync(new Uint8Array(fs.readFileSync(await download.path())));
    const names = Object.keys(files).sort();
    if (JSON.stringify(names) !== JSON.stringify([`02 Amazing Grace ${stamp}.cho`, `04 Holy Holy ${stamp}.cho`])) throw new Error(JSON.stringify(names));
    const text = strFromU8(files[`02 Amazing Grace ${stamp}.cho`]);
    for (const line of [`{title: Amazing Grace ${stamp}}`, "{artist: John Newton}", "{key: A}", "{tempo: 80}", "{time: 3/4}", "A[A]mazing [A7]grace how [D]sweet the [A]sound"]) if (!text.includes(line)) throw new Error(`lacks ${line}: ${text}`);
    if (!/\{start_of_verse(: label="[^"]+")?\}/.test(text)) throw new Error(`no verse: ${text}`);
  });

  await step("no page errors", async () => {
    if (errors.length) throw new Error(errors.join("\n"));
  });

  // An update: the server has only the new build's files, so the open page's are gone from it.
  const update = (context) => context.route("**/assets/**", (route) => route.fulfill({ status: 404, body: "Not found" }));

  await step("a page opened before an update still makes the PDF, from the code kept on the device", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    page = await context.newPage();
    await signIn(page, leader);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 });
    await update(context);
    await page.getByTestId("set-export").click();
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByTestId("set-export-pdf").click()]);
    const made = await pdfText(fs.readFileSync(await download.path()));
    if (!made[0].includes(`Amazing Grace ${stamp}`)) throw new Error(JSON.stringify(made));
    await context.close();
  });

  await step("with no code kept, it says to reload the page rather than the browser's message", async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    page = await context.newPage();
    await signIn(page, leader);
    await page.goto(`${WEB}/sets/${set.id}`);
    await page.waitForLoadState("networkidle");
    await page.getByTestId("set-export").click();
    await page.getByTestId("set-export-pdf").waitFor();
    await update(context);
    await page.getByTestId("set-export-pdf").click();
    await page.getByTestId("set-export-dialog").getByText("reload the page, then try again", { exact: false }).waitFor();
    await context.close();
  });
} finally {
  await browser.close();
}
finish();

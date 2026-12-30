// A songbook's bulk upload from the page (issues #201, #202): more files
// than one request takes go in batches, the button saying how far it's got,
// and every file is queued; a conflict names the other file. The API says
// "At most 200 files at once" rather than multer's "Unexpected file field".
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { chromium } from "playwright";
import { API, SP, WEB, api, check, finish, signIn, stamp, stepper, user } from "../lib/harness.mjs";

let page;
const step = stepper(() => page);
const me = await user("Bulk uploader");
const COUNT = 120;
const songbook = await api(me, "POST", "/songbooks", { name: `Bulk book ${stamp}`, kind: "NUMBERED", abbreviation: "BB" });
for (let start = 1; start <= COUNT; start += 20) {
  await Promise.all(
    Array.from({ length: Math.min(20, COUNT - start + 1) }, async (_, i) => {
      const number = start + i;
      const song = await api(me, "POST", "/song-versions", { title: `Bulk ${number} ${stamp}`, language: "en", artists: ["Band"] });
      await api(me, "POST", `/songbooks/${songbook.id}/entries`, { songVersionId: song.id, entryCode: String(number) });
    }),
  );
}

// More than the API takes in one request: refused, said plainly.
const tooMany = new FormData();
tooMany.append("type", "CHORDPRO");
for (let i = 0; i < 201; i++) tooMany.append("files", new Blob(["{title: x}\n"], { type: "text/plain" }), `${i + 1}.cho`);
const refused = await fetch(`${API}/songbooks/${songbook.id}/bulk-upload`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: tooMany });
const refusal = await refused.json();
check("201 files in one request: refused, saying how many it takes", refused.status === 400 && /At most 200 files at once/.test(JSON.stringify(refusal)), JSON.stringify(refusal));

const dir = path.join(SP, `bulk-${stamp}`);
mkdirSync(dir, { recursive: true });
const files = Array.from({ length: COUNT }, (_, i) => {
  const file = path.join(dir, `bb${String(i + 1).padStart(3, "0")}.chordpro`);
  writeFileSync(file, `{title: Bulk ${i + 1} ${stamp}}\n{start_of_verse}\n[G]Line ${i + 1}\n{end_of_verse}\n`);
  return file;
});

const browser = await chromium.launch();
try {
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, me);

  await step("a conflict names the other file", async () => {
    await page.goto(`${WEB}/songbooks/${songbook.id}`);
    await page.waitForLoadState("networkidle");
    const copy = path.join(dir, "bb001 copy.chordpro");
    writeFileSync(copy, "{title: copy}\n");
    await page.setInputFiles("#bulk-upload-files", [files[0], copy]);
    await page.getByTestId("bulk-upload-conflicts-with").first().getByText("Same number as bb001 copy.chordpro").waitFor();
  });

  await step("a whole folder (issue #40): its files and its folders' files, other kinds left out", async () => {
    const folder = path.join(SP, `bulk-folder-${stamp}`);
    mkdirSync(path.join(folder, "more"), { recursive: true });
    writeFileSync(path.join(folder, "bb002.chordpro"), "{title: two}\n");
    writeFileSync(path.join(folder, "more", "bb003.chordpro"), "{title: three}\n");
    writeFileSync(path.join(folder, "notes.pdf"), "%PDF-1.4\n");
    await page.setInputFiles("#bulk-upload-folder", folder);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').nth(1).waitFor();
    const matched = await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').count();
    const rows = await page.locator('[data-testid="bulk-upload-row"]').allInnerTexts();
    if (matched !== 2 || !rows.some((row) => row.includes("notes.pdf") && row.includes("left out"))) throw new Error(rows.join(" | "));
  });

  await step("a .zip of numbered text files (issue #1031): each matched by its name", async () => {
    const zip = path.join(dir, "words.zip");
    writeFileSync(zip, zipSync({ "words/0004.txt": strToU8("Four words\n"), "words/5 Five.txt": strToU8("Five words\n"), "__MACOSX/._0004.txt": strToU8("x") }));
    await page.setInputFiles("#bulk-upload-files", zip);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').filter({ hasText: "5 Five.txt" }).waitFor();
    const rows = await page.locator('[data-testid="bulk-upload-row"]').allInnerTexts();
    if (rows.length !== 2 || !rows.some((row) => row.includes("0004.txt")) || !rows.some((row) => row.includes("5 Five.txt"))) throw new Error(rows.join(" | "));
  });

  await step("a Word document of many songs (issue #1031): cut at its numbered headings, section titles left out, then uploaded", async () => {
    const paragraph = (text, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t>${text.replace(/\n/g, "</w:t><w:br/><w:t>")}</w:t></w:r></w:p>`;
    const body = [
      paragraph("Chants du recueil", "Titre1"),
      paragraph(`6. Six ${stamp}`, "Titre3"),
      paragraph(`1. Sixth song first verse ${stamp}\nIts second line`),
      paragraph("2. Sixth song second verse"),
      paragraph("Louange", "Titre1"),
      paragraph(`7. Seven ${stamp}`, "Titre3"),
      paragraph("1. Seventh song words"),
    ].join("");
    const docx = path.join(dir, "pack.docx");
    writeFileSync(docx, zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`) }));
    await page.setInputFiles("#bulk-upload-files", docx);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').filter({ hasText: `7 Seven ${stamp}.txt` }).waitFor();
    const rows = await page.locator('[data-testid="bulk-upload-row"]').allInnerTexts();
    if (rows.length !== 2 || !rows[0].includes(`6 Six ${stamp}.txt`)) throw new Error(rows.join(" | "));
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.getByText("2 file(s) queued for processing.").waitFor({ timeout: 30000 });
    const six = (await api(me, "GET", `/songbooks/${songbook.id}`)).entries.find((entry) => entry.entryCode === "6");
    for (let i = 0; i < 40; i++) {
      const song = await api(me, "GET", `/song-versions/${six.songVersionId}`);
      const words = JSON.stringify(song.documentJson ?? song.document ?? song);
      if (words.includes(`Sixth song first verse ${stamp}`)) {
        if (words.includes("Louange")) throw new Error("the section title went into the song");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error("song 6 never got its words");
  });

  await step(`${COUNT} files: sent in batches, every one queued`, async () => {
    await page.setInputFiles("#bulk-upload-files", files);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').nth(COUNT - 1).waitFor();
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.getByText(`${COUNT} file(s) queued for processing.`).waitFor({ timeout: 60000 });
  });

  await step("a converter's folder (issue #1057): each sheet with its report, its working folder left out, then the songs to check", async () => {
    const folder = path.join(SP, `bulk-sheets-${stamp}`);
    mkdirSync(path.join(folder, "songs"), { recursive: true });
    mkdirSync(path.join(folder, "_work"), { recursive: true });
    const sheet = (words) => `<?xml version="1.0"?><score-partwise version="4.0"><!-- ${words} --><part-list/></score-partwise>`;
    for (const [number, places] of [[8, 2], [9, 0]]) {
      writeFileSync(path.join(folder, "songs", `000${number}-Song.musicxml`), sheet(`${number} ${stamp}`));
      writeFileSync(path.join(folder, "songs", `000${number}-Song.review.json`), JSON.stringify({ version: 1, source: "digital", bars: [], places: Array.from({ length: places }, (_, i) => ({ kind: "bar-length", check: true, message: `bar ${i + 1}: adds up to 3 beats, not 4`, bar: i, page: 1 })) }));
      writeFileSync(path.join(folder, "_work", `000${number}-Song-01.musicxml`), sheet("a page"));
    }
    writeFileSync(path.join(folder, "report.html"), "<p>report</p>");
    await page.goto(`${WEB}/songbooks/${songbook.id}`);
    await page.waitForLoadState("networkidle");
    if (await page.getByTestId("songbook-sheets").count()) throw new Error("the card is there before any sheet");
    await page.selectOption("#bulk-upload-type", "MUSICXML");
    await page.setInputFiles("#bulk-upload-folder", folder);
    await page.locator('[data-testid="bulk-upload-row"][data-status="MATCHED"]').nth(1).waitFor();
    const rows = await page.locator('[data-testid="bulk-upload-row"]').allInnerTexts();
    if (rows.length !== 3 || rows.some((row) => /Conflict|-01/.test(row))) throw new Error(rows.join(" | "));
    await page.getByTestId("bulk-upload-reports").getByText("2 converter reports go in with their sheets.").waitFor();
    await page.screenshot({ path: path.join(SP, "bulk-sheets-preview.png"), fullPage: true });
    await page.getByRole("button", { name: "Confirm upload" }).click();
    await page.getByText("2 file(s) queued for processing.").waitFor({ timeout: 30000 });
    for (let i = 0; i < 60 && (await api(me, "GET", `/songbooks/${songbook.id}/sheets`)).sheets < 2; i++) await new Promise((resolve) => setTimeout(resolve, 500));
    await page.reload();
    const card = page.getByTestId("songbook-sheets");
    await card.getByText("2 sheets made from PDFs. 1 has places to check.").waitFor();
    await card.getByText("2 places to check").waitFor();
    await card.screenshot({ path: path.join(SP, "songbook-sheets.png") });
    if ((await card.getByTestId("songbook-sheet").count()) !== 1) throw new Error("only the songs with places to check are listed");
    await card.getByRole("link", { name: `Bulk 8 ${stamp}` }).click();
    await page.waitForURL(/\/library\//);
    const songId = new URL(page.url()).pathname.split("/")[2];
    await page.goto(`${WEB}/library/${songId}?tab=files`);
    const line = page.getByTestId("sheet-report");
    await line.getByText("2 places to check").waitFor();
    await line.getByRole("button", { name: "Show them" }).click();
    await line.getByText("bar 2: adds up to 3 beats, not 4").waitFor();
    await page.screenshot({ path: path.join(SP, "sheet-report-file.png") });
  });
} finally {
  await browser.close();
}
finish();

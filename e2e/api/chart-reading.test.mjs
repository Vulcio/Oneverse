// A chart read by the server (issue #124), for a device that couldn't: a
// scanned PDF or a photo goes to the Worker, which reads it by OCR the way
// the device would - chords on their syllables, the header taken as the
// song's details, the licence footer left out - and only its sender can
// follow it. Sheet music (issue #743) is read from its text: the words
// under the staves joined back from their syllables, each verse stacked
// under the staff on its own, the chords on the syllables they're over.
import { PDFDocument, StandardFonts } from "@pdfme/pdf-lib";
import { API, check, finish, user } from "../lib/harness.mjs";
import { SCANNED_CHART, scannedChartPdf, scannedChartPng } from "../lib/chart-scans.mjs";

const me = await user("Chart reader");
const someone = await user("Someone else");

async function start(who, buffer, name) {
  const form = new FormData();
  form.append("file", new Blob([buffer]), name);
  const res = await fetch(`${API}/chart-reading`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: res.status, body: await res.json() };
}

const follow = async (who, id) => {
  const res = await fetch(`${API}/chart-reading/${id}`, { headers: { Authorization: `Bearer ${who.bearer}` } });
  return { status: res.status, body: await res.json() };
};

/** Followed until it's read (or not), as the web app does. */
async function read(id) {
  for (let i = 0; i < 120; i++) {
    const { body } = await follow(me, id);
    if (body.state === "read" || body.state === "failed") return body;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("still reading after two minutes");
}

const png = await scannedChartPng();

const pdf = await start(me, await scannedChartPdf(png), "scan.pdf");
check("a scanned PDF is taken to be read", pdf.status === 201 && typeof pdf.body.id === "string", JSON.stringify(pdf));
const other = await follow(someone, pdf.body.id);
check("someone else can't follow it", other.status === 404, JSON.stringify(other));
const fromPdf = await read(pdf.body.id);
check("it's read by OCR, each chord on its syllable", fromPdf.state === "read" && fromPdf.result.ocr === true && fromPdf.result.chart === SCANNED_CHART, JSON.stringify(fromPdf.result?.chart));
check(
  "its title, names, key, tempo, time, CCLI number and copyright are details",
  fromPdf.result.details.title === "Amazing Grace (My Chains Are Gone)" &&
    fromPdf.result.details.artists.join("|") === "Chris Tomlin|John Newton" &&
    fromPdf.result.details.key === "G" &&
    fromPdf.result.details.tempo === 64 &&
    fromPdf.result.details.timeSignature === "3/4" &&
    fromPdf.result.details.ccli === "4768151" &&
    fromPdf.result.details.copyright === "© 2006 sixsteps Music",
  JSON.stringify(fromPdf.result.details),
);
check("the licence footer is left out", fromPdf.result.dropped.length === 1 && !fromPdf.result.chart.includes("CCLI"), JSON.stringify(fromPdf.result.dropped));

const photo = await start(me, png, "photo.png");
const fromPhoto = await read(photo.body.id);
check("a photo is read the same way", fromPhoto.state === "read" && fromPhoto.result.chart === SCANNED_CHART, JSON.stringify(fromPhoto.result?.chart));

/**
 * Sheet music as notation software prints it: chord names over a staff
 * (notes as big symbols), the words under it in syllables ("Cou - ron -
 * né"), two verses stacked, then the chorus both sing.
 */
async function sheetMusicPdf() {
  const pdf = await PDFDocument.create();
  const helvetica = await pdf.embedFont(StandardFonts.Helvetica);
  const times = await pdf.embedFont(StandardFonts.TimesRoman);
  const page = pdf.addPage([468, 794]);
  // y from the top, as the page is read.
  const at = (text, x, top, size, font = times) => page.drawText(text, { x, y: 794 - top, size, font });
  at("Merveilleux nom", 300, 45, 18, helvetica);
  at("Jean-Philippe Yelle et Sébastien Corn", 280, 74, 9);
  const staff = (top) => [40, 70, 100, 130, 160, 190, 220, 250].forEach((x, i) => at("o", x, top + (i % 4) * 3, 46));
  const row = (top, ...syllables) => syllables.forEach(([text, x]) => at(text, x, top, 12));
  // Its five lines and its bar lines, drawn (issue #745); a stem stops short of the top.
  const lines = (bottom, ...bars) => {
    for (let line = 0; line < 5; line++) page.drawLine({ start: { x: 30, y: 794 - (bottom - line * 5) }, end: { x: 400, y: 794 - (bottom - line * 5) }, thickness: 0.5 });
    for (const x of [...bars, 400]) page.drawLine({ start: { x, y: 794 - bottom }, end: { x, y: 794 - (bottom - 20) }, thickness: 0.8 });
    page.drawLine({ start: { x: 120, y: 794 - bottom }, end: { x: 120, y: 794 - (bottom - 17) }, thickness: 0.5 });
  };
  lines(125, 165, 205);
  lines(220, 135);
  lines(316, 150);
  at("Fa", 60, 94, 9);
  at("Do", 170, 94, 9);
  at("Sol", 210, 94, 9);
  staff(125);
  row(153, ["1.", 70], ["Cou", 90], ["-", 112], ["ron", 118], ["-", 140], ["né,", 146], ["ray", 210], ["-", 232], ["on", 238], ["-", 256], ["nant", 262], ["de", 300]);
  at("____", 166, 150, 12);
  at("Lam", 60, 190, 9);
  at("Fa", 140, 190, 9);
  staff(220);
  row(249, ["ma", 60], ["-", 80], ["jes", 86], ["-", 104], ["té,", 110], ["glo", 140], ["-", 160], ["ri", 166], ["-", 180], ["fié.", 186]);
  row(263, ["2.", 40], ["Cap", 60], ["-", 84], ["ti", 90], ["-", 102], ["vés", 108], ["par", 140], ["toi.", 170]);
  at("Do", 60, 286, 9);
  at("Sol7", 160, 286, 9);
  staff(316);
  row(346, ["Jé", 60], ["-", 80], ["sus,", 86], ["ton", 160], ["nom.", 190]);
  row(360, ["Jé", 60], ["-", 80], ["sus,", 86], ["ton", 160], ["nom.", 190]);
  at("© 2012 Sébastien Corn, Jean-Philippe Yelle/LTC", 160, 780, 9);
  return Buffer.from(await pdf.save());
}

const sheet = await read((await start(me, await sheetMusicPdf(), "sheet.pdf")).body.id);
check(
  "sheet music: syllables joined, each stacked verse on its own, the chorus they share, chords in English on their syllables, bar lines where the staves have them",
  sheet.state === "read" &&
    sheet.result.ocr === false &&
    sheet.result.chart ===
      [
        "Verse 1",
        "[|][F]Couron[|][C]né, [|][G]rayonnant de [|][Am]majesté,",
        "[|][F]Glorifié.",
        "",
        "Chorus",
        "[|][C]Jésus, [|][G7]ton nom.",
        "",
        "Verse 2",
        "[|][Am]Captivés [|][F]par toi.",
        "",
        "Chorus",
        "[|][C]Jésus, [|][G7]ton nom.",
      ].join("\n"),
  JSON.stringify(sheet.result?.chart),
);
check("its title and writers are details", sheet.result.details.title === "Merveilleux nom" && sheet.result.details.writers.join("|") === "Jean-Philippe Yelle|Sébastien Corn", JSON.stringify(sheet.result.details));

const text = await start(me, Buffer.from("{title: Not a picture}"), "song.cho");
check("a file that's neither a PDF nor a picture is refused", text.status === 400, JSON.stringify(text));

finish();

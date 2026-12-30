// A songbook's bulk upload (issue #92 moved its processing to the Worker):
// the files are matched to entries by number and queued; the Worker parses
// each ChordPro file into its song's chart and keeps the file - even for a
// song with artwork, whose address the Worker (run without
// BETTER_AUTH_SECRET, as deployed) can't sign. The file is written as a
// French songbook writes them (issue #203): sections named in comments, the
// copyright and the site's address before them, numbered verses, the chorus
// written out each time, chords spelt the French way.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { startFakeProviders } from "../lib/fake-providers.mjs";

const fake = await startFakeProviders();

const me = await user("Uploader");
const songbook = await api(me, "POST", "/songbooks", { name: `Hymns ${stamp}`, kind: "NUMBERED", abbreviation: "HB" });
const song = await api(me, "POST", "/song-versions", { title: `Bulk ${stamp}`, language: "en", artists: ["Uploader"] });
await api(me, "POST", `/songbooks/${songbook.id}/entries`, { songVersionId: song.id, entryCode: "7" });
let hasImage = false;
for (let i = 0; i < 60 && !hasImage; i++) {
  hasImage = !!(await api(me, "GET", `/song-versions/${song.id}`)).imageUrl;
  if (!hasImage) await new Promise((resolve) => setTimeout(resolve, 250));
}
check("the song has its artwork first", hasImage);

const preview = await api(me, "POST", `/songbooks/${songbook.id}/bulk-upload/preview`, { filenames: ["7.cho", "99.cho"] });
check("matched by number", preview.find((m) => m.filename === "7.cho")?.status === "MATCHED" && preview.find((m) => m.filename === "99.cho")?.status !== "MATCHED", JSON.stringify(preview));
// Issue #201: a conflict names the other file; macOS's "._" copies and files of another kind are left out.
const clash = await api(me, "POST", `/songbooks/${songbook.id}/bulk-upload/preview`, { filenames: ["7.cho", "007 copy.cho", "._7.cho", "7.pdf"], type: "CHORDPRO" });
const row = (name) => clash.find((m) => m.filename === name);
check("a conflict says which file it's with", row("7.cho")?.status === "DUPLICATE" && JSON.stringify(row("7.cho")?.conflictsWith) === JSON.stringify(["007 copy.cho"]), JSON.stringify(clash));
check("a system file is left out", row("._7.cho")?.status === "IGNORED" && row("._7.cho")?.ignoredBecause === "hidden", JSON.stringify(row("._7.cho")));
check("so is a PDF when uploading ChordPro", row("7.pdf")?.status === "IGNORED" && row("7.pdf")?.ignoredBecause === "type", JSON.stringify(row("7.pdf")));

const form = new FormData();
form.append("type", "CHORDPRO");
const file = [
  `{t: Bulk ${stamp}}`,
  "{c: © 2020 Rolf Schneider}",
  "{c: https://www.example.org – HB7}",
  "{key: C}",
  "",
  "{c: Strophe 1}",
  "{start_of_verse}",
  `1. [G]Amazing [C7maj]grace ${stamp}`,
  "{end_of_verse}",
  "",
  "{c: Refrain}",
  "{start_of_chorus}",
  "[F]How [F#d]sweet",
  "{end_of_chorus}",
  "",
  "{c: Pont}",
  "{start_of_verse}",
  "[Am]That saved",
  "{end_of_verse}",
  "",
  "{c: Refrain}",
  "{start_of_chorus}",
  "[F]How [F#d]sweet",
  "{end_of_chorus}",
].join("\r\n");
form.append("files", new Blob([file], { type: "text/plain" }), "7.cho");
const res = await fetch(`${API}/songbooks/${songbook.id}/bulk-upload`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: form });
const body = await res.json();
check("queued", res.status === 201, `${res.status} ${JSON.stringify(body)}`);

let chart = "";
let files = [];
for (let i = 0; i < 60; i++) {
  chart = JSON.stringify((await api(me, "GET", `/song-versions/${song.id}`)).documentJson);
  files = await api(me, "GET", `/song-versions/${song.id}/attachments`);
  if (chart.includes(`grace ${stamp}`) && files.length > 0) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
check("the Worker parsed it into the song's chart", chart.includes(`grace ${stamp}`), chart.slice(0, 200));
const read = await api(me, "GET", `/song-versions/${song.id}`);
const doc = read.documentJson;
check(
  // "Strophe 1" on the song's only verse says no more than its name would (issue #344): not kept, so it reads "Verse" in English.
  "the comments named the sections",
  JSON.stringify(doc.sections.map((s) => [s.type, s.label])) === JSON.stringify([["verse", null], ["chorus", null], ["bridge", null]]),
  JSON.stringify(doc.sections.map((s) => [s.type, s.label])),
);
check("the verse's number left out", doc.sections[0].lines[0].text === `Amazing grace ${stamp}`, doc.sections[0].lines[0].text);
check("the chorus written again is sung again", doc.flow.length === 4 && doc.flow[3].sectionId === doc.sections[1].id, JSON.stringify(doc.flow));
check("no notes from the header", doc.sections.every((s) => s.lines.every((l) => l.kind !== "note")) && doc.flow.every((i) => !i.note), JSON.stringify(doc.flow));
check("the key and copyright taken from the file", doc.defaults.key === "C" && read.copyright === "© 2020 Rolf Schneider", `${doc.defaults.key} ${read.copyright}`);
check("and kept the file", files.some((f) => f.filename === "7.cho"), JSON.stringify(files.map((f) => f.filename)));
// Issue #438: a plain text file from an old Windows computer (Windows-1252), chords over the words,
// its details on top, is read as a single file is; a file that isn't text is only kept.
const plain = await api(me, "POST", "/song-versions", { title: `Plain ${stamp}`, language: "fr", artists: ["Uploader"] });
await api(me, "POST", `/songbooks/${songbook.id}/entries`, { songVersionId: plain.id, entryCode: "8" });
const latin1 = (text) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const txt = ["Tempo: 72", "Mesure: 3/4", "", "Refrain:", "G          D", `Gloire à Dieu ${stamp}`, "", "Refrain x2", ""].join("\r\n");
const second = new FormData();
second.append("type", "CHORDPRO");
second.append("files", new Blob([latin1(txt)], { type: "text/plain" }), "8.txt");
check("a .txt is queued", (await fetch(`${API}/songbooks/${songbook.id}/bulk-upload`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: second })).status === 201);
let plainDoc = null;
for (let i = 0; i < 60; i++) {
  plainDoc = (await api(me, "GET", `/song-versions/${plain.id}`)).documentJson;
  if (plainDoc.sections.length > 0) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
const refrain = plainDoc.sections[0];
check("its accents read", refrain?.lines[0]?.text === `Gloire à Dieu ${stamp}`, JSON.stringify(refrain?.lines[0]));
check("its chords over the words", JSON.stringify(refrain?.lines[0]?.chords.map((c) => [c.at, c.raw])) === JSON.stringify([[0, "G"], [11, "D"]]), JSON.stringify(refrain?.lines[0]?.chords));
check("its repeat in words sung twice more", plainDoc.flow.length === 3 && plainDoc.flow.every((item) => item.sectionId === refrain.id), JSON.stringify(plainDoc.flow));
check("its tempo and time taken", plainDoc.defaults.tempo === 72 && plainDoc.defaults.timeSignature?.numerator === 3, JSON.stringify(plainDoc.defaults));

// A converter's sheets (issue #1057): each MusicXML file with its report, kept beside it. Converted again, the
// new one takes its place, unless someone corrected or checked the one there; one added by hand is never touched.
const sheetSong = await api(me, "POST", "/song-versions", { title: `Sheet ${stamp}`, language: "en", artists: ["Uploader"] });
await api(me, "POST", `/songbooks/${songbook.id}/entries`, { songVersionId: sheetSong.id, entryCode: "9" });
const xml = (words) => `<?xml version="1.0"?><score-partwise version="4.0"><!-- ${words} ${stamp} --><part-list><score-part id="P1"><part-name>V</part-name></score-part></part-list><part id="P1"><measure number="1"/></part></score-partwise>`;
const reportOf = (change = {}) => JSON.stringify({
  version: 1,
  source: "picture",
  bars: [{ bar: 0, page: 1, box: [0.1, 0.1, 0.5, 0.1] }],
  places: [
    { kind: "bar-length", check: true, message: "bar 1: adds up to 3 beats, not 4", bar: 0, page: 1 },
    { kind: "bar-changed", check: false, message: "bar 1: cut into two bars" },
  ],
  ...change,
});
const sendSheets = async (files) => {
  const sheets = new FormData();
  sheets.append("type", "MUSICXML");
  for (const [name, text] of Object.entries(files)) sheets.append("files", new Blob([text]), name);
  const answer = await fetch(`${API}/songbooks/${songbook.id}/bulk-upload`, { method: "POST", headers: { Authorization: `Bearer ${me.bearer}` }, body: sheets });
  return { status: answer.status, body: await answer.json() };
};
const sheetFiles = () => api(me, "GET", `/song-versions/${sheetSong.id}/attachments`);
const until = async (ok) => {
  let found = [];
  for (let i = 0; i < 60; i++) {
    found = await sheetFiles();
    if (ok(found)) return found;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return found;
};
// The queue takes one file at a time, in order: once this one's in, those sent before it are done.
let after = 0;
const settled = async () => {
  const name = `9 after ${++after}.mxl`;
  await sendSheets({ [name]: `${name} ${stamp}` });
  return until((files) => files.some((file) => file.filename === name));
};
const sheetNamed = (files, name) => files.filter((file) => file.filename === name);

const matched = await api(me, "POST", `/songbooks/${songbook.id}/bulk-upload/preview`, { filenames: ["0009-Sheet.musicxml", "0009-Sheet.review.json", "9.pdf"], type: "MUSICXML" });
check("the report goes with its sheet, not as a file of its own", matched[0].status === "MATCHED" && matched[1].status === "REPORT" && matched[1].reportFor === "0009-Sheet.musicxml" && matched[2].status === "IGNORED", JSON.stringify(matched));
const sent = await sendSheets({ "0009-Sheet.musicxml": xml("one"), "0009-Sheet.review.json": reportOf() });
check("one file queued, nothing skipped", sent.status === 201 && sent.body.queued === 1 && sent.body.skipped.length === 0, JSON.stringify(sent));
let [sheet] = sheetNamed(await until((files) => files.length > 0), "0009-Sheet.musicxml");
check("on its song, with what its report says", sheet?.type === "MUSICXML" && sheet.sheetReport?.toCheck === 1 && sheet.sheetReport.source === "picture" && sheet.sheetReport.converterVersion === null, JSON.stringify(sheet?.sheetReport));
const whole = await api(me, "GET", `/song-versions/${sheetSong.id}/attachments/${sheet.id}/sheet-report`);
check("its report read whole", whole.places?.length === 2 && whole.places[0].message === "bar 1: adds up to 3 beats, not 4" && whole.bars[0].box.length === 4, JSON.stringify(whole));
check("not by someone who can't see the song", (await call(await user("Stranger"), "GET", `/song-versions/${sheetSong.id}/attachments/${sheet.id}/sheet-report`)).status >= 403);
const book = await api(me, "GET", `/songbooks/${songbook.id}/sheets`);
check("the songbook counts its sheets and names those to check", book.sheets === 1 && book.toCheck === 1 && book.songs[0].songVersionId === sheetSong.id && book.songs[0].places === 1 && book.songs[0].entryCode === "9", JSON.stringify(book));

await sendSheets({ "0009-Sheet.musicxml": xml("one"), "0009-Sheet.review.json": reportOf({ converter: { name: "jem2xml", version: 14 } }) });
let now = await settled();
check("the same file again isn't added twice; its report is the new one", sheetNamed(now, "0009-Sheet.musicxml").length === 1 && sheetNamed(now, "0009-Sheet.musicxml")[0].id === sheet.id && sheetNamed(now, "0009-Sheet.musicxml")[0].sheetReport.converterVersion === "14", JSON.stringify(sheetNamed(now, "0009-Sheet.musicxml").map((file) => file.sheetReport)));

const marked = await api(me, "PATCH", `/song-versions/${sheetSong.id}/attachments/${sheet.id}/sheet-report`, { places: [{ place: 0, mark: "right" }] });
check("a place marked as right is no longer to check", marked.places[0].mark === "right" && (await api(me, "GET", `/songbooks/${songbook.id}/sheets`)).toCheck === 0, JSON.stringify(marked.places));
await sendSheets({ "0009-Sheet.musicxml": xml("one and a half"), "0009-Sheet.review.json": reportOf() });
now = await settled();
check("converted again: what was marked stays marked", sheetNamed(now, "0009-Sheet.musicxml")[0].id !== sheet.id && sheetNamed(now, "0009-Sheet.musicxml")[0].sheetReport.toCheck === 0, JSON.stringify(sheetNamed(now, "0009-Sheet.musicxml").map((file) => file.sheetReport)));

await sendSheets({ "0009-Sheet.musicxml": xml("two"), "0009-Sheet.review.json": reportOf({ places: [], corrected: true }) });
now = await settled();
const [corrected] = sheetNamed(now, "0009-Sheet.musicxml");
check("converted again: the new one takes its place", sheetNamed(now, "0009-Sheet.musicxml").length === 1 && corrected.id !== sheet.id && corrected.sheetReport.toCheck === 0 && corrected.sheetReport.corrected === true, JSON.stringify(corrected?.sheetReport));

await sendSheets({ "0009-Sheet.musicxml": xml("three"), "0009-Sheet.review.json": reportOf() });
now = await settled();
check("a corrected one isn't replaced by a new conversion", sheetNamed(now, "0009-Sheet.musicxml").length === 1 && sheetNamed(now, "0009-Sheet.musicxml")[0].id === corrected.id, JSON.stringify(sheetNamed(now, "0009-Sheet.musicxml").map((file) => file.sheetReport)));

await sendSheets({ "9 broken.musicxml": xml("four"), "9 broken.review.json": "{not json" });
now = await settled();
check("a report that can't be read: its sheet comes in without it", sheetNamed(now, "9 broken.musicxml").length === 1 && sheetNamed(now, "9 broken.musicxml")[0].sheetReport === null);
await sendSheets({ "9 broken.musicxml": xml("five"), "9 broken.review.json": reportOf() });
now = await settled();
check("one that came without a report is someone's own: kept beside the converter's", sheetNamed(now, "9 broken.musicxml").length === 2, String(sheetNamed(now, "9 broken.musicxml").length));

check("only its owner uploads", (await call(await user("Other"), "POST", `/songbooks/${songbook.id}/bulk-upload/preview`, { filenames: ["7.cho"] })).status === 403);

fake.close();
finish();

// A deck as a file of its own (issue #848): downloaded by whoever sees it, at an address of theirs that
// expires; opened in another deck, by someone who saw nothing of the first, with its slides, pictures and
// quiz, its brand's colours written in; added after a deck's own slides, its map under theirs; what isn't
// one, or holds several decks, refused with why; a file that says it's something else left out.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";

const maker = await user("Deck file maker");
const other = await user("Deck file opener");
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const upload = async (who, path, body, filename, type = "application/octet-stream") => {
  const form = new FormData();
  form.append("file", new Blob([body], { type }), filename);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
/** Imports a file into a deck, and the deck once it's in (or failed). */
const open = async (who, deckId, bytes, filename) => {
  const taken = await upload(who, `/decks/${deckId}/import`, bytes, filename);
  if (taken.status !== 201) return { status: taken.status, body: taken.body };
  for (let tries = 0; tries < 120; tries++) {
    const deck = await api(who, "GET", `/decks/${deckId}`);
    if (["failed", "done"].includes(deck.importing?.state)) return deck;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
};
const text = (id, words, more = {}) => ({ id, kind: "text", x: 100, y: 100, w: 1720, h: 200, paragraphs: [{ runs: [{ text: words }] }], ...more });

// --- a team's deck, with its brand, a picture, a quiz and a button to a slide
const team = await api(maker, "POST", "/teams", { name: `Deck file team ${stamp}` });
const brand = await api(maker, "POST", "/brands", { name: `Deck file brand ${stamp}`, teamId: team.id });
await api(maker, "PATCH", `/brands/${brand.id}`, { colors: [{ id: "primary", name: "Primary", dark: "#1f6feb", light: "#0b3d91" }] });
const quiz = await api(maker, "POST", "/quizzes", { name: `Deck file quiz ${stamp}`, teamId: team.id });
const asked = (await upload(maker, `/quizzes/${quiz.id}/files?kind=picture`, png, "asked.png", "image/png")).body;
let r = await call(maker, "PATCH", `/quizzes/${quiz.id}`, { document: { ...quiz.document, questions: [{ id: "qst_ark", kind: "single", prompt: "Who built the ark?", choices: [{ id: "qch_n", text: "Noah", correct: true }, { id: "qch_m", text: "Moses" }], media: { file: asked.id, kind: "picture" } }] } });
check("(a quiz with a picture)", r.status === 200, JSON.stringify(r.body).slice(0, 300));
const deck = await api(maker, "POST", "/decks", { name: `Été: "Welcome" ${stamp}`, teamId: team.id, brandId: brand.id });
const picture = (await upload(maker, `/decks/${deck.id}/files?kind=picture`, png, "sun.png", "image/png")).body;
const slides = [
  { id: "sld_one", name: "One", place: { x: 0, y: 0 }, background: { color: "brand:primary", file: picture.id, kind: "picture" }, elements: [text("el_one", "Bonjour", { goTo: "sld_two", color: "brand:primary" })], transition: { effect: "canvas" } },
  { id: "sld_two", name: "Two", place: { x: 3, y: 1, scale: 0.5 }, elements: [{ id: "el_pic", kind: "picture", x: 0, y: 0, w: 100, h: 100, file: picture.id }] },
  { id: "sld_quiz", name: "Quiz", elements: [], quiz: { quizId: quiz.id } },
];
r = await call(maker, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides } });
check("(a deck with all of it)", r.status === 200, JSON.stringify(r.body).slice(0, 400));

// --- downloaded
check("not by someone who can't see it", (await call(other, "POST", `/decks/${deck.id}/download`)).status === 404);
const { url } = await api(maker, "POST", `/decks/${deck.id}/download`);
check("a changed address is refused", (await fetch(url.replace(/user=[^&]+/, `user=${other.id}`))).status === 403 && (await fetch(`${API}/decks/${deck.id}/file`)).status === 403);
const sent = await fetch(url);
const bytes = Buffer.from(await sent.arrayBuffer());
check("the file, named after the deck", sent.status === 200 && decodeURIComponent(sent.headers.get("content-disposition") ?? "").endsWith(`Été Welcome ${stamp}.oneverse`), sent.headers.get("content-disposition"));
const entries = unzipSync(new Uint8Array(bytes));
const manifest = JSON.parse(strFromU8(entries["manifest.json"]));
check("an archive of one deck and its quiz, their picture once", manifest.counts.decks === 1 && manifest.counts.quizzes === 1 && Object.keys(entries).filter((name) => name.startsWith("files/")).length === 1, JSON.stringify(manifest));
const inside = ["manifest.json", "decks.json", "quizzes.json"].map((name) => strFromU8(entries[name])).join("");
check("nothing of whose it was in it", !inside.includes(maker.id) && !inside.includes(team.id) && !inside.includes(team.name));

// --- opened by someone else, in a deck of theirs
const empty = await api(other, "POST", "/decks", { name: "Opened" });
const opened = await open(other, empty.id, bytes, "Welcome.oneverse");
check("opened: every slide, nothing left out", opened?.importing?.state === "done" && opened.importing.done === 3 && !opened.importing.leftOut && opened.document.slides.map((slide) => slide.name).join() === "One,Two,Quiz", JSON.stringify(opened?.importing ?? opened));
const [first, second, third] = opened?.document?.slides ?? [];
check("its button, its places on the map and its transition as they were", first?.elements[0].goTo === second?.id && second?.place?.scale === 0.5 && first?.transition?.effect === "canvas", JSON.stringify([first, second]).slice(0, 600));
const shown = opened?.files.find((file) => file.id === first?.background.file);
check("its picture is this deck's own file, with its bytes", shown && shown.id !== picture.id && Buffer.from(await (await fetch(shown.url)).arrayBuffer()).equals(png), JSON.stringify(opened?.files));
check("only what's shown is kept, not the file it came from", opened?.files.length === 1, JSON.stringify(opened?.files.map((file) => file.kind)));
check("the brand's colour written in: they don't have the brand", first?.background.color === "#1f6feb" && first.elements[0].color === "#1f6feb", JSON.stringify(first?.background));
const theirQuiz = third?.quiz && (await call(other, "GET", `/quizzes/${third.quiz.quizId}`));
check("its quiz is theirs, with its picture", theirQuiz?.status === 200 && theirQuiz.body.id !== quiz.id && theirQuiz.body.ownerUserId === other.id && !!theirQuiz.body.document.questions[0].media, JSON.stringify(theirQuiz?.body ?? third).slice(0, 400));

// --- after a deck's own slides
const again = await open(other, empty.id, bytes, "Welcome.oneverse");
const both = again?.document?.slides ?? [];
check("opened again, it goes after the slides there, with ids of its own", both.length === 6 && new Set(both.map((slide) => slide.id)).size === 6 && both[3]?.elements[0].goTo === both[4]?.id, JSON.stringify(again?.importing ?? again));
check("…its map under theirs, laid out the same", both[3]?.place?.y > 1.25 && Math.abs(both[4].place.x - both[3].place.x - 3) < 0.001 && Math.abs(both[4].place.y - both[3].place.y - 1) < 0.001, JSON.stringify(both.map((slide) => slide.place)));
check("…showing the quiz they have already", both[5]?.quiz?.quizId === third?.quiz?.quizId);

// --- back in the same team, the brand stays the brand
const sameTeam = await api(maker, "POST", "/decks", { name: "Same team", teamId: team.id, brandId: brand.id });
const home = await open(maker, sameTeam.id, bytes, "Welcome.oneverse");
check("in a deck with the same brand, its colours stay the brand's", home?.document?.slides[0]?.background.color === "brand:primary" && home.document.slides[2]?.quiz?.quizId === quiz.id, JSON.stringify(home?.document?.slides[0]?.background ?? home));

// --- a backup of one deck, or files made by hand
const zip = (parts) => Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([name, value]) => [name, typeof value === "string" ? strToU8(value) : value]))));
const decks = JSON.parse(strFromU8(entries["decks.json"]));
const spare = await api(other, "POST", "/decks", { name: "Spare" });
let bad = await open(other, spare.id, zip({ ...entries, "decks.json": JSON.stringify([decks[0], { ...decks[0], id: "deck_two" }]) }), "backup.zip");
check("several decks are a backup: refused, saying where it goes", bad?.importing?.state === "failed" && bad.importing.error.includes("Backups"), JSON.stringify(bad?.importing));
bad = await open(other, spare.id, zip({ "manifest.json": JSON.stringify({ ...manifest, version: 99 }) }), "newer.oneverse");
check("one from a newer Oneverse says so", bad?.importing?.state === "failed" && bad.importing.error.includes("newer Oneverse"), JSON.stringify(bad?.importing));
bad = await open(other, spare.id, zip({ "hello.txt": "hello" }), "notes.oneverse");
check("a zip that isn't one is refused", bad?.importing?.state === "failed" && bad.document.slides.length === 0, JSON.stringify(bad?.importing));
check("…a plain zip at once", (await open(other, spare.id, zip({ "hello.txt": "hello" }), "notes.zip"))?.status === 400);
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect width="10" height="10"/></svg>');
const page = Buffer.from("<script>alert(1)</script>");
const sha = (data) => createHash("sha256").update(data).digest("hex");
const file = (id, kind, mimeType, data) => ({ id, kind, mimeType, sha256: sha(data), filename: `${id}.bin`, sizeBytes: data.length, width: null, height: null });
const crafted = { ...decks[0], brand: undefined, files: [file("f_svg", "picture", "image/svg+xml", svg), file("f_page", "picture", "text/html", page)], document: { ...decks[0].document, slides: [{ id: "sld_c", elements: ["f_svg", "f_page"].map((id) => ({ id: `el_${id}`, kind: "picture", x: 0, y: 0, w: 10, h: 10, file: id })) }] } };
const made = await open(other, spare.id, zip({ "manifest.json": entries["manifest.json"], "decks.json": JSON.stringify([crafted]), [`files/${sha(svg)}`]: svg, [`files/${sha(page)}`]: page }), "crafted.oneverse");
const pictures = made?.files?.filter((one) => one.kind === "picture") ?? [];
const kept = pictures[0] && (await (await fetch(pictures[0].url)).text());
check("a picture that's a page is left out and counted, an SVG cleaned of its script", made?.importing?.state === "done" && made.importing.leftOut?.pictures === 1 && pictures.length === 1 && made.document.slides[0].elements.length === 1 && kept.includes("<rect") && !kept.includes("script"), JSON.stringify([made?.importing, kept]));

// --- a set's video in two languages, with subtitles (issue #996), made a presentation
const tmp = mkdtempSync("/tmp/deck-package-");
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-t", "1", `${tmp}/film.webm`]);
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine", "-t", "1", `${tmp}/dub.ogg`]);
const set = await api(maker, "POST", "/setlists", { name: `Deck file set ${stamp}` });
const film = (await api(maker, "POST", `/setlists/${set.id}/items`, { media: { name: "Film", shown: { kind: "video" } } })).items[0];
const media = `/setlists/${set.id}/items/${film.id}/media`;
for (const [query, body, name, type] of [["", readFileSync(`${tmp}/film.webm`), "film.webm", "video/webm"], ["?track=audio&language=fr", readFileSync(`${tmp}/dub.ogg`), "dub.ogg", "audio/ogg"], ["?track=captions&language=fr", "00:00.000 --> 00:01.000\nBonjour", "film.vtt", "text/vtt"]]) {
  r = await upload(maker, `${media}${query}`, body, name, type);
  check(`(${name} sent)`, r.status === 201, JSON.stringify(r.body).slice(0, 300));
}
await api(maker, "POST", `/setlists/${set.id}/items/${film.id}/slides`);
const filmFile = Buffer.from(await (await fetch((await api(maker, "POST", `/decks/${film.deck.id}/download`)).url)).arrayBuffer());
const dubbed = await open(other, (await api(other, "POST", "/decks", { name: "Film" })).id, filmFile, "Film.oneverse");
const video = dubbed?.document?.slides[0]?.elements[0];
const kindOf = (id) => dubbed.files.find((file) => file.id === id)?.kind;
check("a video keeps its languages and subtitles", !dubbed?.importing?.leftOut && kindOf(video?.audio?.[0].file) === "sound" && kindOf(video?.captions?.[0].file) === "captions" && video.captions[0].language === "fr", JSON.stringify([dubbed?.importing, video]));
r = await call(other, "PATCH", `/decks/${dubbed.id}`, { document: { ...dubbed.document, slides: [{ ...dubbed.document.slides[0], elements: [{ ...video, captions: [{ ...video.captions[0], file: video.file }] }] }] } });
check("…which can't be a file of another kind", r.status === 400, JSON.stringify(r.body).slice(0, 200));

finish();

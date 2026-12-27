// A set's own photos and videos (issue #906): added to it without making a presentation, shown on the
// screens as slides are, changed and removed with the item, their files gone with it; not listed in
// Oneverse Slides until they're turned into a presentation; a team's set keeps the team's.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const leader = await user("Setmedia leader");
const member = await user("Setmedia member");
const outsider = await user("Setmedia outsider");
const team = await api(leader, "POST", "/teams", { name: `Setmedia team ${stamp}` });
sql(`insert into "TeamMembership" (id, "teamId", "userId", role, "joinedAt", "updatedAt") values ('tmsm${stamp}', '${team.id}', '${member.id}', 'MEMBER', now(), now())`);
const set = await api(leader, "POST", "/setlists", { name: `Sunday ${stamp}`, teamId: team.id });
const items = `/setlists/${set.id}/items`;

const tmp = mkdtempSync("/tmp/set-media-");
const picture = (color) => {
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=${color}:size=64x48`, "-frames:v", "1", `${tmp}/${color}-${stamp}.png`]);
  return readFileSync(`${tmp}/${color}-${stamp}.png`);
};
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc=size=160x90:rate=10", "-t", "1", "-metadata", `title=${stamp}`, `${tmp}/clip.webm`]);
const clip = readFileSync(`${tmp}/clip.webm`);
const send = async (who, itemId, bytes, type, name, query = "") => {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  const answer = await fetch(`${API}${items}/${itemId}/media${query}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  return { status: answer.status, body: await answer.json() };
};
const view = (itemId, who = leader) => api(who, "GET", `${items}/${itemId}/song`);
const one = (answer, itemId) => answer.body.items.find((item) => item.id === itemId);
const count = (table, where) => Number(sql(`select count(*) from "${table}" where ${where}`));

// --- photos
let r = await call(leader, "POST", items, { media: { name: "Camp", shown: { kind: "photos", seconds: 5 } } });
const gallery = r.body.items?.[0];
check("photos are an item of their own, empty to start with", r.status === 201 && gallery?.kind === "DECK" && gallery.deck.name === "Camp" && gallery.deck.slides === 0 && gallery.deck.media?.kind === "photos", JSON.stringify(r.body).slice(0, 400));
for (const color of ["red", "green", "blue"]) r = await send(leader, gallery.id, picture(color), "image/png", `${color}.png`);
check("photos sent one by one are its slides", r.status === 201 && one(r, gallery.id).deck.slides === 3 && one(r, gallery.id).deck.timed === true, JSON.stringify(r.body).slice(0, 400));
let shown = await view(gallery.id, member);
check("who opens the set sees them, in order", shown.deck.document.slides.map((slide) => slide.name).join() === "red,green,blue" && shown.deck.media.seconds === 5 && shown.deck.files.length === 3, JSON.stringify(shown.deck).slice(0, 400));
check("…and their files", (await fetch(shown.deck.files[0].url)).headers.get("content-type") === "image/png");
const [red, green, blue] = shown.deck.document.slides.map((slide) => slide.id);
const deckId = shown.deck.id;
r = await call(leader, "PATCH", `${items}/${gallery.id}`, { media: { name: "Camp 2027", shown: { kind: "photos", seconds: null, fit: "cover" }, order: [blue, red], removed: [green] } });
shown = await view(gallery.id);
check("reordered, renamed, one taken out", r.status === 200 && shown.deck.name === "Camp 2027" && shown.deck.document.slides.map((slide) => slide.name).join() === "blue,red" && shown.deck.document.slides.every((slide) => slide.elements[0].x === 0 && slide.elements[0].w === 1920 && slide.elements[0].h === 1080 && slide.seconds === null), JSON.stringify([r.body.message, shown.deck]).slice(0, 400));
check("…its file gone with it", count("DeckFile", `"deckId"='${deckId}'`) === 2);
// The length of the whole gallery, its style, a crop and a point of interest (issue #909).
r = await call(leader, "PATCH", `${items}/${gallery.id}`, { media: { shown: { kind: "photos", total: 3, style: "canvas", photos: { [blue]: { crop: { l: 0.5, t: 0, r: 0, b: 0 }, focus: { x: 0.9, y: 0.5 } }, [green]: {} } } } });
shown = await view(gallery.id);
const print = shown.deck.document.slides[0];
const framed = print?.elements.find((element) => element.kind === "picture");
check("prints on a canvas, their time shared", r.status === 200 && shown.deck.document.slides.every((slide) => slide.seconds === 1.5 && slide.transition.effect === "canvas" && slide.elements.length === 2), JSON.stringify([r.body.message, shown.deck.document]).slice(0, 700));
check("…one cropped, as wide as what's left of it, the zoom going to its point", framed?.crop?.l === 0.5 && Math.abs(framed.w / framed.h - 32 / 48) < 0.01 && framed.zoom.x === 0.8, JSON.stringify(framed));
check("…nothing kept of a photo taken out", Object.keys(shown.deck.media.photos).join() === blue, JSON.stringify(shown.deck.media));
check("a crop that leaves nothing is refused", (await call(leader, "PATCH", `${items}/${gallery.id}`, { media: { shown: { kind: "photos", photos: { [blue]: { crop: { l: 0.6, t: 0, r: 0.6, b: 0 } } } } } })).status === 400);
// A phone's photo, lying on its side with a note to turn it.
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=orange:size=64x48", "-frames:v", "1", `${tmp}/turned.jpg`]);
const jpeg = readFileSync(`${tmp}/turned.jpg`);
const exif = Buffer.from("ffe1002245786966000049492a00080000000100120103000100000006000000000000000000".slice(0, 72), "hex");
r = await send(leader, gallery.id, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]), "image/jpeg", "turned.jpg");
const turned = (await view(gallery.id)).deck;
check("a photo turned by its phone has the size it's seen at", turned.files.some((file) => file.width === 48 && file.height === 64), JSON.stringify([r.body.message, turned.files]).slice(0, 400));
await call(leader, "PATCH", `${items}/${gallery.id}`, { media: { removed: [turned.document.slides.at(-1).id] } });
check("photos stay photos", (await call(leader, "PATCH", `${items}/${gallery.id}`, { media: { shown: { kind: "video" } } })).status === 400);
check("a file that isn't a photo is refused", (await send(leader, gallery.id, Buffer.from("hello"), "text/plain", "a.txt")).status === 400);
check("…nor a broken one", (await send(leader, gallery.id, Buffer.from("hello"), "image/png", "a.png")).status === 400);
check("a member who can't change the set can't add one", [403, 404].includes((await send(member, gallery.id, picture("white"), "image/png", "w.png")).status));
check("…nor someone who can't see it", (await send(outsider, gallery.id, picture("white"), "image/png", "w.png")).status === 404);

// --- a video
r = await call(leader, "POST", items, { media: { name: "Welcome", shown: { kind: "video", duration: 1 } } });
const film = r.body.items.at(-1);
r = await send(leader, film.id, clip, "video/webm", "welcome.webm");
shown = await view(film.id);
const element = shown.deck.document.slides[0]?.elements[0];
check("a video fills the item's one slide, with its sound", r.status === 201 && element?.kind === "video" && element.muted === false && shown.deck.document.slides[0].seconds === 1, JSON.stringify([r.body.message, shown.deck.document]).slice(0, 400));
check("an MKV is refused", (await send(leader, film.id, clip, "video/x-matroska", "a.mkv")).status === 400);
r = await call(leader, "PATCH", `${items}/${film.id}`, { media: { shown: { kind: "video", youtube: "dQw4w9WgXcQ", start: 12, end: 40 } } });
shown = await view(film.id);
check("a YouTube video in its place", r.status === 200 && shown.deck.document.slides[0].elements[0].kind === "youtube" && shown.deck.document.slides[0].elements[0].start === 12 && shown.deck.files.length === 0, JSON.stringify([r.body.message, shown.deck.document]).slice(0, 400));
check("…that starts nothing before its end", (await call(leader, "PATCH", `${items}/${film.id}`, { media: { shown: { kind: "video", youtube: "dQw4w9WgXcQ", start: 40, end: 12 } } })).status === 400);
r = await send(leader, film.id, clip, "video/webm", "welcome.webm");
check("…and a file again", one(r, film.id)?.deck.media.youtube === undefined && (await view(film.id)).deck.document.slides[0].elements[0].kind === "video", JSON.stringify(r.body).slice(0, 300));

r = await call(leader, "PATCH", `${items}/${film.id}`, { media: { shown: { kind: "video", start: 0.2, end: 0.7, duration: 1 } } });
// --- its languages and subtitles (issue #996)
const srt = Buffer.from("1\r\n00:00:00,100 --> 00:00:00,900\r\nD\xe9j\xe0 <i>vu</i>\r\n", "latin1");
r = await send(leader, film.id, srt, "application/x-subrip", "clip.fr.srt", "?track=captions&language=fre");
const sound = readFileSync((execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=500", "-t", "1", `${tmp}/dub.ogg`]), `${tmp}/dub.ogg`));
const dubbed = await send(leader, film.id, sound, "audio/ogg", "dub.ogg", "?track=audio&language=es&name=Dub&original=true");
shown = await view(film.id);
const spoken = () => shown.deck.document.slides[0].elements[0];
check("subtitles and another language go with a video", r.status === 201 && dubbed.status === 201 && spoken().captions?.[0].language === "fr" && spoken().audio?.[0].name === "Dub" && spoken().audio[0].original === true, JSON.stringify([r.body.message, dubbed.body.message, spoken()]));
const written = await fetch(shown.deck.files.find((file) => file.id === spoken().captions[0].file).url);
check("…the subtitles kept as WebVTT, their accents right", (await written.clone().text()).includes("00:00:00.100 --> 00:00:00.900\nDéjà vu"), await written.text());
check("subtitles that aren't are refused", (await send(leader, film.id, Buffer.from("hello"), "text/plain", "a.srt", "?track=captions&language=fr")).status === 400);
check("…and a track without its language", (await send(leader, film.id, srt, "text/plain", "a.srt", "?track=captions")).status === 400);
check("…or for photos", (await send(leader, gallery.id, srt, "text/plain", "a.srt", "?track=captions&language=fr")).status === 400);
r = await call(leader, "PATCH", `${items}/${film.id}`, { media: { tracks: { language: "en", audio: [{ file: spoken().audio[0].file, language: "pt-BR" }, { file: "someone-elses", language: "fr" }] } } });
shown = await view(film.id);
check("a language put right, the subtitles taken off with their file, one that isn't its own ignored", r.status === 200 && spoken().language === "en" && spoken().audio.length === 1 && spoken().audio[0].language === "pt-BR" && !spoken().captions && shown.deck.files.length === 2, JSON.stringify([r.body.message, spoken()]));
r = await call(leader, "PATCH", `${items}/${film.id}`, { media: { shown: { kind: "video", end: 0.7 } } });
shown = await view(film.id);
check("…kept as the video is changed", spoken().audio?.length === 1 && spoken().end === 0.7);
check("…its in and out points to a tenth of a second", (await view(film.id)).deck.document.slides[0].elements[0].end === 0.7, JSON.stringify(r.body).slice(0, 300));

// --- audio (issue #909)
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "2", "-metadata", `title=${stamp}`, `${tmp}/tone.wav`]);
const tone = readFileSync(`${tmp}/tone.wav`);
r = await call(leader, "POST", items, { media: { name: "Walk-in", shown: { kind: "audio", loop: true } } });
const music = r.body.items.at(-1);
await send(leader, music.id, tone, "audio/x-wav", "one.wav", "?seconds=2");
r = await send(leader, music.id, tone, "audio/wav", "two.wav", "?seconds=2");
shown = await view(music.id, member);
const tracks = shown.deck.document.slides;
check("tracks are its slides, each as long as it lasts", r.status === 201 && tracks.map((slide) => `${slide.name} ${slide.seconds} ${slide.elements[0].kind}`).join() === "one 2 sound,two 2 sound", JSON.stringify([r.body.message, shown.deck.document]).slice(0, 500));
check("…and their files", (await fetch(shown.deck.files[0].url)).headers.get("content-type") === "audio/wav");
r = await call(leader, "PATCH", `${items}/${music.id}`, { media: { shown: { kind: "audio", title: true, tracks: { [tracks[1].id]: { name: "Welcome", start: 0.5, end: 1.4, duration: 2 } } }, order: [tracks[1].id, tracks[0].id] } });
shown = await view(music.id);
check("renamed, moved, their names on the screen", shown.deck.document.slides.map((slide) => slide.elements.find((element) => element.kind === "text")?.paragraphs[0].runs[0].text).join() === "Welcome,one", JSON.stringify([r.body.message, shown.deck.document]).slice(0, 500));
check("…its in and out points kept", shown.deck.document.slides[0].seconds === 1 && shown.deck.document.slides[0].elements[0].start === 0.5 && shown.deck.document.slides[0].elements[0].end === 1.4, JSON.stringify(shown.deck.document).slice(0, 400));
check("a track that ends before it starts is refused", (await call(leader, "PATCH", `${items}/${music.id}`, { media: { shown: { kind: "audio", tracks: { [tracks[1].id]: { start: 2, end: 1 } } } } })).status === 400);
check("a picture isn't a track", (await send(leader, music.id, picture("white"), "image/png", "w.png")).status === 400);
check("audio stays audio", (await call(leader, "PATCH", `${items}/${music.id}`, { media: { shown: { kind: "photos" } } })).status === 400);

// --- not a presentation, until it's made one
check("they aren't in Oneverse Slides", !(await api(leader, "GET", "/decks")).some((deck) => [deckId, film.deck.id].includes(deck.id)) && (await call(leader, "GET", `/decks/${deckId}`)).status === 404);
const other = await api(leader, "POST", "/setlists", { name: `Other ${stamp}` });
check("…nor put in another set", (await call(leader, "POST", `/setlists/${other.id}/items`, { deckId })).status === 404);
r = await call(leader, "POST", `${items}/${gallery.id}/slides`);
check("turned into a presentation, it's the team's and opens in Slides", r.status === 200 && one(r, gallery.id).deck.id === deckId && !one(r, gallery.id).deck.media && (await api(leader, "GET", `/decks/${deckId}`)).ownerTeamId === team.id, JSON.stringify([r.status, one(r, gallery.id)?.deck, await api(leader, "GET", `/decks/${deckId}`)]).slice(0, 700));

// --- gone with the item, the set, the team
await call(leader, "DELETE", `${items}/${gallery.id}`);
check("a presentation stays when it's taken out", count("Deck", `id='${deckId}'`) === 1);
await call(leader, "DELETE", `/decks/${deckId}`);
const filmDeck = (await view(film.id)).deck.id;
await call(leader, "DELETE", `${items}/${film.id}`);
check("a video goes with its item", count("Deck", `id='${filmDeck}'`) === 0);
const add = async (setId) => (await api(leader, "POST", `/setlists/${setId}/items`, { media: { name: "Link", shown: { kind: "video", youtube: "dQw4w9WgXcQ" } } })).items.at(-1).deck.id;
let left = await add(other.id);
await call(leader, "DELETE", `/setlists/${other.id}`);
check("…and with its set", count("Deck", `id='${left}'`) === 0);
left = await add(set.id);
r = await call(leader, "DELETE", `/teams/${team.id}`);
check("…and with its team, which it doesn't hold back", r.status < 300 && count("Deck", `id='${left}'`) === 0, JSON.stringify(r.body));

finish();

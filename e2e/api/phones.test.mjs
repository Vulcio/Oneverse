// A set's public link (issues #818, #933): turned on by whoever edits it or runs its screens, opened by anyone
// who has it, without an account. The page gets the whole set, or while someone presents what they've shown so far - no chords, no notes, nobody's name, no hidden
// slide, nothing of a quiz before it's played - and where what's presented is on it, until it's turned off.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { withPhoneChanges } from "../../packages/core/dist/index.js";
import { syncDevice } from "../lib/sync-device.mjs";

const lead = await user("Phones lead");
const member = await user("Phones member");
const outsider = await user("Phones outsider");
const team = await api(lead, "POST", "/teams", { name: `Phones team ${stamp}` });
const invite = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${invite.token}`);

const song = await api(lead, "POST", "/song-versions", {
  artists: ["John Newton"], title: `Amazing Phones ${stamp}`, language: "en", teamId: team.id, copyright: "Public domain", contentFormat: "CHORDPRO",
  content: "{start_of_verse}\n[G]Amazing grace\nhow [C]sweet the sound\n{end_of_verse}\n{start_of_chorus}\nMy chains are gone\n{end_of_chorus}\n",
});
const set = await api(lead, "POST", "/setlists", { name: `Phones set ${stamp}`, teamId: team.id });
await api(lead, "POST", `/setlists/${set.id}/items`, { songVersionId: song.id });
await api(lead, "POST", `/setlists/${set.id}/items`, { text: { title: "Welcome", body: "Good morning\n\nCoffee after" } });
const deck = await api(lead, "POST", "/decks", { name: `Phones deck ${stamp}`, teamId: team.id });
const words = (id, text) => ({ id, kind: "text", x: 0, y: 0, w: 800, h: 200, paragraphs: [{ runs: [{ text }] }] });
const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
await api(lead, "POST", `/teams/${team.id}/events`, { title: "Phones evening", date: tomorrow, startTime: "18:00", durationMinutes: 60, timeZone: "UTC", onScreens: true });
const calendar = { id: "el_cal", kind: "widget", widget: "calendar", x: 0, y: 300, w: 800, h: 400, options: { calendar: { teamId: team.id } } };
await api(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_a", notes: "Private note", elements: [words("el_a", "First point"), calendar] }, { id: "sld_b", elements: [words("el_b", "Second point")] }, { id: "sld_h", hidden: true, elements: [words("el_h", "Kept back")] }] } });
await api(lead, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
const question = { id: "qst_ph_1", kind: "single", prompt: "Which sea?", choices: [{ id: "qch_ph_red", text: "Red", correct: true }, { id: "qch_ph_dead", text: "Dead" }], seconds: 60 };
const quiz = await api(lead, "POST", "/quizzes", { name: `Phones quiz ${stamp}`, teamId: team.id, document: { $schema: "quiz-document/v1", revision: 0, questions: [question] } });
const { items } = await api(lead, "POST", `/setlists/${set.id}/items`, { quizId: quiz.id });
const [songItem, textItem, deckItem, quizItem] = items;

// --- who shares it
const path = `/setlists/${set.id}/phones`;
check("no link at first", (await api(lead, "GET", path)).link === null);
check("a member who can't change it doesn't make one", (await call(member, "PUT", path)).status === 403);
check("someone else doesn't find it", (await call(outsider, "PUT", path)).status === 404);
check("signed out, neither", (await fetch(`${API}${path}`, { method: "PUT" })).status === 401);
const { link } = await api(lead, "PUT", path);
check("turned on: an address that can't be guessed", /\/m\/[a-hj-np-z2-9]{4}(-[a-hj-np-z2-9]{4}){2}$/.test(link.url) && link.followers === 0 && link.readAhead === false, JSON.stringify(link));
check("asked again: the same", (await api(lead, "PUT", path)).link.url === link.url);
const codeOf = (one) => one.url.split("/").pop();

// --- what it opens
const visit = async (code) => {
  const response = await fetch(`${API}/phones/${code}`);
  return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
};
const r = await visit(codeOf(link));
check("anyone opens it: the set's name", r.status === 200 && r.body.set.name === set.name && r.cache === "no-store", JSON.stringify(r));
check("…however it's typed", (await visit(codeOf(link).replaceAll("-", "").toUpperCase())).status === 200);
check("another opens nothing", (await visit("zzzz-zzzz-zzzz")).status === 404 && (await visit(codeOf(link).slice(0, 9))).status === 404);

/** A phone on /sync, with no account. */
const phone = async (code) => {
  const ws = new WebSocket(`${API.replace(/^http/, "ws")}/sync`);
  const heard = [];
  const state = { items: null, at: null, ended: false, closed: false, all: heard };
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    heard.push(message);
    if (message.type !== "phone") return;
    if (message.items) state.items = message.items;
    if (message.changes) state.items = withPhoneChanges(state.items, message.changes);
    if (message.ended) state.ended = true;
    state.at = message.at;
  };
  ws.onclose = () => (state.closed = true);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  ws.send(JSON.stringify({ type: "phone-watch", code }));
  state.until = async (test, ms = 5000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 30))) if (test(state)) return true;
    return false;
  };
  state.send = (message) => ws.send(JSON.stringify(message));
  state.close = () => ws.close();
  return state;
};

// --- the whole set, with nobody presenting
const seen = await phone(codeOf(link));
check("nobody presents: the whole set is there", await seen.until((s) => s.items?.length === 4 && !s.at.itemId), JSON.stringify(seen.all).slice(0, 300));
const [songPage, textPage, deckPage, quizPage] = seen.items;
check("a song's words, all of them, by section", songPage.title === song.title && songPage.slides.map((one) => one.lines.join("|")).join(" / ") === "Amazing grace|how sweet the sound / My chains are gone", JSON.stringify(songPage));
check("…with its writer and copyright", songPage.credit.includes("© Public domain") || songPage.credit.includes("Public domain"), JSON.stringify(songPage.credit));
check("…without its chords", !/"sounding"|\[G\]|"chords"/.test(JSON.stringify(seen.items)));
check("a text's paragraphs", textPage.title === "Welcome" && textPage.slides.length === 2, JSON.stringify(textPage));
check("a presentation's slides, its calendar's events (issue #650)", deckPage.kind === "slides" && deckPage.document.slides.map((one) => one.id).join() === "sld_a,sld_b" && Object.values(deckPage.calendars).flat().some((one) => one.title === "Phones evening"), JSON.stringify(deckPage).slice(0, 300));
check("…not its notes, nor a hidden slide", !/Private note|Kept back/.test(JSON.stringify(seen.items)));
check("a quiz: its name, not what it asks", quizPage.kind === "quiz" && quizPage.title === quiz.name && !JSON.stringify(seen.items).includes("Which sea"), JSON.stringify(quizPage));
check("nobody's name or account", ![lead.email, "Phones lead", "ownerUserId", "teamId\":\"" ].some((one) => JSON.stringify(songPage).includes(one) || JSON.stringify(textPage).includes(one)));
seen.send({ type: "join", setId: set.id });
check("it can't join the set", await seen.until((s) => s.all.some((m) => m.type === "error" && m.code === "unauthorized")));
const wrong = await phone("not-a-code");
check("a code that was never given follows nothing", await wrong.until((s) => s.ended), JSON.stringify(wrong.all));
wrong.close();
check("who made it sees how many have it open", (await api(lead, "GET", path)).link.followers === 1);

// --- changed while it's read
await api(lead, "PATCH", `/setlists/${set.id}/items/${textItem.id}`, { text: { title: "Welcome", body: "Good evening" } });
check("a change to the set shows by itself", await seen.until((s) => s.items[1].slides[0].lines.join() === "Good evening"), JSON.stringify(seen.items[1]));

// --- following what's presented
const desk = await syncDevice(lead);
desk.send({ type: "join", setId: set.id, deviceId: `phones-desk-${stamp}` });
const joined = await desk.next((m) => m.type === "session");
check("phones aren't listed in the set", joined?.members.length === 1, JSON.stringify(joined?.members));
desk.send({ type: "command", id: `lead-${stamp}`, op: { kind: "lead" } });
await desk.next((m) => m.type === "ack" && m.id === `lead-${stamp}`);
let basedOn = 0;
const present = async (item, slide, more = {}) => {
  const id = `p-${basedOn}-${stamp}`;
  desk.send({ type: "command", id, op: { kind: "present", presenting: { itemId: item.id, slide, black: false, ...more }, basedOn } });
  const answer = await desk.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);
  if (answer?.type !== "ack") check(`presented ${id}`, false, JSON.stringify(answer));
  basedOn += 1;
};
const ids = (s) => s.items.map((one) => one.id).join();
const slides = (s) => s.items.find((one) => one.id === deckItem.id)?.document.slides.map((one) => one.id).join();
check("Live started, nothing presented: still the whole set", seen.items.length === 4 && !seen.at.rest);
await present(songItem, 0);
check("a song's slide: where it is", await seen.until((s) => s.at.itemId === songItem.id && s.at.slide === 0), JSON.stringify(seen.at));
check("…nothing past it, and there's more (issue #937)", ids(seen) === songItem.id && seen.at.rest === true, ids(seen));
check("…the song in full, to sing along", seen.items[0].slides.length === 2);
await present(songItem, 0, { line: 1 });
check("the line sung", await seen.until((s) => s.at.line === 1), JSON.stringify(seen.at));
await present(deckItem, 1);
check("a presentation's slide", await seen.until((s) => s.at.slideId === "sld_b"), JSON.stringify(seen.at));
check("…that one, not one passed over", slides(seen) === "sld_b" && ids(seen) === `${songItem.id},${deckItem.id}`, slides(seen));
const late = await phone(codeOf(link));
check("a phone that comes late has what's been presented, and where it is", (await late.until((s) => s.items && s.at.slideId === "sld_b")) && ids(late) === ids(seen), JSON.stringify(late.at));
check("…and is never sent the rest", !/First point|Good evening/.test(JSON.stringify(late.all)));
const from = seen.all.length;
await present(deckItem, 0);
check("another slide of it comes, in its place", await seen.until((s) => slides(s) === "sld_a,sld_b"), slides(seen));
check("…alone, without what's there already", !/Second point|Amazing grace/.test(JSON.stringify(seen.all.slice(from))));
await present(songItem, 0, { black: true });
check("the screens black: nowhere, what's been presented still there, not the rest", await seen.until((s) => !s.at.itemId && s.at.rest && ids(s) === `${songItem.id},${deckItem.id}`), ids(seen));
await present(textItem, 0, { black: true });
await new Promise((resolve) => setTimeout(resolve, 300));
check("…nor what's made ready in the dark", ids(seen) === `${songItem.id},${deckItem.id}`, ids(seen));

// --- reading ahead, when whoever shares it lets people
check("a member who can't change the set doesn't open the rest", (await call(member, "PATCH", path, { readAhead: true })).status === 403);
check("readAhead is asked for", (await call(lead, "PATCH", path, {})).status === 400);
check("let: the same link", (await api(lead, "PATCH", path, { readAhead: true })).link.url === link.url);
check("…and the whole set at once", await seen.until((s) => s.items.length === 4 && !s.at.rest), ids(seen));
check("no longer: only what's been presented", (await api(lead, "PATCH", path, { readAhead: false })).link.readAhead === false && (await seen.until((s) => s.items.length === 2 && s.at.rest)), ids(seen));
await present(songItem, 1);
await seen.until((s) => s.at.slide === 1);
desk.send({ type: "stage", layers: { show: { content: false } } });
check("the words hidden from the screens: nowhere", await seen.until((s) => !s.at.itemId));
await present(textItem, 0);
await new Promise((resolve) => setTimeout(resolve, 300));
check("…what's moved to meanwhile isn't out", ids(seen) === `${songItem.id},${deckItem.id}`, ids(seen));
desk.send({ type: "stage", layers: { show: { content: true } } });
check("…and back: it is", await seen.until((s) => s.at.itemId === textItem.id && s.items.length === 3), JSON.stringify(seen.at));

// --- a quiz
await present(quizItem, 0);
check("a quiz played: its code, to play on the same page", await seen.until((s) => s.at.quiz?.code), JSON.stringify(seen.at));
check("everything's been presented: no more to come", seen.items.length === 4 && !seen.at.rest, JSON.stringify(seen.at));
check("…not its right answer", !JSON.stringify(seen.all).includes("correct"));
const run = await (await fetch(`${API}/quiz-runs/code/${seen.at.quiz.code}`)).json();
check("its code opens the quiz", run.name === quiz.name && run.joinable, JSON.stringify(run));

// --- Live ending doesn't end it
desk.send({ type: "end" });
check("Live ended: the whole set", (await seen.until((s) => !s.at.itemId)) && !seen.ended && seen.items.length === 4);
check("…and so does the link", (await api(lead, "GET", path)).link?.url === link.url && (await visit(codeOf(link))).status === 200);

const next = await syncDevice(lead);
next.send({ type: "join", setId: set.id, deviceId: `phones-next-${stamp}` });
await next.next((m) => m.type === "session");
next.send({ type: "command", id: `next-${stamp}`, op: { kind: "lead" } });
await next.next((m) => m.type === "ack" && m.id === `next-${stamp}`);
next.send({ type: "command", id: `text-${stamp}`, op: { kind: "present", presenting: { itemId: textItem.id, slide: 0, black: false }, basedOn: 0 } });
check("presented another time: from nothing again", await seen.until((s) => ids(s) === textItem.id && s.at.rest), ids(seen));
next.send({ type: "command", id: `off-${stamp}`, op: { kind: "end" } });
check("…and whole once more", await seen.until((s) => s.items.length === 4 && !s.at.rest));
next.close();

// --- turned off
await call(lead, "DELETE", path);
check("turned off: the phones are told, and let go", (await seen.until((s) => s.ended && s.closed)) && (await late.until((s) => s.ended)));
check("it opens nothing now", (await visit(codeOf(link))).status === 404 && (await api(lead, "GET", path)).link === null);
const again = await phone(codeOf(link));
check("nor on /sync", await again.until((s) => s.ended));
again.close();
check("turned on again: another link", (await api(lead, "PUT", path)).link.url !== link.url);
desk.close();

finish();

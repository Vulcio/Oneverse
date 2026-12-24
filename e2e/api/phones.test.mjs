// A set followed on phones (issue #818): shared by whoever runs its screens, followed by anyone with its
// link, without an account. A phone gets what's shown now and nothing else - not what comes next, no
// chords, no notes, nobody's name - and nothing at all once it's stopped or Live ends.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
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
await api(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_a", notes: "Private note", elements: [words("el_a", "First point"), calendar] }, { id: "sld_b", elements: [words("el_b", "Second point")] }] } });
await api(lead, "POST", `/setlists/${set.id}/items`, { deckId: deck.id });
const question = { id: "qst_ph_1", kind: "single", prompt: "Which sea?", choices: [{ id: "qch_ph_red", text: "Red", correct: true }, { id: "qch_ph_dead", text: "Dead" }], seconds: 60 };
const quiz = await api(lead, "POST", "/quizzes", { name: `Phones quiz ${stamp}`, teamId: team.id, document: { $schema: "quiz-document/v1", revision: 0, questions: [question] } });
const { items } = await api(lead, "POST", `/setlists/${set.id}/items`, { quizId: quiz.id });
const [songItem, textItem, deckItem, quizItem] = items;

// --- who shares it
const path = `/setlists/${set.id}/phones`;
check("not shared at first", (await api(lead, "GET", path)).link === null);
check("a member who can't run its screens doesn't share it", (await call(member, "PUT", path)).status === 403);
check("someone else doesn't find it", (await call(outsider, "PUT", path)).status === 404);
check("signed out, neither", (await fetch(`${API}${path}`, { method: "PUT" })).status === 401);
const { link } = await api(lead, "PUT", path);
check("shared: a code and its page", /^[A-HJ-NP-Z2-9]{6}$/.test(link.code) && link.url.endsWith(`/m/${link.code}`) && link.followers === 0, JSON.stringify(link));
check("shared again: the same", (await api(lead, "PUT", path)).link.code === link.code);

// --- what its code opens
const visit = async (code) => {
  const response = await fetch(`${API}/phones/${code}`);
  return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
};
let r = await visit(link.code.toLowerCase());
check("anyone opens it, by its code as typed: the set's name", r.status === 200 && r.body.set.name === set.name && r.cache === "no-store", JSON.stringify(r));
check("…and nothing of what's in it", Object.keys(r.body).sort().join() === "set,token" && Object.keys(r.body.set).sort().join() === "eventDate,fromEvent,name", JSON.stringify(r.body));
check("another code opens nothing", (await visit("ZZZZZZ")).status === 404);

/** A phone on /sync, with no account. */
const phone = async (token) => {
  const ws = new WebSocket(`${API.replace(/^http/, "ws")}/sync`);
  const heard = [];
  const state = { content: null, at: null, closed: false, all: heard };
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    heard.push(message);
    if (message.type !== "phone") return;
    if (message.content) state.content = message.content;
    state.at = message.at;
  };
  ws.onclose = () => (state.closed = true);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  ws.send(JSON.stringify({ type: "phone-watch", token }));
  state.until = async (test, ms = 5000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 30))) if (test(state)) return true;
    return false;
  };
  state.send = (message) => ws.send(JSON.stringify(message));
  state.close = () => ws.close();
  return state;
};
const seen = await phone(r.body.token);
check("before it starts, it waits", await seen.until((s) => s.content?.kind === "waiting"), JSON.stringify(seen.content));
seen.send({ type: "join", setId: set.id });
check("it can't join the set", await seen.until((s) => s.all.some((m) => m.type === "error" && m.code === "unauthorized")));
const wrong = await phone("not-a-token");
check("a token that was never given follows nothing", await wrong.until((s) => s.content?.kind === "ended"), JSON.stringify(wrong.content));
wrong.close();
check("who shares it sees how many follow", (await api(lead, "GET", path)).link.followers === 1);

// --- what's shown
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
await present(songItem, 0);
check("a song's slide: its words and title", await seen.until((s) => s.content?.lines?.join("|") === "Amazing grace|how sweet the sound" && s.content.title === song.title), JSON.stringify(seen.content));
check("…with its copyright", seen.content.credit.includes("© Public domain"), JSON.stringify(seen.content.credit));
check("…not the words to come, nor a chord", !JSON.stringify(seen.all).includes("chains") && !JSON.stringify(seen.all).includes('"sounding"'));
const before = seen.all.length;
await present(songItem, 0, { line: 1 });
check("the line sung moves without the words sent again", (await seen.until((s) => s.at?.line === 1)) && seen.all.slice(before).filter((m) => m.type === "phone").every((m) => !m.content), JSON.stringify(seen.all.slice(before)));
await present(songItem, 0, { black: true });
check("the screens black: it waits", await seen.until((s) => s.content.kind === "waiting"));
await present(textItem, 0);
check("a text", await seen.until((s) => s.content.lines?.join() === "Good morning" && s.content.title === "Welcome"), JSON.stringify(seen.content));
check("…without its next paragraph", !JSON.stringify(seen.all).includes("Coffee"));
desk.send({ type: "stage", layers: { show: { content: false } } });
check("the words hidden from the screens: it waits", await seen.until((s) => s.content.kind === "waiting"));
desk.send({ type: "stage", layers: { show: { content: true } } });
check("…and back", await seen.until((s) => s.content.kind === "words"));
await present(deckItem, 0);
check("a presentation's slide, alone", await seen.until((s) => s.content.kind === "slide" && s.content.document.slides.map((one) => one.id).join() === "sld_a"), JSON.stringify(seen.content).slice(0, 300));
check("…with its calendar's events (issue #650)", Object.values(seen.content.calendars ?? {}).flat().some((one) => one.title === "Phones evening"), JSON.stringify(seen.content.calendars));
check("…without its notes or the slide after", !JSON.stringify(seen.all).includes("Private note") && !JSON.stringify(seen.all).includes("Second point"));

const late = await phone(r.body.token);
check("a phone that comes late sees what's on now", await late.until((s) => s.content?.kind === "slide"), JSON.stringify(late.content));

// --- the set changed while it's shown
const [fresh] = await Promise.all([seen.until((s) => s.content.kind === "words" && s.content.lines.join() === "Good evening"), (async () => {
  await api(lead, "PATCH", `/setlists/${set.id}/items/${textItem.id}`, { text: { title: "Welcome", body: "Good evening" } });
  await present(textItem, 0);
})()]);
check("a text changed since: its new words", fresh, JSON.stringify(seen.content));

// --- a quiz
await present(quizItem, 0);
check("a quiz: its code, to play on the same page", await seen.until((s) => s.content.kind === "quiz" && s.content.code), JSON.stringify(seen.content));
check("…not its right answer", !JSON.stringify(seen.all).includes("correct"));
const run = await (await fetch(`${API}/quiz-runs/code/${seen.content.code}`)).json();
check("its code opens the quiz", run.name === quiz.name && run.joinable, JSON.stringify(run));

// --- stopped
await call(lead, "DELETE", path);
check("stopped: the phones are told, and let go", (await seen.until((s) => s.content.kind === "ended" && s.closed)) && (await late.until((s) => s.content.kind === "ended")), JSON.stringify(seen.content));
check("its code opens nothing now", (await visit(link.code)).status === 404);
const again = await phone(r.body.token);
check("nor does its token", await again.until((s) => s.content?.kind === "ended"));
again.close();

// --- Live ending ends it
const second = (await api(lead, "PUT", path)).link;
check("shared again: another code", second.code !== link.code);
const opened = (await visit(second.code)).body;
const last = await phone(opened.token);
check("it follows from what's on now", await last.until((s) => s.content?.kind === "quiz"), JSON.stringify(last.content));
desk.send({ type: "end" });
check("Live ended: it's over for the phones too", await last.until((s) => s.content.kind === "ended"), JSON.stringify(last.content));
check("…and the link's gone", (await api(lead, "GET", path)).link === null);

// --- past its time
const third = (await api(lead, "PUT", path)).link;
sql(`update "SetPhoneLink" set "expiresAt" = now() - interval '1 minute' where "setlistId" = '${set.id}'`);
check("past its time, it opens nothing", (await visit(third.code)).status === 404 && (await api(lead, "GET", path)).link === null);
desk.close();

finish();

// Quizzes in sets, Live and on screens (issue #709). A deck in a set brings its Quiz slides' quizzes,
// for everyone the set is shown to, as it does its slides; so a deck shows only quizzes its savers
// could open.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";
import { syncDevice } from "../lib/sync-device.mjs";

const lead = await user("Quiz set lead");
const member = await user("Quiz set member");
const stranger = await user("Quiz set stranger");
const team = await api(lead, "POST", "/teams", { name: `Quiz set team ${stamp}` });
const link = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${link.token}`);

const question = { id: "qst_set_1", kind: "single", prompt: "Which sea did Moses cross?", choices: [{ id: "qch_set_red", text: "Red", correct: true }, { id: "qch_set_dead", text: "Dead" }], seconds: 20 };
const quiz = await api(lead, "POST", "/quizzes", { name: `Set quiz ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [question] } });
const secret = await api(stranger, "POST", "/quizzes", { name: `Secret ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [question] } });
const quizSlide = (quizId, id = "sld_set_quiz") => ({ id, quiz: { quizId }, background: { color: "#000000" }, elements: [{ id: `el_${id.slice(4)}_q`, kind: "question", x: 80, y: 60, w: 1300, h: 200 }, { id: `el_${id.slice(4)}_c`, kind: "choices", x: 80, y: 660, w: 1760, h: 380 }] });

// --- only a quiz its saver can open
const deck = await api(lead, "POST", "/decks", { name: `Set deck ${stamp}`, teamId: team.id });
let r = await call(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [quizSlide(secret.id)] } });
check("a deck can't show a quiz its saver can't open", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "POST", "/decks", { name: `Other ${stamp}`, document: { ...deck.document, revision: 0, slides: [quizSlide(secret.id)] } });
check("nor be made with one", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [quizSlide(quiz.id)] } });
check("its own quiz, yes", r.status === 200, JSON.stringify(r.body));
const saved = r.body;

// --- in a set
const set = await api(lead, "POST", "/setlists", { name: `Quiz set ${stamp}`, teamId: team.id });
const item = (await api(lead, "POST", `/setlists/${set.id}/items`, { deckId: deck.id })).items.find((one) => one.kind === "DECK");
const view = await api(member, "GET", `/setlists/${set.id}/items/${item.id}/song`);
check("a deck in a set brings its quiz, for the team's members too", view.deck?.quizzes?.[quiz.id]?.document.questions[0]?.prompt === question.prompt && view.deck.quizzes[quiz.id].name === quiz.name, JSON.stringify(view.deck?.quizzes));
r = await call(member, "GET", `/quizzes/${quiz.id}`);
const offline = await api(member, "GET", `/setlists/${set.id}/offline`);
check("…and in the set's copy kept offline", offline.songs.some((one) => one.deck?.quizzes?.[quiz.id]), JSON.stringify(offline.songs.map((one) => one.item.kind)));
check("though the member can't open the quiz on its own", r.status === 404 || r.status === 403, String(r.status));
check("…and the quiz's own deck view still says what its reader sees", (await api(member, "GET", `/decks/${deck.id}`)).quizzes?.[quiz.id] === null);

// --- a member's save keeps it, though they can't open it
r = await call(lead, "POST", `/teams/${team.id}/invite-links`, { role: "ADMIN" });
const admin = await user("Quiz set admin");
await api(admin, "POST", `/teams/join/${r.body.token}`);
r = await call(admin, "PATCH", `/decks/${deck.id}`, { document: { ...saved.document, slides: [...saved.document.slides, { id: "sld_more", background: { color: "#111111" }, elements: [] }] } });
check("another editor's save keeps the quiz it already showed", r.status === 200, JSON.stringify(r.body));

// --- a quiz on its own in a set
const own = await api(lead, "POST", "/quizzes", { name: `Own quiz ${stamp}`, teamId: team.id, document: { $schema: "quiz-document/v1", revision: 0, questions: [{ ...question, id: "qst_set_own" }, { id: "qst_set_slide", kind: "slide", prompt: "Break", choices: [], points: "none" }] } });
r = await call(lead, "POST", `/setlists/${set.id}/items`, { quizId: secret.id });
check("a quiz one can't see can't be put in a set", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "POST", `/setlists/${set.id}/items`, { quizId: own.id, deckId: deck.id });
check("one thing per item", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "POST", `/setlists/${set.id}/items`, { quizId: own.id });
const quizItem = r.body.items?.find((one) => one.kind === "QUIZ");
check("a quiz on its own: its name and how many questions, not its slides", quizItem?.quiz?.id === own.id && quizItem.quiz.name === own.name && quizItem.quiz.questions === 1 && quizItem.deck === null, JSON.stringify(quizItem));
const quizView = await api(member, "GET", `/setlists/${set.id}/items/${quizItem.id}/song`);
const slide = quizView.quiz?.document.slides[0];
check("its view: a deck of one Quiz slide with the quiz, its ids the same for everyone", quizView.quiz?.id === own.id && quizView.quiz.document.slides.length === 1 && slide.quiz.quizId === own.id && slide.id === (await api(lead, "GET", `/setlists/${set.id}/items/${quizItem.id}/song`)).quiz.document.slides[0].id && quizView.quiz.quizzes[own.id].document.questions.length === 2 && quizView.deck === null, JSON.stringify(quizView.quiz));
check("its slide's parts: the question, the time, how to join, its media and answers", ["question", "countdown", "join", "media", "choices"].every((kind) => slide.elements.some((element) => element.kind === kind)), JSON.stringify(slide.elements.map((element) => element.kind)));
const copy = await api(member, "GET", `/setlists/${set.id}/offline`);
check("…and in the set's copy kept offline", copy.songs.some((one) => one.quiz?.id === own.id), JSON.stringify(copy.songs.map((one) => one.item.kind)));

// --- played from Live: presenting its slide's steps runs it
const anonymous = async (method, path, body, headers = {}) => {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const pairing = (await anonymous("POST", "/screens/pairings")).body;
await call(lead, "POST", `/screens/pairings/${pairing.code}/confirm`, { name: "Quiz TV", owner: { kind: "team", id: team.id }, setlistId: set.id });
const screenToken = (await anonymous("POST", `/screens/pairings/${pairing.pairingId}/claim`, { secret: pairing.secret })).body.token;
const desk = await syncDevice(lead);
desk.send({ type: "join", setId: set.id, deviceId: `quiz-desk-${stamp}` });
await desk.next((m) => m.type === "session");
desk.send({ type: "command", id: `lead-q-${stamp}`, op: { kind: "lead" } });
await desk.next((m) => m.type === "ack" && m.id === `lead-q-${stamp}`);
let basedOn = 0;
const present = async (slide) => {
  const id = `p-${slide}-${basedOn}-${stamp}`;
  desk.send({ type: "command", id, op: { kind: "present", presenting: { itemId: quizItem.id, slide, black: false }, basedOn } });
  const a = await desk.next((m) => (m.type === "ack" || m.type === "error") && m.id === id);
  basedOn += 1;
  return a;
};
const runsWhere = async (who, test) => {
  for (let i = 0; i < 40; i++) {
    const runs = who === "screen" ? (await anonymous("GET", "/screens/current/quiz-runs", undefined, { Authorization: `Screen ${screenToken}` })).body : await api(who, "GET", `/setlists/${set.id}/quiz-runs`);
    if (Array.isArray(runs) && test(runs)) return runs;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
};
check("nothing runs before its slide is shown", (await api(member, "GET", `/setlists/${set.id}/quiz-runs`)).length === 0);
check("its join step presented", (await present(0))?.type === "ack");
let runs = await runsWhere(member, (all) => all.length === 1 && all[0].phase === "lobby");
const live = runs?.[0];
check("…starts its run for the set: a code, waiting, seen by the set's members", live?.quizId === own.id && /^[A-Z0-9]{6}$/.test(live.code) && live.host === false && live.you === null, JSON.stringify(runs));
runs = await runsWhere("screen", (all) => all.length === 1);
check("…and by the set's screen", runs?.[0]?.id === live?.id, JSON.stringify(runs));
const phone = (await anonymous("POST", `/quiz-runs/code/${live.code}/join`, { name: "Zoe" })).body;
check("a phone joins it with its code", typeof phone?.token === "string", JSON.stringify(phone));
await present(1);
runs = await runsWhere("screen", (all) => all[0]?.phase === "asking");
check("the question's step: asked, without its right answer for the screens yet", runs?.[0]?.question?.id === "qst_set_own" && runs[0].question.choices.every((one) => one.correct === undefined), JSON.stringify(runs));
const answered = await anonymous("POST", `/quiz-runs/${live.id}/answers`, { questionId: "qst_set_own", choiceIds: ["qch_set_red"] }, { "X-Quiz-Participant": phone.token });
check("the phone answers it", answered.status === 201, JSON.stringify(answered.body));
await present(2);
runs = await runsWhere(member, (all) => all[0]?.phase === "results");
check("its results' step: counted, the standings named as played", runs?.[0]?.counts?.join() === "1,0" && runs[0].standings?.[0]?.name === "Zoe", JSON.stringify(runs));
await present(1);
runs = await runsWhere(member, (all) => all[0]?.phase === "asking");
check("back a step: asked again, the same run", runs?.[0]?.id === live.id, JSON.stringify(runs));
r = await call(member, "PATCH", `/quiz-runs/${live.id}`, { phase: "ended" });
check("a member who doesn't run the screens can't end it", r.status === 404 || r.status === 403, String(r.status));
r = await call(admin, "PATCH", `/quiz-runs/${live.id}`, { phase: "results", questionId: "qst_set_own" });
check("whoever may run the set's screens moves it", r.status === 200 && r.body.phase === "results", JSON.stringify(r.body));
desk.send({ type: "command", id: `end-q-${stamp}`, op: { kind: "end" } });
await desk.next((m) => m.type === "ack" && m.id === `end-q-${stamp}`);
runs = await runsWhere(member, (all) => all.length === 0);
check("the set's Live ending ends its quizzes", runs !== null && (await anonymous("GET", `/quiz-runs/code/${live.code}`)).status === 404, JSON.stringify(runs));

// --- quick steps (issue #789): one run, on the last step sent
let hurried = null;
for (let round = 0; round < 6 && !hurried; round++) {
  desk.send({ type: "command", id: `lead-${round}-${stamp}`, op: { kind: "lead" } });
  await desk.next((m) => m.type === "ack" && m.id === `lead-${round}-${stamp}`);
  // Pressed one after the other, without waiting for the answers.
  const steps = [0, 1, 2, 1, 2];
  steps.forEach((slide, at) => desk.send({ type: "command", id: `quick-${round}-${at}-${stamp}`, op: { kind: "present", presenting: { itemId: quizItem.id, slide, black: false }, basedOn: at } }));
  const last = await desk.next((m) => (m.type === "ack" || m.type === "error") && m.id === `quick-${round}-4-${stamp}`);
  if (last?.type !== "ack") hurried = { round, last };
  await new Promise((resolve) => setTimeout(resolve, 400));
  const all = await api(member, "GET", `/setlists/${set.id}/quiz-runs`);
  if (all.length !== 1 || all[0].phase !== "results") hurried = { round, runs: all.map((one) => one.phase) };
  desk.send({ type: "command", id: `end-${round}-${stamp}`, op: { kind: "end" } });
  await desk.next((m) => m.type === "ack" && m.id === `end-${round}-${stamp}`);
  if (!(await runsWhere(member, (left) => left.length === 0))) hurried ??= { round, left: true };
}
check("steps sent in a hurry: one run for the set, on the last one", hurried === null, JSON.stringify(hurried));
desk.close?.();

// --- deleted: gone from the set
await api(lead, "DELETE", `/quizzes/${quiz.id}`);
const after = await api(member, "GET", `/setlists/${set.id}/items/${item.id}/song`);
check("a deleted quiz shows as gone", after.deck.quizzes[quiz.id] === null, JSON.stringify(after.deck.quizzes));

await api(lead, "DELETE", `/quizzes/${own.id}`);
const items = (await api(lead, "GET", `/setlists/${set.id}`)).items;
check("deleting a quiz takes its item out of the set", !items.some((one) => one.kind === "QUIZ"), JSON.stringify(items.map((one) => one.kind)));

finish();

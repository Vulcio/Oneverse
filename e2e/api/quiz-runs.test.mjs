// A quiz's runs (issue #700): started from Play by the quiz's or a deck's editors, joined from phones
// with a code (signed in under their first name, otherwise a nickname), answered once per question
// while it's open, scored 500-1,000 by speed, and followed live on /sync (`quiz-watch`, no account).
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const lead = await user("Run lead");
const editor = await user("Run deckeditor");
const player = await user("Ada Lovelace");
const team = await api(lead, "POST", "/teams", { name: `Run team ${stamp}` });
const link = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "ADMIN" });
await api(editor, "POST", `/teams/join/${link.token}`);

const choice = (id, text, correct) => ({ id, text, ...(correct ? { correct: true } : {}) });
const capital = { id: "qst_capital", kind: "single", prompt: "Capital of France?", choices: [choice("qch_paris", "Paris", true), choice("qch_lyon", "Lyon")], seconds: 20 };
const double = { id: "qst_primes", kind: "multiple", prompt: "Primes?", choices: [choice("qch_2", "2", true), choice("qch_3", "3", true), choice("qch_4", "4")], seconds: 10, points: "double" };
const words = { id: "qst_words", kind: "text", prompt: "One word for today?", choices: [], seconds: 30 };
const quiz = await api(lead, "POST", "/quizzes", { name: `Run quiz ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [capital, double, words] } });

/** A call with no account: a phone, with its token if it has one. */
async function phone(method, path, body, token) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { "X-Quiz-Participant": token }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

// --- starting one
let r = await call(editor, "POST", `/quizzes/${quiz.id}/runs`, {});
check("someone who can't edit the quiz can't start it", r.status === 404 || r.status === 403, String(r.status));
const deck = await api(editor, "POST", "/decks", { name: `Run deck ${stamp}`, teamId: team.id });
r = await call(editor, "POST", `/quizzes/${quiz.id}/runs`, { deckId: deck.id });
check("nor from a deck that doesn't show it", r.status === 404 || r.status === 403, String(r.status));
r = await call(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
const run = r.body;
check("its editor starts a run: a 6-letter code, waiting, joined at the screen app's /j", r.status === 201 && /^[A-HJ-NP-Z2-9]{6}$/.test(run.code) && run.phase === "lobby" && run.host && run.joinUrl === `http://localhost:3004/j/${run.code}` && run.total === 3 && run.participants === 0, JSON.stringify(r.body));
r = await call(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
check("starting again gives the same run back", r.body.id === run.id, JSON.stringify(r.body));

// --- joining
r = await phone("GET", `/quiz-runs/code/${run.code.toLowerCase().slice(0, 3)}-${run.code.slice(3)}`);
check("its code, typed in any case with a dash, opens it", r.status === 200 && r.body.name === quiz.name && r.body.joinable && r.body.phase === "lobby", JSON.stringify(r.body));
r = await phone("GET", "/quiz-runs/code/ZZZZZZ");
check("a code nobody runs: 404 QUIZ_RUN_NOT_FOUND", r.status === 404 && r.body.code === "QUIZ_RUN_NOT_FOUND", JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/code/${run.code}/join`, {});
check("a guest needs a name", r.status === 400 && /name/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
const watcher = await quizWatch(run.id);
r = await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "Bob" });
const bob = r.body;
check("a guest joins under a nickname, with a token", r.status === 200 && typeof bob.token === "string" && bob.run.you.name === "Bob" && bob.run.you.score === 0 && !bob.run.host && bob.run.counts === null, JSON.stringify(r.body));
check("phones following the run hear it changed", !!(await watcher.next((m) => m.type === "quiz" && m.runId === run.id)));
r = await call(player, "POST", `/quiz-runs/code/${run.code}/join`, {});
const ada = r.body;
check("someone signed in joins under their first name only", r.status === 200 && ada.run.you.name === "Ada", JSON.stringify(r.body));
r = await call(player, "POST", `/quiz-runs/code/${run.code}/join`, {});
check("from another device: the same player", r.body.run.you.id === ada.run.you.id, JSON.stringify(r.body));
const adaToken = r.body.token;
r = await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "Someone else", token: bob.token });
check("a phone joining again with its token is the same player", r.body.run.you.id === bob.run.you.id && r.body.run.you.name === "Bob", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`);
check("a run isn't read without a token or being its presenter", r.status === 401, String(r.status));
r = await call(editor, "GET", `/quiz-runs/${run.id}`);
check("nor by someone signed in who doesn't present it", r.status === 404, String(r.status));

// --- a question asked
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_paris"] }, bob.token);
check("nothing is answered while waiting", r.status === 409 && r.body.code === "QUIZ_ANSWER_CLOSED", JSON.stringify(r.body));
r = await phone("PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: capital.id });
check("only its presenter moves it", r.status === 401, String(r.status));
r = await call(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: capital.id });
check("asked: its time runs", r.status === 200 && r.body.phase === "asking" && r.body.index === 0 && r.body.closesAt - r.body.openedAt === 20_000 && r.body.counts.join() === "0,0", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, bob.token);
check("phones see the question without its right answer", r.status === 200 && r.body.question.prompt === capital.prompt && r.body.question.choices.every((one) => one.correct === undefined) && r.body.counts === null, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_paris", "qch_lyon"] }, bob.token);
check("one answer for a question with one", r.status === 400, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_paris"] }, bob.token);
check("answered: it doesn't say yet whether it's right, nor its points", r.status === 201 && r.body.you.answer.choiceIds.join() === "qch_paris" && r.body.you.answer.correct === null && r.body.you.score === 0, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_lyon"] }, bob.token);
check("only once", r.status === 409 && r.body.code === "QUIZ_ANSWERED", JSON.stringify(r.body));
await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_lyon"] }, adaToken);
r = await call(lead, "GET", `/quiz-runs/${run.id}`);
check("the presenter sees the answers counted as they come", r.body.answered === 2 && r.body.counts.join() === "1,1" && r.body.participants === 2, JSON.stringify(r.body));

// --- its results
r = await call(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: capital.id });
check("results: its time stops", r.status === 200 && r.body.phase === "results" && r.body.closesAt <= Date.now() && r.body.standings[0].name === "Bob", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, bob.token);
const bobPoints = r.body.you.answer.points;
check("phones see if they were right, their points (500-1,000 by speed) and the standings", r.body.you.answer.correct === true && bobPoints > 900 && bobPoints <= 1000 && r.body.you.score === bobPoints && r.body.counts.join() === "1,1" && r.body.question.choices[0].correct === true && r.body.standings.map((one) => one.name).join() === "Bob,Ada", JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: capital.id, choiceIds: ["qch_paris"] }, adaToken);
check("nothing is answered after its time", r.status === 409, JSON.stringify(r.body));

// --- worth double, and late
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: double.id });
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: double.id, choiceIds: ["qch_2"] }, bob.token);
check("half right is wrong", r.status === 201, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: double.id, choiceIds: ["qch_3", "qch_2"] }, adaToken);
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: double.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, adaToken);
check("exactly the right ones, worth double: up to 2,000", r.body.you.answer.correct === true && r.body.you.answer.points > 1800 && r.body.you.answer.points <= 2000 && r.body.standings[0].name === "Ada", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, bob.token);
check("a wrong answer scores nothing", r.body.you.answer.correct === false && r.body.you.answer.points === 0 && r.body.you.score === bobPoints, JSON.stringify(r.body));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: words.id });
sql(`update "QuizRun" set "closesAt" = now() - interval '5 seconds' where id = '${run.id}'`);
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: words.id, text: "Late" }, bob.token);
check("after its time and the grace: refused", r.status === 409 && r.body.code === "QUIZ_ANSWER_CLOSED", JSON.stringify(r.body));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: words.id });
sql(`update "QuizRun" set "openedAt" = now(), "closesAt" = now() + interval '30 seconds' where id = '${run.id}'`);
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: words.id, text: "Grateful" }, bob.token);
check("words: no points, never right or wrong", r.status === 201, JSON.stringify(r.body));
r = await call(lead, "GET", `/quiz-runs/${run.id}`);
check("the presenter sees the words", r.body.words.join() === "Grateful", JSON.stringify(r.body));
r = await call(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: "qst_nope" });
check("a question the quiz doesn't have: refused", r.status === 400, JSON.stringify(r.body));

// --- over
r = await call(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "ended" });
check("ended: the standings stay", r.status === 200 && r.body.phase === "ended" && r.body.standings.length === 2, JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/code/${run.code}`);
check("its code opens nothing any more", r.status === 404, String(r.status));
r = await call(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "lobby" });
check("an ended run doesn't move", r.status === 409, JSON.stringify(r.body));
r = await call(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
check("starting again now: a new run", r.status === 201 && r.body.id !== run.id, JSON.stringify(r.body));
await api(lead, "PATCH", `/quiz-runs/${r.body.id}`, { phase: "ended" });

// --- from a deck: its editors start the quizzes it shows
const teamQuiz = await api(lead, "POST", "/quizzes", { name: `Run team quiz ${stamp}`, teamId: team.id, document: { $schema: "quiz-document/v1", revision: 0, questions: [capital] } });
const otherQuiz = await api(lead, "POST", "/quizzes", { name: `Lead's own ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [capital] } });
await api(editor, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_q", quiz: { quizId: otherQuiz.id }, elements: [] }] } });
r = await call(editor, "POST", `/quizzes/${otherQuiz.id}/runs`, { deckId: deck.id });
check("a quiz they can't see isn't started, even from their deck", r.status === 404, String(r.status));
check("a team admin starts a team's quiz", (await call(editor, "POST", `/quizzes/${teamQuiz.id}/runs`, {})).status === 201);

// --- deleting the quiz deletes its runs and answers
await api(lead, "DELETE", `/quizzes/${quiz.id}`);
check("deleting a quiz deletes its runs, their players and answers", sql(`select count(*) from "QuizRun" where "quizId" = '${quiz.id}'`).trim() === "0" && sql(`select count(*) from "QuizParticipant" where "runId" = '${run.id}'`).trim() === "0");
watcher.close();

finish();

/** A phone's /sync connection following a run, with no account. */
async function quizWatch(runId) {
  const ws = new WebSocket(`${API.replace(/^http/, "ws")}/sync`);
  const messages = [];
  ws.onmessage = (event) => messages.push(JSON.parse(event.data));
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  ws.send(JSON.stringify({ type: "quiz-watch", runId }));
  const next = async (match, ms = 3000) => {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const at = messages.findIndex(match);
      if (at >= 0) return messages.splice(at, 1)[0];
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return null;
  };
  await next((m) => m.type === "quiz");
  return { next, close: () => ws.close() };
}

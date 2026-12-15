// More control over a quiz (issue #714): the question asked paused (answers wait, its time left kept, and
// moving to it again keeps it so), more time, going again, answers closed now; who's in, for whoever runs
// it, and one of them removed - their phone told it isn't in the run any more.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";

const lead = await user("Clock lead");
const stranger = await user("Clock stranger");
const choices = (to) => [{ id: `qch_c_${to}a`, text: "A", correct: true }, { id: `qch_c_${to}b`, text: "B" }];
const timed = { id: "qst_c_timed", kind: "single", prompt: "Timed", choices: choices("t"), seconds: 30 };
const open = { id: "qst_c_open", kind: "single", prompt: "No limit", choices: choices("o") };
const quiz = await api(lead, "POST", "/quizzes", { name: `Clock ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [timed, open] } });

async function phone(method, path, body, token) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { "X-Quiz-Participant": token }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}
const run = await api(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
const join = async (name) => (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name })).body;
const ann = await join("Ann");
const ben = await join("Ben");
const clock = (body, who = lead) => call(who, "POST", `/quiz-runs/${run.id}/clock`, body);

let r = await clock({ action: "pause" });
check("nothing to pause before a question is asked", r.status === 409 && r.body.code === "QUIZ_NOT_ASKING", JSON.stringify(r.body));
r = await call(lead, "GET", `/quiz-runs/${run.id}`);
check("whoever runs it sees who's in", r.body.players?.map((one) => one.name).join() === "Ann,Ben", JSON.stringify(r.body.players));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann.token);
check("a phone doesn't", r.body.players === null, JSON.stringify(r.body.players));

await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: timed.id });
check("only whoever runs it pauses", (await clock({ action: "pause" }, stranger)).status === 404);
r = await clock({ action: "pause" });
check("paused: its time left kept", r.status === 201 && r.body.paused && r.body.paused.left > 28_000 && r.body.paused.left <= 30_000, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: timed.id, choiceIds: ["qch_c_ta"] }, ann.token);
check("answers wait while it's paused", r.status === 409 && r.body.code === "QUIZ_PAUSED", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann.token);
check("phones see it paused", !!r.body.paused, JSON.stringify(r.body.paused));
const before = r.body.paused.left;
r = await clock({ action: "more", seconds: 10 });
check("+10 s while paused", r.body.paused.left === before + 10_000, JSON.stringify(r.body.paused));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: timed.id });
r = await call(lead, "GET", `/quiz-runs/${run.id}`);
check("moved to the same question again: still paused", r.body.paused?.left === before + 10_000, JSON.stringify(r.body.paused));
await new Promise((done) => setTimeout(done, 1200));
r = await clock({ action: "resume" });
const due = r.body.closesAt - r.body.now;
check("going again: its time picks up where it stopped", r.body.paused === null && due > before + 9_000 && due <= before + 10_000, JSON.stringify({ due, before }));
r = await clock({ action: "more" });
check("+10 s while it runs", r.body.closesAt - r.body.now > due + 9_000, JSON.stringify(r.body));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: timed.id, choiceIds: ["qch_c_ta"] }, ann.token);
check("answered once it goes again", r.status === 201, JSON.stringify(r.body));
r = await clock({ action: "close" });
check("answers closed now", r.body.closesAt <= r.body.now, JSON.stringify(r.body));
await new Promise((done) => setTimeout(done, 2500));
r = await phone("POST", `/quiz-runs/${run.id}/answers`, { questionId: timed.id, choiceIds: ["qch_c_tb"] }, ben.token);
check("too late after that", r.status === 409 && r.body.code === "QUIZ_ANSWER_CLOSED", JSON.stringify(r.body));

await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: timed.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann.token);
check("as quick as if never paused: the time paused left out", r.body.you.answer.correct === true && r.body.you.answer.points >= 990, JSON.stringify(r.body.you));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: open.id });
r = await clock({ action: "pause" });
check("a question with no limit pauses with no time left to keep", r.body.paused && r.body.paused.left === null, JSON.stringify(r.body.paused));
r = await clock({ action: "more" });
check("and has no time to add to", r.body.paused.left === null, JSON.stringify(r.body.paused));
r = await clock({ action: "resume" });
check("going again, still no limit", r.body.paused === null && r.body.closesAt === null, JSON.stringify(r.body));
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: open.id });
check("its results unpause it", r.paused === null);

// --- a player removed
const players = (await api(lead, "GET", `/quiz-runs/${run.id}`)).players;
const benId = players.find((one) => one.name === "Ben").id;
check("only whoever runs it removes someone", (await call(stranger, "DELETE", `/quiz-runs/${run.id}/participants/${benId}`)).status === 404);
check("Ben removed", (await call(lead, "DELETE", `/quiz-runs/${run.id}/participants/${benId}`)).status === 204);
r = await call(lead, "GET", `/quiz-runs/${run.id}`);
check("one player left", r.body.participants === 1 && r.body.players.map((one) => one.name).join() === "Ann", JSON.stringify(r.body.players));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ben.token);
check("Ben's phone is no longer in it", r.status === 401, JSON.stringify(r.body));
check("removed twice: not found", (await call(lead, "DELETE", `/quiz-runs/${run.id}/participants/${benId}`)).status === 404);

finish();

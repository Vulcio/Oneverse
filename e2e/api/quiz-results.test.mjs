// What a quiz leaves behind (issue #711): the leaderboard after a question and the podium at the end,
// a run's phases that follow them, each phone's place; then the quiz's Results: its runs, a run's players
// ranked and questions counted, its spreadsheet (an anonymous question's answers left blank, a name that
// looks like a formula kept as text), who may read them, and deleting them once the quiz is over.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";

const lead = await user("Results lead");
const other = await user("Results stranger");
const yes = { id: "qch_r_yes", text: "Yes", correct: true };
const no = { id: "qch_r_no", text: "No" };
const first = { id: "qst_r_one", kind: "single", prompt: "Is the sky blue?", choices: [yes, no], seconds: 60 };
const second = { id: "qst_r_two", kind: "single", prompt: "Did you like it?", choices: [{ id: "qch_r_a", text: "A lot" }, { id: "qch_r_b", text: "A bit" }], seconds: 60, anonymous: true };
const third = { id: "qst_r_three", kind: "truefalse", prompt: "Water is wet", choices: [{ id: "qch_r_t", text: "True", correct: true }, { id: "qch_r_f", text: "False" }], seconds: 60 };
const quiz = await api(lead, "POST", "/quizzes", { name: `Results ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [first, second, third] } });
check("a new quiz has the leaderboard and the podium", quiz.document.settings.leaderboard === true && quiz.document.settings.podium === true, JSON.stringify(quiz.document.settings));

async function phone(method, path, body, token) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { "X-Quiz-Participant": token }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}
const run = await api(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
const ann = (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "Ann" })).body.token;
const ben = (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "=HYPERLINK(1)" })).body.token;
const answer = (token, questionId, choiceIds) => phone("POST", `/quiz-runs/${run.id}/answers`, { questionId, choiceIds }, token);
const move = (body) => call(lead, "PATCH", `/quiz-runs/${run.id}`, body);

await move({ phase: "asking", questionId: first.id });
await answer(ben, first.id, [no.id]);
await answer(ann, first.id, [yes.id]);
await move({ phase: "results", questionId: first.id });
let r = await move({ phase: "leaderboard", questionId: first.id });
check("the leaderboard after a question: the run's phase, its question kept, the best scores", r.status === 200 && r.body.phase === "leaderboard" && r.body.question?.id === first.id && r.body.standings?.[0]?.name === "Ann", JSON.stringify(r.body).slice(0, 300));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ben);
check("…a phone sees its place among everyone", r.body.phase === "leaderboard" && r.body.you.place === 2, JSON.stringify(r.body.you));
r = await answer(ann, first.id, [yes.id]);
check("…and can't answer any more", r.status === 409, JSON.stringify(r.body));

await move({ phase: "asking", questionId: second.id });
await answer(ann, second.id, ["qch_r_a"]);
await answer(ben, second.id, ["qch_r_b"]);
await move({ phase: "asking", questionId: third.id });
await answer(ben, third.id, ["qch_r_f"]);
r = await move({ phase: "podium" });
check("the podium: no question asked, the final standings", r.status === 200 && r.body.phase === "podium" && r.body.question === null && r.body.standings?.length === 2, JSON.stringify(r.body).slice(0, 300));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("…a phone has its place and its full score", r.body.phase === "podium" && r.body.you.place === 1 && r.body.you.score > 0, JSON.stringify(r.body.you));
r = await answer(ann, third.id, ["qch_r_t"]);
check("…answering is over", r.status === 409, JSON.stringify(r.body));

// --- Results
r = await call(lead, "GET", `/quizzes/${quiz.id}/runs`);
check("the quiz's runs: this one, still being played, with its 2 players and 5 answers", r.status === 200 && r.body.length === 1 && r.body[0].id === run.id && r.body[0].open === true && r.body[0].players === 2 && r.body[0].answers === 5 && r.body[0].host === "Results lead", JSON.stringify(r.body));
r = await call(lead, "DELETE", `/quiz-runs/${run.id}`);
check("results can't be deleted while it's played", r.status === 409 && r.body.code === "QUIZ_RUN_OPEN", JSON.stringify(r.body));
await move({ phase: "ended" });

r = await call(lead, "GET", `/quiz-runs/${run.id}/results`);
const results = r.body;
check("a run's results: the players ranked, with their right answers", r.status === 200 && results.players.map((one) => `${one.place}:${one.name}:${one.right}/${one.answered}`).join(",") === "1:Ann:1/2,2:=HYPERLINK(1):0/3", JSON.stringify(results.players));
check("…each question asked, counted", results.questions.length === 3 && results.questions[0].answered === 2 && results.questions[0].right === 1 && results.questions[0].choices.map((one) => one.count).join() === "1,1" && results.questions[1].right === null && results.questions[1].anonymous === true, JSON.stringify(results.questions).slice(0, 500));

const csv = await fetch(`${API}/quiz-runs/${run.id}/results.csv`, { headers: { Authorization: `Bearer ${lead.bearer}` } });
const text = await csv.text();
const lines = text.trim().split(/\r\n/);
check("its spreadsheet: a header, then a row a player", csv.status === 200 && /text\/csv/.test(csv.headers.get("content-type") ?? "") && lines.length === 3 && lines[0].startsWith("Place,Name,Score,Right answers,1. Is the sky blue?,1. Points"), text);
check("…a name that looks like a formula is kept as text", lines[2].startsWith("2,'=HYPERLINK(1),"), lines[2]);
check("…an anonymous question's answers left blank, their points kept", lines[1].split(",")[4] === "Yes" && lines[1].split(",")[6] === "" && lines[1].split(",")[7] === "0", lines[1]);

r = await call(other, "GET", `/quiz-runs/${run.id}/results`);
check("someone else can't read them", r.status === 404, JSON.stringify(r.body));
r = await call(other, "DELETE", `/quiz-runs/${run.id}`);
check("…or delete them", r.status === 404, JSON.stringify(r.body));
r = await call(other, "GET", `/quizzes/${quiz.id}/runs`);
check("…or list its runs", r.status === 404, JSON.stringify(r.body));

r = await call(lead, "DELETE", `/quiz-runs/${run.id}`);
check("once it's over, its editor deletes them", r.status === 204, JSON.stringify(r.body));
r = await call(lead, "GET", `/quizzes/${quiz.id}/runs`);
check("…and the quiz has no runs left", r.status === 200 && r.body.length === 0, JSON.stringify(r.body));

finish();

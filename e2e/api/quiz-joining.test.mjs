// Joining a quiz (issue #783): never more than 500 people, however many join at once; joining closed by
// whoever runs it, those already in coming back as before; and a limit on joins per address, set in
// Admin > Security, high enough by default for a full room on one Wi-Fi address.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const lead = await user("Joining lead");
const player = await user("Joining player");
const stranger = await user("Joining stranger");
const admin = await user("Joining admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
const question = { id: "qst_j_one", kind: "single", prompt: "One", choices: [{ id: "qch_j_a", text: "A", correct: true }, { id: "qch_j_b", text: "B" }] };
const quiz = await api(lead, "POST", "/quizzes", { name: `Joining ${stamp}`, document: { $schema: "quiz-document/v1", revision: 0, questions: [question] } });
const run = await api(lead, "POST", `/quizzes/${quiz.id}/runs`, {});

async function phone(method, path, body, headers = {}) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, retryAfter: res.headers.get("retry-after"), body: text ? JSON.parse(text) : undefined };
}
const join = (body, headers) => phone("POST", `/quiz-runs/code/${run.code}/join`, body, headers);
const signedIn = { Authorization: `Bearer ${player.bearer}` };
const players = () => Number(sql(`select count(*) from "QuizParticipant" where "runId"='${run.id}'`));

// --- closed and open again
const ann = (await join({ name: "Ann" })).body;
check("someone signed in joins", (await join({}, signedIn)).status === 200);
let r = await call(stranger, "POST", `/quiz-runs/${run.id}/joining`, { open: false });
check("only whoever runs it closes joining", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "POST", `/quiz-runs/${run.id}/joining`, { open: false });
check("joining closed", r.status === 201 && r.body.joiningClosed === true, JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/code/${run.code}`);
check("its code says so", r.body.joinable === false && r.body.joiningClosed === true, JSON.stringify(r.body));
r = await join({ name: "Late" });
check("nobody new gets in", r.status === 409 && r.body.code === "QUIZ_JOINING_CLOSED", JSON.stringify(r.body));
r = await join({ token: ann.token });
check("a phone already in comes back", r.status === 200 && r.body.run.you.name === "Ann", JSON.stringify(r.body));
check("and so does someone signed in, from another device", (await join({}, signedIn)).status === 200);
check("still two players", players() === 2, String(players()));
r = await call(lead, "POST", `/quiz-runs/${run.id}/joining`, { open: true });
check("open again", r.body.joiningClosed === false, JSON.stringify(r.body));
check("new people get in", (await join({ name: "Late" })).status === 200);

// --- 500 at most: 20 places left, 60 people at once
sql(`insert into "QuizParticipant" (id, "runId", name, "tokenHash") select 'jn${stamp}_' || n, '${run.id}', 'P' || n, 'jn${stamp}_' || n from generate_series(1, 477) n`);
const rush = await Promise.all(Array.from({ length: 60 }, (_, index) => join({ name: `Rush ${index}` })));
const statuses = rush.map((one) => one.status);
check("20 places, 60 people at once: 20 get in", statuses.filter((status) => status === 200).length === 20, JSON.stringify(statuses));
check("the others are told it's full", rush.filter((one) => one.status !== 200).every((one) => one.status === 409 && one.body.code === "QUIZ_RUN_FULL"), JSON.stringify(rush.filter((one) => one.status !== 200).map((one) => one.body).slice(0, 2)));
check("500 players, not one more", players() === 500, String(players()));

// --- a limit per address
try {
  r = await call(admin, "GET", "/admin/security");
  check("the limit takes a full room by default", r.body.settings.rateLimitQuizJoinsPerMinute?.value > 500, JSON.stringify(r.body.settings.rateLimitQuizJoinsPerMinute));
  r = await call(admin, "PUT", "/admin/security", { rateLimitEnabled: true, rateLimitAnonymousPerMinute: 10, rateLimitQuizJoinsPerMinute: 12 });
  check("saved", r.status === 204, JSON.stringify(r.body));
  // Early in a minute, so the counts aren't split over two.
  if (Date.now() % 60_000 > 50_000) await new Promise((done) => setTimeout(done, 60_100 - (Date.now() % 60_000)));
  const joins = [];
  for (let index = 0; index < 13; index++) joins.push(await join({ token: ann.token }));
  check("joins from one address: past the limit, refused with when to try again", joins.slice(0, 12).every((one) => one.status === 200) && joins[12].status === 429 && Number(joins[12].retryAfter) > 0, JSON.stringify(joins.map((one) => one.status)));
  r = await phone("GET", `/quiz-runs/code/${run.code}`);
  check("a code looked up counts apart", r.status === 200, String(r.status));
  const reads = [];
  for (let index = 0; index < 20; index++) reads.push((await phone("GET", `/quiz-runs/${run.id}`, undefined, { "X-Quiz-Participant": ann.token })).status);
  check("those playing are never limited", reads.every((status) => status === 200), JSON.stringify(reads));
} finally {
  await call(admin, "DELETE", "/admin/security");
}

finish();

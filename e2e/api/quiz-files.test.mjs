// Pictures, sounds and videos on a quiz's questions (issue #700): the quiz's own files, stored
// once by their bytes, counted against its team's pool or the uploader's, shown by a question by id
// (`media`), sent at a signed address, and deleted with the quiz.
import { API, api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";
import { toneWav } from "../lib/fake-demucs.mjs";

const lead = await user("Quiz files lead");
const member = await user("Quiz files member");
const team = await api(lead, "POST", "/teams", { name: `Quiz files team ${stamp}` });
const link = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${link.token}`);

const upload = async (who, path, blob, filename) => {
  const form = new FormData();
  form.append("file", blob, filename);
  const res = await fetch(`${API}${path}`, { method: "POST", headers: { Authorization: `Bearer ${who.bearer}` }, body: form });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
};
const png = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64")], { type: "image/png" });
const wav = new Blob([toneWav(440, 1)], { type: "audio/wav" });
const choice = (id, text, correct) => ({ id, text, ...(correct ? { correct: true } : {}) });
const question = (id, media) => ({ id, kind: "single", prompt: "What is it?", choices: [choice(`qch_a_${id}`, "This", true), choice(`qch_b_${id}`, "That")], seconds: 20, ...(media && { media }) });

const quiz = await api(lead, "POST", "/quizzes", { name: `Picture quiz ${stamp}`, teamId: team.id });
const other = await api(lead, "POST", "/quizzes", { name: `Other quiz ${stamp}` });

// --- adding them
let r = await upload(lead, `/quizzes/${quiz.id}/files?kind=picture`, png, "flag.png");
const picture = r.body;
check("a picture added: its size read, a signed address", r.status === 201 && picture.kind === "picture" && picture.width === 1 && picture.height === 1 && /\/quizzes\/files\/.+signature=/.test(picture.url), JSON.stringify(r.body));
r = await upload(lead, `/quizzes/${quiz.id}/files?kind=audio`, wav, "a440.wav");
const sound = r.body;
check("a sound added", r.status === 201 && sound.kind === "audio" && sound.mimeType === "audio/wav" && sound.width === null, JSON.stringify(r.body));
r = await upload(lead, `/quizzes/${quiz.id}/files?kind=video`, png, "not-a-video.png");
check("a picture isn't a video", r.status === 400 && /MP4 or WebM/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await upload(lead, `/quizzes/${quiz.id}/files?kind=film`, png, "x.png");
check("a kind that doesn't exist: refused", r.status === 400, String(r.status));
r = await upload(member, `/quizzes/${quiz.id}/files?kind=picture`, png, "flag.png");
check("only its editors add files", r.status === 403, String(r.status));
check("counted against the team's pool, stored once by its bytes", sql(`select count(distinct "storageKey") from "QuizFile" where "quizId" = '${quiz.id}'`) === "2");

// --- on a question
r = await call(lead, "POST", "/quizzes", { name: "New", document: { $schema: "quiz-document/v1", revision: 0, questions: [question("qst_x", { file: picture.id, kind: "picture" })] } });
check("a new quiz can't show files yet", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/quizzes/${quiz.id}`, { document: { ...quiz.document, questions: [question("qst_flag", { file: picture.id, kind: "picture", fit: "cover" }), question("qst_tone", { file: sound.id, kind: "audio" })] } });
const saved = r.body;
check("questions show them by id, fitted", r.status === 200 && saved.document.questions[0].media.fit === "cover" && saved.document.questions[1].media.fit === "contain" && saved.files.length === 2, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/quizzes/${quiz.id}`, { document: { ...saved.document, questions: [question("qst_flag", { file: picture.id, kind: "video" })] } });
check("a picture shown as a video: refused", r.status === 400 && /not as what it is/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
const elsewhere = await upload(lead, `/quizzes/${other.id}/files?kind=picture`, png, "flag.png");
r = await call(lead, "PATCH", `/quizzes/${quiz.id}`, { document: { ...saved.document, questions: [question("qst_flag", { file: elsewhere.body.id, kind: "picture" })] } });
check("another quiz's file: refused", r.status === 400 && !/schema/.test(JSON.stringify(r.body)), JSON.stringify(r.body));

// --- seeing them
r = await call(member, "GET", `/quizzes/${quiz.id}`);
check("a member sees the files with the quiz", r.status === 200 && r.body.files.map((one) => one.id).sort().join() === [picture.id, sound.id].sort().join(), JSON.stringify(r.body));
let res = await fetch(r.body.files.find((one) => one.id === picture.id).url);
check("sent at its signed address, as a picture", res.status === 200 && res.headers.get("content-type") === "image/png", `${res.status} ${res.headers.get("content-type")}`);
res = await fetch(`${API}/quizzes/files/${picture.id}?expires=1&signature=nope`);
check("not without its signature", res.status === 403, String(res.status));
const deck = await api(lead, "POST", "/decks", { name: `Picture deck ${stamp}`, teamId: team.id });
await api(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_q", quiz: { quizId: quiz.id }, elements: [{ id: "el_m", kind: "media", x: 400, y: 300, w: 1100, h: 400 }] }] } });
r = await call(member, "GET", `/decks/${deck.id}`);
check("a deck showing the quiz is sent its files, and the media part keeps its corners", r.body.quizzes[quiz.id].files.length === 2 && r.body.document.slides[0].elements[0].radius === 16, JSON.stringify(r.body).slice(0, 500));

// --- taking them off
r = await call(lead, "DELETE", `/quizzes/${quiz.id}/files/${sound.id}`);
check("a file a question shows isn't removed", r.status === 409, JSON.stringify(r.body));
await api(lead, "PATCH", `/quizzes/${quiz.id}`, { document: { ...saved.document, questions: [saved.document.questions[0]] } });
r = await call(lead, "DELETE", `/quizzes/${quiz.id}/files/${sound.id}`);
check("removed once no question shows it", r.status === 204 && sql(`select count(*) from "QuizFile" where id = '${sound.id}'`) === "0", String(r.status));
const history = await api(lead, "GET", `/quizzes/${quiz.id}/history`);
r = await call(lead, "POST", `/quizzes/${quiz.id}/history/${history[0].id}/restore`);
check("a save brought back drops the media whose file is gone", r.status === 201 && r.body.document.questions[1].media === undefined && r.body.document.questions[0].media.file === picture.id, JSON.stringify(r.body.document));

// --- deleted with the quiz
const key = sql(`select "storageKey" from "QuizFile" where id = '${picture.id}'`);
await api(lead, "DELETE", `/quizzes/${quiz.id}`);
check("deleting the quiz deletes its files", sql(`select count(*) from "QuizFile" where "quizId" = '${quiz.id}'`) === "0");
check("their bytes stay while another quiz has the same", sql(`select count(*) from "QuizFile" where "storageKey" = '${key}' and "quizId" = '${other.id}'`) === "1");

finish();

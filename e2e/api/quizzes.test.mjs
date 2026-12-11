// Quizzes and polls (issue #649): a person's own, a team's or an organisation's, owned like decks,
// their questions kept in their history on every save. A deck holds one by reference (a Quiz slide)
// and is sent its questions when it's opened, as its viewer may see them.
import { api, call, check, finish, sql, stamp, user } from "../lib/harness.mjs";

const lead = await user("Quiz lead");
const member = await user("Quiz member");
const stranger = await user("Quiz stranger");
const team = await api(lead, "POST", "/teams", { name: `Quiz team ${stamp}` });
const link = await api(lead, "POST", `/teams/${team.id}/invite-links`, { role: "MEMBER" });
await api(member, "POST", `/teams/join/${link.token}`);

const question = (id, prompt, choices, extra = {}) => ({ id, kind: "single", prompt, choices, seconds: 20, ...extra });
const choice = (id, text, correct) => ({ id, text, ...(correct ? { correct: true } : {}) });
const capital = question("qst_capital", "Capital of France?", [choice("qch_paris", "Paris", true), choice("qch_lyon", "Lyon"), choice("qch_nice", "Nice")]);

// --- making them
let r = await call(lead, "POST", "/quizzes", { name: `Sunday quiz ${stamp}` });
const mine = r.body;
check("a quiz of one's own, with no questions", r.status === 201 && mine.ownerScope === "USER" && mine.document.$schema === "quiz-document/v1" && mine.document.questions.length === 0 && mine.document.settings.results === "after" && mine.canEdit, JSON.stringify(r.body));
r = await call(member, "POST", "/quizzes", { name: "Not mine", teamId: team.id });
check("only a team's admins make its quizzes", r.status === 403, String(r.status));
r = await call(lead, "POST", "/quizzes", { name: `Team poll ${stamp}`, teamId: team.id, document: { $schema: "quiz-document/v1", revision: 7, questions: [question("qst_song", "Which song next?", [choice("qch_a", "This one"), choice("qch_b", "That one")])] } });
const teams = r.body;
check("a team's quiz, made with its questions (revision from 0)", r.status === 201 && teams.ownerScope === "TEAM" && teams.ownerName === team.name && teams.document.revision === 0 && teams.document.questions[0].points === "standard", JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: "Bad", document: { $schema: "quiz-document/v1", revision: 0, questions: [question("qst_x", "?", [choice("qch_x", "Only one")])] } });
check("a question with one choice is refused, saying why", r.status === 400 && /question 1 needs at least 2 choices/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: "Bad", document: { $schema: "quiz-document/v1", revision: 0, questions: [question("qst_x", "?", [choice("qch_x", "A", true), choice("qch_y", "B", true)])] } });
check("one answer asked for and two right: refused", r.status === 400 && /only one choice is right/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: "Bad", document: { $schema: "quiz-document/v1", revision: 0, questions: [{ ...question("qst_x", "?", []), kind: "essay" }] } });
check("a kind of question that doesn't exist: refused", r.status === 400, String(r.status));

// --- seeing them
const listed = await api(member, "GET", "/quizzes");
check("a member sees the team's quizzes, read-only, as a poll", listed.some((one) => one.id === teams.id && !one.canEdit && one.questions === 1 && one.firstPrompt === "Which song next?" && one.scored === false) && !listed.some((one) => one.id === mine.id), JSON.stringify(listed));
r = await call(stranger, "GET", `/quizzes/${mine.id}`);
check("someone else's quiz isn't there for them", r.status === 404, String(r.status));
r = await call(member, "PATCH", `/quizzes/${teams.id}`, { name: "Mine now" });
check("a member can't change the team's quiz", r.status === 403, String(r.status));
check("only one owner's: ?teamId", (await api(lead, "GET", `/quizzes?teamId=${team.id}`)).every((one) => one.ownerTeamId === team.id));

// --- saving, and two editors at once
r = await call(lead, "PATCH", `/quizzes/${mine.id}`, { document: { ...mine.document, questions: [capital] } });
const saved = r.body;
check("saved: the revision goes up, and it's a quiz now", r.status === 200 && saved.document.revision === 1 && saved.document.questions[0].choices[0].correct === true, JSON.stringify(r.body));
r = await call(lead, "PATCH", `/quizzes/${mine.id}`, { document: { ...mine.document, questions: [] } });
check("a save from an older revision: 409 QUIZ_CHANGED", r.status === 409 && r.body?.code === "QUIZ_CHANGED", JSON.stringify(r.body));
r = await call(lead, "PATCH", `/quizzes/${mine.id}`, { name: `Renamed ${stamp}`, document: { ...saved.document, settings: { results: "end" }, questions: [capital, { ...question("qst_why", "Why?", []), kind: "text" }] } });
check("its name and questions together", r.status === 200 && r.body.name === `Renamed ${stamp}` && r.body.document.questions.length === 2 && r.body.document.settings.results === "end", JSON.stringify(r.body));
const history = await api(lead, "GET", `/quizzes/${mine.id}/history`);
check("its history: each save before, newest first", history.length === 2 && history[0].revision === 1 && history[0].questions === 1 && history[1].questions === 0 && history[0].savedBy?.id === lead.id, JSON.stringify(history));
r = await call(lead, "POST", `/quizzes/${mine.id}/history/${history[1].id}/restore`);
check("a save brought back, as a new one", r.status === 201 && r.body.document.questions.length === 0 && r.body.document.revision === 3 && (await api(lead, "GET", `/quizzes/${mine.id}/history`)).length === 3, JSON.stringify(r.body));
await api(lead, "PATCH", `/quizzes/${mine.id}`, { document: { ...r.body.document, questions: [capital] } });

// --- in a deck: a Quiz slide, sent its questions when the deck is opened
const deck = await api(lead, "POST", "/decks", { name: `Quiz deck ${stamp}`, teamId: team.id });
const quizSlide = (id, quizId) => ({ id, quiz: { quizId }, elements: [{ id: `el_q_${id}`, kind: "question", x: 100, y: 60, w: 1200, h: 300 }, { id: `el_c_${id}`, kind: "choices", x: 100, y: 420, w: 1720, h: 600 }, { id: `el_j_${id}`, kind: "join", x: 1600, y: 60, w: 260, h: 300 }, { id: `el_t_${id}`, kind: "countdown", x: 1380, y: 120, w: 170, h: 170 }] });
r = await call(lead, "PATCH", `/decks/${deck.id}`, { document: { ...deck.document, slides: [{ id: "sld_intro", elements: [] }, quizSlide("sld_mine", mine.id), quizSlide("sld_team", teams.id), quizSlide("sld_gone", "c_not_a_quiz")] } });
check("a deck holds quizzes by reference, its parts with their defaults", r.status === 200 && r.body.document.slides[1].quiz.quizId === mine.id && r.body.document.slides[1].elements[1].size === 40 && r.body.quizzes === undefined, JSON.stringify(r.body).slice(0, 400));
check("…the questions aren't stored in the deck", !sql(`select document::text from "Deck" where id='${deck.id}'`).includes("Capital of France"));
r = await call(lead, "GET", `/decks/${deck.id}`);
check("opened: each quiz's questions, by id; one that doesn't exist is null", r.body.quizzes?.[mine.id]?.document.questions[0].prompt === "Capital of France?" && r.body.quizzes?.[teams.id]?.name === `Team poll ${stamp}` && r.body.quizzes?.c_not_a_quiz === null, JSON.stringify(r.body.quizzes));
r = await call(member, "GET", `/decks/${deck.id}`);
check("a member opening the team's deck gets the team's quiz, not the lead's own", r.body.quizzes?.[teams.id]?.document.questions.length === 1 && r.body.quizzes?.[mine.id] === null, JSON.stringify(r.body.quizzes));
r = await call(lead, "PATCH", `/decks/${deck.id}`, { document: { ...r.body.document, slides: [{ id: "sld_bad", quiz: { quizId: mine.id, extra: 1 }, elements: [] }] } });
check("a Quiz slide names its quiz and nothing else", r.status === 400, String(r.status));
check("a deck with no Quiz slides is sent none", (await api(lead, "GET", `/decks/${(await api(lead, "POST", "/decks", { name: `Plain ${stamp}` })).id}`)).quizzes === undefined);

// --- deleting
r = await call(member, "DELETE", `/quizzes/${teams.id}`);
check("a member can't delete the team's quiz", r.status === 403, String(r.status));
r = await call(lead, "DELETE", `/quizzes/${teams.id}`);
check("its admin can, with its history", r.status === 204 && sql(`select count(*) from "QuizRevision" where "quizId"='${teams.id}'`) === "0", String(r.status));
r = await call(lead, "GET", `/decks/${deck.id}`);
check("…its Quiz slide then has no quiz", r.body.quizzes?.[teams.id] === null && r.body.document.slides.length === 4, JSON.stringify(r.body.quizzes));

// --- a person deleted with their content: their quizzes go too
const leaving = await user("Quiz leaver");
const theirs = await api(leaving, "POST", "/quizzes", { name: `Leaver's quiz ${stamp}` });
const admin = await user("Quiz admin");
sql(`update "User" set "isGlobalAdmin"=true where id='${admin.id}'`);
r = await call(admin, "POST", `/admin/users/${leaving.id}/delete`, { contentAction: "delete" });
check("a person with a quiz can be deleted, and it goes with them", r.status < 300 && sql(`select count(*) from "Quiz" where id='${theirs.id}'`) === "0", `${r.status} ${JSON.stringify(r.body)}`);

finish();

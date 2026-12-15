// Word cloud and Rating questions, and words checked first (issue #713): a cloud counts a word once
// however it's written and fills while it's asked; a rating takes a number on its scale; an answer on a
// bad-word list (English or French) is kept but never shown; whoever runs the quiz hides a word by hand,
// or shows one again, and the spreadsheet says which were hidden.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";

const lead = await user("Words lead");
const stranger = await user("Words stranger");
const cloud = { id: "qst_w_cloud", kind: "cloud", prompt: "One word for this year", choices: [], points: "none", seconds: 30 };
const rating = { id: "qst_w_rating", kind: "rating", prompt: "How was the evening?", choices: [], points: "none", rating: { max: 5, low: "Meh", high: "Great" } };
const text = { id: "qst_w_text", kind: "text", prompt: "Say something", choices: [], points: "none" };
const doc = (questions) => ({ $schema: "quiz-document/v1", revision: 0, questions });

let r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...cloud, choices: [{ id: "qch_w_1", text: "A" }] }]) });
check("a word cloud holds no choices", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...rating, rating: undefined }]) });
check("a rating needs its scale", r.status === 400 && /scale/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...rating, rating: { max: 7 } }]) });
check("1 to 5 or 1 to 10 only", r.status === 400, JSON.stringify(r.body));
const quiz = await api(lead, "POST", "/quizzes", { name: `Words ${stamp}`, document: doc([cloud, rating, text]) });

async function phone(method, path, body, token) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { "X-Quiz-Participant": token }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const got = await res.text();
  return { status: res.status, body: got ? JSON.parse(got) : undefined };
}
const run = await api(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
const join = async (name) => (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name })).body.token;
const [ann, ben, cat, dan] = [await join("Ann"), await join("Ben"), await join("Cat"), await join("Dan")];
const answer = (token, questionId, body) => phone("POST", `/quiz-runs/${run.id}/answers`, { questionId, choiceIds: [], ...body }, token);

// --- Word cloud
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: cloud.id });
r = await answer(ann, cloud.id, {});
check("a cloud needs a word", r.status === 400 && /words/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await answer(ann, cloud.id, { words: ["a", "b", "c", "d"] });
check("3 words at most", r.status === 400, JSON.stringify(r.body));
r = await answer(ann, cloud.id, { words: ["x".repeat(31)] });
check("30 letters each at most", r.status === 400, JSON.stringify(r.body));
check("words sent", (await answer(ann, cloud.id, { words: ["Joie", "Paix"] })).status === 201);
check("the same word, written otherwise", (await answer(ben, cloud.id, { words: ["joie ", "Espoir"] })).status === 201);
check("a bad word in English", (await answer(cat, cloud.id, { words: ["JOIE", "fuck"] })).status === 201);
check("a bad word in French", (await answer(dan, cloud.id, { words: ["merde"] })).status === 201);
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
const joie = r.cloud?.find((one) => one.word.toLowerCase() === "joie");
check("the cloud fills while it's asked: joie 3 times, once in the cloud", joie?.count === 3 && r.cloud.filter((one) => one.word.toLowerCase() === "joie").length === 1, JSON.stringify(r.cloud));
check("no bad word in it", !r.cloud.some((one) => /fuck|merde/i.test(one.word)), JSON.stringify(r.cloud));
check("whoever runs it sees them, hidden", r.review?.some((one) => one.word === "fuck" && one.hidden) && r.review.some((one) => one.word === "merde" && one.hidden) && r.review.some((one) => one.word === "Paix" && !one.hidden), JSON.stringify(r.review));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("phones don't see the cloud while it's asked, nor the words to review", r.body.cloud === null && r.body.review === null && r.body.you.answer.words.join() === "Joie,Paix", JSON.stringify(r.body));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, dan);
check("a phone keeps its own words", r.body.you.answer.words.join() === "merde", JSON.stringify(r.body.you));

// --- hiding by hand
r = await call(stranger, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "paix", hidden: true });
check("only whoever runs it hides a word", r.status === 404, JSON.stringify(r.body));
r = await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "PAIX", hidden: true });
check("a word hidden by hand", r.status === 204, JSON.stringify(r.body));
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
check("it leaves the cloud", !r.cloud.some((one) => one.word === "Paix") && r.review.some((one) => one.word === "Paix" && one.hidden), JSON.stringify(r));
check("a word hidden by hand stays hidden for answers after", (await answer(await join("Eve"), cloud.id, { words: ["paix"] })).status === 201 && !(await api(lead, "GET", `/quiz-runs/${run.id}`)).cloud.some((one) => /paix/i.test(one.word)));
check("shown again", (await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "Paix", hidden: false })).status === 204);
check("whoever runs it may show a caught word", (await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "merde", hidden: false })).status === 204);
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
check("both back in the cloud", r.cloud.some((one) => /^paix$/i.test(one.word)) && r.cloud.some((one) => one.word === "merde"), JSON.stringify(r.cloud));
await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "merde", hidden: true });
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: cloud.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ben);
check("phones see the cloud with the results, without the hidden words", r.body.cloud?.some((one) => one.word.toLowerCase() === "joie" && one.count === 3) && !r.body.cloud.some((one) => /fuck|merde/i.test(one.word)) && r.body.review === null, JSON.stringify(r.body.cloud));

// --- when the words reach the screens: with the results, or once shown
const saved = await api(lead, "GET", `/quizzes/${quiz.id}`);
await api(lead, "PATCH", `/quizzes/${quiz.id}`, { document: { ...saved.document, questions: [...saved.document.questions, { ...cloud, id: "qst_w_later", reveal: "results" }, { ...cloud, id: "qst_w_approved", reveal: "approved" }] } });
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: "qst_w_later" });
check("words for later", (await answer(ann, "qst_w_later", { words: ["Sea"] })).status === 201);
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
check("with the results: no cloud while it's asked, the words to review", r.cloud === null && r.review.some((one) => one.word === "Sea" && !one.hidden), JSON.stringify(r));
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: "qst_w_later" });
check("the cloud with its results", r.cloud?.some((one) => one.word === "Sea"), JSON.stringify(r.cloud));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: "qst_w_approved" });
check("words to approve", (await answer(ann, "qst_w_approved", { words: ["Sun", "shit"] })).status === 201);
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
check("once shown: every word waits, the bad one marked caught", r.cloud?.length === 0 && r.review.every((one) => one.hidden) && r.review.find((one) => one.word === "shit")?.caught === true && r.review.find((one) => one.word === "Sun")?.caught === false, JSON.stringify(r));
check("shown", (await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: "qst_w_approved", word: "Sun", hidden: false })).status === 204);
check("the same word sent after is shown at once", (await answer(ben, "qst_w_approved", { words: ["sun", "Moon"] })).status === 201);
r = await api(lead, "GET", `/quiz-runs/${run.id}`);
check("Sun twice in the cloud, Moon waiting", r.cloud.length === 1 && r.cloud[0].count === 2 && r.review.find((one) => one.word === "Moon")?.hidden === true, JSON.stringify(r));

// --- Rating
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: rating.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("phones get the scale and its words", r.body.question.rating?.max === 5 && r.body.question.rating.low === "Meh", JSON.stringify(r.body.question));
r = await answer(ann, rating.id, { value: 6 });
check("a number on the scale", r.status === 400 && /1 to 5/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await answer(ann, rating.id, { value: 2.5 });
check("a whole number", r.status === 400, JSON.stringify(r.body));
check("rated 5", (await answer(ann, rating.id, { value: 5 })).status === 201);
check("rated 4", (await answer(ben, rating.id, { value: 4 })).status === 201);
check("rated 4 again", (await answer(cat, rating.id, { value: 4 })).status === 201);
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: rating.id });
check("results: every number given", [...r.values].sort().join() === "4,4,5" && !r.right, JSON.stringify(r));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("a rating scores nothing", r.body.you.answer.value === 5 && r.body.you.answer.points === 0 && r.body.you.answer.correct === null, JSON.stringify(r.body.you));

// --- In words, checked too
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: text.id });
check("words", (await answer(ann, text.id, { text: "Lovely evening" })).status === 201);
check("bad words", (await answer(ben, text.id, { text: "Quel connard" })).status === 201);
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: text.id });
check("in words: the bad answer left out", r.words.join() === "Lovely evening" && r.review.some((one) => one.word === "Quel connard" && one.hidden), JSON.stringify(r));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "ended" });

// --- the results
r = await api(lead, "GET", `/quiz-runs/${run.id}/results`);
const words = r.questions.find((one) => one.id === cloud.id)?.words ?? [];
check("the results count the cloud's words and say which are hidden", words.find((one) => one.word.toLowerCase() === "joie")?.count === 3 && words.find((one) => one.word === "fuck")?.hidden === true && words.find((one) => /^paix$/i.test(one.word))?.hidden === false, JSON.stringify(words));
check("and the ratings", [...(r.questions.find((one) => one.id === rating.id)?.values ?? [])].sort().join() === "4,4,5", JSON.stringify(r.questions));
r = await call(lead, "POST", `/quiz-runs/${run.id}/words`, { questionId: cloud.id, word: "espoir", hidden: true });
check("a word hidden after the quiz", r.status === 204, JSON.stringify(r.body));
const csv = await (await fetch(`${API}/quiz-runs/${run.id}/results.csv`, { headers: { Authorization: `Bearer ${lead.bearer}` } })).text();
const row = (name) => csv.split("\n").find((line) => line.includes(`,${name},`)) ?? "";
check("the spreadsheet marks the hidden words, only them", row("Ben").includes('"joie; (hidden) Espoir"') && row("Cat").includes('"JOIE; (hidden) fuck"') && row("Ann").includes('"Joie; Paix"') && row("Dan").includes("(hidden) merde") && row("Ben").includes("(hidden) Quel connard") && row("Ann").includes(",5,"), csv);

finish();

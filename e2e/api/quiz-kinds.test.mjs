// Slides among a quiz's questions (issue #704) and the Puzzle, Slider and Pin answers (issue #702):
// a slide takes no answer and isn't counted; a Puzzle's tiles reach phones shuffled and score only in
// the right order; a Slider scores within its margin, more the closer; a Pin scores inside a zone.
import { API, api, call, check, finish, stamp, user } from "../lib/harness.mjs";

const lead = await user("Kinds lead");
const tiles = [
  { id: "qch_k_1", text: "Genesis" },
  { id: "qch_k_2", text: "Exodus" },
  { id: "qch_k_3", text: "Leviticus" },
  { id: "qch_k_4", text: "Numbers" },
];
const intro = { id: "qst_k_intro", kind: "slide", prompt: "Round one", text: "The books of Moses", choices: [], points: "none" };
const order = { id: "qst_k_order", kind: "order", prompt: "Put them in order", choices: tiles, seconds: 30 };
const slider = { id: "qst_k_slider", kind: "slider", prompt: "How many psalms?", choices: [], seconds: 30, slider: { min: 0, max: 200, step: 1, answer: 150, margin: 10 } };
const pin = { id: "qst_k_pin", kind: "pin", prompt: "Where is Jerusalem?", choices: [], seconds: 30, zones: [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }] };
const doc = (questions) => ({ $schema: "quiz-document/v1", revision: 0, questions });

let r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...intro, choices: tiles }]) });
check("a slide holds no choices", r.status === 400, JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...order, choices: tiles.slice(0, 1) }]) });
check("a Puzzle needs at least 2 tiles", r.status === 400 && /tiles/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await call(lead, "POST", "/quizzes", { name: `Bad ${stamp}`, document: doc([{ ...slider, slider: { ...slider.slider, answer: 300 } }]) });
check("a Slider's answer sits on its scale", r.status === 400, JSON.stringify(r.body));
const quiz = await api(lead, "POST", "/quizzes", { name: `Kinds ${stamp}`, document: doc([intro, order, slider, pin]) });
const list = await api(lead, "GET", "/quizzes");
check("the list counts its questions, not its slides", list.find((one) => one.id === quiz.id)?.questions === 3, JSON.stringify(list.find((one) => one.id === quiz.id)));

async function phone(method, path, body, token) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(body !== undefined && { "Content-Type": "application/json" }), ...(token && { "X-Quiz-Participant": token }) }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}
const run = await api(lead, "POST", `/quizzes/${quiz.id}/runs`, {});
check("a run counts 3 questions", run.of === 3, JSON.stringify(run));
const ann = (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "Ann" })).body.token;
const ben = (await phone("POST", `/quiz-runs/code/${run.code}/join`, { name: "Ben" })).body.token;
const answer = (token, questionId, body) => phone("POST", `/quiz-runs/${run.id}/answers`, { questionId, choiceIds: [], ...body }, token);

// --- the slide
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: intro.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("phones see the slide, with no number", r.body.question.kind === "slide" && r.body.question.prompt === "Round one" && r.body.number === null, JSON.stringify(r.body));
r = await answer(ann, intro.id, {});
check("a slide takes no answer", r.status === 409 && r.body.code === "QUIZ_ANSWER_CLOSED", JSON.stringify(r.body));

// --- Puzzle
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: order.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
const shown = r.body.question.choices.map((one) => one.id);
check("phones get the tiles shuffled, as question 1 of 3", shown.join() !== tiles.map((one) => one.id).join() && [...shown].sort().join() === tiles.map((one) => one.id).sort().join() && r.body.number === 1 && r.body.of === 3, JSON.stringify(r.body));
r = await answer(ann, order.id, { choiceIds: ["qch_k_1", "qch_k_1", "qch_k_2", "qch_k_3"] });
check("every tile once", r.status === 400, JSON.stringify(r.body));
r = await answer(ann, order.id, { choiceIds: ["qch_k_1", "qch_k_2"] });
check("all the tiles", r.status === 400 && /every tile/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
check("put in the right order", (await answer(ann, order.id, { choiceIds: tiles.map((one) => one.id) })).status === 201);
check("or not", (await answer(ben, order.id, { choiceIds: ["qch_k_2", "qch_k_1", "qch_k_3", "qch_k_4"] })).status === 201);
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: order.id });
check("results: 1 right, no counts per tile", r.right === 1 && r.counts === null, JSON.stringify(r));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
const annAfterOrder = r.body.you.score;
check("the right order scores", r.body.you.answer.correct === true && annAfterOrder >= 500, JSON.stringify(r.body.you));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ben);
check("another doesn't", r.body.you.answer.correct === false && r.body.you.score === 0, JSON.stringify(r.body.you));

// --- Slider
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: slider.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("phones get the scale without its answer", r.body.question.slider.min === 0 && r.body.question.slider.max === 200 && r.body.question.slider.answer === 0 && r.body.question.slider.margin === 0, JSON.stringify(r.body.question));
r = await answer(ann, slider.id, {});
check("a value is needed", r.status === 400 && /value/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await answer(ann, slider.id, { value: 500 });
check("on the scale", r.status === 400 && /between 0 and 200/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
check("exactly", (await answer(ann, slider.id, { value: 150 })).status === 201);
check("close enough", (await answer(ben, slider.id, { value: 145 })).status === 201);
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: slider.id });
check("results: every value, both right", r.values.sort().join() === "145,150" && r.right === 2, JSON.stringify(r));
const annSlider = (await phone("GET", `/quiz-runs/${run.id}`, undefined, ann)).body.you;
const benSlider = (await phone("GET", `/quiz-runs/${run.id}`, undefined, ben)).body.you;
check("closer scores more", annSlider.answer.value === 150 && annSlider.answer.points > benSlider.answer.points && benSlider.answer.points > 0, JSON.stringify([annSlider, benSlider]));

// --- Pin
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "asking", questionId: pin.id });
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("phones don't get the zones", r.body.question.zones === undefined && r.body.number === 3, JSON.stringify(r.body.question));
r = await answer(ann, pin.id, {});
check("a pin is needed", r.status === 400 && /pin/.test(JSON.stringify(r.body)), JSON.stringify(r.body));
r = await answer(ann, pin.id, { pin: { x: 2, y: 0.5 } });
check("on the picture", r.status === 400, JSON.stringify(r.body));
check("inside the zone", (await answer(ann, pin.id, { pin: { x: 0.5, y: 0.45 } })).status === 201);
check("outside", (await answer(ben, pin.id, { pin: { x: 0.1, y: 0.9 } })).status === 201);
r = await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "results", questionId: pin.id });
check("results: every pin, one right, the zones shown", r.pins.length === 2 && r.right === 1 && r.question.zones.length === 1, JSON.stringify(r));
r = await phone("GET", `/quiz-runs/${run.id}`, undefined, ann);
check("inside scores", r.body.you.answer.correct === true && r.body.you.answer.pin.x === 0.5, JSON.stringify(r.body.you));
await api(lead, "PATCH", `/quiz-runs/${run.id}`, { phase: "ended" });

finish();

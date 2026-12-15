import "../zod-config.js";
import { z } from "zod";
import { generateId, ID_PREFIXES } from "../ids/index.js";

/**
 * Quizzes and polls (issue #649): a quiz is its own thing, owned by a
 * person, a team or an organisation as a deck is, holding a list of
 * questions. A deck shows it by reference, from a Quiz slide that is drawn
 * once per question with the deck's own layout; a set may hold one too.
 * Answers come later, from phones, in a quiz's runs.
 */

export const QUIZ_DOCUMENT_SCHEMA = "quiz-document/v1";

export const QUIZ_LIMITS = {
  name: 200,
  questions: 100,
  prompt: 300,
  text: 600,
  zones: 6,
  choice: 120,
  choices: 6,
} as const;

/**
 * What a question asks for: one choice, several, true or false, or words;
 * the choices put in order (a Puzzle), a number on a scale (a Slider) or a
 * spot on a picture (a Pin answer, issue #702). A `slide` asks nothing: it
 * tells the quiz's story between its questions (issue #704). A word cloud
 * gathers a few words from each phone, a rating a number on a scale (issue
 * #713); neither is scored.
 */
export const QUIZ_QUESTION_KINDS = ["single", "multiple", "truefalse", "text", "order", "slider", "pin", "slide", "cloud", "rating"] as const;
export type QuizQuestionKind = (typeof QUIZ_QUESTION_KINDS)[number];

/** The kinds answered by choosing among the choices (the others have none, or order them). */
export const QUIZ_CHOICE_KINDS: readonly QuizQuestionKind[] = ["single", "multiple", "truefalse"];

/**
 * Each choice's colour, on screens and on phones (issue #649), in its order;
 * a letter goes with it, so a choice isn't told by its colour alone.
 */
export const QUIZ_CHOICE_COLORS = ["#e5484d", "#0b7ad1", "#d68a00", "#2f9e5b", "#8e4ec6", "#0e9a8c"] as const;
export const QUIZ_CHOICE_LETTERS = ["A", "B", "C", "D", "E", "F"] as const;

/** How long a question may be answered, in seconds, as the editor offers it. */
export const QUIZ_TIMES = [10, 20, 30, 60, 90] as const;

const id = (prefix: string) => z.string().regex(new RegExp(`^${prefix}[a-z0-9_-]{1,40}$`), `an id starting ${prefix}`);

export const QuizChoiceSchema = z.strictObject({
  id: id(ID_PREFIXES.quizChoice),
  text: z.string().trim().max(QUIZ_LIMITS.choice),
  /** A right answer; a question with none is a poll's. */
  correct: z.literal(true).optional(),
});
export type QuizChoice = z.infer<typeof QuizChoiceSchema>;

/** What a question's media is (issue #700): a picture, a sound or a video, kept with the quiz. */
export const QUIZ_MEDIA_KINDS = ["picture", "audio", "video"] as const;
export type QuizMediaKind = (typeof QUIZ_MEDIA_KINDS)[number];

export const QuizMediaSchema = z.strictObject({
  /** One of the quiz's files (`QuizFile`), by id. */
  file: z.string().min(1).max(40),
  kind: z.enum(QUIZ_MEDIA_KINDS),
  /** A picture or a video drawn whole (contain) or filling its place (cover). */
  fit: z.enum(["contain", "cover"]).default("contain"),
});
export type QuizMedia = z.infer<typeof QuizMediaSchema>;

/** A Slider's scale and its answer (issue #702): `margin` either side still counts as right. */
export const QuizSliderSchema = z
  .strictObject({
    min: z.number().finite(),
    max: z.number().finite(),
    step: z.number().positive().finite().default(1),
    unit: z.string().trim().max(20).optional(),
    answer: z.number().finite(),
    margin: z.number().min(0).finite().default(0),
  })
  .refine((slider) => slider.max > slider.min, { message: "slider max must be more than its min" })
  .refine((slider) => slider.answer >= slider.min && slider.answer <= slider.max, { message: "slider answer must be on its scale" });
export type QuizSlider = z.infer<typeof QuizSliderSchema>;

/** A rating's scale (issue #713): 1 to 5 or 1 to 10, with words at its ends if wanted. */
export const QUIZ_RATING_MAX = [5, 10] as const;
export const QuizRatingSchema = z.strictObject({
  max: z.union([z.literal(5), z.literal(10)]).default(5),
  low: z.string().trim().max(40).optional(),
  high: z.string().trim().max(40).optional(),
});
export type QuizRating = z.infer<typeof QuizRatingSchema>;


/** A Pin answer's right place on its picture (issue #702): a box, in fractions of the picture (0 to 1). */
export const QuizZoneSchema = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0.01).max(1),
  h: z.number().min(0.01).max(1),
});
export type QuizZone = z.infer<typeof QuizZoneSchema>;

export const QuizQuestionSchema = z.strictObject({
  id: id(ID_PREFIXES.quizQuestion),
  kind: z.enum(QUIZ_QUESTION_KINDS),
  prompt: z.string().trim().max(QUIZ_LIMITS.prompt),
  /** Its choices, 2 to 6 (true or false: 2); none for words, a slider, a pin or a slide. A Puzzle's tiles, in their right order. */
  choices: z.array(QuizChoiceSchema).max(QUIZ_LIMITS.choices).default([]),
  /** How long it may be answered; left out, until the presenter moves on. */
  seconds: z.number().int().min(5).max(300).optional(),
  /** Points for a right answer: none, as usual, or twice as many. */
  points: z.enum(["none", "standard", "double"]).default("standard"),
  /** Names neither shown nor kept with its answers. */
  anonymous: z.boolean().optional(),
  /** A picture, a sound or a video it shows while it's asked (issue #700). */
  media: QuizMediaSchema.optional(),
  /** A slide's words under its title (issue #704). */
  text: z.string().trim().max(QUIZ_LIMITS.text).optional(),
  /** A Slider's scale and answer (issue #702). */
  slider: QuizSliderSchema.optional(),
  /** A Pin answer's right places on its picture (issue #702). */
  zones: z.array(QuizZoneSchema).max(QUIZ_LIMITS.zones).optional(),
  /** A rating's scale (issue #713). */
  rating: QuizRatingSchema.optional(),
  /**
   * When a word cloud's words reach the screens (issue #713): as they're sent
   * (left out), only with its results, or each once whoever runs it shows it.
   */
  reveal: z.enum(["results", "approved"]).optional(),
});
export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;

export const QuizSettingsSchema = z.strictObject({
  /** Its results shown after each question (the slide's next step), only at the end, or never on the screens. */
  results: z.enum(["after", "end", "never"]).default("after"),
  /** A quiz with right answers (issue #711): the best scores after each question's results. */
  leaderboard: z.boolean().default(true),
  /** A quiz with right answers (issue #711): the top three on a podium after the last question. */
  podium: z.boolean().default(true),
});
export type QuizSettings = z.infer<typeof QuizSettingsSchema>;

export const QuizDocumentSchema = z.strictObject({
  $schema: z.literal(QUIZ_DOCUMENT_SCHEMA),
  /** Goes up with every save. */
  revision: z.number().int().min(0),
  settings: QuizSettingsSchema.prefault({}),
  questions: z.array(QuizQuestionSchema).max(QUIZ_LIMITS.questions),
});
export type QuizDocument = z.infer<typeof QuizDocumentSchema>;
export type QuizDocumentInput = z.input<typeof QuizDocumentSchema>;

/** A stored or sent quiz, checked: throws on anything that isn't a QuizDocument v1, or one with a problem (`quizDocumentProblem`). */
export function readQuizDocument(json: unknown): QuizDocument {
  const schema = (json as { $schema?: unknown } | null)?.$schema;
  if (schema !== QUIZ_DOCUMENT_SCHEMA) throw new Error(`Not a QuizDocument v1 (its $schema is ${JSON.stringify(schema ?? null)})`);
  const document = QuizDocumentSchema.parse(json);
  const problem = quizDocumentProblem(document);
  if (problem) throw new Error(problem);
  return document;
}

/**
 * What's wrong with a quiz that its schema can't say, as a sentence; null
 * when nothing: an id twice, a question with the wrong number of choices,
 * or one choice asked for and several right.
 */
export function quizDocumentProblem(document: Pick<QuizDocument, "questions">): string | null {
  const ids = new Set<string>();
  for (const [index, question] of document.questions.entries()) {
    const at = `question ${index + 1}`;
    for (const one of [question.id, ...question.choices.map((choice) => choice.id)]) {
      if (ids.has(one)) return `The id ${one} is used twice in the quiz`;
      ids.add(one);
    }
    if (question.kind === "text" && question.choices.length) return `${at} asks for words, so it has no choices`;
    if ((question.kind === "slider" || question.kind === "pin" || question.kind === "slide" || question.kind === "cloud" || question.kind === "rating") && question.choices.length) return `${at} has no choices`;
    if (question.kind === "rating" && !question.rating) return `${at} is a rating, so it needs its scale`;
    if (question.kind === "order" && question.choices.length < 2) return `${at} needs at least 2 tiles`;
    if (question.kind === "order" && question.choices.some((choice) => choice.correct)) return `${at} is a puzzle: its tiles' order is the answer`;
    if (question.kind === "slider" && !question.slider) return `${at} is a slider, so it needs its scale`;
    if (question.kind === "truefalse" && question.choices.length !== 2) return `${at} is true or false, so it has 2 choices`;
    if ((question.kind === "single" || question.kind === "multiple") && question.choices.length < 2) return `${at} needs at least 2 choices`;
    if ((question.kind === "single" || question.kind === "truefalse") && question.choices.filter((choice) => choice.correct).length > 1) return `${at} takes one answer, so only one choice is right`;
  }
  return null;
}

export function emptyQuizDocument(): QuizDocument {
  return { $schema: QUIZ_DOCUMENT_SCHEMA, revision: 0, settings: { results: "after", leaderboard: true, podium: true }, questions: [] };
}

/** A new question of a kind, with its words for true and false (`words`) and empty choices to fill. */
export function newQuizQuestion(kind: QuizQuestionKind, words: { true: string; false: string } = { true: "True", false: "False" }): QuizQuestion {
  const choice = (text = ""): QuizChoice => ({ id: generateId(ID_PREFIXES.quizChoice), text });
  const base = { id: generateId(ID_PREFIXES.quizQuestion), kind, prompt: "", choices: [] as QuizChoice[], seconds: 20, points: "standard" as const };
  if (kind === "slide") return { id: base.id, kind, prompt: "", choices: [], points: "none" };
  if (kind === "text") return { ...base, points: "none" };
  if (kind === "cloud") return { ...base, seconds: 30, points: "none" };
  if (kind === "rating") return { ...base, points: "none", rating: { max: 5 } };
  if (kind === "slider") return { ...base, seconds: 30, slider: { min: 0, max: 100, step: 1, answer: 50, margin: 0 } };
  if (kind === "pin") return { ...base, seconds: 30, zones: [{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }] };
  if (kind === "truefalse") return { ...base, choices: [{ ...choice(words.true), correct: true as const }, choice(words.false)] };
  return { ...base, seconds: kind === "order" ? 30 : 20, choices: [choice(), choice(), choice(), choice()] };
}

/** A question that asks something: anything but a slide (issue #704). */
export function quizAsks(question: Pick<QuizQuestion, "kind">): boolean {
  return question.kind !== "slide";
}

/** A question's number among the quiz's questions (its slides not counted), from 1; and how many there are. */
export function quizQuestionNumber(document: Pick<QuizDocument, "questions">, index: number): { number: number; of: number } {
  const asks = document.questions.filter(quizAsks);
  return { number: document.questions.slice(0, index + 1).filter(quizAsks).length, of: asks.length };
}

/**
 * The question changed to another kind, keeping what it can: its words, its
 * choices' words (true or false: two; words: none), one right answer for a
 * question that takes one.
 */
export function changeQuizQuestionKind(question: QuizQuestion, kind: QuizQuestionKind, words?: { true: string; false: string }): QuizQuestion {
  if (kind === question.kind) return question;
  const fresh = newQuizQuestion(kind, words);
  const hasChoices = kind === "single" || kind === "multiple" || kind === "order";
  let choices = !hasChoices ? fresh.choices : question.choices.length >= 2 ? question.choices : fresh.choices;
  if (kind === "single") {
    const right = choices.findIndex((choice) => choice.correct);
    choices = choices.map((choice, index) => (index === right ? choice : { id: choice.id, text: choice.text }));
  }
  if (kind === "order") choices = choices.map((choice) => ({ id: choice.id, text: choice.text }));
  const rest = { ...question };
  delete rest.slider;
  delete rest.zones;
  delete rest.text;
  delete rest.rating;
  delete rest.reveal;
  const changed: QuizQuestion = { ...rest, kind, choices, seconds: question.seconds ?? fresh.seconds, points: fresh.points === "none" ? "none" : question.points === "none" ? "standard" : question.points };
  if (fresh.slider) changed.slider = fresh.slider;
  if (fresh.zones) changed.zones = fresh.zones;
  if (fresh.rating) changed.rating = fresh.rating;
  if (kind === "slide") {
    delete changed.seconds;
    if (question.text) changed.text = question.text;
  }
  return changed;
}

/** A quiz is scored (has a right answer somewhere); otherwise it's a poll. */
/** The files a quiz's questions show, each once: what's kept with it, offline and in its copies. */
export function quizFileIds(document: Pick<QuizDocument, "questions">): string[] {
  return [...new Set(document.questions.flatMap((question) => (question.media ? [question.media.file] : [])))];
}

/** A quiz without the media its files no longer hold (a save brought back after one was removed). */
export function quizWithoutMissingFiles(document: QuizDocument, files: ReadonlySet<string>): QuizDocument {
  return { ...document, questions: document.questions.map((question) => (question.media && !files.has(question.media.file) ? (({ media: _gone, ...rest }) => rest)(question) : question)) };
}

export function quizIsScored(document: Pick<QuizDocument, "questions">): boolean {
  return document.questions.some(quizQuestionIsScored);
}

/** A question with a right answer: right choices, a Puzzle's order, a Slider's value, a Pin's place. */
export function quizQuestionIsScored(question: Pick<QuizQuestion, "kind" | "choices" | "zones" | "slider">): boolean {
  if (question.kind === "order" || question.kind === "slider") return true;
  if (question.kind === "pin") return !!question.zones?.length;
  return question.choices.some((choice) => choice.correct);
}

/**
 * A quiz's steps on a deck's slide: first a step to join (its code and QR
 * code shown while people come in, issue #700), then each question asked,
 * then its results when they're shown after each one; a slide (issue #704)
 * is one step. A quiz with right answers (issue #711) shows the leaderboard
 * after a scored question's results (but the last, when a podium follows),
 * and its podium after the last question. No questions: one, the slide itself.
 */
function quizStepList(document: Pick<QuizDocument, "questions" | "settings">): { index: number; phase: QuizStepPhase }[] {
  const after = document.settings.results === "after";
  const scored = quizIsScored(document);
  const podium = scored && document.settings.podium !== false;
  const leaderboard = scored && after && document.settings.leaderboard !== false;
  const lastAsked = document.questions.map(quizAsks).lastIndexOf(true);
  const list: { index: number; phase: QuizStepPhase }[] = [{ index: 0, phase: "join" }];
  for (const [index, question] of document.questions.entries()) {
    list.push({ index, phase: "asking" });
    if (!quizAsks(question) || !after) continue;
    list.push({ index, phase: "results" });
    if (leaderboard && quizQuestionIsScored(question) && !(podium && index === lastAsked)) list.push({ index, phase: "leaderboard" });
  }
  if (podium && document.questions.length) list.push({ index: document.questions.length - 1, phase: "podium" });
  return list;
}

export function quizSteps(document: Pick<QuizDocument, "questions" | "settings">): number {
  if (!document.questions.length) return 1;
  return quizStepList(document).length;
}

/** Where a quiz's slide is at a step: people joining, a question asked (a slide shown), its results, the best scores so far, or the final podium (issue #711). */
export type QuizStepPhase = "join" | "asking" | "results" | "leaderboard" | "podium";

/**
 * Which question a step of a quiz's slide shows, and whether people are
 * joining (step 0: the first question, not shown yet), it's being asked or
 * its results; null for a quiz with no questions.
 */
export function quizStep(document: Pick<QuizDocument, "questions" | "settings">, step: number): { question: QuizQuestion; index: number; phase: QuizStepPhase } | null {
  if (!document.questions.length) return null;
  const list = quizStepList(document);
  const at = list[Math.max(0, Math.min(list.length - 1, Math.floor(step)))]!;
  return { question: document.questions[at.index]!, ...at };
}

/** The step a quiz's slide shows a question at: asked, or with its results (`quizStep`'s other way). */
export function quizStepOf(document: Pick<QuizDocument, "questions" | "settings">, index: number, phase: "asking" | "results" | "leaderboard" | "podium"): number {
  const list = quizStepList(document);
  const exact = list.findIndex((one) => one.index === index && one.phase === phase);
  return exact >= 0 ? exact : Math.max(1, list.findIndex((one) => one.index === index));
}

/**
 * Answers to show where there are none yet (the editor, Play before
 * phones can answer): a count a choice, the same every time for the same
 * question, the right ones ahead.
 */
export function quizSampleCounts(question: Pick<QuizQuestion, "id" | "choices">): number[] {
  let seed = 0;
  for (const char of question.id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  return question.choices.map((choice, index) => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (choice.correct ? 12 : 3) + ((seed >>> 8) % 9) + (index % 2);
  });
}

/**
 * A Slider's numbers and a Pin answer's spots to show where there are none
 * yet (issue #702), around the right answer, the same every time; and how
 * many of the samples got it right.
 */
export function quizSampleAnswers(question: Pick<QuizQuestion, "id" | "kind" | "choices" | "slider" | "zones" | "rating">): { values: number[]; pins: { x: number; y: number }[]; right: number } {
  let seed = 0;
  for (const char of question.id) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const random = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return ((seed >>> 8) % 10000) / 10000;
  };
  const near = () => (random() + random() + random()) / 3 - 0.5;
  if (question.kind === "slider" && question.slider) {
    const { min, max, step, answer } = question.slider;
    const values = Array.from({ length: 24 }, () => Math.min(max, Math.max(min, Math.round((answer + near() * (max - min) * 0.6) / step) * step)));
    return { values, pins: [], right: values.filter((value) => Math.abs(value - answer) <= question.slider!.margin).length };
  }
  if (question.kind === "rating") {
    const max = question.rating?.max ?? 5;
    const values = Array.from({ length: 24 }, () => Math.min(max, Math.max(1, Math.round(max * 0.7 + near() * max))));
    return { values, pins: [], right: 0 };
  }
  if (question.kind === "pin") {
    const zone = question.zones?.[0] ?? { x: 0.4, y: 0.4, w: 0.2, h: 0.2 };
    const pins = Array.from({ length: 24 }, () => ({ x: Math.min(1, Math.max(0, zone.x + zone.w / 2 + near() * 0.5)), y: Math.min(1, Math.max(0, zone.y + zone.h / 2 + near() * 0.5)) }));
    return { values: [], pins, right: pins.filter((pin) => (question.zones ?? []).some((one) => pin.x >= one.x && pin.x <= one.x + one.w && pin.y >= one.y && pin.y <= one.y + one.h)).length };
  }
  return { values: [], pins: [], right: 8 + Math.floor(random() * 9) };
}

/** Words for a word cloud where there are none yet (the editor, Play without a run, issue #713). */
const SAMPLE_WORDS = ["Joy", "Peace", "Hope", "Grace", "Love", "Family", "Friends", "Music", "Rest", "Light", "Thanks", "Courage"] as const;

/** A word cloud to show where there are none yet (issue #713): the same every time for the same question, most said first. */
export function quizSampleCloud(seed: string): { word: string; count: number }[] {
  let state = 0;
  for (const char of seed) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  return SAMPLE_WORDS.map((word) => {
    state = (state * 1103515245 + 12345) >>> 0;
    return { word, count: 1 + ((state >>> 8) % 9) };
  }).sort((a, b) => b.count - a.count);
}

/**
 * A word as a word cloud counts it (issue #713): the same however it's
 * written - capitals, accents, spaces - so "Joie", "joie " and "JOIE" are one.
 */
export function quizWordKey(word: string): string {
  return word.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Words counted as a cloud (issue #713): one entry a word however it's written, shown as it was written most, most said first. */
export function quizCloud(words: readonly string[]): { word: string; count: number }[] {
  const byKey = new Map<string, Map<string, number>>();
  for (const word of words) {
    const key = quizWordKey(word);
    if (!key) continue;
    const forms = byKey.get(key) ?? new Map<string, number>();
    forms.set(word.trim(), (forms.get(word.trim()) ?? 0) + 1);
    byKey.set(key, forms);
  }
  return [...byKey.values()]
    .map((forms) => {
      const sorted = [...forms.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      return { word: sorted[0]![0], count: sorted.reduce((sum, [, count]) => sum + count, 0) };
    })
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/** Names for the standings shown where there are none yet (the editor, Play without a run, issue #711). */
const SAMPLE_PLAYERS = ["Alex", "Sam", "Robin", "Charlie", "Jo", "Max", "Lou", "Kim", "Noa", "Eden"] as const;

/** Standings to show where there are none yet (issue #711): the same every time for the same quiz step, best first. */
export function quizSampleStandings(seed: string, count = SAMPLE_PLAYERS.length): { name: string; score: number }[] {
  let state = 0;
  for (const char of seed) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  let score = 4200 + (state % 900);
  return SAMPLE_PLAYERS.slice(0, count).map((name) => {
    state = (state * 1103515245 + 12345) >>> 0;
    score -= 120 + ((state >>> 8) % 400);
    return { name, score: Math.max(0, score) };
  });
}

/** Who owns a quiz, as lists and pages show it. */
export interface QuizOwner {
  ownerScope: "USER" | "TEAM" | "ORGANIZATION";
  ownerUserId: string | null;
  ownerTeamId: string | null;
  ownerOrganizationId: string | null;
  ownerName: string | null;
}

/** A quiz in a list (issue #649). */
export interface QuizSummary extends QuizOwner {
  id: string;
  name: string;
  questions: number;
  /** Its first question's words, for its card. */
  firstPrompt: string | null;
  /** It has right answers (a quiz) or none (a poll). */
  scored: boolean;
  canEdit: boolean;
  updatedAt: string;
}

/** One of a quiz's files (issue #700), with its signed address. */
export interface QuizFileView {
  id: string;
  kind: QuizMediaKind;
  mimeType: string;
  filename: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  url: string;
}

/** A quiz as it's opened. */
export interface QuizDetail extends QuizOwner {
  id: string;
  name: string;
  document: QuizDocument;
  files: QuizFileView[];
  canEdit: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A save in a quiz's history. */
export interface QuizSave {
  id: string;
  revision: number;
  name: string;
  questions: number;
  savedAt: string;
  savedBy: { id: string; displayName: string } | null;
}

/** A deck's quizzes as it's opened (issue #649), by id: its name and questions; null where it's gone or can't be seen. */
export type DeckQuizzes = Record<string, { name: string; document: QuizDocument; files?: QuizFileView[] } | null>;

export * from "./runs.js";

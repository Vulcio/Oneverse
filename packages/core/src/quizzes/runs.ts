import "../zod-config.js";
import { z } from "zod";
import { quizStep, type QuizChoice, type QuizDocument, type QuizFileView, type QuizQuestion } from "./index.js";

/**
 * A quiz's runs (issue #700): a quiz played with people answering on their
 * phones. Whoever presents it starts one from Play; it has a code people
 * join with, at the screen app's /j/<code>, and moves through the quiz's
 * questions as the Quiz slide does: each one asked (open for answers), then
 * its results. Scores go to the right answers, more for the quicker.
 */

/** Its code: capitals and digits that can't be mixed up (no O or 0, no I or 1). */
export const QUIZ_RUN_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const QUIZ_RUN_CODE_LENGTH = 6;

/** Where a run is: people joining, a question being asked, its results shown, the best scores so far or the final podium (issue #711), or over. */
export const QUIZ_RUN_PHASES = ["lobby", "asking", "results", "leaderboard", "podium", "ended"] as const;
export type QuizRunPhase = (typeof QUIZ_RUN_PHASES)[number];

/** The most people in one run, and a nickname's longest. */
/** A word cloud's answers (issue #713): up to this many entries a phone, each this long at most. */
export const QUIZ_CLOUD_LIMITS = { entries: 3, length: 30 } as const;
export const QUIZ_RUN_LIMITS = { participants: 500, name: 30, text: 120 } as const;

/** A late answer still counts if it comes this soon after the time is up: the phone's clock and the network. */
export const QUIZ_ANSWER_GRACE_MS = 1500;

/** A code as typed: capitals, spaces and dashes left out. */
export function normalizeQuizRunCode(typed: string): string {
  return typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, QUIZ_RUN_CODE_LENGTH);
}

/**
 * The points a right answer gets (issue #700): 1,000 at once, down to 500 at
 * the end of its time (no time: over 30 seconds); twice that for a question
 * worth double, none for one worth none. A wrong answer gets none.
 */
export function quizAnswerPoints(question: Pick<QuizQuestion, "points" | "seconds">, correct: boolean, ms: number, closeness = 1): number {
  if (!correct || question.points === "none") return 0;
  const limit = (question.seconds ?? 30) * 1000;
  const base = Math.round((1000 - 500 * Math.min(1, Math.max(0, ms) / limit)) * Math.min(1, Math.max(0, closeness)));
  return question.points === "double" ? base * 2 : base;
}

/** An answer as a phone sends it: choices (a Puzzle's: every tile, in its order), a Slider's number, a Pin's spot. */
export interface QuizAnswerGiven {
  choiceIds: readonly string[];
  value?: number | null;
  pin?: { x: number; y: number } | null;
}

/**
 * Whether an answer is right (null for a poll's, words or a slide), and how
 * close (issue #702): a Slider's answer within its margin scores less the
 * further it is, down to half at the margin's edge; everything else 1.
 */
export function quizAnswerCheck(question: Pick<QuizQuestion, "kind" | "choices" | "slider" | "zones">, given: QuizAnswerGiven): { correct: boolean | null; closeness: number } {
  if (question.kind === "order") {
    const right = question.choices.map((choice) => choice.id);
    return { correct: right.length === given.choiceIds.length && right.every((id, index) => given.choiceIds[index] === id), closeness: 1 };
  }
  if (question.kind === "slider") {
    const slider = question.slider;
    if (!slider || typeof given.value !== "number") return { correct: false, closeness: 0 };
    const distance = Math.abs(given.value - slider.answer);
    if (distance > slider.margin + slider.step / 1000) return { correct: false, closeness: 0 };
    return { correct: true, closeness: slider.margin > 0 ? 1 - (0.5 * Math.min(distance, slider.margin)) / slider.margin : 1 };
  }
  if (question.kind === "pin") {
    const pin = given.pin;
    if (!question.zones?.length) return { correct: null, closeness: 1 };
    const inside = !!pin && question.zones.some((zone) => pin.x >= zone.x && pin.x <= zone.x + zone.w && pin.y >= zone.y && pin.y <= zone.y + zone.h);
    return { correct: inside, closeness: 1 };
  }
  if (question.kind === "slide" || question.kind === "cloud" || question.kind === "rating") return { correct: null, closeness: 1 };
  return { correct: quizAnswerIsCorrect(question, given.choiceIds), closeness: 1 };
}

/** Whether chosen answers are right: exactly the right ones, for a question with any; null for a poll's or words. */
export function quizAnswerIsCorrect(question: Pick<QuizQuestion, "kind" | "choices">, choiceIds: readonly string[]): boolean | null {
  const right = question.choices.filter((choice) => choice.correct).map((choice) => choice.id);
  if (question.kind === "text" || right.length === 0) return null;
  return right.length === choiceIds.length && right.every((id) => choiceIds.includes(id));
}

/** A question as phones see it while it's asked: its right answers left out. */
export function quizQuestionForPhones(question: QuizQuestion): QuizQuestion {
  const { slider } = question;
  const rest = { ...question };
  delete rest.zones;
  delete rest.slider;
  const choices = question.choices.map((choice): QuizChoice => ({ id: choice.id, text: choice.text }));
  return {
    ...rest,
    // A Puzzle's tiles in the right order would give it away: shuffled, the same way for everyone.
    choices: question.kind === "order" ? quizShuffled(choices, question.id) : choices,
    // A Slider's scale without its answer.
    ...(slider ? { slider: { min: slider.min, max: slider.max, step: slider.step, unit: slider.unit, answer: slider.min, margin: 0 } } : {}),
  };
}

/** Items shuffled the same way every time for the same seed, never left in their order (two or more). */
export function quizShuffled<T>(items: readonly T[], seed: string): T[] {
  let state = 0;
  for (const char of seed) state = (state * 31 + char.charCodeAt(0)) >>> 0;
  const next = () => {
    state = (state * 1103515245 + 12345) >>> 0;
    return state >>> 8;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = next() % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  if (out.length > 1 && out.every((item, index) => item === items[index])) out.push(out.shift()!);
  return out;
}

/**
 * Where a run goes when a Quiz slide shows a step (issue #711): its join step
 * waits for people, a question's steps ask it, show its results or the
 * leaderboard after it, the last the podium. The same from Play, Live and the
 * console. Null for a quiz with no questions.
 */
export function quizRunTarget(document: Pick<QuizDocument, "questions" | "settings">, step: number): MoveQuizRunRequest | null {
  const at = quizStep(document, step);
  if (!at) return null;
  if (at.phase === "join") return { phase: "lobby" };
  if (at.phase === "podium") return { phase: "podium" };
  return { phase: at.phase, questionId: at.question.id };
}

/** A word hidden by hand, or shown again (issue #713): every answer to the question with it. */
export const HideQuizWordSchema = z.strictObject({
  questionId: z.string().max(40),
  word: z.string().trim().min(1).max(QUIZ_RUN_LIMITS.text),
  hidden: z.boolean(),
});
export type HideQuizWordRequest = z.input<typeof HideQuizWordSchema>;

export const StartQuizRunSchema = z.strictObject({
  deckId: z.string().max(40).optional().describe("The deck it's played from: its editors may start a run of a quiz they can see"),
});
export type StartQuizRunRequest = z.input<typeof StartQuizRunSchema>;

export const MoveQuizRunSchema = z.strictObject({
  phase: z.enum(QUIZ_RUN_PHASES).describe("Where the run goes: a question asked (open for answers), its results, the leaderboard after it, the final podium, back to waiting, or over"),
  questionId: z.string().max(40).optional().describe("The question asked or shown, for asking, results and leaderboard"),
});
export type MoveQuizRunRequest = z.input<typeof MoveQuizRunSchema>;

/** The question asked's clock (issue #714): paused, going again, more time, or answers closed now. */
export const QuizClockSchema = z.strictObject({
  action: z.enum(["pause", "resume", "more", "close"]).describe("pause: answers wait, its time stops; resume; more: seconds more; close: answers stop now"),
  seconds: z.number().int().min(1).max(300).optional().describe("For more: how many seconds (10 if left out)"),
});
export type QuizClockRequest = z.input<typeof QuizClockSchema>;

/** Whether new people may join (issue #783); those already in come back either way. */
export const QuizJoiningSchema = z.strictObject({
  open: z.boolean().describe("false: nobody new gets in; true: they do again"),
});
export type QuizJoiningRequest = z.input<typeof QuizJoiningSchema>;

export const JoinQuizRunSchema = z.strictObject({
  name: z.string().trim().min(1).max(QUIZ_RUN_LIMITS.name).optional().describe("The name to play under; left out when signed in, their own"),
  token: z.string().max(100).optional().describe("Joining again from the same phone: the token it was given"),
});
export type JoinQuizRunRequest = z.input<typeof JoinQuizRunSchema>;

export const QuizAnswerSchema = z.strictObject({
  questionId: z.string().max(40),
  choiceIds: z.array(z.string().max(40)).max(6).default([]).describe("The answers chosen; a Puzzle's tiles, all of them, in the order put"),
  value: z.number().finite().optional().describe("A Slider's number"),
  pin: z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional().describe("A Pin answer's spot on its picture, in fractions of it"),
  text: z.string().trim().max(QUIZ_RUN_LIMITS.text).optional().describe("A question answered in words: the words"),
  words: z.array(z.string().trim().min(1).max(QUIZ_CLOUD_LIMITS.length)).max(QUIZ_CLOUD_LIMITS.entries).optional().describe("A word cloud's entries (issue #713), a word or a short phrase each"),
});
export type QuizAnswerRequest = z.input<typeof QuizAnswerSchema>;

/** A run as whoever's in it sees it: the presenter everything; a phone the question asked (without its right answers) and its own answer. */
export interface QuizRunView {
  id: string;
  quizId: string;
  name: string;
  code: string;
  /** Where phones join: the screen app's /j/<code>. */
  joinUrl: string;
  phase: QuizRunPhase;
  /** The question asked or shown, its place and how many there are. */
  question: QuizQuestion | null;
  index: number | null;
  total: number;
  /** The question's number among the questions, slides not counted (issue #704); null on a slide or with none. And how many questions there are. */
  number: number | null;
  of: number;
  /** When it was opened, and when its time is up (ms, the server's clock); `now` is the server's clock as it answered. */
  openedAt: number | null;
  closesAt: number | null;
  now: number;
  /** Paused (issue #714): answers wait; the time it had left (ms), null with no limit. */
  paused: { left: number | null } | null;
  /** Whoever runs it (issue #714): who's in, to remove one; null for screens and phones. */
  players: { id: string; name: string }[] | null;
  participants: number;
  /** Nobody new gets in (issue #783): closed by whoever runs it. */
  joiningClosed: boolean;
  /** How many answered the question. */
  answered: number;
  /** How many chose each of its choices: always for the presenter, with the results for everyone. Words answered, with the results (hidden ones left out, issue #713). */
  counts: number[] | null;
  words: string[] | null;
  /** A word cloud's words counted (issue #713): as they come to the screens, with the results for phones; hidden ones left out. */
  cloud: { word: string; count: number }[] | null;
  /** For whoever runs it (its presenter, the console): the words given to a question in words or a word cloud, hidden ones marked, to hide one by hand. */
  review: { word: string; count: number; hidden: boolean; /** On a bad-word list: never shown by "Show all". */ caught: boolean }[] | null;
  /** A Slider's numbers answered, and a Pin answer's spots (issue #702), with the results (the presenter: always). */
  values: number[] | null;
  pins: { x: number; y: number }[] | null;
  /** How many got it right, for a question with a right answer, with the results (the presenter: always). */
  right: number | null;
  /** The quiz's files, for a question's picture. */
  files: QuizFileView[];
  host: boolean;
  /** A phone's own: its name, its score, and its answer to the question (right or not with the results). */
  you: { id: string; name: string; score: number; /** Their place among everyone (issue #711), with the results, the leaderboard, the podium and at the end. */ place: number | null; answer: { choiceIds: string[]; text: string | null; words: string[]; value: number | null; pin: { x: number; y: number } | null; correct: boolean | null; points: number } | null } | null;
  /** The best scores so far, with the results and at the end. */
  standings: { name: string; score: number; /** The phone's own place. */ you?: true }[] | null;
}

/** A phone's way in: the run, and the token it rejoins and answers with. */
export interface QuizRunJoined {
  token: string;
  run: QuizRunView;
}

/** A run as its code opens it, before joining: what it is and whether it takes people. */
export interface QuizRunAtCode {
  code: string;
  name: string;
  phase: QuizRunPhase;
  joinable: boolean;
  /** Not joinable because whoever runs it closed joining (issue #783), rather than full. */
  joiningClosed: boolean;
}

/** A quiz's run as its Results page lists it (issue #711): when, where it was played, how many played. */
export interface QuizRunSummary {
  id: string;
  code: string;
  createdAt: string;
  endedAt: string | null;
  open: boolean;
  phase: QuizRunPhase;
  players: number;
  answers: number;
  /** Played from a deck's Play, or from a set's Live; its name (null once it's gone or can't be seen). */
  from: { kind: "deck" | "set"; name: string | null } | null;
  /** Whoever started it. */
  host: string | null;
}

/** A run's results (issue #711): its players ranked, and each question's answers counted. */
export interface QuizRunResults {
  run: QuizRunSummary;
  quizId: string;
  quizName: string;
  /** Best first: score, then who joined first. */
  players: { id: string; place: number; name: string; score: number; right: number; answered: number }[];
  /** The questions asked, in the quiz's order (slides left out). */
  questions: {
    id: string;
    number: number;
    prompt: string;
    kind: QuizQuestion["kind"];
    anonymous: boolean;
    answered: number;
    /** How many were right; null for a poll's question or words. */
    right: number | null;
    /** Each choice with how many chose it (a Puzzle's: how many put it in its right place). */
    choices: { id: string; text: string; correct: boolean; count: number }[];
    /** Words given (in words or a word cloud, issue #713), counted, the hidden ones marked. */
    words: { word: string; count: number; hidden: boolean }[];
    /** A Slider's numbers, a rating's (issue #713). */
    values: number[];
    /** How long the answers took on average, in ms. */
    averageMs: number | null;
  }[];
}

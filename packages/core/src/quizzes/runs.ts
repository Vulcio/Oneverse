import "../zod-config.js";
import { z } from "zod";
import type { QuizChoice, QuizFileView, QuizQuestion } from "./index.js";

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

/** Where a run is: people joining, a question being asked, its results shown, or over. */
export const QUIZ_RUN_PHASES = ["lobby", "asking", "results", "ended"] as const;
export type QuizRunPhase = (typeof QUIZ_RUN_PHASES)[number];

/** The most people in one run, and a nickname's longest. */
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
export function quizAnswerPoints(question: Pick<QuizQuestion, "points" | "seconds">, correct: boolean, ms: number): number {
  if (!correct || question.points === "none") return 0;
  const limit = (question.seconds ?? 30) * 1000;
  const base = Math.round(1000 - 500 * Math.min(1, Math.max(0, ms) / limit));
  return question.points === "double" ? base * 2 : base;
}

/** Whether chosen answers are right: exactly the right ones, for a question with any; null for a poll's or words. */
export function quizAnswerIsCorrect(question: Pick<QuizQuestion, "kind" | "choices">, choiceIds: readonly string[]): boolean | null {
  const right = question.choices.filter((choice) => choice.correct).map((choice) => choice.id);
  if (question.kind === "text" || right.length === 0) return null;
  return right.length === choiceIds.length && right.every((id) => choiceIds.includes(id));
}

/** A question as phones see it while it's asked: its right answers left out. */
export function quizQuestionForPhones(question: QuizQuestion): QuizQuestion {
  return { ...question, choices: question.choices.map((choice): QuizChoice => ({ id: choice.id, text: choice.text })) };
}

export const StartQuizRunSchema = z.strictObject({
  deckId: z.string().max(40).optional().describe("The deck it's played from: its editors may start a run of a quiz they can see"),
});
export type StartQuizRunRequest = z.input<typeof StartQuizRunSchema>;

export const MoveQuizRunSchema = z.strictObject({
  phase: z.enum(QUIZ_RUN_PHASES).describe("Where the run goes: a question asked (open for answers), its results, back to waiting, or over"),
  questionId: z.string().max(40).optional().describe("The question asked or shown, for asking and results"),
});
export type MoveQuizRunRequest = z.input<typeof MoveQuizRunSchema>;

export const JoinQuizRunSchema = z.strictObject({
  name: z.string().trim().min(1).max(QUIZ_RUN_LIMITS.name).optional().describe("The name to play under; left out when signed in, their own"),
  token: z.string().max(100).optional().describe("Joining again from the same phone: the token it was given"),
});
export type JoinQuizRunRequest = z.input<typeof JoinQuizRunSchema>;

export const QuizAnswerSchema = z.strictObject({
  questionId: z.string().max(40),
  choiceIds: z.array(z.string().max(40)).max(6).default([]).describe("The answers chosen"),
  text: z.string().trim().max(QUIZ_RUN_LIMITS.text).optional().describe("A question answered in words: the words"),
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
  /** When it was opened, and when its time is up (ms, the server's clock); `now` is the server's clock as it answered. */
  openedAt: number | null;
  closesAt: number | null;
  now: number;
  participants: number;
  /** How many answered the question. */
  answered: number;
  /** How many chose each of its choices: always for the presenter, with the results for everyone. Words answered, with the results. */
  counts: number[] | null;
  words: string[] | null;
  /** The quiz's files, for a question's picture. */
  files: QuizFileView[];
  host: boolean;
  /** A phone's own: its name, its score, and its answer to the question (right or not with the results). */
  you: { id: string; name: string; score: number; answer: { choiceIds: string[]; text: string | null; correct: boolean | null; points: number } | null } | null;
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
}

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
  choice: 120,
  choices: 6,
} as const;

/** What a question asks for: one choice, several, true or false, or words. */
export const QUIZ_QUESTION_KINDS = ["single", "multiple", "truefalse", "text"] as const;
export type QuizQuestionKind = (typeof QUIZ_QUESTION_KINDS)[number];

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

export const QuizQuestionSchema = z.strictObject({
  id: id(ID_PREFIXES.quizQuestion),
  kind: z.enum(QUIZ_QUESTION_KINDS),
  prompt: z.string().trim().max(QUIZ_LIMITS.prompt),
  /** Its choices, 2 to 6 (true or false: 2); none for words. */
  choices: z.array(QuizChoiceSchema).max(QUIZ_LIMITS.choices).default([]),
  /** How long it may be answered; left out, until the presenter moves on. */
  seconds: z.number().int().min(5).max(300).optional(),
  /** Points for a right answer: none, as usual, or twice as many. */
  points: z.enum(["none", "standard", "double"]).default("standard"),
  /** Names neither shown nor kept with its answers. */
  anonymous: z.boolean().optional(),
  /** A picture, a sound or a video it shows while it's asked (issue #700). */
  media: QuizMediaSchema.optional(),
});
export type QuizQuestion = z.infer<typeof QuizQuestionSchema>;

export const QuizSettingsSchema = z.strictObject({
  /** Its results shown after each question (the slide's next step), only at the end, or never on the screens. */
  results: z.enum(["after", "end", "never"]).default("after"),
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
    if (question.kind === "truefalse" && question.choices.length !== 2) return `${at} is true or false, so it has 2 choices`;
    if ((question.kind === "single" || question.kind === "multiple") && question.choices.length < 2) return `${at} needs at least 2 choices`;
    if ((question.kind === "single" || question.kind === "truefalse") && question.choices.filter((choice) => choice.correct).length > 1) return `${at} takes one answer, so only one choice is right`;
  }
  return null;
}

export function emptyQuizDocument(): QuizDocument {
  return { $schema: QUIZ_DOCUMENT_SCHEMA, revision: 0, settings: { results: "after" }, questions: [] };
}

/** A new question of a kind, with its words for true and false (`words`) and empty choices to fill. */
export function newQuizQuestion(kind: QuizQuestionKind, words: { true: string; false: string } = { true: "True", false: "False" }): QuizQuestion {
  const choice = (text = ""): QuizChoice => ({ id: generateId(ID_PREFIXES.quizChoice), text });
  const choices = kind === "text" ? [] : kind === "truefalse" ? [{ ...choice(words.true), correct: true as const }, choice(words.false)] : [choice(), choice(), choice(), choice()];
  return { id: generateId(ID_PREFIXES.quizQuestion), kind, prompt: "", choices, seconds: 20, points: kind === "text" ? "none" : "standard" };
}

/**
 * The question changed to another kind, keeping what it can: its words, its
 * choices' words (true or false: two; words: none), one right answer for a
 * question that takes one.
 */
export function changeQuizQuestionKind(question: QuizQuestion, kind: QuizQuestionKind, words?: { true: string; false: string }): QuizQuestion {
  if (kind === question.kind) return question;
  const fresh = newQuizQuestion(kind, words);
  let choices = kind === "text" ? [] : kind === "truefalse" ? fresh.choices : question.choices.length >= 2 ? question.choices : fresh.choices;
  if (kind === "single") {
    const right = choices.findIndex((choice) => choice.correct);
    choices = choices.map((choice, index) => (index === right ? choice : { id: choice.id, text: choice.text }));
  }
  return { ...question, kind, choices, points: kind === "text" ? "none" : question.points === "none" ? "standard" : question.points };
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
  return document.questions.some((question) => question.choices.some((choice) => choice.correct));
}

/**
 * How many steps a quiz is on a deck's slide: first a step to join (its code
 * and QR code shown while people come in, issue #700), then each question
 * asked, then its results when they're shown after each one. No questions:
 * one, the slide itself.
 */
export function quizSteps(document: Pick<QuizDocument, "questions" | "settings">): number {
  if (!document.questions.length) return 1;
  return 1 + document.questions.length * (document.settings.results === "after" ? 2 : 1);
}

/** Where a quiz's slide is at a step: people joining, a question asked, or its results. */
export type QuizStepPhase = "join" | "asking" | "results";

/**
 * Which question a step of a quiz's slide shows, and whether people are
 * joining (step 0: the first question, not shown yet), it's being asked or
 * its results; null for a quiz with no questions.
 */
export function quizStep(document: Pick<QuizDocument, "questions" | "settings">, step: number): { question: QuizQuestion; index: number; phase: QuizStepPhase } | null {
  if (!document.questions.length) return null;
  if (step <= 0) return { question: document.questions[0]!, index: 0, phase: "join" };
  const per = document.settings.results === "after" ? 2 : 1;
  const index = Math.max(0, Math.min(document.questions.length - 1, Math.floor((step - 1) / per)));
  const question = document.questions[index]!;
  return { question, index, phase: per === 2 && (step - 1) % per === 1 ? "results" : "asking" };
}

/** The step a quiz's slide shows a question at: asked, or with its results (`quizStep`'s other way). */
export function quizStepOf(document: Pick<QuizDocument, "settings">, index: number, phase: "asking" | "results"): number {
  const per = document.settings.results === "after" ? 2 : 1;
  return 1 + index * per + (per === 2 && phase === "results" ? 1 : 0);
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

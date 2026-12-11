import "../zod-config.js";
import { z } from "zod";
import { QUIZ_LIMITS, QUIZ_MEDIA_KINDS, QuizDocumentSchema } from "../quizzes/index.js";
import { optional, queryBoolean } from "./fields.js";

const name = z.string().trim().min(1).max(QUIZ_LIMITS.name);

/** A new quiz or poll (issue #649): its own, a team's or an organisation's. */
export const CreateQuizSchema = z.strictObject({
  name,
  teamId: optional(z.string().max(40)).describe("A team to own it (its admins change it, its members show it). Omit for your own"),
  organizationId: optional(z.string().max(40)).describe("An organisation to own it: its admins change it, its members show it"),
  document: optional(QuizDocumentSchema).describe("Its questions (quiz-document/v1); none when left out"),
});
export type CreateQuizRequest = z.input<typeof CreateQuizSchema>;

/**
 * A quiz changed (issue #649). `document` carries the revision it was
 * edited from: a stale one (someone saved since) is refused with
 * QUIZ_CHANGED, and the saved one bumps it.
 */
export const UpdateQuizSchema = z.strictObject({
  name: optional(name),
  document: optional(QuizDocumentSchema).describe("Its questions (quiz-document/v1), with the revision they were edited from"),
});
export type UpdateQuizRequest = z.input<typeof UpdateQuizSchema>;

export const QuizzesQuerySchema = z.strictObject({
  teamId: optional(z.string().max(40)).describe("Only this team's"),
  organizationId: optional(z.string().max(40)).describe("Only this organisation's"),
  mine: optional(queryBoolean()).describe("Only your own"),
});
export type QuizzesQuery = z.input<typeof QuizzesQuerySchema>;

/** A file added to a quiz (issue #700): what it is. */
export const QuizFileQuerySchema = z.strictObject({
  kind: z.enum(QUIZ_MEDIA_KINDS),
});

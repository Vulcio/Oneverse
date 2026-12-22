import { readQuizDocument, type QuizDocument } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";

/** The newest saves a quiz's history keeps (issue #649), as a deck's. */
export const QUIZ_HISTORY_KEPT = 100;

/**
 * Saves a quiz's questions (issue #649) if they were edited from the
 * revision saved now - false when someone saved since - keeping the ones
 * they replace in its history and bumping the revision. In the caller's
 * transaction, the row locked first, as saveDeckDocument does.
 */
export async function saveQuizDocument(tx: Prisma.TransactionClient, quizId: string, document: QuizDocument, userId: string | null, options: { name?: string } = {}): Promise<boolean> {
  await lockQuiz(tx, quizId);
  const quiz = await tx.quiz.findUniqueOrThrow({ where: { id: quizId }, select: { name: true, document: true } });
  const current = readQuizDocument(quiz.document);
  if (current.revision !== document.revision) return false;
  await tx.quizRevision.create({ data: { quizId, revision: current.revision, name: quiz.name, document: current as unknown as Prisma.InputJsonValue, userId } });
  const next: QuizDocument = { ...document, revision: current.revision + 1 };
  await tx.quiz.update({ where: { id: quizId }, data: { document: next as unknown as Prisma.InputJsonValue, ...(options.name && { name: options.name }) } });
  const old = await tx.quizRevision.findMany({ where: { quizId }, select: { id: true }, orderBy: { revision: "desc" }, skip: QUIZ_HISTORY_KEPT });
  if (old.length > 0) await tx.quizRevision.deleteMany({ where: { id: { in: old.map((one) => one.id) } } });
  return true;
}

/** The quiz's row held until the transaction ends: what's read from it now is what's saved until then. */
export async function lockQuiz(tx: Prisma.TransactionClient, quizId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "Quiz" WHERE id = ${quizId} FOR UPDATE`;
}

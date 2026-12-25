import { QUIZ_RUN_CODE_ALPHABET, QUIZ_RUN_CODE_LENGTH } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { randomInt } from "node:crypto";

/** A code to type on a phone that nothing open has: no quiz being played (issue #700), no set followed on phones (issue #818), so /j opens either. Null when none was found. */
export async function newJoinCode(db: Prisma.TransactionClient): Promise<string | null> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = Array.from({ length: QUIZ_RUN_CODE_LENGTH }, () => QUIZ_RUN_CODE_ALPHABET[randomInt(QUIZ_RUN_CODE_ALPHABET.length)]).join("");
    if (await db.quizRun.findFirst({ where: { code, open: true }, select: { id: true } })) continue;
    if (await db.setPhoneLink.findUnique({ where: { code }, select: { setlistId: true } })) continue;
    return code;
  }
  return null;
}

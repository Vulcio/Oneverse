-- A set can show a quiz on its own (issue #709), drawn as a Quiz slide.
ALTER TYPE "SetlistItemKind" ADD VALUE 'QUIZ';

ALTER TABLE "SetlistItem" ADD COLUMN "quizId" TEXT;
CREATE INDEX "SetlistItem_quizId_idx" ON "SetlistItem"("quizId");
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A quiz item shows its quiz. Compared as text: the enum's new value can't be used in the transaction that adds it.
ALTER TABLE "SetlistItem" DROP CONSTRAINT "SetlistItem_kind_fields";
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_kind_fields" CHECK (
  ("kind" = 'SONG' AND "songVersionId" IS NOT NULL)
  OR ("kind" = 'TEXT' AND "songVersionId" IS NULL AND "text" IS NOT NULL)
  OR ("kind"::text = 'PASSAGE' AND "songVersionId" IS NULL AND "passage" IS NOT NULL)
  OR ("kind"::text = 'REQUEST' AND "songVersionId" IS NULL AND "request" IS NOT NULL)
  OR ("kind"::text = 'DECK' AND "songVersionId" IS NULL AND "deckId" IS NOT NULL)
  OR ("kind"::text = 'QUIZ' AND "songVersionId" IS NULL AND "quizId" IS NOT NULL)
);

-- A quiz played from Live belongs to its set (issue #709).
ALTER TABLE "QuizRun" ADD COLUMN "setlistId" TEXT;
CREATE INDEX "QuizRun_setlistId_idx" ON "QuizRun"("setlistId");
ALTER TABLE "QuizRun" ADD CONSTRAINT "QuizRun_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

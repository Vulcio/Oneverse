-- The deck made from a speaker's file (issue #829).
ALTER TABLE "TeamEventFile" ADD COLUMN "deckId" TEXT;
CREATE INDEX "TeamEventFile_deckId_idx" ON "TeamEventFile"("deckId");
ALTER TABLE "TeamEventFile" ADD CONSTRAINT "TeamEventFile_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A whole songbook's PDFs made into sheet music, a few at a time (issue #1086).
ALTER TABLE "SheetConversion" ADD COLUMN "songbookId" TEXT, ADD COLUMN "sentAt" TIMESTAMP(3);
UPDATE "SheetConversion" SET "sentAt" = "createdAt";
ALTER TABLE "SheetConversion" ALTER COLUMN "sentAt" SET DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "SheetConversion_songbookId_status_idx" ON "SheetConversion"("songbookId", "status");
ALTER TABLE "SheetConversion" ADD CONSTRAINT "SheetConversion_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

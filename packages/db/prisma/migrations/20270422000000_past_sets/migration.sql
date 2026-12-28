-- Past sets made by an import of past plays (issue #1033), taken back with it.

-- AlterTable
ALTER TABLE "Setlist" ADD COLUMN     "playImportId" TEXT;

-- CreateIndex
CREATE INDEX "Setlist_playImportId_idx" ON "Setlist"("playImportId");

-- AddForeignKey
ALTER TABLE "Setlist" ADD CONSTRAINT "Setlist_playImportId_fkey" FOREIGN KEY ("playImportId") REFERENCES "SongPlayImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;


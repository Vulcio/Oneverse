-- An organisation's default songbook (issue #1081): the songs made for it go in it.
ALTER TABLE "Organization" ADD COLUMN "defaultSongbookId" TEXT;
ALTER TABLE "Organization" ADD CONSTRAINT "Organization_defaultSongbookId_fkey" FOREIGN KEY ("defaultSongbookId") REFERENCES "Songbook"("id") ON DELETE SET NULL ON UPDATE CASCADE;

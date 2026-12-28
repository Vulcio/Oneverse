-- Song play history (issue #1028, part of #464): the songs a team sang, written from its past event dates' sets
-- (each date once, playsRecordedAt) or imported in batches (an AI app on the MCP), undone with their batch.
-- CreateEnum
CREATE TYPE "SongPlaySource" AS ENUM ('SET', 'IMPORT');

-- AlterTable
ALTER TABLE "TeamEventDate" ADD COLUMN     "playsRecordedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "SongPlay" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "songVersionId" TEXT,
    "workId" TEXT,
    "title" TEXT NOT NULL,
    "ccli" TEXT,
    "typeId" TEXT,
    "typeName" TEXT,
    "key" TEXT,
    "position" INTEGER,
    "source" "SongPlaySource" NOT NULL,
    "setlistId" TEXT,
    "eventDateId" TEXT,
    "importId" TEXT,
    "songRequestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongPlay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SongPlayImport" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "viaApp" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongPlayImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SongPlay_teamId_date_idx" ON "SongPlay"("teamId", "date");

-- CreateIndex
CREATE INDEX "SongPlay_teamId_workId_idx" ON "SongPlay"("teamId", "workId");

-- CreateIndex
CREATE INDEX "SongPlay_songVersionId_idx" ON "SongPlay"("songVersionId");

-- CreateIndex
CREATE INDEX "SongPlay_importId_idx" ON "SongPlay"("importId");

-- CreateIndex
CREATE INDEX "SongPlayImport_teamId_idx" ON "SongPlayImport"("teamId");

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_songVersionId_fkey" FOREIGN KEY ("songVersionId") REFERENCES "SongVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "TeamEventType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_importId_fkey" FOREIGN KEY ("importId") REFERENCES "SongPlayImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_songRequestId_fkey" FOREIGN KEY ("songRequestId") REFERENCES "SongRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlayImport" ADD CONSTRAINT "SongPlayImport_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongPlayImport" ADD CONSTRAINT "SongPlayImport_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


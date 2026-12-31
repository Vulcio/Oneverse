-- A song's PDF made into sheet music by a Sonic server (issue #1062).
CREATE TYPE "SheetConversionStatus" AS ENUM ('QUEUED', 'SUBMITTED', 'COMPLETED', 'FAILED');
CREATE TABLE "SheetConversion" (
    "id" TEXT NOT NULL,
    "songVersionId" TEXT NOT NULL,
    "sourceAttachmentId" TEXT NOT NULL,
    "sourceFilename" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "status" "SheetConversionStatus" NOT NULL DEFAULT 'QUEUED',
    "jobId" TEXT,
    "sonicServerId" TEXT,
    "ownServer" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SheetConversion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SheetConversion_songVersionId_createdAt_idx" ON "SheetConversion"("songVersionId", "createdAt");
CREATE INDEX "SheetConversion_requestedByUserId_idx" ON "SheetConversion"("requestedByUserId");
CREATE INDEX "SheetConversion_sonicServerId_idx" ON "SheetConversion"("sonicServerId");
ALTER TABLE "SheetConversion" ADD CONSTRAINT "SheetConversion_songVersionId_fkey" FOREIGN KEY ("songVersionId") REFERENCES "SongVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SheetConversion" ADD CONSTRAINT "SheetConversion_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SheetConversion" ADD CONSTRAINT "SheetConversion_sonicServerId_fkey" FOREIGN KEY ("sonicServerId") REFERENCES "SonicServer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Organisation songbooks only some teams read, and teams asking for them (issue #665).
-- CreateEnum
CREATE TYPE "SongbookReaders" AS ENUM ('ORGANIZATION', 'TEAMS');

-- AlterTable
ALTER TABLE "Songbook" ADD COLUMN     "readers" "SongbookReaders" NOT NULL DEFAULT 'ORGANIZATION';

-- CreateTable
CREATE TABLE "SongbookAccessRequest" (
    "id" TEXT NOT NULL,
    "songbookId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "canEdit" BOOLEAN NOT NULL DEFAULT false,
    "askedById" TEXT,
    "message" TEXT,
    "status" "TeamJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "declineReason" TEXT,
    "answeredById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongbookAccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SongbookAccessRequest_songbookId_status_idx" ON "SongbookAccessRequest"("songbookId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SongbookAccessRequest_songbookId_teamId_key" ON "SongbookAccessRequest"("songbookId", "teamId");

-- AddForeignKey
ALTER TABLE "SongbookAccessRequest" ADD CONSTRAINT "SongbookAccessRequest_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookAccessRequest" ADD CONSTRAINT "SongbookAccessRequest_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookAccessRequest" ADD CONSTRAINT "SongbookAccessRequest_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookAccessRequest" ADD CONSTRAINT "SongbookAccessRequest_answeredById_fkey" FOREIGN KEY ("answeredById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


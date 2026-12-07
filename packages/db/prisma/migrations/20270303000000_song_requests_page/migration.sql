-- Library > Requests (issue #644): a song asked for is its own row; a set's REQUEST item points at it.
-- CreateEnum
CREATE TYPE "SongRequestStatus" AS ENUM ('OPEN', 'FULFILLED', 'DONE', 'DECLINED');

-- CreateEnum
CREATE TYPE "SongRequestDeclineReason" AS ENUM ('WRONG_SONG', 'NOT_SUITABLE', 'ALREADY_HAVE', 'OTHER');

-- AlterTable
ALTER TABLE "SetlistItem" ADD COLUMN     "songRequestId" TEXT;

-- CreateTable
CREATE TABLE "SongRequest" (
    "id" TEXT NOT NULL,
    "teamId" TEXT,
    "organizationId" TEXT,
    "title" TEXT NOT NULL,
    "artist" TEXT NOT NULL,
    "match" JSONB,
    "link" TEXT,
    "note" TEXT,
    "status" "SongRequestStatus" NOT NULL DEFAULT 'OPEN',
    "requestedByUserId" TEXT,
    "songVersionId" TEXT,
    "fulfilledByUserId" TEXT,
    "fulfilledAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "declineReason" "SongRequestDeclineReason",
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SongRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SongRequestVote" (
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongRequestVote_pkey" PRIMARY KEY ("requestId","userId")
);

-- CreateIndex
CREATE INDEX "SongRequest_teamId_status_idx" ON "SongRequest"("teamId", "status");

-- CreateIndex
CREATE INDEX "SongRequest_organizationId_status_idx" ON "SongRequest"("organizationId", "status");

-- CreateIndex
CREATE INDEX "SongRequest_requestedByUserId_idx" ON "SongRequest"("requestedByUserId");

-- CreateIndex
CREATE INDEX "SongRequestVote_userId_idx" ON "SongRequestVote"("userId");

-- AddForeignKey
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_songRequestId_fkey" FOREIGN KEY ("songRequestId") REFERENCES "SongRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_fulfilledByUserId_fkey" FOREIGN KEY ("fulfilledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequest" ADD CONSTRAINT "SongRequest_songVersionId_fkey" FOREIGN KEY ("songVersionId") REFERENCES "SongVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequestVote" ADD CONSTRAINT "SongRequestVote_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "SongRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongRequestVote" ADD CONSTRAINT "SongRequestVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "ChordShapeChoice_userId_songVersionId_instrument_tuning_chord_k" RENAME TO "ChordShapeChoice_userId_songVersionId_instrument_tuning_cho_key";


-- The songs already asked for in sets whose team uses Songverse become requests of that team, their items pointing at them.
INSERT INTO "SongRequest" ("id", "teamId", "title", "artist", "link", "note", "status", "requestedByUserId", "createdAt", "updatedAt")
SELECT 'sr_' || i."id", s."ownerTeamId", i."request"->>'title', COALESCE(i."request"->>'artist', ''), i."request"->>'link', i."request"->>'note', 'OPEN', i."requestedByUserId", i."createdAt", now()
FROM "SetlistItem" i
JOIN "Setlist" s ON s."id" = i."setlistId"
JOIN "Team" t ON t."id" = s."ownerTeamId" AND t."usesSongverse"
WHERE i."kind" = 'REQUEST' AND i."request" IS NOT NULL;

UPDATE "SetlistItem" i SET "songRequestId" = 'sr_' || i."id"
WHERE EXISTS (SELECT 1 FROM "SongRequest" r WHERE r."id" = 'sr_' || i."id");

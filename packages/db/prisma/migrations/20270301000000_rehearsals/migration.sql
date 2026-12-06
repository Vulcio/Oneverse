-- Rehearsals planned by a date's leaders, a team's choice (issue #635).

-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "rehearsals" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TeamEvent" ADD COLUMN     "rehearsalForDate" DATE,
ADD COLUMN     "rehearsalSongs" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "TeamEventDate" ADD COLUMN     "replaced" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "RehearsalReply" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "forDate" DATE NOT NULL,
    "userId" TEXT NOT NULL,
    "coming" BOOLEAN NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RehearsalReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RehearsalReply_userId_idx" ON "RehearsalReply"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "RehearsalReply_eventId_forDate_userId_key" ON "RehearsalReply"("eventId", "forDate", "userId");

-- AddForeignKey
ALTER TABLE "RehearsalReply" ADD CONSTRAINT "RehearsalReply_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TeamEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RehearsalReply" ADD CONSTRAINT "RehearsalReply_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Teams that already rehearse keep their rehearsals on.
UPDATE "Team" SET "rehearsals" = true WHERE "id" IN (SELECT "teamId" FROM "TeamEvent" WHERE "rehearsalForId" IS NOT NULL);

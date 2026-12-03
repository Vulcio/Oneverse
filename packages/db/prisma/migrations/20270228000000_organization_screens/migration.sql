-- CreateEnum
CREATE TYPE "ScreenRequestStatus" AS ENUM ('REQUESTED', 'APPROVED', 'DECLINED');

-- AlterTable
ALTER TABLE "Screen" ADD COLUMN     "approvingTeamId" TEXT;

-- CreateTable
CREATE TABLE "ScreenRequest" (
    "id" TEXT NOT NULL,
    "screenId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "ScreenRequestStatus" NOT NULL DEFAULT 'REQUESTED',
    "note" TEXT,
    "requestedByUserId" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ScreenRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ScreenAllowedTeams" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL,

    CONSTRAINT "_ScreenAllowedTeams_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "ScreenRequest_teamId_idx" ON "ScreenRequest"("teamId");

-- CreateIndex
CREATE INDEX "ScreenRequest_eventId_idx" ON "ScreenRequest"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "ScreenRequest_screenId_eventId_date_key" ON "ScreenRequest"("screenId", "eventId", "date");

-- CreateIndex
CREATE INDEX "_ScreenAllowedTeams_B_index" ON "_ScreenAllowedTeams"("B");

-- AddForeignKey
ALTER TABLE "Screen" ADD CONSTRAINT "Screen_approvingTeamId_fkey" FOREIGN KEY ("approvingTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScreenRequest" ADD CONSTRAINT "ScreenRequest_screenId_fkey" FOREIGN KEY ("screenId") REFERENCES "Screen"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScreenRequest" ADD CONSTRAINT "ScreenRequest_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScreenRequest" ADD CONSTRAINT "ScreenRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TeamEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScreenRequest" ADD CONSTRAINT "ScreenRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScreenRequest" ADD CONSTRAINT "ScreenRequest_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ScreenAllowedTeams" ADD CONSTRAINT "_ScreenAllowedTeams_A_fkey" FOREIGN KEY ("A") REFERENCES "Screen"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ScreenAllowedTeams" ADD CONSTRAINT "_ScreenAllowedTeams_B_fkey" FOREIGN KEY ("B") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Nothing stops working on a Sunday (issue #623): an organisation's screen is
-- allowed to the organisation's teams whose sets are on it, or were before it
-- was borrowed, and those whose events are at its venue; a screen none of
-- them has used stays allowed to every team of the organisation that uses
-- Songverse, as before.
INSERT INTO "_ScreenAllowedTeams" ("A", "B")
SELECT DISTINCT s.id, t.id
FROM "Screen" s
JOIN "Team" t ON t."organizationId" = s."ownerOrganizationId"
WHERE s."ownerOrganizationId" IS NOT NULL
  AND (
    EXISTS (SELECT 1 FROM "Setlist" l WHERE l."ownerTeamId" = t.id AND (l.id = s."setlistId" OR l.id = s."borrowedFrom"->>'setlistId'))
    OR (s."locationId" IS NOT NULL AND EXISTS (SELECT 1 FROM "TeamEvent" e WHERE e."teamId" = t.id AND e."locationId" = s."locationId"))
  )
ON CONFLICT DO NOTHING;

INSERT INTO "_ScreenAllowedTeams" ("A", "B")
SELECT s.id, t.id
FROM "Screen" s
JOIN "Team" t ON t."organizationId" = s."ownerOrganizationId" AND t."usesSongverse" = true
WHERE s."ownerOrganizationId" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "_ScreenAllowedTeams" a WHERE a."A" = s.id)
ON CONFLICT DO NOTHING;

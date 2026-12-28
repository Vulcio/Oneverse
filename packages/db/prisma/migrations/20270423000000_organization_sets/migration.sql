-- AlterTable
ALTER TABLE "Setlist" ADD COLUMN     "ownerOrganizationId" TEXT;

-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "canManageOrganizationSets" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SetEditorTeam" (
    "setlistId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SetEditorTeam_pkey" PRIMARY KEY ("setlistId","teamId")
);

-- CreateIndex
CREATE INDEX "SetEditorTeam_teamId_idx" ON "SetEditorTeam"("teamId");

-- CreateIndex
CREATE INDEX "Setlist_ownerOrganizationId_idx" ON "Setlist"("ownerOrganizationId");

-- AddForeignKey
ALTER TABLE "Setlist" ADD CONSTRAINT "Setlist_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetEditorTeam" ADD CONSTRAINT "SetEditorTeam_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SetEditorTeam" ADD CONSTRAINT "SetEditorTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An organisation's event's set (issue #578) is the organisation's now (issue #1037): the group that had it
-- changes it.
INSERT INTO "SetEditorTeam" ("setlistId", "teamId")
SELECT DISTINCT s."id", s."ownerTeamId"
FROM "Setlist" s
JOIN "TeamEventDate" d ON d."setlistId" = s."id"
JOIN "TeamEvent" e ON e."id" = d."eventId"
JOIN "OrganizationEvent" o ON o."id" = e."organizationEventId"
WHERE s."ownerTeamId" IS NOT NULL;

UPDATE "Setlist" s
SET "ownerOrganizationId" = o."organizationId", "ownerTeamId" = NULL
FROM "TeamEventDate" d
JOIN "TeamEvent" e ON e."id" = d."eventId"
JOIN "OrganizationEvent" o ON o."id" = e."organizationEventId"
WHERE d."setlistId" = s."id" AND s."ownerTeamId" IS NOT NULL;

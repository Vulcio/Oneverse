-- An organisation's songbooks and songs, editing teams, songbooks shared with an organisation (issue #620).
-- AlterEnum
ALTER TYPE "OwnershipScope" ADD VALUE 'ORGANIZATION';

-- AlterTable
ALTER TABLE "SongVersion" ADD COLUMN     "ownerOrganizationId" TEXT;

-- AlterTable
ALTER TABLE "Songbook" ADD COLUMN     "ownerOrganizationId" TEXT;

-- AlterTable
ALTER TABLE "SongbookShare" ADD COLUMN     "organizationId" TEXT;

-- CreateTable
CREATE TABLE "SongbookEditorTeam" (
    "songbookId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SongbookEditorTeam_pkey" PRIMARY KEY ("songbookId","teamId")
);

-- CreateIndex
CREATE INDEX "SongbookEditorTeam_teamId_idx" ON "SongbookEditorTeam"("teamId");

-- CreateIndex
CREATE INDEX "SongVersion_ownerOrganizationId_idx" ON "SongVersion"("ownerOrganizationId");

-- CreateIndex
CREATE INDEX "Songbook_ownerOrganizationId_idx" ON "Songbook"("ownerOrganizationId");

-- CreateIndex
CREATE INDEX "SongbookShare_organizationId_idx" ON "SongbookShare"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "SongbookShare_songbookId_organizationId_key" ON "SongbookShare"("songbookId", "organizationId");

-- AddForeignKey
ALTER TABLE "SongVersion" ADD CONSTRAINT "SongVersion_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Songbook" ADD CONSTRAINT "Songbook_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookShare" ADD CONSTRAINT "SongbookShare_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookEditorTeam" ADD CONSTRAINT "SongbookEditorTeam_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SongbookEditorTeam" ADD CONSTRAINT "SongbookEditorTeam_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;


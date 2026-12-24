-- Media (issue #910): what a person, a team or an organisation keeps to use in sets and presentations, and what images and videos are kept as.
-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "mediaMaxPictureMb" INTEGER,
ADD COLUMN     "mediaMaxSide" INTEGER,
ADD COLUMN     "mediaMaxVideoMb" INTEGER;

-- AlterTable
ALTER TABLE "StorageSettings" ADD COLUMN     "mediaMaxPictureMb" INTEGER,
ADD COLUMN     "mediaMaxSide" INTEGER,
ADD COLUMN     "mediaMaxVideoMb" INTEGER;

-- CreateTable
CREATE TABLE "MediaFile" (
    "id" TEXT NOT NULL,
    "ownerScope" "OwnershipScope" NOT NULL DEFAULT 'USER',
    "ownerUserId" TEXT,
    "ownerTeamId" TEXT,
    "ownerOrganizationId" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "storageKey" TEXT,
    "youtubeId" TEXT,
    "mimeType" TEXT,
    "filename" TEXT,
    "sizeBytes" INTEGER NOT NULL DEFAULT 0,
    "width" INTEGER,
    "height" INTEGER,
    "seconds" DOUBLE PRECISION,
    "use" JSONB,
    "previewStorageKey" TEXT,
    "peaks" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "previewedAt" TIMESTAMP(3),
    "uploadedByUserId" TEXT,
    "deletedAt" TIMESTAMP(3),
    "deletedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaFile_ownerUserId_idx" ON "MediaFile"("ownerUserId");

-- CreateIndex
CREATE INDEX "MediaFile_ownerTeamId_idx" ON "MediaFile"("ownerTeamId");

-- CreateIndex
CREATE INDEX "MediaFile_ownerOrganizationId_idx" ON "MediaFile"("ownerOrganizationId");

-- CreateIndex
CREATE INDEX "MediaFile_storageKey_idx" ON "MediaFile"("storageKey");

-- CreateIndex
CREATE INDEX "MediaFile_previewStorageKey_idx" ON "MediaFile"("previewStorageKey");

-- CreateIndex
CREATE INDEX "MediaFile_uploadedByUserId_idx" ON "MediaFile"("uploadedByUserId");

-- CreateIndex
CREATE INDEX "MediaFile_deletedAt_idx" ON "MediaFile"("deletedAt");

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_ownerTeamId_fkey" FOREIGN KEY ("ownerTeamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


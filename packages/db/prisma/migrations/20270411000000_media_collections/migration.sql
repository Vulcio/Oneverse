-- Collections in Media (issue #910): photos or sounds kept together in order, and the one a set's item was made from.
-- AlterTable
ALTER TABLE "Deck" ADD COLUMN     "mediaCollectionHad" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mediaCollectionId" TEXT;

-- CreateTable
CREATE TABLE "MediaCollection" (
    "id" TEXT NOT NULL,
    "ownerScope" "OwnershipScope" NOT NULL DEFAULT 'USER',
    "ownerUserId" TEXT,
    "ownerTeamId" TEXT,
    "ownerOrganizationId" TEXT,
    "name" TEXT NOT NULL,
    "shown" JSONB NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaCollectionItem" (
    "collectionId" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "MediaCollectionItem_pkey" PRIMARY KEY ("collectionId","mediaId")
);

-- CreateIndex
CREATE INDEX "MediaCollection_ownerUserId_idx" ON "MediaCollection"("ownerUserId");

-- CreateIndex
CREATE INDEX "MediaCollection_ownerTeamId_idx" ON "MediaCollection"("ownerTeamId");

-- CreateIndex
CREATE INDEX "MediaCollection_ownerOrganizationId_idx" ON "MediaCollection"("ownerOrganizationId");

-- CreateIndex
CREATE INDEX "MediaCollection_createdByUserId_idx" ON "MediaCollection"("createdByUserId");

-- CreateIndex
CREATE INDEX "MediaCollectionItem_mediaId_idx" ON "MediaCollectionItem"("mediaId");

-- CreateIndex
CREATE INDEX "Deck_mediaCollectionId_idx" ON "Deck"("mediaCollectionId");

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_mediaCollectionId_fkey" FOREIGN KEY ("mediaCollectionId") REFERENCES "MediaCollection"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollection" ADD CONSTRAINT "MediaCollection_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollection" ADD CONSTRAINT "MediaCollection_ownerTeamId_fkey" FOREIGN KEY ("ownerTeamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollection" ADD CONSTRAINT "MediaCollection_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollection" ADD CONSTRAINT "MediaCollection_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollectionItem" ADD CONSTRAINT "MediaCollectionItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "MediaCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MediaCollectionItem" ADD CONSTRAINT "MediaCollectionItem_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

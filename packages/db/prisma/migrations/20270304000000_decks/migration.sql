-- AlterEnum
ALTER TYPE "SetlistItemKind" ADD VALUE 'DECK';

-- AlterTable
ALTER TABLE "SetlistItem" ADD COLUMN     "deckId" TEXT;

-- CreateTable
CREATE TABLE "Deck" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "ownerScope" "OwnershipScope" NOT NULL DEFAULT 'USER',
    "ownerUserId" TEXT,
    "ownerTeamId" TEXT,
    "ownerOrganizationId" TEXT,
    "importing" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeckRevision" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeckRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeckFile" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeckFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Deck_ownerUserId_idx" ON "Deck"("ownerUserId");

-- CreateIndex
CREATE INDEX "Deck_ownerTeamId_idx" ON "Deck"("ownerTeamId");

-- CreateIndex
CREATE INDEX "Deck_ownerOrganizationId_idx" ON "Deck"("ownerOrganizationId");

-- CreateIndex
CREATE UNIQUE INDEX "DeckRevision_deckId_revision_key" ON "DeckRevision"("deckId", "revision");

-- CreateIndex
CREATE INDEX "DeckFile_deckId_idx" ON "DeckFile"("deckId");

-- CreateIndex
CREATE INDEX "DeckFile_storageKey_idx" ON "DeckFile"("storageKey");

-- CreateIndex
CREATE INDEX "DeckFile_uploadedByUserId_idx" ON "DeckFile"("uploadedByUserId");

-- CreateIndex
CREATE INDEX "SetlistItem_deckId_idx" ON "SetlistItem"("deckId");

-- AddForeignKey
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_ownerTeamId_fkey" FOREIGN KEY ("ownerTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckRevision" ADD CONSTRAINT "DeckRevision_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckRevision" ADD CONSTRAINT "DeckRevision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckFile" ADD CONSTRAINT "DeckFile_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeckFile" ADD CONSTRAINT "DeckFile_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- A deck item shows its deck (issue #646). Compared as text: the enum's new value can't be used in the transaction that adds it.
ALTER TABLE "SetlistItem" DROP CONSTRAINT "SetlistItem_kind_fields";
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_kind_fields" CHECK (
  ("kind" = 'SONG' AND "songVersionId" IS NOT NULL)
  OR ("kind" = 'TEXT' AND "songVersionId" IS NULL AND "text" IS NOT NULL)
  OR ("kind"::text = 'PASSAGE' AND "songVersionId" IS NULL AND "passage" IS NOT NULL)
  OR ("kind"::text = 'REQUEST' AND "songVersionId" IS NULL AND "request" IS NOT NULL)
  OR ("kind"::text = 'DECK' AND "songVersionId" IS NULL AND "deckId" IS NOT NULL)
);

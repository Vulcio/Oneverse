-- Presentations shared by name (issue #921): with a person, a team or an organisation, to view or to edit.
CREATE TABLE "DeckShare" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "userId" TEXT,
    "teamId" TEXT,
    "organizationId" TEXT,
    "canEdit" BOOLEAN NOT NULL DEFAULT false,
    "sharedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeckShare_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DeckShare_deckId_userId_key" ON "DeckShare"("deckId", "userId");
CREATE UNIQUE INDEX "DeckShare_deckId_teamId_key" ON "DeckShare"("deckId", "teamId");
CREATE UNIQUE INDEX "DeckShare_deckId_organizationId_key" ON "DeckShare"("deckId", "organizationId");
CREATE INDEX "DeckShare_userId_idx" ON "DeckShare"("userId");
CREATE INDEX "DeckShare_teamId_idx" ON "DeckShare"("teamId");
CREATE INDEX "DeckShare_organizationId_idx" ON "DeckShare"("organizationId");
CREATE INDEX "DeckShare_sharedById_idx" ON "DeckShare"("sharedById");
ALTER TABLE "DeckShare" ADD CONSTRAINT "DeckShare_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeckShare" ADD CONSTRAINT "DeckShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeckShare" ADD CONSTRAINT "DeckShare_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeckShare" ADD CONSTRAINT "DeckShare_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeckShare" ADD CONSTRAINT "DeckShare_sharedById_fkey" FOREIGN KEY ("sharedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

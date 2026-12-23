-- A public link to view a presentation without an account (issue #905): one each, until a day or until it's turned off.
CREATE TABLE "DeckLink" (
    "deckId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeckLink_pkey" PRIMARY KEY ("deckId")
);
CREATE UNIQUE INDEX "DeckLink_token_key" ON "DeckLink"("token");
ALTER TABLE "DeckLink" ADD CONSTRAINT "DeckLink_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

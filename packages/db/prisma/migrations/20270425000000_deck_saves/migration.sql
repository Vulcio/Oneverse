-- A deck's history says who made each save, and when (issue #1049): until now
-- a save kept in it was marked with whoever saved over it.
ALTER TABLE "Deck" ADD COLUMN "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "savedByUserId" TEXT,
ADD COLUMN "savedViaApp" TEXT,
ADD COLUMN "savedAs" TEXT;

ALTER TABLE "DeckRevision" ADD COLUMN "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "savedAs" TEXT;

ALTER TABLE "Deck" ADD CONSTRAINT "Deck_savedByUserId_fkey" FOREIGN KEY ("savedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- What's saved now was saved by whoever put the newest one away.
UPDATE "Deck" SET "savedAt" = "createdAt";
UPDATE "Deck" d SET "savedAt" = last."createdAt", "savedByUserId" = last."userId", "savedViaApp" = last."viaApp"
FROM (SELECT DISTINCT ON ("deckId") "deckId", "createdAt", "userId", "viaApp" FROM "DeckRevision" ORDER BY "deckId", "revision" DESC) last
WHERE last."deckId" = d.id;

-- Each kept one, by whoever put the one before it away; nobody knows for the oldest.
UPDATE "DeckRevision" r SET "userId" = made."userId", "viaApp" = made."viaApp", "savedAt" = made."savedAt"
FROM (
  SELECT kept.id,
    lag(kept."userId") OVER of_deck AS "userId",
    lag(kept."viaApp") OVER of_deck AS "viaApp",
    COALESCE(lag(kept."createdAt") OVER of_deck, CASE WHEN kept."revision" = 0 THEN deck."createdAt" ELSE kept."createdAt" END) AS "savedAt"
  FROM "DeckRevision" kept JOIN "Deck" deck ON deck.id = kept."deckId"
  WINDOW of_deck AS (PARTITION BY kept."deckId" ORDER BY kept."revision")
) made
WHERE made.id = r.id;

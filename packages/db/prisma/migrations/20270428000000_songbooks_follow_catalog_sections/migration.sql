-- A songbook started from a catalogue follows its printed volumes unless it has
-- its own (issue #1069): a copy that never differed, or an empty list, is none of its own.
UPDATE "Songbook" AS book
SET "sections" = NULL
FROM "SongbookCatalog" AS catalog
WHERE book."sourceCatalogId" = catalog."id"
  AND (book."sections" = catalog."sections" OR book."sections" = '[]'::jsonb OR book."sections" = 'null'::jsonb);

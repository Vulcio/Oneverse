-- A set that moves on by itself (issue #895): whether a presentation plays by its slides' times,
-- what starts the item after one, and segments that go back to their first item.
ALTER TABLE "SetlistItem" ADD COLUMN "autoplay" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SetlistItem" ADD COLUMN "autoNext" JSONB;
ALTER TABLE "SetSegment" ADD COLUMN "repeats" BOOLEAN NOT NULL DEFAULT false;

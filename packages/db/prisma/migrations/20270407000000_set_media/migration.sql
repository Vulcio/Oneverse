-- A set's own photos or video (issue #906): a deck that isn't a presentation of its own.
ALTER TABLE "Deck" ADD COLUMN "setMedia" JSONB;

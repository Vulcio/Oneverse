-- A set's public link (issue #933) lasts until it's turned off, and shows the whole set: the six-character codes
-- made for one meeting (issue #818) could be guessed, so they end here and are made again, longer.
DELETE FROM "SetPhoneLink";
ALTER TABLE "SetPhoneLink" DROP COLUMN "token", DROP COLUMN "expiresAt";

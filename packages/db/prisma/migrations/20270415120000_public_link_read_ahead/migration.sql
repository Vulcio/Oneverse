-- While someone presents, a set's public link shows what's been presented so far (issue #937), unless it lets people read ahead.
ALTER TABLE "SetPhoneLink" ADD COLUMN "readAhead" BOOLEAN NOT NULL DEFAULT false;

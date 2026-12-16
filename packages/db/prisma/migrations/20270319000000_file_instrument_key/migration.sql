-- A song's sheet music and other printed files (issue #34): the instrument
-- it's written for and the key it's written in, both optional.
ALTER TABLE "Attachment" ADD COLUMN "instrument" TEXT;
ALTER TABLE "Attachment" ADD COLUMN "writtenKey" TEXT;

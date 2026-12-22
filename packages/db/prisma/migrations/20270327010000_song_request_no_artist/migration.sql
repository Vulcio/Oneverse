-- A song can be asked for without naming its artist (issue #796).
ALTER TABLE "SongRequest" ALTER COLUMN "artist" DROP NOT NULL;

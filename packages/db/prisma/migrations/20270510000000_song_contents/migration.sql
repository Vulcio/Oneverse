-- Whether a song's chart has words, and chords (issue #1102): what the library shows beside each song and
-- filters by, kept by the database itself whatever writes the chart.
ALTER TABLE "SongVersion"
  ADD COLUMN "hasLyrics" BOOLEAN GENERATED ALWAYS AS (coalesce("lyricsText", '') ~ '[[:alpha:]]') STORED,
  ADD COLUMN "hasChords" BOOLEAN GENERATED ALWAYS AS (jsonb_path_exists("documentJson", '$.sections[*].lines[*].chords[0]')) STORED;

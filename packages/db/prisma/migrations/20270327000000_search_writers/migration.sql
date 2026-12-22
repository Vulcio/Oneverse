-- Search finds a song by who wrote it too (issue #795): its searchText holds
-- its composers (music, or words and music) and lyricists after its
-- performers, each with their artist's other names as before (issue #512).
CREATE OR REPLACE FUNCTION song_version_search_text(song_id TEXT, title TEXT, alternate_title TEXT, version_name TEXT) RETURNS TEXT
LANGUAGE sql STABLE AS $$
  WITH credits AS (
    SELECT vc.source, vc."displayOrder", vc.id,
           vc.roles @> ARRAY['PERFORMER']::"ContributorRole"[] AS performs
      FROM "VersionContributor" vc
     WHERE vc."songVersionId" = song_id
       AND vc.roles && ARRAY['PERFORMER', 'COMPOSER', 'AUTHOR', 'LYRICIST']::"ContributorRole"[]
       AND vc.source IS NOT NULL
  ), folded AS (
    SELECT lower(search_fold(source)) AS f FROM credits
  ), artists AS (
    SELECT an."artistId" AS id FROM "ArtistName" an WHERE an."searchKey" IN (SELECT f FROM folded)
    UNION
    SELECT a.id FROM "Artist" a
     WHERE a.id IN (SELECT "artistId" FROM "ArtistName")
       AND lower(search_fold(a.name)) IN (SELECT f FROM folded)
  )
  SELECT search_fold(concat_ws(' ', title, alternate_title, version_name,
    (SELECT string_agg(source, ' ' ORDER BY performs DESC, "displayOrder", id) FROM credits),
    (SELECT string_agg(n, ' ' ORDER BY n) FROM (
       SELECT a.name AS n FROM "Artist" a WHERE a.id IN (SELECT id FROM artists)
       UNION
       SELECT an.name FROM "ArtistName" an WHERE an."artistId" IN (SELECT id FROM artists)
     ) names)))
$$;

-- The songs already there.
UPDATE "SongVersion" sv SET "searchText" = song_version_search_text(sv.id, sv.title, sv."alternateTitle", sv."versionName")
 WHERE EXISTS (SELECT 1 FROM "VersionContributor" vc
                WHERE vc."songVersionId" = sv.id
                  AND vc.roles && ARRAY['COMPOSER', 'AUTHOR', 'LYRICIST']::"ContributorRole"[]);

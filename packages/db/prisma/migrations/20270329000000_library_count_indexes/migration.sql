-- The library counted from an index alone (issue #804): with 50,000 songs the
-- count read every song, on each page of the library, its totals and a song's neighbours.
CREATE INDEX "SongVersion_visibility_idx" ON "SongVersion"("ownerScope", "publicationState", "deletedAt", "ownerOrganizationId", "ownerUserId", "ownerTeamId", "id");
-- The new one starts with the same columns.
DROP INDEX "SongVersion_ownerScope_publicationState_idx";
CREATE INDEX "SongVersion_deletedAt_idx" ON "SongVersion"("deletedAt");
CREATE INDEX "SongVersion_parentVersionId_idx" ON "SongVersion"("parentVersionId");

-- A song's chord progressions (issue #204) are forgotten when its chart changes, and worked out
-- again by the next search: what's missing is found without opening every chart.
CREATE FUNCTION song_progression_forget() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "SongProgression" WHERE "songVersionId" = NEW.id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER song_version_progression_forget
  AFTER UPDATE OF "documentJson" ON "SongVersion"
  FOR EACH ROW WHEN (OLD."documentJson" IS DISTINCT FROM NEW."documentJson")
  EXECUTE FUNCTION song_progression_forget();
-- Those already behind their chart.
DELETE FROM "SongProgression" p USING "SongVersion" sv
 WHERE sv.id = p."songVersionId" AND p.revision <> COALESCE((sv."documentJson"->>'revision')::int, 0);

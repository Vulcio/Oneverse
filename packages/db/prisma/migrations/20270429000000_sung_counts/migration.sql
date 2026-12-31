-- How often songs are sung (issue #1077): a play says whose set it was when an organisation's,
-- and a set dated by hand, on no calendar date, goes in the play record once past.
ALTER TABLE "SongPlay" ADD COLUMN "organizationId" TEXT;
ALTER TABLE "Setlist" ADD COLUMN "playsRecordedAt" TIMESTAMP(3);

ALTER TABLE "SongPlay" ADD CONSTRAINT "SongPlay_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "SongPlay_organizationId_date_idx" ON "SongPlay"("organizationId", "date");

-- The plays recorded so far: those of an organisation's sets...
UPDATE "SongPlay" p SET "organizationId" = s."ownerOrganizationId"
FROM "Setlist" s WHERE s.id = p."setlistId" AND s."ownerOrganizationId" IS NOT NULL;

-- ...and those imported as an organisation's past sets on a date it had a set already, which made none.
UPDATE "SongPlay" p SET "organizationId" = i."organizationId"
FROM (SELECT DISTINCT "playImportId", "ownerOrganizationId" AS "organizationId" FROM "Setlist" WHERE "playImportId" IS NOT NULL AND "ownerOrganizationId" IS NOT NULL) i
WHERE i."playImportId" = p."importId" AND p."setlistId" IS NULL;

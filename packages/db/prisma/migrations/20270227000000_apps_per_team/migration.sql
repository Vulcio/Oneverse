-- Apps per team, and a Songverse of one's own (issue #622).
-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "usesPlan" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "personalSongverse" BOOLEAN NOT NULL DEFAULT false;

-- Nobody loses what they have: on for everyone with songs, songbooks or
-- arrangements of their own, and for everyone in no team (Songverse was theirs).
UPDATE "User" u SET "personalSongverse" = true
WHERE EXISTS (SELECT 1 FROM "SongVersion" s WHERE s."ownerUserId" = u.id AND s."ownerScope" = 'USER')
   OR EXISTS (SELECT 1 FROM "Songbook" b WHERE b."ownerUserId" = u.id AND b."ownerScope" = 'USER')
   OR EXISTS (SELECT 1 FROM "Arrangement" a WHERE a."ownerUserId" = u.id AND a."ownerScope" = 'USER')
   OR NOT EXISTS (SELECT 1 FROM "TeamMembership" m WHERE m."userId" = u.id);

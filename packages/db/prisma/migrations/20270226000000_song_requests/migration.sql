-- Songs asked for in a set (issue #621), and an organisation's limit on them.
-- AlterEnum
ALTER TYPE "SetlistItemKind" ADD VALUE 'REQUEST';

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "songRequestsPerSet" INTEGER;

-- AlterTable
ALTER TABLE "Setlist" ADD COLUMN     "songRequestCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SetlistItem" ADD COLUMN     "request" JSONB,
ADD COLUMN     "requestedByUserId" TEXT;

-- AddForeignKey
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A request has what was asked for, and no song yet.
ALTER TABLE "SetlistItem" DROP CONSTRAINT "SetlistItem_kind_fields";
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_kind_fields" CHECK (
  ("kind" = 'SONG' AND "songVersionId" IS NOT NULL)
  OR ("kind" = 'TEXT' AND "songVersionId" IS NULL AND "text" IS NOT NULL)
  OR ("kind"::text = 'PASSAGE' AND "songVersionId" IS NULL AND "passage" IS NOT NULL)
  OR ("kind"::text = 'REQUEST' AND "songVersionId" IS NULL AND "request" IS NOT NULL)
);

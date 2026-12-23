-- A segment can be a team's (issue #887): those who edit that team's sets change what's in it.
ALTER TABLE "SetSegment" ADD COLUMN "teamId" TEXT;
CREATE INDEX "SetSegment_teamId_idx" ON "SetSegment"("teamId");
ALTER TABLE "SetSegment" ADD CONSTRAINT "SetSegment_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

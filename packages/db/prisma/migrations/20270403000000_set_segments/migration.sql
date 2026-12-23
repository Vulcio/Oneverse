-- Segments of a set (issue #887): named headings over its items, and an event type's usual ones.
CREATE TABLE "SetSegment" (
  "id" TEXT NOT NULL,
  "setlistId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SetSegment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SetSegment_setlistId_position_idx" ON "SetSegment"("setlistId", "position");
ALTER TABLE "SetSegment" ADD CONSTRAINT "SetSegment_setlistId_fkey" FOREIGN KEY ("setlistId") REFERENCES "Setlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetlistItem" ADD COLUMN "segmentId" TEXT;
CREATE INDEX "SetlistItem_segmentId_idx" ON "SetlistItem"("segmentId");
ALTER TABLE "SetlistItem" ADD CONSTRAINT "SetlistItem_segmentId_fkey" FOREIGN KEY ("segmentId") REFERENCES "SetSegment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamEventType" ADD COLUMN "segments" JSONB NOT NULL DEFAULT '[]';

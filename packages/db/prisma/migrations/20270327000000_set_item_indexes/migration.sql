-- Set items found by their song, version or request (issue #799): every song or
-- version deleted, folded into another or put in its request's place read them all.
CREATE INDEX "SetlistItem_songVersionId_idx" ON "SetlistItem"("songVersionId");
CREATE INDEX "SetlistItem_arrangementId_idx" ON "SetlistItem"("arrangementId");
CREATE INDEX "SetlistItem_songRequestId_idx" ON "SetlistItem"("songRequestId");

-- A speaker sees the slides made from their file, and says they're right (issue #835).
ALTER TABLE "TeamEventUploadLink" ADD COLUMN "sentById" TEXT;
CREATE INDEX "TeamEventUploadLink_sentById_idx" ON "TeamEventUploadLink"("sentById");
ALTER TABLE "TeamEventUploadLink" ADD CONSTRAINT "TeamEventUploadLink_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TeamEventFile" ADD COLUMN "made" JSONB, ADD COLUMN "checkedAt" TIMESTAMP(3);

-- Speakers without an account send files for their date through a link (issue #526).
CREATE TABLE "TeamEventUploadLink" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamEventUploadLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TeamEventUploadLink_assignmentId_key" ON "TeamEventUploadLink"("assignmentId");
CREATE UNIQUE INDEX "TeamEventUploadLink_tokenHash_key" ON "TeamEventUploadLink"("tokenHash");
ALTER TABLE "TeamEventUploadLink" ADD CONSTRAINT "TeamEventUploadLink_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "TeamEventAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TeamEventFile" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "assignmentId" TEXT,
    "sentBy" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamEventFile_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TeamEventFile_eventId_date_idx" ON "TeamEventFile"("eventId", "date");
CREATE INDEX "TeamEventFile_assignmentId_idx" ON "TeamEventFile"("assignmentId");
CREATE INDEX "TeamEventFile_storageKey_idx" ON "TeamEventFile"("storageKey");
ALTER TABLE "TeamEventFile" ADD CONSTRAINT "TeamEventFile_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TeamEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamEventFile" ADD CONSTRAINT "TeamEventFile_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "TeamEventAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

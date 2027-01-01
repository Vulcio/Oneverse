-- Background tasks followed from any page (issue #1098): a bulk upload as one task, and when a finished task was said in a toast.
ALTER TABLE "Notification" ADD COLUMN "toastedAt" TIMESTAMP(3);

CREATE TABLE "BulkUpload" (
    "id" TEXT NOT NULL,
    "songbookId" TEXT NOT NULL,
    "requestedByUserId" TEXT NOT NULL,
    "total" INTEGER NOT NULL DEFAULT 0,
    "done" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "BulkUpload_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BulkUpload_songbookId_idx" ON "BulkUpload"("songbookId");
CREATE INDEX "BulkUpload_requestedByUserId_finishedAt_idx" ON "BulkUpload"("requestedByUserId", "finishedAt");
ALTER TABLE "BulkUpload" ADD CONSTRAINT "BulkUpload_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BulkUpload" ADD CONSTRAINT "BulkUpload_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

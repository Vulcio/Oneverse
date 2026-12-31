-- A converted sheet as it was before each saved correction, so it can be taken back (issue #1054).
CREATE TABLE "SheetVersion" (
    "id" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "music" TEXT NOT NULL,
    "report" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SheetVersion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SheetVersion_attachmentId_createdAt_idx" ON "SheetVersion"("attachmentId", "createdAt");
ALTER TABLE "SheetVersion" ADD CONSTRAINT "SheetVersion_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

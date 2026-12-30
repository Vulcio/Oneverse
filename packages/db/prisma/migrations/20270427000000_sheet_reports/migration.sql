-- A converter's report on each sheet it made (issue #1057).
CREATE TABLE "SheetReport" (
    "attachmentId" TEXT NOT NULL,
    "converter" TEXT,
    "converterVersion" TEXT,
    "source" TEXT,
    "report" JSONB NOT NULL,
    "toCheck" INTEGER NOT NULL,
    "corrected" BOOLEAN NOT NULL DEFAULT false,
    "checked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SheetReport_pkey" PRIMARY KEY ("attachmentId")
);
ALTER TABLE "SheetReport" ADD CONSTRAINT "SheetReport_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- A whole songbook's charts from its songs' sheet music, and taking them back (issue #1099).
-- CreateTable
CREATE TABLE "SheetChartRun" (
    "id" TEXT NOT NULL,
    "songbookId" TEXT NOT NULL,
    "requestedById" TEXT,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "SheetChartRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetChart" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "songVersionId" TEXT NOT NULL,
    "attachmentId" TEXT NOT NULL,
    "outcome" TEXT,
    "revision" INTEGER,
    "before" JSONB,

    CONSTRAINT "SheetChart_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SheetChartRun_songbookId_createdAt_idx" ON "SheetChartRun"("songbookId", "createdAt");

-- CreateIndex
CREATE INDEX "SheetChartRun_requestedById_idx" ON "SheetChartRun"("requestedById");

-- CreateIndex
CREATE INDEX "SheetChart_songVersionId_idx" ON "SheetChart"("songVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "SheetChart_runId_songVersionId_key" ON "SheetChart"("runId", "songVersionId");

-- AddForeignKey
ALTER TABLE "SheetChartRun" ADD CONSTRAINT "SheetChartRun_songbookId_fkey" FOREIGN KEY ("songbookId") REFERENCES "Songbook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetChartRun" ADD CONSTRAINT "SheetChartRun_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetChart" ADD CONSTRAINT "SheetChart_runId_fkey" FOREIGN KEY ("runId") REFERENCES "SheetChartRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SheetChart" ADD CONSTRAINT "SheetChart_songVersionId_fkey" FOREIGN KEY ("songVersionId") REFERENCES "SongVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;


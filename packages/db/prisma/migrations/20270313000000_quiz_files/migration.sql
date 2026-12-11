-- CreateTable
CREATE TABLE "QuizFile" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuizFile_quizId_idx" ON "QuizFile"("quizId");

-- CreateIndex
CREATE INDEX "QuizFile_storageKey_idx" ON "QuizFile"("storageKey");

-- CreateIndex
CREATE INDEX "QuizFile_uploadedByUserId_idx" ON "QuizFile"("uploadedByUserId");

-- AddForeignKey
ALTER TABLE "QuizFile" ADD CONSTRAINT "QuizFile_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizFile" ADD CONSTRAINT "QuizFile_uploadedByUserId_fkey" FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


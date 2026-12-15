-- A quiz paused by its presenter (issue #714).
ALTER TABLE "QuizRun" ADD COLUMN "pausedAt" TIMESTAMP(3);
ALTER TABLE "QuizRun" ADD COLUMN "leftMs" INTEGER;
ALTER TABLE "QuizRun" ADD COLUMN "pausedMs" INTEGER NOT NULL DEFAULT 0;

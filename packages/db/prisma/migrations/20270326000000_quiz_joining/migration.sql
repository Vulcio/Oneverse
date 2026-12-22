-- AlterTable
ALTER TABLE "QuizRun" ADD COLUMN     "joiningClosed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SecuritySettings" ADD COLUMN     "rateLimitQuizJoinsPerMinute" INTEGER;

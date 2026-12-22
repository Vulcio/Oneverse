-- AlterTable
ALTER TABLE "TeamEvent" ADD COLUMN     "joinSupervised" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "TeamEventAnswer" ADD COLUMN     "waiting" BOOLEAN NOT NULL DEFAULT false;

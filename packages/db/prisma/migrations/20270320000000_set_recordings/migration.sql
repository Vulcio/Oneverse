-- Recordings for everyone in a set (issue #728), deleted a while after the
-- set's last date: how long, each team's choice.
ALTER TYPE "AttachmentVisibility" ADD VALUE 'SET';
ALTER TABLE "Team" ADD COLUMN "setRecordingDays" INTEGER NOT NULL DEFAULT 90;
-- A recording asked to be given to a team, until its admins answer.
ALTER TABLE "Attachment" ADD COLUMN "askedTeamId" TEXT;
CREATE INDEX "Attachment_askedTeamId_idx" ON "Attachment"("askedTeamId");
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_askedTeamId_fkey" FOREIGN KEY ("askedTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

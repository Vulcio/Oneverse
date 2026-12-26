-- Empty places and switches (issue #950): when a team starts asking about its empty places and when its admins
-- last got their list, whom each place was asked of, and a place offered to one person, for theirs or for nothing.
-- AlterTable
ALTER TABLE "Team" ADD COLUMN     "askAheadWeeks" INTEGER,
ADD COLUMN     "emptyPlacesListAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "PlaceSwitch" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "forAssignmentId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlaceSwitch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlaceAsk" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "partKey" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "askedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "everyoneAt" TIMESTAMP(3),

    CONSTRAINT "PlaceAsk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlaceSwitch_assignmentId_key" ON "PlaceSwitch"("assignmentId");

-- CreateIndex
CREATE INDEX "PlaceSwitch_toUserId_idx" ON "PlaceSwitch"("toUserId");

-- CreateIndex
CREATE INDEX "PlaceSwitch_forAssignmentId_idx" ON "PlaceSwitch"("forAssignmentId");

-- CreateIndex
CREATE INDEX "PlaceAsk_userId_idx" ON "PlaceAsk"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PlaceAsk_eventId_date_partKey_userId_key" ON "PlaceAsk"("eventId", "date", "partKey", "userId");

-- AddForeignKey
ALTER TABLE "PlaceSwitch" ADD CONSTRAINT "PlaceSwitch_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "TeamEventAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceSwitch" ADD CONSTRAINT "PlaceSwitch_forAssignmentId_fkey" FOREIGN KEY ("forAssignmentId") REFERENCES "TeamEventAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceSwitch" ADD CONSTRAINT "PlaceSwitch_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceAsk" ADD CONSTRAINT "PlaceAsk_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TeamEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlaceAsk" ADD CONSTRAINT "PlaceAsk_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


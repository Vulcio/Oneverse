-- Someone already on the server added to a team by whoever runs it, in once they accept (issue #766).
-- CreateTable
CREATE TABLE "TeamMemberInvitation" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "TeamRole" NOT NULL DEFAULT 'MEMBER',
    "status" "TeamJoinRequestStatus" NOT NULL DEFAULT 'PENDING',
    "invitedById" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TeamMemberInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeamMemberInvitation_teamId_status_idx" ON "TeamMemberInvitation"("teamId", "status");

-- CreateIndex
CREATE INDEX "TeamMemberInvitation_userId_status_idx" ON "TeamMemberInvitation"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TeamMemberInvitation_teamId_userId_key" ON "TeamMemberInvitation"("teamId", "userId");

-- AddForeignKey
ALTER TABLE "TeamMemberInvitation" ADD CONSTRAINT "TeamMemberInvitation_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMemberInvitation" ADD CONSTRAINT "TeamMemberInvitation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMemberInvitation" ADD CONSTRAINT "TeamMemberInvitation_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

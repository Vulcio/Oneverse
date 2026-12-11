-- Quizzes and polls (issue #649): a quiz is its own thing, owned as a deck is, with its history.
CREATE TABLE "Quiz" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "ownerScope" "OwnershipScope" NOT NULL DEFAULT 'USER',
    "ownerUserId" TEXT,
    "ownerTeamId" TEXT,
    "ownerOrganizationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Quiz_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "QuizRevision" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "document" JSONB NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizRevision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Quiz_ownerUserId_idx" ON "Quiz"("ownerUserId");

CREATE INDEX "Quiz_ownerTeamId_idx" ON "Quiz"("ownerTeamId");

CREATE INDEX "Quiz_ownerOrganizationId_idx" ON "Quiz"("ownerOrganizationId");

CREATE UNIQUE INDEX "QuizRevision_quizId_revision_key" ON "QuizRevision"("quizId", "revision");

ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_ownerTeamId_fkey" FOREIGN KEY ("ownerTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Quiz" ADD CONSTRAINT "Quiz_ownerOrganizationId_fkey" FOREIGN KEY ("ownerOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "QuizRevision" ADD CONSTRAINT "QuizRevision_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "QuizRevision" ADD CONSTRAINT "QuizRevision_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

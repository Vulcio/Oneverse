-- CreateTable
CREATE TABLE "QuizRun" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "hostUserId" TEXT,
    "deckId" TEXT,
    "phase" TEXT NOT NULL DEFAULT 'lobby',
    "questionId" TEXT,
    "openedAt" TIMESTAMP(3),
    "closesAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "QuizRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizParticipant" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "userId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QuizAnswer" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "choiceIds" TEXT[],
    "text" TEXT,
    "correct" BOOLEAN,
    "points" INTEGER NOT NULL DEFAULT 0,
    "ms" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QuizAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "QuizRun_quizId_idx" ON "QuizRun"("quizId");

-- CreateIndex
CREATE INDEX "QuizRun_code_open_idx" ON "QuizRun"("code", "open");

-- CreateIndex
CREATE INDEX "QuizRun_hostUserId_idx" ON "QuizRun"("hostUserId");

-- CreateIndex
CREATE UNIQUE INDEX "QuizParticipant_tokenHash_key" ON "QuizParticipant"("tokenHash");

-- CreateIndex
CREATE INDEX "QuizParticipant_runId_idx" ON "QuizParticipant"("runId");

-- CreateIndex
CREATE INDEX "QuizParticipant_userId_idx" ON "QuizParticipant"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "QuizParticipant_runId_userId_key" ON "QuizParticipant"("runId", "userId");

-- CreateIndex
CREATE INDEX "QuizAnswer_runId_questionId_idx" ON "QuizAnswer"("runId", "questionId");

-- CreateIndex
CREATE UNIQUE INDEX "QuizAnswer_participantId_questionId_key" ON "QuizAnswer"("participantId", "questionId");

-- AddForeignKey
ALTER TABLE "QuizRun" ADD CONSTRAINT "QuizRun_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizRun" ADD CONSTRAINT "QuizRun_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizParticipant" ADD CONSTRAINT "QuizParticipant_runId_fkey" FOREIGN KEY ("runId") REFERENCES "QuizRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizParticipant" ADD CONSTRAINT "QuizParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizAnswer" ADD CONSTRAINT "QuizAnswer_runId_fkey" FOREIGN KEY ("runId") REFERENCES "QuizRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QuizAnswer" ADD CONSTRAINT "QuizAnswer_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "QuizParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;


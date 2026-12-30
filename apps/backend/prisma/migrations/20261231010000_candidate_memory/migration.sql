-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "memoryVersion" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PracticeAttempt" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "questionId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "skill" TEXT NOT NULL,
    "hints" INTEGER NOT NULL,
    "score" DOUBLE PRECISION,
    "feedback" TEXT,
    "retryText" TEXT,
    "example" TEXT,
    "model" TEXT,
    "rubric" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewSchedule" (
    "userId" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "last" INTEGER NOT NULL,
    "interval" INTEGER NOT NULL,
    "due" INTEGER NOT NULL,

    CONSTRAINT "ReviewSchedule_pkey" PRIMARY KEY ("userId","cardId")
);

-- CreateIndex
CREATE INDEX "PracticeAttempt_interviewId_createdAt_idx" ON "PracticeAttempt"("interviewId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PracticeAttempt_messageId_submissionId_key" ON "PracticeAttempt"("messageId", "submissionId");

-- AddForeignKey
ALTER TABLE "PracticeAttempt" ADD CONSTRAINT "PracticeAttempt_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeAttempt" ADD CONSTRAINT "PracticeAttempt_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeAttempt" ADD CONSTRAINT "PracticeAttempt_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewSchedule" ADD CONSTRAINT "ReviewSchedule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- CreateTable
CREATE TABLE "DsaQuestion" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DsaQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DsaQuestion_topic_status_idx" ON "DsaQuestion"("topic", "status");

-- CreateIndex
CREATE INDEX "DsaQuestion_difficulty_status_idx" ON "DsaQuestion"("difficulty", "status");


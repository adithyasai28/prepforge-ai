ALTER TABLE "User" ADD COLUMN "intelligenceRevision" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BackgroundJob" ADD COLUMN "leaseToken" TEXT;

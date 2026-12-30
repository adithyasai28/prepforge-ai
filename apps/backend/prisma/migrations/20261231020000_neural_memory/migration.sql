CREATE EXTENSION IF NOT EXISTS vector;
ALTER TABLE "SkillEvidence" ADD COLUMN "neuralVector" vector(384), ADD COLUMN "neuralVersion" TEXT;
CREATE INDEX "evidence_search" ON "SkillEvidence" USING gin (to_tsvector('english', question || ' ' || answer));

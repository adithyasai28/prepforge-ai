import { prisma } from "../db";
import { eventBus } from "../infra/eventBus";
import { runIdempotent } from "../infra/idempotency";
import { jobQueue } from "../infra/jobQueue";
import { invalidateUserCaches, metadataCache, profileCache, retrievalCache } from "../infra/lruCache";
import { deriveSeniorityFromExperience } from "../agents/seniority";
import type { InterviewCategory, StructuredEvaluation } from "../agents/types";
import { generateLocalEmbedding, toNumberArray } from "./embeddings";
import { generateRecommendations } from "./recommendations";
import { VERSION_REGISTRY } from "./versions";

export const INTERVIEW_COMPLETED_EVENT = "InterviewCompleted";
export const JOB_PROCESS_INTELLIGENCE = "process_interview_intelligence";

interface InterviewCompletedPayload {
  interviewId: string;
  userId: string;
  category: InterviewCategory;
  overallScore: number;
}

/**
 * Extracts structured skill evidence with local embeddings and persists it idempotently.
 */
async function handleEvidenceExtraction(payload: InterviewCompletedPayload) {
  await runIdempotent(
    `evidence:${payload.interviewId}`,
    "extract_skill_evidence",
    async () => {
      const interview = await prisma.interview.findUnique({
        where: { id: payload.interviewId },
        include: { conversations: { orderBy: { createdAt: "asc" } } },
      });
      if (!interview || !interview.userId) return { skipped: true };

      const evaluation = (interview.evaluation ?? null) as StructuredEvaluation | null;
      const missingConcepts = evaluation?.missingConcepts ?? [];
      const strengths = evaluation?.strengths ?? [];
      const improvements = evaluation?.suggestedImprovements ?? [];

      // Pair each Assistant question with the immediately following User answer
      const pairs: { question: string; answer: string }[] = [];
      for (let i = 0; i < interview.conversations.length; i++) {
        const msg = interview.conversations[i]!;
        if (msg.type === "Assistant") {
          const next = interview.conversations[i + 1];
          if (next && next.type === "User") {
            pairs.push({ question: msg.message, answer: next.message });
          }
        }
      }

      const competency = interview.category;
      const score = interview.overallScore ?? interview.score;
      const outcome = score >= 7.5 ? "STRONG" : score >= 5 ? "DEVELOPING" : "NEEDS_WORK";

      const createdIds: string[] = [];
      for (const pair of pairs.slice(0, 12)) {
        const textForEmbed = `${competency} ${pair.question} ${pair.answer} ${missingConcepts.join(" ")}`;
        const vec = toNumberArray(generateLocalEmbedding(textForEmbed));

        const ev = await prisma.skillEvidence.create({
          data: {
            userId: interview.userId,
            interviewId: interview.id,
            category: interview.category,
            competency,
            question: pair.question.slice(0, 1000),
            answer: pair.answer.slice(0, 1500),
            outcome,
            score,
            strengths: strengths as any,
            missingConcepts: missingConcepts as any,
            improvements: improvements as any,
            embedding: vec as any,
            embeddingModelVersion: VERSION_REGISTRY.embeddingModel,
            llmModelVersion: interview.modelName || VERSION_REGISTRY.defaultLlmModel,
            rubricVersion: VERSION_REGISTRY.rubricVersion,
            promptVersion: VERSION_REGISTRY.promptVersion,
          },
        });
        createdIds.push(ev.id);
      }

      return { createdCount: createdIds.length };
    }
  );
}

/**
 * Updates per-user CandidateSkillProfile using exponential moving average & confidence.
 */
async function handleProfileUpdate(payload: InterviewCompletedPayload) {
  await runIdempotent(
    `profile:${payload.interviewId}`,
    "update_candidate_skill_profile",
    async () => {
      const interview = await prisma.interview.findUnique({
        where: { id: payload.interviewId },
      });
      if (!interview || !interview.userId) return { skipped: true };

      const evaluation = (interview.evaluation ?? null) as StructuredEvaluation | null;
      const newScore = Number(interview.overallScore ?? interview.score ?? 0);
      const isFailure = newScore < 5.5;
      const weakFromEval = [
        ...(evaluation?.missingConcepts ?? []),
        ...(evaluation?.topicsToRevise ?? []),
      ]
        .map((x) => String(x).trim())
        .filter(Boolean);

      const competency = interview.category;
      const existing = await prisma.candidateSkillProfile.findUnique({
        where: { userId_competency: { userId: interview.userId, competency } },
      });

      if (!existing) {
        await prisma.candidateSkillProfile.create({
          data: {
            userId: interview.userId,
            competency,
            category: interview.category,
            score: Math.round(newScore * 10) / 10,
            previousScore: null,
            attempts: 1,
            failedAttempts: isFailure ? 1 : 0,
            confidence: 0.35,
            weakConcepts: Array.from(new Set(weakFromEval)).slice(0, 8) as any,
            lastPracticedAt: new Date(),
          },
        });
      } else {
        const attempts = existing.attempts + 1;
        const blendedScore =
          Math.round((existing.score * 0.6 + newScore * 0.4) * 10) / 10;
        const confidence = Math.min(0.95, Math.round((1 - Math.exp(-attempts / 3)) * 100) / 100);
        const existingWeak = Array.isArray(existing.weakConcepts)
          ? existing.weakConcepts.map(String)
          : [];
        const mergedWeak = Array.from(new Set([...weakFromEval, ...existingWeak])).slice(0, 8);

        await prisma.candidateSkillProfile.update({
          where: { id: existing.id },
          data: {
            previousScore: existing.score,
            score: blendedScore,
            attempts,
            failedAttempts: existing.failedAttempts + (isFailure ? 1 : 0),
            confidence,
            weakConcepts: mergedWeak as any,
            lastPracticedAt: new Date(),
          },
        });
      }

      invalidateUserCaches(interview.userId);
      return { updatedCompetency: competency };
    }
  );
}

/**
 * Recomputes deterministic explainable practice recommendations for the user.
 */
async function handleRecommendations(payload: InterviewCompletedPayload) {
  await runIdempotent(
    `recommendations:${payload.interviewId}`,
    "update_recommendations",
    async () => {
      const user = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { experienceYears: true },
      });
      const seniority = deriveSeniorityFromExperience(user?.experienceYears ?? 0);

      const profiles = await prisma.candidateSkillProfile.findMany({
        where: { userId: payload.userId },
      });

      const recs = generateRecommendations(
        profiles.map((p) => ({
          competency: p.competency,
          category: p.category as InterviewCategory,
          score: p.score,
          previousScore: p.previousScore,
          attempts: p.attempts,
          failedAttempts: p.failedAttempts,
          confidence: p.confidence,
          weakConcepts: Array.isArray(p.weakConcepts) ? p.weakConcepts.map(String) : [],
          lastPracticedAt: p.lastPracticedAt,
        })),
        seniority.tier
      );

      for (const rec of recs) {
        await prisma.recommendation.upsert({
          where: {
            userId_competency_topic: {
              userId: payload.userId,
              competency: rec.competency,
              topic: rec.topic,
            },
          },
          create: {
            userId: payload.userId,
            competency: rec.competency,
            category: rec.category,
            topic: rec.topic,
            priority: rec.priority,
            reason: rec.reason,
            suggestedDifficulty: rec.suggestedDifficulty,
            status: "ACTIVE",
          },
          update: {
            priority: rec.priority,
            reason: rec.reason,
            suggestedDifficulty: rec.suggestedDifficulty,
            status: "ACTIVE",
          },
        });
      }

      invalidateUserCaches(payload.userId);
      return { recommendationCount: recs.length };
    }
  );
}

let initialized = false;

export async function initializeIntelligenceEngine(): Promise<void> {
  if (initialized) return;
  initialized = true;

  // Register decoupled event handlers (one failure never blocks others)
  eventBus.subscribe<InterviewCompletedPayload>(
    INTERVIEW_COMPLETED_EVENT,
    "extract_skill_evidence",
    handleEvidenceExtraction
  );
  eventBus.subscribe<InterviewCompletedPayload>(
    INTERVIEW_COMPLETED_EVENT,
    "update_candidate_skill_profile",
    handleProfileUpdate
  );
  eventBus.subscribe<InterviewCompletedPayload>(
    INTERVIEW_COMPLETED_EVENT,
    "generate_recommendations",
    handleRecommendations
  );

  // Register background job handler
  jobQueue.registerHandler<InterviewCompletedPayload>(
    JOB_PROCESS_INTELLIGENCE,
    async (payload) => {
      return eventBus.publish(
        INTERVIEW_COMPLETED_EVENT,
        payload,
        `event:interview_completed:${payload.interviewId}`
      );
    }
  );

  await eventBus.recoverPendingEvents().catch((err) => {
    console.error("[IntelligenceEngine] Event recovery error:", err);
  });
  await jobQueue.start();
  console.log("[IntelligenceEngine] JobQueue, EventBus, and LRU+TTL caches initialized.");
}

export async function enqueueInterviewIntelligence(payload: InterviewCompletedPayload) {
  return jobQueue.enqueue({
    type: JOB_PROCESS_INTELLIGENCE,
    payload,
    idempotencyKey: `job:intelligence:${payload.interviewId}`,
    priority: 2,
    maxRetries: 3,
  });
}

export async function getCandidateIntelligenceOverview(userId: string) {
  const cacheKey = `profile:${userId}:overview`;
  const cached = profileCache.get(cacheKey);
  if (cached) return { ...(cached as Record<string, unknown>), cacheHit: true };

  const [profiles, recommendations, recentEvidence, completedInterviews] = await Promise.all([
    prisma.candidateSkillProfile.findMany({
      where: { userId },
      orderBy: { score: "asc" },
    }),
    prisma.recommendation.findMany({
      where: { userId, status: "ACTIVE" },
      orderBy: { priority: "desc" },
      take: 8,
    }),
    prisma.skillEvidence.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        interviewId: true,
        category: true,
        competency: true,
        question: true,
        answer: true,
        outcome: true,
        score: true,
        missingConcepts: true,
        embeddingModelVersion: true,
        llmModelVersion: true,
        rubricVersion: true,
        createdAt: true,
      },
    }),
    prisma.interview.findMany({
      where: { userId, status: "Done" },
      orderBy: { completedAt: "asc" },
      select: {
        id: true,
        category: true,
        score: true,
        overallScore: true,
        completedAt: true,
      },
      take: 30,
    }),
  ]);

  const totalAttempts = profiles.reduce((acc, p) => acc + p.attempts, 0);
  const readinessEstimate =
    profiles.length > 0
      ? Math.round(
          (profiles.reduce((acc, p) => acc + p.score, 0) / profiles.length) * 10
        ) / 10
      : null;

  const result = {
    readinessEstimate,
    readinessDisclaimer:
      "Estimated readiness is derived from observed practice evaluations and is not a guaranteed interview outcome.",
    totalObservations: totalAttempts,
    profiles,
    strengths: profiles.filter((p) => p.score >= 7).sort((a, b) => b.score - a.score),
    weaknesses: profiles.filter((p) => p.score < 6).sort((a, b) => a.score - b.score),
    recommendations,
    recentEvidence,
    trend: completedInterviews.map((iv) => ({
      id: iv.id,
      category: iv.category,
      score: iv.overallScore ?? iv.score,
      completedAt: iv.completedAt,
    })),
    versions: VERSION_REGISTRY,
    infra: {
      jobQueue: jobQueue.getStats(),
      caches: {
        profile: profileCache.getStats(),
        retrieval: retrievalCache.getStats(),
        metadata: metadataCache.getStats(),
      },
    },
  };

  profileCache.set(cacheKey, result);
  return { ...result, cacheHit: false };
}

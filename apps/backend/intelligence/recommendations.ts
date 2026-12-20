import type { Difficulty, InterviewCategory } from "../agents/types";

export interface SkillProfileInput {
  competency: string;
  category: InterviewCategory;
  score: number;
  previousScore: number | null;
  attempts: number;
  failedAttempts: number;
  confidence: number;
  weakConcepts: string[];
  lastPracticedAt: Date | null;
}

export interface GeneratedRecommendation {
  topic: string;
  competency: string;
  category: InterviewCategory;
  priority: number; // higher = more urgent (0..100)
  reason: string;
  suggestedDifficulty: Difficulty;
}

const IMPORTANCE_BY_CATEGORY: Record<InterviewCategory, number> = {
  DSA: 1.0,
  SYSTEM_DESIGN: 0.95,
  CS_FUNDAMENTALS: 0.9,
  GITHUB: 0.85,
  RESUME: 0.85,
  HR: 0.8,
};

/**
 * Deterministic, explainable Recommendation Engine.
 * Uses multi-observation confidence so a single bad answer never permanently
 * labels a candidate as weak.
 */
export function generateRecommendations(
  profiles: SkillProfileInput[],
  fallbackDifficulty: Difficulty
): GeneratedRecommendation[] {
  const nowMs = Date.now();
  const out: GeneratedRecommendation[] = [];

  for (const p of profiles) {
    const importance = IMPORTANCE_BY_CATEGORY[p.category] ?? 0.8;
    const scoreDeficit = Math.max(0, 10 - p.score) / 10; // 0..1
    const failureFactor = Math.min(1, p.failedAttempts / 3);
    const daysSincePractice = p.lastPracticedAt
      ? Math.max(0, (nowMs - p.lastPracticedAt.getTime()) / (1000 * 60 * 60 * 24))
      : 30;
    const staleness = Math.min(1, daysSincePractice / 21);
    const trendPenalty =
      p.previousScore !== null && p.score < p.previousScore ? 0.12 : 0;

    // Damp priority slightly if we only have 1 observation (low confidence)
    const evidenceFactor = p.attempts >= 2 ? 1.0 : 0.78;

    const rawPriority =
      (scoreDeficit * 45 + failureFactor * 22 + staleness * 18 + trendPenalty * 15) *
      importance *
      evidenceFactor;

    const priority = Math.round(Math.min(100, Math.max(5, rawPriority)) * 10) / 10;

    // Only recommend actively when there is a meaningful gap, staleness, or weak concepts
    if (p.score >= 8.5 && daysSincePractice < 14 && p.weakConcepts.length === 0) {
      continue;
    }

    const suggestedDifficulty: Difficulty =
      p.score < 4.5
        ? "BEGINNER"
        : p.score < 7.5
          ? "INTERMEDIATE"
          : fallbackDifficulty;

    const topic =
      p.weakConcepts[0] ||
      `${p.competency} practice`;

    const reasons: string[] = [];
    if (p.attempts === 1) {
      reasons.push(`early signal from 1 observation (score ${p.score}/10)`);
    } else if (p.failedAttempts >= 2) {
      reasons.push(`${p.failedAttempts} low-scoring attempts across ${p.attempts} sessions (avg ${p.score}/10)`);
    } else if (p.score < 6) {
      reasons.push(`current score is ${p.score}/10 across ${p.attempts} observation(s)`);
    } else {
      reasons.push(`solid baseline (${p.score}/10), ready to reinforce`);
    }

    if (p.previousScore !== null) {
      if (p.score > p.previousScore) reasons.push(`improving from ${p.previousScore}/10`);
      if (p.score < p.previousScore) reasons.push(`dipped from ${p.previousScore}/10`);
    }
    if (daysSincePractice >= 7) {
      reasons.push(`not practiced in ${Math.round(daysSincePractice)} days`);
    }
    if (p.weakConcepts.length > 0) {
      reasons.push(`flagged concepts: ${p.weakConcepts.slice(0, 2).join(", ")}`);
    }

    out.push({
      topic: topic.slice(0, 120),
      competency: p.competency,
      category: p.category,
      priority,
      reason: `Recommended because: ${reasons.join("; ")}.`,
      suggestedDifficulty,
    });
  }

  return out.sort((a, b) => b.priority - a.priority).slice(0, 10);
}

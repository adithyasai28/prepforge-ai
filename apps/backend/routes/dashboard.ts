import { Router } from "express";
import { requireAuth } from "../auth/middleware";
import { prisma } from "../db";
import { listAgentSummaries } from "../agents/registry";
import { deriveSeniorityFromExperience } from "../agents/seniority";
import { checkQwenHealth } from "../llm/qwen";

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth);

dashboardRouter.get("/", async (req, res) => {
  const [interviews, resumeCount, qwen] = await Promise.all([
    prisma.interview.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        category: true,
        difficulty: true,
        status: true,
        score: true,
        overallScore: true,
        evaluation: true,
        createdAt: true,
      },
    }),
    prisma.resume.count({ where: { userId: req.user!.id } }),
    req.user!.isAdmin ? checkQwenHealth() : null,
  ]);

  const agents = listAgentSummaries();
  const cards = agents.map((agent) => {
    const matching = interviews.filter((i) => i.category === agent.category);
    const completed = matching.filter((i) => i.status === "Done" && !(i.evaluation as { unscored?: boolean } | null)?.unscored);
    const avgScore =
      completed.length > 0
        ? Math.round(
            (completed.reduce((acc, i) => acc + (i.overallScore ?? i.score), 0) /
              completed.length) *
              10
          ) / 10
        : null;
    const lastInterview = matching[0] ?? null;

    return {
      ...agent,
      completedCount: completed.length,
      totalCount: matching.length,
      inProgressCount: matching.filter((i) => i.status === "InProgress" || i.status === "Pre").length,
      avgScore,
      lastInterviewAt: lastInterview?.createdAt ?? null,
    };
  });

  // Aggregate weak topics from structured evaluations
  const weakTopicCounts = new Map<string, number>();
  for (const iv of interviews) {
    const topics = (iv.evaluation as any)?.topicsToRevise;
    if (Array.isArray(topics)) {
      for (const t of topics) {
        const key = String(t).trim();
        if (key) weakTopicCounts.set(key, (weakTopicCounts.get(key) || 0) + 1);
      }
    }
  }
  const weakTopics = Array.from(weakTopicCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([topic, count]) => ({ topic, count }));

  res.json({
    cards,
    seniority: deriveSeniorityFromExperience(req.user!.experienceYears),
    resumeCount,
    totalCompleted: interviews.filter((i) => i.status === "Done").length,
    recentInterviews: interviews.slice(0, 6),
    weakTopics,
    models: req.user!.isAdmin ? {
      openrouter: Boolean(process.env.OPENROUTER_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
      deepgram: Boolean(process.env.DEEPGRAM_API_KEY),
      qwenMlx: qwen,
    } : undefined,
  });
});

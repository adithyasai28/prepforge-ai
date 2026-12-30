import { progressReport } from "../intelligence/memory";
import { plan } from "../intelligence/plan";
import { z } from "zod";
import { Router } from "express";
import { requireAuth } from "../auth/middleware";
import { prisma } from "../db";
import { jobQueue } from "../infra/jobQueue";
import { metadataCache, profileCache, retrievalCache } from "../infra/lruCache";
import { retrieveCandidateRagContext } from "../intelligence/rag";
import { getCandidateIntelligenceOverview } from "../intelligence/service";
import { VERSION_REGISTRY } from "../intelligence/versions";

export const intelligenceRouter = Router();

intelligenceRouter.use(requireAuth);

intelligenceRouter.post("/plan", async (req,res)=>{
  const input = z.object({
    description:z.string().trim().min(20).max(15000),
    resumeId:z.string().optional(),
    company:z.enum(["General","Amazon","Google","Microsoft","Meta"])
  }).safeParse(req.body);
  if(!input.success) return res.status(400).json({error:"Enter a job description of 20–15,000 characters."});
  const {resumeId,description,company}=input.data;
  const resume = resumeId ? await prisma.resume.findFirst({where:{id:resumeId,userId:req.user!.id},select:{parsedJson:true}}) : null;
  if(resumeId && !resume) return res.status(404).json({error:"Resume unavailable"});
  const skills = z.object({skills:z.array(z.string())}).safeParse(resume?.parsedJson);
  res.json(plan(description,skills.success ? skills.data.skills : [],company));
});

intelligenceRouter.get("/progress", async (req, res) => {
  res
    .set("Cache-Control", "private, no-store")
    .json(await progressReport(req.user!.id));
});

intelligenceRouter.post("/drills", async (req, res) => {
  const input = z.object({ messageId: z.string().min(1).max(128) }).safeParse(req.body);
  if (!input.success) return res.sendStatus(400);
  await prisma.practiceAttempt.updateMany({
    where: {
      messageId: input.data.messageId,
      submissionId: "original",
      kind: "independent",
      score: { lt: 7 },
      drillOpenedAt: null,
      interview: { userId: req.user!.id, status: "Done", category: "SYSTEM_DESIGN" },
    },
    data: { drillOpenedAt: new Date() },
  });
  res.sendStatus(204);
});

const scheduleEntry = z
  .object({
    cardId: z.string().regex(/^(starter-[0-6]|[a-f0-9-]{36})$/i),
    interval: z.number().int().min(1).max(90),
    last: z.number().int().min(0).max(100000),
    due: z.number().int(),
    fsrs:z.object({
      stability:z.number().positive().max(100000),
      difficulty:z.number().min(1).max(10),
      reps:z.number().int().positive().max(100000),
      lapses:z.number().int().nonnegative().max(100000),
    }).optional(),
  })
  .refine((s) => s.last + s.interval === s.due);

intelligenceRouter.put("/reviews", async (req, res) => {
  const entries = z.array(scheduleEntry).max(150).safeParse(req.body);
  if (!entries.success)
    return res.status(400).json({ error: "Invalid review dates." });
  const userId = req.user!.id;
  const owned = await prisma.skillEvidence.findMany({
    where: { userId, id: { in: entries.data.map((s) => s.cardId) } },
    select: { id: true },
  });
  const ids = new Set(owned.map((e) => e.id));
  const valid = entries.data.filter(
    (s) => s.cardId.startsWith("starter-") || ids.has(s.cardId),
  );
  await prisma.$transaction(async (tx) => {
    await tx.reviewSchedule.createMany({
      data: valid.map((s) => ({ ...s, userId })),
      skipDuplicates: true,
    });
    for (const s of valid) {
      await tx.reviewSchedule.updateMany({
        where: { userId, cardId: s.cardId, last: { lt: s.last } },
        data: s,
      });
    }
  });
  res.sendStatus(204);
});

intelligenceRouter.get("/reviews", async (req, res) => {
  const cards = await prisma.skillEvidence.findMany({
    where: { userId: req.user!.id },
    select: {
      id: true,
      question: true,
      answer: true,
      category: true,
      score: true,
      interviewId: true,
      improvements: true,
      strengths: true,
    },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    take: 120,
  });
  const rows = await prisma.reviewSchedule.findMany({
    where: { userId: req.user!.id },
  });
  const schedule = Object.fromEntries(
    rows.map(({ cardId, last, interval, due, fsrs }) => [
      cardId,
      { last, interval, due,...(fsrs?{fsrs}:{}) },
    ]),
  );
  res.set("Cache-Control", "private, no-store").json({ cards, schedule });
});

intelligenceRouter.get("/overview", async (req, res) => {
  try {
    const overview = await getCandidateIntelligenceOverview(req.user!.id);
    if (req.user!.isAdmin) return res.json(overview);
    const { infra, versions, cacheHit, ...publicData } = overview as Record<string, unknown>;
    res.json(publicData);
  } catch (err) {
    console.error("Intelligence overview error:", err);
    res.status(500).json({ error: "Failed to load candidate intelligence" });
  }
});

intelligenceRouter.post("/search", async (req, res) => {
  const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
  const category = typeof req.body?.category === "string" ? req.body.category.trim() : undefined;
  const topK = Math.min(15, Math.max(1, Number(req.body?.topK) || 5));

  if (!query) {
    res.status(400).json({ error: "Query text is required" });
    return;
  }

  try {
    const result = await retrieveCandidateRagContext({
      userId: req.user!.id,
      queryText: query,
      category,
      topK,
    });
    if (req.user!.isAdmin) return res.json(result);
    res.json({ items: result.items.map(({ signals, finalScore, ...item }) => item) });
  } catch (err) {
    console.error("Semantic search error:", err);
    res.status(500).json({ error: "Semantic search failed" });
  }
});

intelligenceRouter.use((req, res, next) => {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: "Administrator access required" });
    return;
  }
  next();
});

intelligenceRouter.get("/infra", async (_req, res) => {
  const [jobCounts, deadLetterJobs, recentEvents] = await Promise.all([
    prisma.backgroundJob.groupBy({
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.backgroundJob.findMany({
      where: { status: { in: ["DEAD_LETTER", "FAILED"] } },
      orderBy: { updatedAt: "desc" },
      take: 15,
      select: {
        id: true,
        type: true,
        status: true,
        attempts: true,
        maxRetries: true,
        failureKind: true,
        lastError: true,
        updatedAt: true,
      },
    }),
    prisma.domainEvent.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
      select: {
        id: true,
        eventName: true,
        status: true,
        handlerResults: true,
        createdAt: true,
        processedAt: true,
      },
    }),
  ]);

  res.json({
    jobQueue: jobQueue.getStats(),
    jobCounts: Object.fromEntries(jobCounts.map((c) => [c.status, c._count._all])),
    deadLetterJobs,
    recentEvents,
    caches: {
      profile: profileCache.getStats(),
      retrieval: retrievalCache.getStats(),
      metadata: metadataCache.getStats(),
    },
    versions: VERSION_REGISTRY,
    memory: {
      rssMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heapUsedMb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
    },
  });
});

intelligenceRouter.post("/jobs/:id/retry", async (req, res) => {
  const ok = await jobQueue.retryDeadLetterJob(req.params.id);
  if (!ok) {
    res.status(404).json({ error: "Job not found or not in DEAD_LETTER/FAILED state" });
    return;
  }
  res.json({ ok: true });
});

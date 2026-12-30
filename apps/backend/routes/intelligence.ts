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

intelligenceRouter.get("/reviews", async (req, res) => {
  const cards = await prisma.skillEvidence.findMany({
    where: { userId: req.user!.id },
    select: { id: true, question: true, answer: true, category: true, score: true, interviewId: true, improvements: true, strengths: true },
    orderBy: [{createdAt: "desc"}, {id: "asc"}],
    take: 120,
  });
  res.set("Cache-Control", "private, no-store").json({ cards });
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

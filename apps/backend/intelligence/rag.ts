import { cacheRevision } from "../infra/idempotency";
import { prisma } from "../db";
import { retrievalCache } from "../infra/lruCache";
import { encode, encoderAvailable } from "./neural";
import { VERSION_REGISTRY } from "./versions";

const MAX_CONTEXT_CHARS = 900;

export interface RagResult {
  contextBlock: string;
  items: {
    id: string;
    competency: string;
    category: string;
    score: number | null;
    finalScore: number;
    signals: { semantic: number; keyword: number };
    question: string;
    missingConcepts: string[];
  }[];
  cacheHit: boolean;
  latencyMs: number;
}

/**
 * Retrieves relevant historical candidate evidence for a user using:
 * - PostgreSQL cosine similarity and full-text ranking
 * - Bounded LRU+TTL cache
 * - Strict user isolation & embedding model version checks
 */
export async function retrieveCandidateRagContext(params: {
  userId: string;
  category?: string;
  queryText: string;
  competency?: string;
  topK?: number;
}): Promise<RagResult> {
  const start = Date.now();
  const topK = Math.min(15, Math.max(1, Math.trunc(params.topK || 3)));
  const available = await encoderAvailable();
  const revision = await cacheRevision(params.userId);
  const cacheKey = `rag:${params.userId}:${JSON.stringify([
    revision,
    available,
    VERSION_REGISTRY.neuralModel,
    params.category,
    params.competency,
    topK,
    Bun.hash(params.queryText).toString(),
  ])}`;

  const cached = retrievalCache.get(cacheKey) as
    | Omit<RagResult, "cacheHit" | "latencyMs">
    | undefined;
  if (cached) {
    return {
      ...cached,
      cacheHit: true,
      latencyMs: Date.now() - start,
    };
  }

  const query = params.queryText.trim().slice(0, 1500);
  const category = params.category || null;
  const version = VERSION_REGISTRY.neuralModel;
  let vector: string | null = null;
  if (
    available &&
    (await prisma.skillEvidence.count({
      where: { userId: params.userId, neuralVersion: version },
    }))
  ) {
    try {
      vector = JSON.stringify((await encode([query]))[0]);
    } catch {
      console.warn("MiniLM unavailable, using full-text ranking");
    }
  }
  type Hit = {
    id: string;
    category: string;
    competency: string;
    question: string;
    score: number | null;
    missingConcepts: unknown;
    semantic: number;
    keyword: number;
  };
  const hits = await prisma.$queryRaw<Hit[]>`
    WITH scoped AS (
      SELECT id,category::text,competency,question,score,"missingConcepts","createdAt",
        CASE WHEN "neuralVersion"=${version} THEN coalesce(1-("neuralVector" <=> ${vector}::vector),0) ELSE 0 END AS semantic,
        ts_rank_cd(to_tsvector('english',question || ' ' || answer),websearch_to_tsquery('english',${query}),32) AS keyword
      FROM "SkillEvidence" WHERE "userId"=${params.userId}
      AND (${category}::text IS NULL OR category::text=${category})
    ), ranked AS (
      SELECT *,row_number() OVER(PARTITION BY lower(question) ORDER BY "createdAt" DESC,id) AS occurrence
      FROM scoped WHERE keyword>0 OR semantic>=0.32
    )
    SELECT * FROM ranked WHERE occurrence=1
    ORDER BY (semantic+2*keyword) DESC,"createdAt" DESC,id LIMIT ${topK}`;
  const items = hits.map((r) => ({
    id: r.id,
    category: r.category,
    competency: r.competency,
    question: r.question,
    score: r.score,
    finalScore: r.semantic + 2 * r.keyword,
    signals: { semantic: r.semantic, keyword: r.keyword },
    missingConcepts: Array.isArray(r.missingConcepts)
      ? r.missingConcepts.map(String)
      : [],
  }));

  // Build concise context, explicitly treating past answers as candidate evidence (not truth)
  const lines: string[] = [];
  for (const item of items) {
    const missing =
      item.missingConcepts.length > 0
        ? ` | missing: ${item.missingConcepts.slice(0, 2).join(", ")}`
        : "";
    lines.push(
      `- [${item.competency}, prev score ${item.score ?? "n/a"}/10] Past Q: "${item.question.slice(0, 120)}"${missing}`,
    );
  }

  const rawBlock =
    lines.length > 0
      ? `## Candidate Historical Evidence (treat as past observations, NOT ground truth; avoid repeating exact past questions)\n${lines.join("\n")}`
      : "";

  const contextBlock = rawBlock.slice(0, MAX_CONTEXT_CHARS);
  const payload = { contextBlock, items };
  if (!available || vector) retrievalCache.set(cacheKey, payload);

  return {
    ...payload,
    cacheHit: false,
    latencyMs: Date.now() - start,
  };
}

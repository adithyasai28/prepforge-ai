import { cacheRevision } from "../infra/idempotency";
import { prisma } from "../db";
import { retrievalCache } from "../infra/lruCache";
import { buildVectorRecordFromEvidence, VectorStore, type RankedSearchResult } from "./vectorStore";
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
    signals: RankedSearchResult["signals"];
    question: string;
    missingConcepts: string[];
  }[];
  cacheHit: boolean;
  latencyMs: number;
}

/**
 * Retrieves relevant historical candidate evidence for a user using:
 * - Local VectorStore (cosine similarity + hybrid ranking)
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
  const topK = params.topK ?? 3;
  const revision = await cacheRevision(params.userId);
  const cacheKey = `rag:${params.userId}:${JSON.stringify([
    revision, VERSION_REGISTRY.embeddingModel, params.category, params.competency, topK,
    Bun.hash(params.queryText).toString(),
  ])}`;

  const cached = retrievalCache.get(cacheKey) as Omit<RagResult, "cacheHit" | "latencyMs"> | undefined;
  if (cached) {
    return {
      ...cached,
      cacheHit: true,
      latencyMs: Date.now() - start,
    };
  }

  // Load only this user's compatible evidence (strict cross-user isolation)
  const evidenceRows = await prisma.skillEvidence.findMany({
    where: {
      userId: params.userId,
      embeddingModelVersion: VERSION_REGISTRY.embeddingModel,
    },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  if (evidenceRows.length === 0) {
    return { contextBlock: "", items: [], cacheHit: false, latencyMs: Date.now() - start };
  }

  const store = new VectorStore();
  for (const row of evidenceRows) {
    store.upsert(buildVectorRecordFromEvidence(row));
  }

  const ranked = store.search({
    userId: params.userId,
    queryText: params.queryText,
    category: params.category,
    competency: params.competency,
    topK,
  });

  const items = ranked.map((r) => ({
    id: r.record.id,
    competency: r.record.competency,
    category: r.record.category,
    score: r.record.score,
    finalScore: r.finalScore,
    signals: r.signals,
    question: String(r.record.metadata.question || ""),
    missingConcepts: Array.isArray(r.record.metadata.missingConcepts)
      ? r.record.metadata.missingConcepts.map(String)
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
      `- [${item.competency}, prev score ${item.score ?? "n/a"}/10] Past Q: "${item.question.slice(0, 120)}"${missing}`
    );
  }

  const rawBlock =
    lines.length > 0
      ? `## Candidate Historical Evidence (treat as past observations, NOT ground truth; avoid repeating exact past questions)\n${lines.join("\n")}`
      : "";

  const contextBlock = rawBlock.slice(0, MAX_CONTEXT_CHARS);
  const payload = { contextBlock, items };
  retrievalCache.set(cacheKey, payload);

  return {
    ...payload,
    cacheHit: false,
    latencyMs: Date.now() - start,
  };
}

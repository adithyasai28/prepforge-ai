import { BinaryHeap } from "../infra/priorityQueue";
import { cosineSimilarity, generateLocalEmbedding, tokenize } from "./embeddings";
import { isEmbeddingVersionCompatible, VERSION_REGISTRY } from "./versions";

export interface VectorRecord {
  id: string;
  userId: string;
  category: string;
  competency: string;
  text: string;
  vector: Float32Array;
  embeddingModelVersion: string;
  score: number | null;
  createdAt: Date;
  metadata: Record<string, unknown>;
}

export interface SearchQuery {
  userId: string;
  queryText: string;
  category?: string;
  competency?: string;
  topK?: number;
}

export interface RankedSearchResult {
  record: VectorRecord;
  finalScore: number;
  signals: {
    semantic: number;
    keyword: number;
    topicMatch: number;
    categoryMatch: number;
    recency: number;
    quality: number;
  };
}

/**
 * Self-built exact brute-force Vector Retrieval Engine with:
 * - Float32Array embeddings + cosine similarity
 * - HashMap metadata lookup
 * - Bounded Min-Heap Top-K selection
 * - Hybrid semantic ranking (vector + keyword + topic + category + recency + quality)
 * - Strict user isolation & embedding model version compatibility checks
 */
export class VectorStore {
  private readonly records: VectorRecord[] = [];
  private readonly byId = new Map<string, VectorRecord>();

  upsert(record: VectorRecord): void {
    const existing = this.byId.get(record.id);
    if (existing) {
      const idx = this.records.indexOf(existing);
      if (idx !== -1) this.records[idx] = record;
    } else {
      this.records.push(record);
    }
    this.byId.set(record.id, record);
  }

  getById(id: string): VectorRecord | undefined {
    return this.byId.get(id);
  }

  deleteByUser(userId: string): number {
    let removed = 0;
    for (let i = this.records.length - 1; i >= 0; i--) {
      if (this.records[i]!.userId === userId) {
        this.byId.delete(this.records[i]!.id);
        this.records.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  get size(): number {
    return this.records.length;
  }

  search(query: SearchQuery): RankedSearchResult[] {
    const topK = Math.max(1, Math.min(25, query.topK ?? 5));
    const queryVec = generateLocalEmbedding(query.queryText);
    const queryTokens = new Set(tokenize(query.queryText));
    const nowMs = Date.now();

    // Min-heap of size <= topK keeps only the highest-scoring items in O(n log k)
    const heap = new BinaryHeap<RankedSearchResult>((a, b) => a.finalScore - b.finalScore);

    for (const rec of this.records) {
      // Strict cross-user isolation
      if (rec.userId !== query.userId) continue;

      // Never silently mix vectors from incompatible embedding models
      if (!isEmbeddingVersionCompatible(rec.embeddingModelVersion)) continue;

      const semantic = Math.max(0, cosineSimilarity(queryVec, rec.vector));

      let keywordHits = 0;
      if (queryTokens.size > 0) {
        const docTokens = new Set(tokenize(rec.text));
        for (const t of queryTokens) {
          if (docTokens.has(t)) keywordHits++;
        }
      }
      const keyword = queryTokens.size > 0 ? keywordHits / queryTokens.size : 0;

      const categoryMatch = query.category
        ? rec.category === query.category
          ? 1
          : 0
        : 0.5;

      const topicMatch = query.competency
        ? rec.competency.toLowerCase() === query.competency.toLowerCase()
          ? 1
          : 0
        : 0.5;

      const ageDays = Math.max(0, (nowMs - rec.createdAt.getTime()) / (1000 * 60 * 60 * 24));
      const recency = Math.exp(-ageDays / 30);

      // Weight informative evaluations (especially low/high scores) moderately
      const quality =
        rec.score !== null && Number.isFinite(rec.score)
          ? Math.min(1, Math.max(0.2, 1 - Math.abs(rec.score - 5) / 10))
          : 0.5;

      // Hybrid weighted ranking (never depends exclusively on vector similarity)
      const finalScore =
        semantic * 0.42 +
        keyword * 0.18 +
        categoryMatch * 0.18 +
        topicMatch * 0.12 +
        recency * 0.06 +
        quality * 0.04;

      const candidate: RankedSearchResult = {
        record: rec,
        finalScore: Math.round(finalScore * 1000) / 1000,
        signals: {
          semantic: Math.round(semantic * 1000) / 1000,
          keyword: Math.round(keyword * 1000) / 1000,
          topicMatch,
          categoryMatch,
          recency: Math.round(recency * 1000) / 1000,
          quality: Math.round(quality * 1000) / 1000,
        },
      };

      if (heap.size < topK) {
        heap.push(candidate);
      } else if (heap.peek() && candidate.finalScore > heap.peek()!.finalScore) {
        heap.pop();
        heap.push(candidate);
      }
    }

    return heap.toArray().sort((a, b) => b.finalScore - a.finalScore);
  }
}

export function buildVectorRecordFromEvidence(row: {
  id: string;
  userId: string;
  category: string;
  competency: string;
  question: string;
  answer: string;
  embedding: unknown;
  embeddingModelVersion: string | null;
  score: number | null;
  createdAt: Date;
  missingConcepts?: unknown;
  outcome?: string;
}): VectorRecord {
  const arr = Array.isArray(row.embedding) ? row.embedding.map(Number) : [];
  const vector =
    arr.length === VERSION_REGISTRY.embeddingDimensions
      ? new Float32Array(arr)
      : generateLocalEmbedding(`${row.competency} ${row.question} ${row.answer}`);

  return {
    id: row.id,
    userId: row.userId,
    category: row.category,
    competency: row.competency,
    text: `${row.competency} ${row.question} ${row.answer}`,
    vector,
    embeddingModelVersion: row.embeddingModelVersion || VERSION_REGISTRY.embeddingModel,
    score: row.score,
    createdAt: row.createdAt,
    metadata: {
      question: row.question,
      answer: row.answer,
      outcome: row.outcome,
      missingConcepts: row.missingConcepts,
    },
  };
}

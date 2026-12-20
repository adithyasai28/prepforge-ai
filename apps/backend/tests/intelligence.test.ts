import { describe, expect, test } from "bun:test";
import { BinaryHeap } from "../infra/priorityQueue";
import { LruTtlCache } from "../infra/lruCache";
import { cosineSimilarity, generateLocalEmbedding } from "../intelligence/embeddings";
import { VectorStore } from "../intelligence/vectorStore";
import { generateRecommendations } from "../intelligence/recommendations";
import { VERSION_REGISTRY } from "../intelligence/versions";

describe("BinaryHeap", () => {
  test("pops elements in ascending priority order", () => {
    const heap = new BinaryHeap<number>((a, b) => a - b);
    heap.push(5);
    heap.push(1);
    heap.push(4);
    heap.push(2);
    heap.push(3);

    expect(heap.size).toBe(5);
    expect(heap.peek()).toBe(1);
    expect([heap.pop(), heap.pop(), heap.pop(), heap.pop(), heap.pop()]).toEqual([1, 2, 3, 4, 5]);
    expect(heap.isEmpty()).toBe(true);
  });
});

describe("LruTtlCache", () => {
  test("evicts least recently used entry when capacity exceeded", () => {
    const cache = new LruTtlCache<string>({ capacity: 2, defaultTtlMs: 5000 });
    cache.set("a", "1");
    cache.set("b", "2");
    expect(cache.get("a")).toBe("1"); // "a" becomes MRU, "b" is now LRU
    cache.set("c", "3"); // should evict "b"

    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe("1");
    expect(cache.get("c")).toBe("3");
    expect(cache.getStats().evictions).toBe(1);
  });

  test("expires entries after TTL", async () => {
    const cache = new LruTtlCache<string>({ capacity: 4, defaultTtlMs: 120 });
    cache.set("temp", "value", 100);
    expect(cache.get("temp")).toBe("value");
    await Bun.sleep(130);
    expect(cache.get("temp")).toBeUndefined();
    expect(cache.getStats().expirations).toBeGreaterThanOrEqual(1);
  });

  test("deleteByPrefix removes only matching keys", () => {
    const cache = new LruTtlCache<number>({ capacity: 10 });
    cache.set("profile:u1:a", 1);
    cache.set("profile:u1:b", 2);
    cache.set("profile:u2:a", 3);
    expect(cache.deleteByPrefix("profile:u1")).toBe(2);
    expect(cache.get("profile:u2:a")).toBe(3);
  });
});

describe("Local Embeddings & VectorStore", () => {
  test("matches semantically related caching concepts", () => {
    const a = generateLocalEmbedding("Redis is useful because it stores frequently accessed data in memory");
    const b = generateLocalEmbedding("How would you reduce database load in a high traffic application with caching?");
    const unrelated = generateLocalEmbedding("Tell me about a conflict you resolved with a teammate");

    const simRelated = cosineSimilarity(a, b);
    const simUnrelated = cosineSimilarity(a, unrelated);
    expect(simRelated).toBeGreaterThan(simUnrelated);
    expect(simRelated).toBeGreaterThan(0.2);
  });

  test("enforces user isolation, version check, and category boost", () => {
    const store = new VectorStore();
    const now = new Date();

    store.upsert({
      id: "cs-1",
      userId: "user-1",
      category: "CS_FUNDAMENTALS",
      competency: "CS_FUNDAMENTALS",
      text: "PostgreSQL B+ tree indexing speeds up range queries",
      vector: generateLocalEmbedding("PostgreSQL B+ tree indexing speeds up range queries"),
      embeddingModelVersion: VERSION_REGISTRY.embeddingModel,
      score: 4,
      createdAt: now,
      metadata: { question: "How does indexing work?" },
    });

    store.upsert({
      id: "hr-1",
      userId: "user-1",
      category: "HR",
      competency: "HR",
      text: "I used database indexing words in a team conflict story",
      vector: generateLocalEmbedding("I used database indexing words in a team conflict story"),
      embeddingModelVersion: VERSION_REGISTRY.embeddingModel,
      score: 7,
      createdAt: now,
      metadata: { question: "Tell me about teamwork" },
    });

    // Different user must NEVER leak
    store.upsert({
      id: "other-user",
      userId: "user-2",
      category: "CS_FUNDAMENTALS",
      competency: "CS_FUNDAMENTALS",
      text: "PostgreSQL indexing secret answer",
      vector: generateLocalEmbedding("PostgreSQL indexing secret answer"),
      embeddingModelVersion: VERSION_REGISTRY.embeddingModel,
      score: 8,
      createdAt: now,
      metadata: {},
    });

    // Incompatible embedding version must be skipped
    store.upsert({
      id: "old-ver",
      userId: "user-1",
      category: "CS_FUNDAMENTALS",
      competency: "CS_FUNDAMENTALS",
      text: "PostgreSQL indexing old embedding",
      vector: generateLocalEmbedding("PostgreSQL indexing old embedding"),
      embeddingModelVersion: "incompatible-v0",
      score: 5,
      createdAt: now,
      metadata: {},
    });

    const results = store.search({
      userId: "user-1",
      queryText: "Explain database indexing and query optimization",
      category: "CS_FUNDAMENTALS",
      competency: "CS_FUNDAMENTALS",
      topK: 3,
    });

    expect(results.every((r) => r.record.userId === "user-1")).toBe(true);
    expect(results.some((r) => r.record.id === "old-ver")).toBe(false);
    expect(results[0]?.record.id).toBe("cs-1");
  });
});

describe("Recommendation Engine", () => {
  test("ranks repeated weak competencies ahead of strong ones with explanations", () => {
    const recs = generateRecommendations(
      [
        {
          competency: "DSA",
          category: "DSA",
          score: 3.5,
          previousScore: 4.0,
          attempts: 3,
          failedAttempts: 2,
          confidence: 0.65,
          weakConcepts: ["Dynamic Programming"],
          lastPracticedAt: new Date(Date.now() - 10 * 86400_000),
        },
        {
          competency: "HR",
          category: "HR",
          score: 8.8,
          previousScore: 8.0,
          attempts: 3,
          failedAttempts: 0,
          confidence: 0.65,
          weakConcepts: [],
          lastPracticedAt: new Date(),
        },
      ],
      "INTERMEDIATE"
    );

    expect(recs.length).toBe(1);
    expect(recs[0]?.competency).toBe("DSA");
    expect(recs[0]?.topic).toBe("Dynamic Programming");
    expect(recs[0]?.suggestedDifficulty).toBe("BEGINNER");
    expect(recs[0]?.reason).toContain("low-scoring attempts");
  });
});

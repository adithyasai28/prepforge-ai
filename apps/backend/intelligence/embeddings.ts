import { VERSION_REGISTRY } from "./versions";

const DIM = VERSION_REGISTRY.embeddingDimensions;

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
  "with", "by", "from", "as", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would", "could", "should",
  "may", "might", "that", "this", "these", "those", "it", "its", "they", "them",
  "their", "i", "we", "you", "your", "my", "our", "me", "us", "about", "into",
  "can", "how", "what", "why", "when", "where", "which", "who",
]);

/**
 * Lightweight domain synonym expansion so semantically related engineering terms
 * share vector dimensions without calling any paid embedding API.
 */
const CONCEPT_GROUPS: Record<string, string[]> = {
  caching: ["cache", "caching", "redis", "memcached", "ttl", "lru", "eviction", "memory", "inmemory", "hotspot", "frequently", "accessed", "database", "load", "traffic"],
  database: ["db", "dbms", "sql", "postgres", "postgresql", "mysql", "nosql", "query", "schema", "table", "acid", "transaction", "isolation", "database", "load"],
  indexing: ["index", "btree", "bplus", "scan", "lookup", "latency", "slowquery", "explain"],
  scaling: ["scale", "sharding", "partition", "replica", "replication", "loadbalancer", "horizontal", "throughput", "traffic", "highload"],
  concurrency: ["thread", "process", "mutex", "semaphore", "lock", "deadlock", "race", "synchronization", "contextswitch", "async"],
  networking: ["tcp", "udp", "http", "https", "tls", "dns", "websocket", "rest", "latency", "congestion", "handshake", "cdn"],
  algorithms: ["array", "string", "tree", "bst", "graph", "heap", "stack", "queue", "hashmap", "dp", "dynamic", "greedy", "twopointers", "slidingwindow", "binarysearch", "complexity", "bigo"],
  behavioural: ["star", "conflict", "leadership", "ownership", "team", "pressure", "failure", "feedback", "deadline", "disagree", "stakeholder"],
  oop: ["class", "object", "inheritance", "polymorphism", "encapsulation", "abstraction", "solid", "interface", "composition"],
};

const TERM_TO_CONCEPT = new Map<string, string>();
for (const [concept, terms] of Object.entries(CONCEPT_GROUPS)) {
  for (const t of terms) TERM_TO_CONCEPT.set(t, concept);
}

/** FNV-1a 32-bit hash for deterministic feature hashing */
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9+#\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

/**
 * Generates a deterministic, L2-normalized Float32Array embedding locally in <1ms.
 * Uses signed feature hashing (unigrams + bigrams + character 4-grams + CS concept expansion).
 */
export function generateLocalEmbedding(text: string): Float32Array {
  const vec = new Float32Array(DIM);
  const tokens = tokenize(text);
  if (tokens.length === 0) return vec;

  const addFeature = (feature: string, weight: number) => {
    const h = fnv1a(feature);
    const idx = h % DIM;
    const sign = (h & 0x80000000) !== 0 ? -1 : 1;
    vec[idx] = (vec[idx] ?? 0) + sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    addFeature(`u:${tok}`, 1.0);

    // Concept bucket bridges semantic synonyms (e.g. "Redis" <-> "reduce database load")
    const concept = TERM_TO_CONCEPT.get(tok);
    if (concept) {
      addFeature(`c:${concept}`, 1.8);
    }

    // Word bigram
    if (i + 1 < tokens.length) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 0.7);
    }

    // Character 4-grams handle plurals/stems (e.g. "indexing" <-> "index")
    if (tok.length >= 4) {
      for (let j = 0; j <= Math.min(tok.length - 4, 8); j++) {
        addFeature(`g:${tok.slice(j, j + 4)}`, 0.25);
      }
    }
  }

  // L2 normalize so cosine similarity is a simple dot product
  let normSq = 0;
  for (let i = 0; i < DIM; i++) {
    const v = vec[i]!;
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < DIM; i++) {
      vec[i] = vec[i]! / norm;
    }
  }

  return vec;
}

export function cosineSimilarity(a: Float32Array | number[], b: Float32Array | number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i]!;
    const vb = b[i]!;
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

export function toNumberArray(vec: Float32Array): number[] {
  return Array.from(vec, (v) => Math.round(v * 10000) / 10000);
}

/**
 * Process-local LRU + TTL Cache implemented with:
 * - HashMap (Map) for O(1) key -> node lookup
 * - Doubly Linked List with sentinel head/tail for O(1) LRU ordering
 * - Timestamp-based TTL expiration + bounded capacity eviction
 */

interface CacheNode<V> {
  key: string;
  value: V;
  expiresAt: number;
  prev: CacheNode<V> | null;
  next: CacheNode<V> | null;
}

export interface CacheStats {
  size: number;
  capacity: number;
  hits: number;
  misses: number;
  evictions: number;
  expirations: number;
  hitRate: number;
}

export class LruTtlCache<V = unknown> {
  private readonly map = new Map<string, CacheNode<V>>();
  private readonly head: CacheNode<V>; // MRU sentinel
  private readonly tail: CacheNode<V>; // LRU sentinel
  private readonly capacity: number;
  private readonly defaultTtlMs: number;

  private hits = 0;
  private misses = 0;
  private evictions = 0;
  private expirations = 0;

  constructor(options?: { capacity?: number; defaultTtlMs?: number }) {
    this.capacity = Math.max(1, options?.capacity ?? 256);
    this.defaultTtlMs = Math.max(100, options?.defaultTtlMs ?? 60_000);

    this.head = { key: "", value: undefined as V, expiresAt: Infinity, prev: null, next: null };
    this.tail = { key: "", value: undefined as V, expiresAt: Infinity, prev: this.head, next: null };
    this.head.next = this.tail;
  }

  get(key: string): V | undefined {
    const node = this.map.get(key);
    if (!node) {
      this.misses++;
      return undefined;
    }

    if (Date.now() >= node.expiresAt) {
      this.removeNode(node);
      this.map.delete(key);
      this.expirations++;
      this.misses++;
      return undefined;
    }

    this.moveToFront(node);
    this.hits++;
    return node.value;
  }

  set(key: string, value: V, ttlMs?: number): void {
    const expiresAt = Date.now() + Math.max(1, ttlMs ?? this.defaultTtlMs);
    const existing = this.map.get(key);

    if (existing) {
      existing.value = value;
      existing.expiresAt = expiresAt;
      this.moveToFront(existing);
      return;
    }

    this.pruneExpired(4);

    if (this.map.size >= this.capacity) {
      const lru = this.tail.prev;
      if (lru && lru !== this.head) {
        this.removeNode(lru);
        this.map.delete(lru.key);
        this.evictions++;
      }
    }

    const node: CacheNode<V> = { key, value, expiresAt, prev: null, next: null };
    this.map.set(key, node);
    this.insertFront(node);
  }

  delete(key: string): boolean {
    const node = this.map.get(key);
    if (!node) return false;
    this.removeNode(node);
    this.map.delete(key);
    return true;
  }

  deleteByPrefix(prefix: string): number {
    let removed = 0;
    for (const key of [...this.map.keys()]) {
      if (key.startsWith(prefix)) {
        this.delete(key);
        removed++;
      }
    }
    return removed;
  }

  clear(): void {
    this.map.clear();
    this.head.next = this.tail;
    this.tail.prev = this.head;
  }

  getStats(): CacheStats {
    this.pruneExpired();
    const total = this.hits + this.misses;
    return {
      size: this.map.size,
      capacity: this.capacity,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      expirations: this.expirations,
      hitRate: total > 0 ? Math.round((this.hits / total) * 1000) / 1000 : 0,
    };
  }

  private pruneExpired(limit = Infinity): void {
    const now = Date.now();
    let count = 0;
    let cur = this.tail.prev;
    while (cur && cur !== this.head && count < limit) {
      const prev = cur.prev;
      if (now >= cur.expiresAt) {
        this.removeNode(cur);
        this.map.delete(cur.key);
        this.expirations++;
        count++;
      }
      cur = prev;
    }
  }

  private insertFront(node: CacheNode<V>): void {
    const first = this.head.next!;
    node.prev = this.head;
    node.next = first;
    this.head.next = node;
    first.prev = node;
  }

  private removeNode(node: CacheNode<V>): void {
    if (node.prev) node.prev.next = node.next;
    if (node.next) node.next.prev = node.prev;
    node.prev = null;
    node.next = null;
  }

  private moveToFront(node: CacheNode<V>): void {
    this.removeNode(node);
    this.insertFront(node);
  }
}

/** Shared bounded caches for frequently read intelligence & retrieval data */
export const profileCache = new LruTtlCache<unknown>({ capacity: 200, defaultTtlMs: 60_000 });
export const retrievalCache = new LruTtlCache<unknown>({ capacity: 300, defaultTtlMs: 45_000 });
export const metadataCache = new LruTtlCache<unknown>({ capacity: 100, defaultTtlMs: 300_000 });

export function invalidateUserCaches(userId: string): void {
  profileCache.deleteByPrefix(`profile:${userId}`);
  retrievalCache.deleteByPrefix(`rag:${userId}`);
}

import { prisma } from "../db";
import { BinaryHeap } from "./priorityQueue";

export type FailureKind = "TEMPORARY" | "PERMANENT";

export class PermanentJobError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentJobError";
  }
}

interface QueuedEntry {
  id: string;
  priority: number; // lower number = higher priority
  nextRunAtMs: number;
  enqueuedAtMs: number;
}

export type JobHandler<TPayload = any, TResult = any> = (
  payload: TPayload,
  jobId: string
) => Promise<TResult>;

export interface JobQueueStats {
  pendingInHeap: number;
  activeWorkers: number;
  concurrency: number;
  processedCount: number;
  failedCount: number;
  deadLetterCount: number;
  avgWaitMs: number;
  avgExecMs: number;
  running: boolean;
}

function classifyFailure(err: unknown): FailureKind {
  if (err instanceof PermanentJobError) return "PERMANENT";
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  if (
    msg.includes("invalid") ||
    msg.includes("not found") ||
    msg.includes("validation") ||
    msg.includes("malformed") ||
    msg.includes("syntax")
  ) {
    return "PERMANENT";
  }
  return "TEMPORARY";
}

/**
 * Self-built Persistent Background Job Queue:
 * - Binary Min-Heap priority queue (lower priority number runs first)
 * - HashMap for O(1) active/pending lookup
 * - PostgreSQL persistence for restart recovery & dead-letter tracking
 * - Controlled worker concurrency + exponential backoff retries
 */
export class BackgroundJobQueue {
  private readonly handlers = new Map<string, JobHandler>();
  private readonly heap = new BinaryHeap<QueuedEntry>((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.nextRunAtMs !== b.nextRunAtMs) return a.nextRunAtMs - b.nextRunAtMs;
    return a.enqueuedAtMs - b.enqueuedAtMs;
  });
  private readonly knownIds = new Set<string>();
  private readonly activeIds = new Set<string>();

  private readonly concurrency: number;
  private readonly baseBackoffMs: number;
  private readonly maxQueueSize: number;

  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private polling = false;
  private shuttingDown = false;

  private processedCount = 0;
  private failedCount = 0;
  private deadLetterCount = 0;
  private totalWaitMs = 0;
  private totalExecMs = 0;

  constructor(options?: {
    concurrency?: number;
    baseBackoffMs?: number;
    maxQueueSize?: number;
  }) {
    this.concurrency = Math.max(1, options?.concurrency ?? 2);
    this.baseBackoffMs = Math.max(100, options?.baseBackoffMs ?? 1000);
    this.maxQueueSize = Math.max(10, options?.maxQueueSize ?? 500);
  }

  registerHandler<TPayload = any, TResult = any>(
    type: string,
    handler: JobHandler<TPayload, TResult>
  ): void {
    this.handlers.set(type, handler as JobHandler);
  }

  async enqueue<TPayload extends Record<string, any>>(params: {
    type: string;
    payload: TPayload;
    idempotencyKey: string;
    priority?: number;
    maxRetries?: number;
  }): Promise<{ id: string; status: string; deduplicated: boolean }> {
    const id = crypto.randomUUID();
    const job = await prisma.backgroundJob.upsert({
      where: { idempotencyKey: params.idempotencyKey },
      create: { ...params, id, payload: params.payload as any },
      update: { idempotencyKey: params.idempotencyKey },
    });
    if (job.id !== id) return { id: job.id, status: job.status, deduplicated: true };

    this.pushToHeap({
      id: job.id,
      priority: job.priority,
      nextRunAtMs: job.nextRunAt.getTime(),
      enqueuedAtMs: job.createdAt.getTime(),
    });

    if (this.running) void this.drain();
    return { id: job.id, status: job.status, deduplicated: false };
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.shuttingDown = false;
    // A temporary database outage at boot must not disable future polling.
    await this.recoverFromDatabase().catch(err => console.error("[JobQueue] Startup recovery failed", err));
    this.timer = setInterval(() => {
      void this.recoverFromDatabase().catch(err => console.error("[JobQueue] Poll failed", err));
      void this.drain();
    }, 1000);
  }

  async stop(): Promise<void> {
    this.shuttingDown = true;
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const deadline = Date.now() + 5000;
    while (this.activeIds.size > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  async recoverFromDatabase(): Promise<number> {
    if (this.polling) return 0;
    this.polling = true;
    try {
      const stale = { status: "RUNNING" as const, updatedAt: { lt: new Date(Date.now() - 60000) } };
      await prisma.backgroundJob.updateMany({
        where: { ...stale, attempts: { gte: prisma.backgroundJob.fields.maxRetries } },
        data: { status: "DEAD_LETTER", leaseToken: null, lastError: "Worker lease expired" },
      });
      await prisma.backgroundJob.updateMany({
        where: stale, data: { status: "PENDING", leaseToken: null },
      });
      const pending = await prisma.backgroundJob.findMany({
        where: { status: "PENDING", nextRunAt: { lte: new Date() } },
        orderBy: [{ priority: "asc" }, { nextRunAt: "asc" }],
        take: this.maxQueueSize,
        select: { id: true, priority: true, nextRunAt: true, createdAt: true },
      });
      const before = this.heap.size;
      for (const job of pending) {
        if (!this.activeIds.has(job.id)) this.pushToHeap({
          id: job.id, priority: job.priority,
          nextRunAtMs: job.nextRunAt.getTime(), enqueuedAtMs: job.createdAt.getTime(),
        });
      }
      const loaded = this.heap.size - before;
      if (this.running) void this.drain();
      return loaded;
    } finally {
      this.polling = false;
    }
  }

  async retryDeadLetterJob(jobId: string): Promise<boolean> {
    const [updated] = await prisma.backgroundJob.updateManyAndReturn({
      where: { id: jobId, status: { in: ["DEAD_LETTER", "FAILED"] } },
      data: { status: "PENDING", attempts: 0, leaseToken: null, lastError: null, failureKind: null, nextRunAt: new Date() },
    });
    if (!updated) return false;

    this.pushToHeap({
      id: updated.id,
      priority: updated.priority,
      nextRunAtMs: updated.nextRunAt.getTime(),
      enqueuedAtMs: Date.now(),
    });
    if (this.running) void this.drain();
    return true;
  }

  getStats(): JobQueueStats {
    return {
      pendingInHeap: this.heap.size,
      activeWorkers: this.activeIds.size,
      concurrency: this.concurrency,
      processedCount: this.processedCount,
      failedCount: this.failedCount,
      deadLetterCount: this.deadLetterCount,
      avgWaitMs: this.processedCount > 0 ? Math.round(this.totalWaitMs / this.processedCount) : 0,
      avgExecMs: this.processedCount > 0 ? Math.round(this.totalExecMs / this.processedCount) : 0,
      running: this.running,
    };
  }

  private pushToHeap(entry: QueuedEntry): void {
    // Keep delayed retries in PostgreSQL until due so they cannot block ready work.
    if (entry.nextRunAtMs > Date.now() || this.knownIds.has(entry.id) || this.heap.size >= this.maxQueueSize) return;
    this.knownIds.add(entry.id);
    this.heap.push(entry);
  }

  private async drain(): Promise<void> {
    if (this.shuttingDown) return;
    const now = Date.now();

    while (this.activeIds.size < this.concurrency && !this.heap.isEmpty()) {
      const top = this.heap.peek();
      if (!top || top.nextRunAtMs > now) break;

      const entry = this.heap.pop()!;
      this.knownIds.delete(entry.id);
      this.activeIds.add(entry.id);
      void this.executeJob(entry).catch(err => console.error("[JobQueue] Persistence failed", err));
    }
  }

  private async executeJob(entry: QueuedEntry): Promise<void> {
    const startMs = Date.now();
    const leaseToken = crypto.randomUUID();
    const owner = { id: entry.id, status: "RUNNING" as const, leaseToken };
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    try {
      const [job] = await prisma.backgroundJob.updateManyAndReturn({
        where: { id: entry.id, status: "PENDING", nextRunAt: { lte: new Date() } },
        data: { status: "RUNNING", attempts: { increment: 1 }, startedAt: new Date(), leaseToken },
      });
      if (!job) return;
      heartbeat = setInterval(() => {
        void prisma.backgroundJob.updateMany({ where: owner, data: { updatedAt: new Date() } })
          .catch(err => console.error("[JobQueue] Heartbeat failed", err));
      }, 15000);
      const handler = this.handlers.get(job.type);
      if (!handler) throw new PermanentJobError("Missing job handler");

      const waitMs = Math.max(0, startMs - job.createdAt.getTime());
      const result = await handler(job.payload, job.id);
      const execMs = Date.now() - startMs;

      const finished = await prisma.backgroundJob.updateMany({
        where: owner,
        data: {
          status: "COMPLETED", leaseToken: null,
          result: (result ?? null) as any,
          lastError: null,
          failureKind: null,
          completedAt: new Date(),
        },
      });

      if (!finished.count) return;
      this.processedCount++;
      this.totalWaitMs += waitMs;
      this.totalExecMs += execMs;
    } catch (err) {
      const errorMsg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const kind = classifyFailure(err);
      this.failedCount++;

      const job = await prisma.backgroundJob.findFirst({ where: owner }).catch(() => null);
      if (job) {
        if (kind === "PERMANENT" || job.attempts >= job.maxRetries) {
          this.deadLetterCount++;
          await prisma.backgroundJob.updateMany({
            where: owner,
            data: {
              leaseToken: null,
              status: "DEAD_LETTER",
              failureKind: kind,
              lastError: errorMsg,
            },
          });
        } else {
          const backoffMs = this.baseBackoffMs * Math.pow(2, Math.max(0, job.attempts - 1));
          const nextRunAt = new Date(Date.now() + backoffMs);
          await prisma.backgroundJob.updateMany({
            where: owner,
            data: {
              leaseToken: null,
              status: "PENDING",
              failureKind: kind,
              lastError: errorMsg,
              nextRunAt,
            },
          });
        }
      }
      console.error(`[JobQueue] Job ${entry.id} failed (${kind}):`, errorMsg);
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      this.activeIds.delete(entry.id);
      if (this.running && !this.shuttingDown) {
        void this.drain();
      }
    }
  }
}

export const jobQueue = new BackgroundJobQueue({ concurrency: 2, baseBackoffMs: 1000, maxQueueSize: 500 });

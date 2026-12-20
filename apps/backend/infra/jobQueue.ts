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
    if (a.nextRunAtMs !== b.nextRunAtMs) return a.nextRunAtMs - b.nextRunAtMs;
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.enqueuedAtMs - b.enqueuedAtMs;
  });
  private readonly knownIds = new Set<string>();
  private readonly activeIds = new Set<string>();

  private readonly concurrency: number;
  private readonly baseBackoffMs: number;
  private readonly maxQueueSize: number;

  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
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
    const existing = await prisma.backgroundJob.findUnique({
      where: { idempotencyKey: params.idempotencyKey },
    });

    if (existing) {
      return { id: existing.id, status: existing.status, deduplicated: true };
    }

    if (this.heap.size >= this.maxQueueSize) {
      throw new Error("Background job queue is at bounded capacity");
    }

    const job = await prisma.backgroundJob.create({
      data: {
        type: params.type,
        payload: params.payload as any,
        priority: params.priority ?? 5,
        maxRetries: params.maxRetries ?? 3,
        idempotencyKey: params.idempotencyKey,
        status: "PENDING",
        nextRunAt: new Date(),
      },
    });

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
    await this.recoverFromDatabase();
    this.timer = setInterval(() => {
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
    // Reset jobs left RUNNING during an abrupt crash back to PENDING
    await prisma.backgroundJob.updateMany({
      where: { status: "RUNNING" },
      data: { status: "PENDING" },
    });

    const pending = await prisma.backgroundJob.findMany({
      where: { status: "PENDING" },
      orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
      take: this.maxQueueSize,
    });

    let loaded = 0;
    for (const job of pending) {
      if (!this.knownIds.has(job.id) && !this.activeIds.has(job.id)) {
        this.pushToHeap({
          id: job.id,
          priority: job.priority,
          nextRunAtMs: job.nextRunAt.getTime(),
          enqueuedAtMs: job.createdAt.getTime(),
        });
        loaded++;
      }
    }

    if (loaded > 0) {
      console.log(`[JobQueue] Recovered ${loaded} pending job(s) from PostgreSQL.`);
      void this.drain();
    }
    return loaded;
  }

  async retryDeadLetterJob(jobId: string): Promise<boolean> {
    const job = await prisma.backgroundJob.findUnique({ where: { id: jobId } });
    if (!job || (job.status !== "DEAD_LETTER" && job.status !== "FAILED")) {
      return false;
    }

    const updated = await prisma.backgroundJob.update({
      where: { id: jobId },
      data: {
        status: "PENDING",
        attempts: 0,
        lastError: null,
        failureKind: null,
        nextRunAt: new Date(),
      },
    });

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
    if (this.knownIds.has(entry.id)) return;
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
      void this.executeJob(entry);
    }
  }

  private async executeJob(entry: QueuedEntry): Promise<void> {
    const startMs = Date.now();
    try {
      const job = await prisma.backgroundJob.findUnique({ where: { id: entry.id } });
      if (!job || job.status !== "PENDING") return;

      const handler = this.handlers.get(job.type);
      if (!handler) {
        throw new PermanentJobError(`No handler registered for job type '${job.type}'`);
      }

      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "RUNNING",
          attempts: job.attempts + 1,
          startedAt: new Date(),
        },
      });

      const waitMs = Math.max(0, startMs - job.createdAt.getTime());
      const result = await handler(job.payload, job.id);
      const execMs = Date.now() - startMs;

      await prisma.backgroundJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          result: (result ?? null) as any,
          lastError: null,
          failureKind: null,
          completedAt: new Date(),
        },
      });

      this.processedCount++;
      this.totalWaitMs += waitMs;
      this.totalExecMs += execMs;
    } catch (err) {
      const errorMsg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const kind = classifyFailure(err);
      this.failedCount++;

      const job = await prisma.backgroundJob.findUnique({ where: { id: entry.id } }).catch(() => null);
      if (job) {
        if (kind === "PERMANENT" || job.attempts >= job.maxRetries) {
          this.deadLetterCount++;
          await prisma.backgroundJob.update({
            where: { id: job.id },
            data: {
              status: "DEAD_LETTER",
              failureKind: kind,
              lastError: errorMsg,
            },
          });
        } else {
          const backoffMs = this.baseBackoffMs * Math.pow(2, Math.max(0, job.attempts - 1));
          const nextRunAt = new Date(Date.now() + backoffMs);
          await prisma.backgroundJob.update({
            where: { id: job.id },
            data: {
              status: "PENDING",
              failureKind: kind,
              lastError: errorMsg,
              nextRunAt,
            },
          });
          this.pushToHeap({
            id: job.id,
            priority: job.priority,
            nextRunAtMs: nextRunAt.getTime(),
            enqueuedAtMs: job.createdAt.getTime(),
          });
        }
      }
      console.error(`[JobQueue] Job ${entry.id} failed (${kind}):`, errorMsg);
    } finally {
      this.activeIds.delete(entry.id);
      if (this.running && !this.shuttingDown) {
        void this.drain();
      }
    }
  }
}

export const jobQueue = new BackgroundJobQueue({ concurrency: 2, baseBackoffMs: 1000, maxQueueSize: 500 });

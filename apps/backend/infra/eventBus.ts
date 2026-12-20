import { prisma } from "../db";

export type EventHandler<TPayload = any> = (
  payload: TPayload,
  eventId: string
) => Promise<void> | void;

interface HandlerRegistration {
  name: string;
  fn: EventHandler;
}

/**
 * Lightweight internal Event-Driven Dispatcher with:
 * - Multiple independent async subscribers per event
 * - Per-handler failure isolation (one failing handler never blocks others)
 * - Persistent DomainEvent audit/recovery log in PostgreSQL
 */
export class EventDispatcher {
  private readonly handlers = new Map<string, HandlerRegistration[]>();

  subscribe<TPayload = any>(
    eventName: string,
    handlerName: string,
    fn: EventHandler<TPayload>
  ): void {
    const list = this.handlers.get(eventName) ?? [];
    if (list.some((h) => h.name === handlerName)) return;
    list.push({ name: handlerName, fn: fn as EventHandler });
    this.handlers.set(eventName, list);
  }

  async publish<TPayload extends Record<string, any>>(
    eventName: string,
    payload: TPayload,
    idempotencyKey: string
  ): Promise<{ eventId: string; status: string; handlerResults: Record<string, string> }> {
    const existing = await prisma.domainEvent.findUnique({ where: { idempotencyKey } });
    if (existing && existing.status === "COMPLETED") {
      return {
        eventId: existing.id,
        status: existing.status,
        handlerResults: (existing.handlerResults ?? {}) as Record<string, string>,
      };
    }

    const eventRecord = existing
      ? await prisma.domainEvent.update({
          where: { id: existing.id },
          data: { status: "PROCESSING" },
        })
      : await prisma.domainEvent.create({
          data: {
            eventName,
            payload: payload as any,
            idempotencyKey,
            status: "PROCESSING",
          },
        });

    const registrations = this.handlers.get(eventName) ?? [];
    const results: Record<string, string> = {};
    let successes = 0;
    let failures = 0;

    for (const { name, fn } of registrations) {
      try {
        await fn(payload, eventRecord.id);
        results[name] = "ok";
        successes++;
      } catch (err) {
        failures++;
        const msg = err instanceof Error ? err.message : String(err);
        results[name] = `error: ${msg.slice(0, 200)}`;
        console.error(`[EventBus] Handler '${name}' failed for ${eventName}:`, msg);
      }
    }

    const status =
      failures === 0
        ? "COMPLETED"
        : successes > 0
          ? "PARTIAL_FAILURE"
          : "FAILED";

    await prisma.domainEvent.update({
      where: { id: eventRecord.id },
      data: {
        status,
        handlerResults: results as any,
        processedAt: new Date(),
      },
    });

    return { eventId: eventRecord.id, status, handlerResults: results };
  }

  async recoverPendingEvents(): Promise<number> {
    const pending = await prisma.domainEvent.findMany({
      where: { status: { in: ["PENDING", "PROCESSING"] } },
      take: 25,
      orderBy: { createdAt: "asc" },
    });

    let recovered = 0;
    for (const ev of pending) {
      await this.publish(ev.eventName, ev.payload as Record<string, any>, ev.idempotencyKey);
      recovered++;
    }
    return recovered;
  }
}

export const eventBus = new EventDispatcher();

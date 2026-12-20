import { prisma } from "../db";

export interface IdempotentResult<T> {
  executed: boolean;
  result: T;
}

/**
 * Executes an operation at most once per unique persistent idempotency key.
 * Uses PostgreSQL `IdempotencyRecord` so duplicate retries across crashes never
 * double-update candidate profiles or evaluations.
 */
export async function runIdempotent<T>(
  key: string,
  operation: string,
  fn: () => Promise<T>
): Promise<IdempotentResult<T>> {
  const existing = await prisma.idempotencyRecord.findUnique({ where: { key } });
  if (existing?.status === "COMPLETED") {
    return { executed: false, result: existing.result as T };
  }

  await prisma.idempotencyRecord.upsert({
    where: { key },
    create: { key, operation, status: "PROCESSING" },
    update: { status: "PROCESSING" },
  });

  try {
    const result = await fn();
    await prisma.idempotencyRecord.update({
      where: { key },
      data: { status: "COMPLETED", result: result as any },
    });
    return { executed: true, result };
  } catch (err) {
    await prisma.idempotencyRecord
      .update({
        where: { key },
        data: { status: "FAILED" },
      })
      .catch(() => {});
    throw err;
  }
}

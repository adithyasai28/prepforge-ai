import { prisma } from "../db";
import type { Prisma } from "../generated/prisma/client";

// Serialize a candidate's profile changes, while unrelated candidates run concurrently.
// A crash rolls back the effects, completion marker and cache revision together.
export async function runIdempotent<T>(
  userId: string, key: string, operation: string,
  fn: (tx: Prisma.TransactionClient) => Promise<T>
) {
  return prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    if (!rows.length) return { executed: false };
    const existing = await tx.idempotencyRecord.findUnique({ where: { key } });
    if (existing?.status === "COMPLETED") return { executed: false, result: existing.result as T };

    const result = await fn(tx);
    const data = { operation, status: "COMPLETED", result: result as Prisma.InputJsonValue };
    await tx.idempotencyRecord.upsert({ where: { key }, create: { key, ...data }, update: data });
    await tx.user.update({ where: { id: userId }, data: { intelligenceRevision: { increment: 1 } } });
    return { executed: true, result };
  }, { timeout: 15000 });
}

export async function cacheRevision(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId }, select: { intelligenceRevision: true },
  });
  return user.intelligenceRevision;
}

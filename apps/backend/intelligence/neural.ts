import { resolve } from "node:path";
import { prisma } from "../db";
import { VERSION_REGISTRY } from "./versions";

const root = resolve(import.meta.dir, "../../../ml");
const python = resolve(root, ".encoder/bin/python");
const version = VERSION_REGISTRY.neuralModel;
export const encoderAvailable = () =>
  Bun.file(resolve(root, ".encoder/model_quantized.onnx")).exists();

let pending = Promise.resolve();
export function encode(texts: string[]): Promise<number[][]> {
  // Bound native memory on small machines. No user text in process arguments.
  const task = pending.then(async () => {
    const child = Bun.spawn([python, resolve(root, "encode.py")], {
      stdin: new Blob([JSON.stringify(texts)]),
      stdout: "pipe",
      stderr: "inherit",
    });
    const timeout = setTimeout(() => child.kill(), 30000);
    try {
      const output = await new Response(child.stdout).text();
      if ((await child.exited) !== 0) throw new Error("Local MiniLM failed");
      const vectors: number[][] = JSON.parse(output);
      if (
        vectors.length !== texts.length ||
        !vectors.every((v) => v.length === 384 && v.every(Number.isFinite))
      )
        throw new Error("Invalid embedding batch");
      return vectors;
    } finally {
      clearTimeout(timeout);
    }
  });
  pending = task.then(
    () => {},
    () => {},
  );
  return task;
}

export async function indexEvidence(interviewId?: string) {
  if (!(await encoderAvailable()))
    throw new Error("Run sh ml/setup-encoder.sh first");
  let indexed = 0;
  while (true) {
    const rows = await prisma.skillEvidence.findMany({
      where: {
        interviewId,
        OR: [{ neuralVersion: null }, { neuralVersion: { not: version } }],
      },
      select: {
        id: true,
        userId: true,
        question: true,
        answer: true,
        missingConcepts: true,
      },
      take: 16,
      orderBy: { id: "asc" },
    });
    if (!rows.length) return indexed;
    const vectors = await encode(
      rows.map((r) =>
        [r.question, JSON.stringify(r.missingConcepts), r.answer].join(" "),
      ),
    );
    await prisma.$transaction(async (tx) => {
      for (const [i, row] of rows.entries()) {
        await tx.$executeRaw`UPDATE "SkillEvidence" SET "neuralVector"=${JSON.stringify(vectors[i])}::vector,"neuralVersion"=${version} WHERE id=${row.id} AND "userId"=${row.userId}`;
      }
      await tx.user.updateMany({
        where: { id: { in: rows.map((r) => r.userId) } },
        data: { intelligenceRevision: { increment: 1 } },
      });
    });
    indexed += rows.length;
  }
}
if (import.meta.main) {
  try {
    console.log("Indexed", await indexEvidence(), "answers");
  } finally {
    await prisma.$disconnect();
  }
}

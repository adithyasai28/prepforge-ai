import "dotenv/config";
import fs from "fs";
import path from "path";
import { prisma } from "../db";

interface RawDsaQuestion {
  id: string;
  title: string;
  topic: string;
  difficulty: string;
  sourceUrl?: string;
  tags?: string[];
  status?: string;
}

async function seed() {
  const dataPath = path.resolve(import.meta.dir, "seed-data", "dsa-questions.json");
  const raw = fs.readFileSync(dataPath, "utf-8");
  const items: RawDsaQuestion[] = JSON.parse(raw);

  let upserted = 0;
  for (const q of items) {
    await prisma.dsaQuestion.upsert({
      where: { id: q.id },
      create: {
        id: q.id,
        title: q.title,
        topic: q.topic,
        difficulty: (q.difficulty || "easy").toLowerCase(),
        sourceUrl: q.sourceUrl || "",
        tags: Array.isArray(q.tags) ? q.tags : [],
        status: (q.status || "active").toLowerCase(),
      },
      update: {
        title: q.title,
        topic: q.topic,
        difficulty: (q.difficulty || "easy").toLowerCase(),
        sourceUrl: q.sourceUrl || "",
        tags: Array.isArray(q.tags) ? q.tags : [],
        status: (q.status || "active").toLowerCase(),
      },
    });
    upserted++;
  }

  const activeCount = await prisma.dsaQuestion.count({ where: { status: "active" } });
  const topics = await prisma.dsaQuestion.groupBy({
    by: ["topic"],
    where: { status: "active" },
    _count: { _all: true },
    orderBy: { topic: "asc" },
  });

  console.log(`Seeded ${upserted} DSA questions (${activeCount} active across ${topics.length} topics).`);
  for (const t of topics) {
    console.log(`  - ${t.topic}: ${t._count._all}`);
  }
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

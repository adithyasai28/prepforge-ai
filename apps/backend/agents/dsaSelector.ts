import { suites } from "../judge/cases";
import { prisma } from "../db";
import type { Difficulty, DsaQuestionRef } from "./types";

function mapTierToDbDifficulties(tier: Difficulty): string[] {
  if (tier === "BEGINNER") return ["easy", "medium", "hard"];
  if (tier === "INTERMEDIATE") return ["medium", "easy", "hard"];
  return ["hard", "medium", "easy"];
}

function pickOne<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

async function pickBestFromTopic(
  topic: string,
  tier: Difficulty,
  excludeIds: Set<string>,
  tested: boolean
): Promise<DsaQuestionRef | null> {
  const candidates = await prisma.dsaQuestion.findMany({
    where: {
      topic,
      status: "active",
      id: { notIn: Array.from(excludeIds), ...(tested && { in: Object.keys(suites) }) },
    },
  });

  if (candidates.length === 0) return null;

  const prefOrder = mapTierToDbDifficulties(tier);
  for (const diff of prefOrder) {
    const matching = candidates.filter((c) => c.difficulty === diff);
    if (matching.length > 0) {
      const chosen = pickOne(matching);
      return {
        id: chosen.id,
        title: chosen.title,
        topic: chosen.topic,
        difficulty: chosen.difficulty,
        sourceUrl: chosen.sourceUrl,
      };
    }
  }

  const chosen = pickOne(candidates);
  return {
    id: chosen.id,
    title: chosen.title,
    topic: chosen.topic,
    difficulty: chosen.difficulty,
    sourceUrl: chosen.sourceUrl,
  };
}

/**
 * Selects exactly 2 active DSA questions from the PostgreSQL DsaQuestion table.
 * - If 2 or more topics are selected: guarantees the 2 questions come from 2 different selected topics.
 * - If 1 topic is selected: picks 2 distinct active questions from that topic.
 * - If 0 topics are selected: picks 2 active questions from 2 different topics.
 */
export async function selectDsaQuestionsForInterview(
  selectedTopics: string[],
  tier: Difficulty,
  tested = false
): Promise<DsaQuestionRef[]> {
  const dbTopics = await prisma.dsaQuestion.groupBy({
    by: ["topic"],
    where: { status: "active", ...(tested && { id: { in: Object.keys(suites) } }) },
    orderBy: { topic: "asc" },
  });
  const availableTopics = dbTopics.map((t) => t.topic);
  if (availableTopics.length === 0) {
    throw new Error("No active DSA questions found in database. Run prisma/seed-dsa.ts first.");
  }

  // Filter selected topics case-insensitively against real DB topics
  const normalizedSelected = Array.from(
    new Set(
      selectedTopics
        .map((t) => availableTopics.find((a) => a.toLowerCase() === t.toLowerCase()))
        .filter((t): t is string => Boolean(t))
    )
  );

  const chosen: DsaQuestionRef[] = [];
  const usedIds = new Set<string>();

  if (normalizedSelected.length >= 2) {
    // Shuffle chosen topics and pick 1 question from 2 different topics
    const shuffled = [...normalizedSelected].sort(() => Math.random() - 0.5);
    for (const topic of shuffled) {
      if (chosen.length >= 2) break;
      const q = await pickBestFromTopic(topic, tier, usedIds, tested);
      if (q) {
        chosen.push(q);
        usedIds.add(q.id);
      }
    }
  } else if (normalizedSelected.length === 1) {
    const topic = normalizedSelected[0]!;
    for (let i = 0; i < 2; i++) {
      const q = await pickBestFromTopic(topic, tier, usedIds, tested);
      if (q) {
        chosen.push(q);
        usedIds.add(q.id);
      }
    }
  } else {
    // Pick 2 different topics across the DB
    const shuffled = [...availableTopics].sort(() => Math.random() - 0.5);
    for (const topic of shuffled) {
      if (chosen.length >= 2) break;
      const q = await pickBestFromTopic(topic, tier, usedIds, tested);
      if (q) {
        chosen.push(q);
        usedIds.add(q.id);
      }
    }
  }

  // Safety fallback if a topic had fewer than 2 active questions
  if (chosen.length < 2) {
    const remainingTopics = availableTopics.filter(
      (t) => !chosen.some((q) => q.topic === t)
    );
    for (const topic of remainingTopics) {
      if (chosen.length >= 2) break;
      const q = await pickBestFromTopic(topic, tier, usedIds, tested);
      if (q) {
        chosen.push(q);
        usedIds.add(q.id);
      }
    }
  }

  if (tested && chosen.length !== 2) throw new Error("Seed the JavaScript practice questions first");
  return tested ? chosen.map(q => ({ ...q, contract: suites[q.id]!.contract })) : chosen;
}

export async function getActiveDsaTopics(tested = false): Promise<{ topic: string; count: number }[]> {
  const groups = await prisma.dsaQuestion.groupBy({
    by: ["topic"],
    where: { status: "active", ...(tested && { id: { in: Object.keys(suites) } }) },
    _count: { _all: true },
    orderBy: { topic: "asc" },
  });
  return groups.map((g) => ({ topic: g.topic, count: g._count._all }));
}

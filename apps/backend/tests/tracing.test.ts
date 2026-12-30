import { test, expect } from "bun:test";
import { mastery, prerequisites } from "../intelligence/tracing";
test("knowledge tracing follows evidence and keeps dependencies within a difficulty", () => {
  expect(mastery([8])).toBeNull();
  expect(mastery([8, 9])).toBeGreaterThan(mastery([9, 3])!);
  const target = {
    skill: "Consistent hashing",
    category: "SYSTEM_DESIGN",
    difficulty: "BEGINNER",
    mastery: null,
  };
  const path = prerequisites(target, [
    { ...target, skill: "Load balancing", difficulty: "ADVANCED", mastery: 90 },
  ]);
  expect(path.map((p) => p.skill)).toEqual(["Networking", "Load balancing"]);
  expect(path[1]?.seen).toBe(false);
  expect(path[1]?.concept).toBe("Load Balancing");
});

import { chooseGaps } from "../intelligence/adaptive";
test("a later independent success retires a past gap", () => {
  const observation = (score: number) => ({
    score,
    skill: "Caching",
    question: { message: "Explain eviction" },
  });
  expect(chooseGaps([observation(8), observation(3)])).toEqual([]);
  expect(chooseGaps([observation(3), observation(8)])).toHaveLength(1);
});

import { concepts } from "../agents/hld";

// Fixed priors until there are enough prospective outcomes to calibrate them.
export const bkt = { prior: 0.3, guess: 0.25, slip: 0.18, learn: 0.1, pass: 7 };
export function mastery(scores: number[]) {
  if (scores.length < 2) return null;
  let known = bkt.prior;
  for (const score of scores) {
    const success = score >= bkt.pass;
    const observedKnown = known * (success ? 1 - bkt.slip : bkt.slip);
    const observedNew = (1 - known) * (success ? bkt.guess : 1 - bkt.guess);
    const posterior = observedKnown / (observedKnown + observedNew);
    known = posterior + (1 - posterior) * bkt.learn;
  }
  return Math.round(known * 100);
}

const dependencies: Record<string, string[]> = {
  "cache stampede": ["Cache invalidation", "Concurrency"],
  "cache invalidation": ["Caching"],
  "distributed caching": ["Caching", "Consistent hashing"],
  "consistent hashing": ["Load balancing"],
  "load balancing": ["Networking"],
  replication: ["Transactions"],
  sharding: ["Database indexing"],
  retries: ["Idempotency", "Observability"],
  idempotency: ["Transactions"],
  resilience: ["Observability", "Retries"],
  messaging: ["Concurrency"],
  "dynamic programming": ["Recursion", "Complexity analysis"],
  graphs: ["Arrays", "Complexity analysis"],
  "binary search": ["Arrays"],
  "sliding window": ["Arrays"],
  "binary trees": ["Recursion"],
  heaps: ["Binary trees"],
  "conflict resolution": ["Collaboration"],
  leadership: ["Collaboration"],
};
const drills = new Map([...concepts].map((c) => [c.toLowerCase(), c]));
drills.set("observability", "Observability and Monitoring");
drills.set("retries", "Retry Mechanism");
export function practiceConcept(skill: string) {
  return drills.get(skill.toLowerCase()) ?? null;
}

type Trace = {
  skill: string;
  category: string;
  difficulty: string;
  mastery: number | null;
};
export function prerequisites(target: Trace, skills: Trace[]) {
  const visited = new Set([target.skill.toLowerCase()]);
  const path: {
    skill: string;
    leadsTo: string;
    mastery: number | null;
    seen: boolean;
    concept: string | null;
  }[] = [];
  function walk(node: string) {
    for (const skill of dependencies[node.toLowerCase()] ?? []) {
      if (visited.has(skill.toLowerCase())) continue;
      visited.add(skill.toLowerCase());
      walk(skill);
      const previous = skills.find(
        (s) =>
          s.category === target.category &&
          s.difficulty === target.difficulty &&
          s.skill.toLowerCase() === skill.toLowerCase(),
      );
      path.push({
        skill,
        leadsTo: node,
        mastery: previous?.mastery ?? null,
        seen: !!previous,
        concept: practiceConcept(skill),
      });
    }
  }
  walk(target.skill);
  return path;
}

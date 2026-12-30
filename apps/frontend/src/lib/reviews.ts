import type { InterviewCategory } from "./api";

export interface Card {
  id: string;
  category: InterviewCategory;
  question: string;
  answer: string;
  interviewId?: string;
  score: number | null;
  improvements?: string[];
  strengths?: string[];
}
export type Schedule = Record<
  string,
  { due: number; interval: number; last: number }
>;
export function dayNumber(date = new Date()) {
  return Math.floor(
    Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000,
  );
}
export function review(
  schedule: Schedule,
  id: string,
  day: number,
  rating: "Again" | "Hard" | "Good" | "Easy",
): Schedule {
  const prior = schedule[id]?.interval ?? 0;
  const interval =
    rating === "Again"
      ? 1
      : rating === "Hard"
        ? 2
        : Math.min(90, Math.max(1, prior) * (rating === "Good" ? 3 : 5));
  return { ...schedule, [id]: { interval, due: day + interval, last: day } };
}

const concepts: Record<string, RegExp> = {
  Caching: /cache|caching|redis|lru/i,
  Storage: /database|postgres|sql|index|storage|shard/i,
  Resilience: /fail|retry|timeout|availability|replica/i,
  Messaging: /queue|event|kafka|publish|consumer/i,
  Concurrency: /thread|concurr|lock|atomic/i,
  Complexity: /complexity|big.o|optimi/i,
  "Data structures": /array|tree|graph|heap|stack|hash/i,
  Networks: /http|network|tcp|dns|latency/i,
  Ownership: /lead|impact|conflict|team|ownership/i,
  Interfaces: /api|endpoint|contract|restful/i,
};
export function skills(card: Card) {
  const found = Object.keys(concepts).filter((name) =>
    concepts[name]!.test(card.question),
  );
  return found.length ? found : ["Other topics"];
}
export function dueCards(cards: Card[], schedule: Schedule, day: number) {
  return cards
    .filter((c) => (schedule[c.id]?.due ?? 0) <= day)
    .sort((a, b) => {
      const aDue = schedule[a.id]?.due ?? day,
        bDue = schedule[b.id]?.due ?? day;
      return aDue - bDue || (a.score ?? 6) - (b.score ?? 6);
    });
}
export const starters: Card[] = [
  [
    "SYSTEM_DESIGN",
    "What happens when a popular cache key expires?",
    "Concurrent misses can overload storage. Coalesce requests, add expiration jitter and serve stale data when safe.",
  ],
  [
    "CS_FUNDAMENTALS",
    "Why can a database index slow down writes?",
    "Writes must also update index entries. Extra I/O and page splits increase latency. Measure the read benefit against write cost.",
  ],
  [
    "DSA",
    "How would you detect a cycle in a directed graph?",
    "Track unseen, visiting and finished nodes in depth-first search. A back edge to a visiting node proves a cycle. Time is O(V + E).",
  ],
  [
    "SYSTEM_DESIGN",
    "How do you handle a duplicated queue event?",
    "Use a stable event ID and commit the deduplication marker with the effect. Acknowledge only after commit.",
  ],
  [
    "HR",
    "Describe a disagreement with a teammate and its impact.",
    "Explain the decision, the other view, evidence you gathered together and the outcome. Use a real example.",
  ],
  [
    "CS_FUNDAMENTALS",
    "When is an HTTP retry unsafe?",
    "A timeout can hide a successful mutation. Use idempotency keys and bounded backoff before repeating a payment.",
  ],
  [
    "DSA",
    "How would you find the largest k values in a stream?",
    "Keep a min-heap of size k. Replace its root only for larger values. Time is O(n log k) with O(k) memory.",
  ],
].map(([category, question, answer], i) => ({
  category: category as InterviewCategory,
  question: question!,
  answer: answer!,
  score: null,
  id: "starter-" + i,
}));

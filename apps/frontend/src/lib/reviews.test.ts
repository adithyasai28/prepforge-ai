import { expect, test } from "bun:test";
import { dayNumber, dueCards, review, skills, starters } from "./reviews";
test("FSRS remembers successful recall and shortens review after a lapse", () => {
  const card = starters[0]!;
  const first = review({}, card.id, 10, "Good");
  expect(dueCards([card], first, 12)).toHaveLength(0);
  expect(dueCards([card], first, 13)).toHaveLength(1);
  const second = review(first, card.id, 13, "Good");
  const next = second[card.id]!;
  expect(next.interval).toBeGreaterThan(first[card.id]!.interval);
  expect(next.fsrs?.reps).toBe(2);
  const lapse = review(second, card.id, next.due, "Again")[card.id]!;
  expect(lapse.fsrs?.lapses).toBe(1);
  expect(lapse.interval).toBeLessThan(next.interval);
  expect(review(second, card.id, 13, "Easy")).toBe(second);
  const legacy = review(
    { old: { last: 4, interval: 5, due: 9 } },
    "old",
    9,
    "Easy",
  );
  expect(legacy.old?.fsrs?.reps).toBe(2);
  expect(skills(card)).toContain("Caching");
  expect(
    dayNumber(new Date(2026, 2, 9)) - dayNumber(new Date(2026, 2, 8)),
  ).toBe(1);
});

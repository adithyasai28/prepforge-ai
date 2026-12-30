import { expect, test } from "bun:test";
import { dayNumber, dueCards, review, skills, starters } from "./reviews";
test("review intervals expand and reset on a miss", () => {
  const card = starters[0]!;
  const first = review({}, card.id, 10, "Good");
  expect(dueCards([card], first, 12)).toHaveLength(0);
  expect(dueCards([card], first, 13)).toHaveLength(1);
  const second = review(first, card.id, 13, "Good");
  expect(second[card.id]?.due).toBe(22);
  expect(review(second, card.id, 22, "Again")[card.id]?.due).toBe(23);
  expect(skills(card)).toContain("Caching");
  expect(
    dayNumber(new Date(2026, 2, 9)) - dayNumber(new Date(2026, 2, 8)),
  ).toBe(1);
});

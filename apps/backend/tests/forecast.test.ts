import { test, expect } from "bun:test";
import { forecast } from "../intelligence/forecast";
function row(i: number, score: number, key = "cache") {
  return {
    key,
    score,
    prompt: String(i),
    interviewId: String(i),
    createdAt: new Date(i * 1000),
    drillOpenedAt: null,
  };
}
test("only count the first new independent question in a later session for an opened drill", () => {
  const { report } = forecast([
    { ...row(0, 4), drillOpenedAt: new Date(1500) },
    row(1, 6),
    { ...row(2, 10), prompt: "0" },
    row(3, 10, "cache-hard"),
    { ...row(4, 10), interviewId: "0" },
    row(5, 6),
    row(6, 9),
  ]);
  expect(report).toMatchObject({
    examples: 3,
    opened: 1,
    assessed: 1,
    improved: 1,
    recovered: 0,
    active: false,
  });
});
test("consistent skill differences beat the historical rate on later sessions", () => {
  const { report, probabilities } = forecast(
    Array.from({ length: 52 }, (_, i) =>
      i % 2 ? row(i, 9, "queues") : row(i, 2),
    ),
    52000,
  );
  expect(report.active).toBe(true);
  expect(report.brier!).toBeLessThan(report.baseline!);
  expect(probabilities.get("queues")!).toBeGreaterThan(
    probabilities.get("cache")!,
  );
});
test("withhold when scores reverse in the holdout or training has only passes", () => {
  const rows = Array.from({ length: 52 }, (_, i) =>
    row(i, 9, i % 2 ? "queues" : "cache"),
  );
  expect(forecast(rows).report.active).toBe(false);
  const result = forecast(
    rows.map((r, i) => ({ ...r, score: Boolean(i % 2) === i < 42 ? 9 : 2 })),
  );
  expect(result.report.brier!).toBeGreaterThan(result.report.baseline!);
  expect(result.probabilities.size).toBe(0);
});

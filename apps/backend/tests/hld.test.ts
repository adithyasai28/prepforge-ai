import { test, expect } from "bun:test";
import {
  catalog,
  focusSchema,
  stageInstruction,
  designState,
  drawingSchema,
} from "../agents/hld";

test("all roadmap entries and design problems are selectable", () => {
  expect(catalog.sections).toHaveLength(20);
  const entries = catalog.sections.flatMap((s) => [
    ...s.topics,
    ...(s.groups ?? []).flatMap((g) => g.topics),
  ]);
  expect(entries).toHaveLength(463);
  for (const topic of entries)
    expect(focusSchema.safeParse({ concepts: [topic] }).success).toBe(true);
  for (const problem of catalog.problems)
    expect(focusSchema.safeParse({ problem, concepts: [] }).success).toBe(true);
  expect(focusSchema.safeParse({ concepts: [] }).success).toBe(false);
  expect(
    focusSchema.safeParse({ problem: "arbitrary input", concepts: [] }).success,
  ).toBe(false);
});
test("hints stay on the same stage and concept-only sessions have their own stages", () => {
  const config = { hld: { concepts: ["HTTP/3", "WebSockets"] } };
  expect(designState(config).stages[0]).toBe("Explain");
  expect(stageInstruction(config, 1, "HINT")).toContain("HTTP/3");
  expect(stageInstruction(config, 1, "ANSWER")).toContain("WebSockets");
  expect(stageInstruction(config, 5, "ANSWER")).toContain("Wrap up");
});
test("drawings reject dangling, duplicate and self edges", () => {
  const n = { kind: "box", x: 100, y: 150, id: 1, label: "Gateway" };
  const nodes = [n, { ...n, id: 2 }];
  for (const edges of [
    [[1, 3]],
    [
      [1, 2],
      [1, 2],
    ],
    [[1, 1]],
  ])
    expect(drawingSchema.safeParse({ nodes, edges }).success).toBe(false);
  expect(
    drawingSchema.safeParse({
      nodes,
      edges: [
        [1, 2],
        [2, 1],
      ],
    }).success,
  ).toBe(true);
});

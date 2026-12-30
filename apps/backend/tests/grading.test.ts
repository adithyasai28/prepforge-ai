import { expect, test } from "bun:test";
import { githubAgent } from "../agents/github.agent";
import { parseGithubResult } from "../result";
import { readAnswerScores } from "../agents/answerScores";
import { runCases } from "../judge/run";
import { suites } from "../judge/cases";
import questions from "../prisma/seed-data/dsa-questions.json";

test("GitHub grading uses independent dimensions and rejects missing grades", () => {
  const dimensionScores = Object.fromEntries(githubAgent.rubric.map((d, i) =>
    [d.key, { score: [10, 8, 6, 0][i], comment: d.label }]));
  const result = { dimensionScores, answerScores: [], feedback: "Good", strengths: [],
    weaknesses: [], missingConcepts: [], suggestedImprovements: [], topicsToRevise: [] };
  expect(parseGithubResult(result, githubAgent.rubric, []).overallScore).toBe(7);
  delete dimensionScores.communication;
  expect(() => parseGithubResult(result, githubAgent.rubric, [])).toThrow();
});

test("only valid answer grades are accepted", () => {
  const grades = [0, 1, 1, 2, 3, 4, 9].map(turn => ({ turn, score: turn === 4 ? 11 : 3, comment: "Explain why" }));
  const user = { type: "User", message: "A", createdAt: new Date() } as const;
  expect(readAnswerScores(grades, [
    { ...user, type: "Assistant" }, user, { ...user, action: "HINT" },
    { ...user, action: "SKIP" }, user,
  ])).toEqual([grades[1]!]);
});

test("all test suites map to active problems", () => {
  for (const id of Object.keys(suites)) expect(questions.some(q => q.id === id && q.status === "active")).toBe(true);
});

test("sandbox grades values, isolates host APIs and stops infinite loops", async () => {
  const run = (code: string) => runCases("dsa_0062", code);
  expect((await run("const solve = a => Math.max(...a)")).passed).toBe(4);
  const wrong = await run("function solve(){return 0}");
  expect(wrong.passed).toBe(1);
  expect(wrong.example).toContain("should return 9");
  expect((await run("function solve(){return process.env}")).errors).toBe(4);
  expect((await run("function solve(){while(true){}}")).errors).toBe(4);
});

test("TypeScript strips types but retains the sandbox boundary", async () => {
  expect((await runCases("dsa_0209","const solve = (n: number): number => n.toString(2).split('1').length - 1", "TypeScript")).passed).toBe(5);
  expect((await runCases("dsa_0216","function solve(): number {return Bun.version}", "TypeScript")).errors).toBe(4);
});

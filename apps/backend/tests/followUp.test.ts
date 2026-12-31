import { test, expect } from "bun:test";
import { parseTurn } from "../agents/followUp";
import { adaptiveDive } from "../intelligence/adaptive";
import type { AgentContext } from "../agents/types";
const ctx: AgentContext = {
  category: "CS_FUNDAMENTALS",
  config: {},
  interviewId: "test",
  experienceYears: 4,
  seniorityTitle: "SDE 2",
  seniorityGuidance: "",
  skillPolicy: "",
  currentQuestionIndex: 1,
  maxQuestions: 5,
  difficulty: "INTERMEDIATE",
};

test("one probe stays on the same question and drops filler praise", () => {
  const question = "How would you relate orders to products?";
  for (const raw of [
    "[PROBE] " + question,
    "Good start, let's dive deeper. " + question + " What about keys?",
  ]) {
    expect(parseTurn(raw, ctx, "ANSWER")).toEqual({
      reply: question,
      followUp: true,
      increment: 0,
    });
  }
  expect(
    parseTurn("Which storage engine would you pick?", ctx, "ANSWER").increment,
  ).toBe(1);
  expect(parseTurn("Can you expand on that?", ctx, "HINT").followUp).toBe(
    false,
  );
  expect(parseTurn("[PROBE] How does this work?", ctx, "SKIP").increment).toBe(
    1,
  );
  expect(
    parseTurn(
      "[PROBE] How does this work?",
      { ...ctx, config: { probes: 2 } },
      "ANSWER",
    ).followUp,
  ).toBe(false);
});
test("avoid handing out the approach or repeating a probe", () => {
  const dsa = {
    ...ctx,
    category: "DSA" as const,
    config: {
      probes: 1,
      lastProbe:
        "How would using a map help you find the square root of a number?",
    },
  };
  expect(
    parseTurn(
      "[PROBE] How does using a map help you find the square root of a number?",
      dsa,
      "ANSWER",
    ).followUp,
  ).toBe(false);
  expect(
    parseTurn("[PROBE] You should use a map, why?", dsa, "ANSWER").followUp,
  ).toBe(false);
});
test("retest a capacity gap in the estimate stage with a different question", () => {
  const config = {
    hld: { problem: "URL Shortener", concepts: [] },
    gaps: [
      {
        skill: "Capacity estimation",
        previous: "How would you estimate peak traffic?",
      },
    ],
  };
  const design = { ...ctx, category: "SYSTEM_DESIGN" as const, config };
  const next = adaptiveDive(design, [])!;
  expect(next.question).toContain("URL Shortener");
  expect(next.question).not.toBe(config.gaps[0]!.previous);
  expect(
    adaptiveDive({ ...design, config: { ...config, gaps: [] } }, [])?.question,
  ).not.toBe(next.question);
  expect(
    adaptiveDive({ ...design, currentQuestionIndex: 2 }, []),
  ).toBeUndefined();
});

test("an untagged probe asks for one detail without the filler", () => {
  const turn = parseTurn(
    "Good start, let's dive deeper. How would you connect a payment to an order? What happens next?",
    ctx,
    "ANSWER",
  );
  expect(turn.reply).toBe("How would you connect a payment to an order?");
  expect(turn.followUp).toBe(true);
  expect(
    parseTurn(
      "[PROBE] Can you say more?",
      { ...ctx, config: { probes: 2 } },
      "ANSWER",
    ).increment,
  ).toBe(1);
});

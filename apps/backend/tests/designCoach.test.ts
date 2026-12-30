import { expect, test } from "bun:test";
import { decide, reviewDesign, reconcile } from "../agents/designCoach";
import { gradingTranscript } from "../agents/answerScores";
import {
  speechSchema,
  type AgentContext,
  type StructuredEvaluation,
  type TurnMessage,
} from "../agents/types";

const ctx: AgentContext = {
  interviewId: "test",
  category: "SYSTEM_DESIGN",
  experienceYears: 3,
  seniorityTitle: "Intermediate",
  seniorityGuidance: "",
  skillPolicy: "",
  difficulty: "INTERMEDIATE",
  currentQuestionIndex: 5,
  maxQuestions: 5,
  config: {},
};
const ask = (message: string): TurnMessage => ({
  message,
  type: "Assistant",
  createdAt: new Date(),
});
const user = (review: TurnMessage["review"]): TurnMessage => ({
  type: "User",
  message: "answer",
  action: "ANSWER",
  createdAt: new Date(),
  review,
});
const good = {
  verdict: "explained",
  score: 9,
  comment: "Shows the path",
  quote: "I hash the user ID",
  missing: [],
  flow: "Clear decision then example.",
  probe: "What key would you choose?",
  next: "Which failure would you handle first?",
};
const evaluation: StructuredEvaluation = {
  overallScore: 9,
  answerScores: [{ turn: 1, score: 9, comment: "Great" }],
  dimensions: [
    { key: "test", label: "test", score: 9, weight: 100, comment: "Great" },
  ],
  feedback: "Great",
  strengths: ["Excellent"],
  weaknesses: [],
  missingConcepts: [],
  suggestedImprovements: [],
  topicsToRevise: [],
  recommendedDifficulty: "ADVANCED",
  modelName: "test",
};

test("routing narrative does not answer a monitoring question, including after a hint", async () => {
  const reply = await reviewDesign(
    ctx,
    [
      ask(
        "How would you monitor the health and performance of your system, especially during high traffic periods? What tools or practices would you use?",
      ),
      { ...ask("Think about a failure"), action: "HINT" },
    ],
    "Whenever a request gets to the client, it will pass it down through the load balancer gateways, and then it hits the server. Then it will check for the data present in cache, then the data database, blah blah.",
  );
  expect(reply.review?.verdict).toBe("off_topic");
  expect(reply.review?.score).toBeLessThanOrEqual(2);
  expect(reply.reply).toContain("measure");
  expect(reply.reply).not.toMatch(/good|prometheus|grafana|end/i);
  expect(reply.nextQuestionIndex).toBe(5);
});

test("bare strategy prompts for the mechanism on the last question and preserves the grade", async () => {
  const q = ask(
    "How would you configure the load balancer to distribute traffic effectively among the API services? What kind of algorithm or strategy would you use?",
  );
  const turn = await reviewDesign(
    ctx,
    [q],
    "We can consider the consisting consistent hashing as an approach to handle the load balancers effectively.",
  );
  expect(turn.nextQuestionIndex).toBe(5);
  expect(turn.reply).toContain("route one incoming request");
  expect(turn.reply).not.toMatch(/fantastic|hotspot|click|great/i);
  const history = [q, user(turn.review)];
  const weak = reconcile(evaluation, history);
  expect(weak.overallScore).toBe(3);
  expect(weak.answerScores?.[0]?.score).toBe(3);
  expect(weak.missingConcepts).toHaveLength(1);
  const corrected = decide(
    { ...ctx, config: { probes: 1 } },
    "I hash the user ID and find the next server clockwise on the ring.",
    good,
    false,
    "mock",
  );
  expect(corrected.nextQuestionIndex).toBe(6);
  expect(corrected.reply).toContain("End");
  const report = reconcile(
    { ...evaluation, missingConcepts: weak.missingConcepts },
    [...history, ask(turn.reply), user(corrected.review)],
  );
  expect(report.answerScores?.map((g) => g.score)).toEqual([3, 9]);
  expect(report.missingConcepts).toEqual([]);
});

test("no credit for control requests, malformed output or fabricated quotes", async () => {
  const q = ask("How would you scale reads?");
  const control = await reviewDesign(
    ctx,
    [q],
    "Can you ask me another question?",
  );
  expect(control.review?.score).toBeNull();
  expect(reconcile(evaluation, [q, user(control.review)]).unscored).toBe(true);
  for (const raw of [null, {}, good]) {
    const turn = decide(ctx, "Use a cache.", raw, false, "mock");
    expect(turn.review?.verdict).toBe("unverified");
    expect(turn.review?.score).toBeNull();
    expect(turn.nextQuestionIndex).toBe(5);
  }
});
test("unrelated techniques get a probe, grade caps hold and follow-ups are bounded", async () => {
  const unsupported = await reviewDesign(
    ctx,
    [ask("How would you prevent duplicate deliveries?")],
    "We can use Redis.",
  );
  expect(unsupported.review?.verdict).toBe("unsupported");
  for (const [verdict, score] of Object.entries({
    partial: 6,
    unsupported: 4,
    off_topic: 2,
  })) {
    const raw = { ...good, verdict, probe: "Great idea! Why not use Redis?" };
    const turn = decide(ctx, good.quote, raw, false, "mock");
    expect(turn.review?.score).toBe(score);
    expect(turn.reply).not.toMatch(/Great|Redis/);
    expect(
      decide({ ...ctx, config: { probes: 2 } }, good.quote, raw, false, "mock")
        .nextQuestionIndex,
    ).toBe(6);
  }
});
test("speech stats are validated and excluded from evaluation", () => {
  const speech = {
    words: 4,
    durationMs: 2300,
    pauses: 1,
    longestMs: 1600,
    provisional: true,
  };
  expect(speechSchema.safeParse(speech).success).toBe(true);
  expect(speechSchema.safeParse({ ...speech, pauses: 3 }).success).toBe(false);
  expect(gradingTranscript([{ ...user(undefined), speech }])).not.toContain(
    "pauses",
  );
});

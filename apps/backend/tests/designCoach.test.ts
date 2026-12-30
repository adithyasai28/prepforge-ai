import { expect, test } from "bun:test";
import { decide, reviewDesign, reconcile } from "../agents/designCoach";
import { failureQuestion, recoveryProbe } from "../agents/failureScenario";
import { systemDesignAgent } from "../agents/systemDesign.agent";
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

const design: AgentContext = {
  ...ctx,
  currentQuestionIndex: 4,
  config: {
    hld: { problem: "Twitter/X", concepts: [] },
    drawing: {
      nodes: ["API", "Redis", "Orders DB", "Kafka"].map((label, i) => ({
        id: i + 1,
        kind: "box",
        label,
        x: 0,
        y: i * 80,
      })),
      edges: [
        [1, 2],
        [1, 3],
        [3, 4],
      ],
    },
  },
};
const said = (message: string): TurnMessage => ({
  ...user(undefined),
  message,
});

test("policies change the fault on a real directed edge", () => {
  const previous = [
    said("I set a TTL of 30 seconds on Redis."),
    ask("Would you introduce Kafka?"),
    { ...said("Use Kafka"), action: "HINT" as const },
  ];
  const expiry = failureQuestion(
    design,
    previous,
    "We can estimate throughput later.",
  );
  expect(expiry).toContain("from API to Redis");
  expect(expiry).toContain("TTL of 30 seconds");
  expect(expiry).toContain("expire together");
  expect(expiry).not.toContain("Kafka");
  const timeout = failureQuestion(design, [], "The API retries Redis twice.");
  expect(timeout).toContain("from API to Redis");
  expect(timeout).toContain("retry policy");
  expect(failureQuestion(design, [], "I set the TTL to 30 seconds.")).toContain(
    "expire together",
  );
  const queue = failureQuestion(
    design,
    previous,
    "I partition Kafka by customer ID.",
  );
  expect(queue).toContain("from Orders DB to Kafka");
  expect(queue).toContain("one key");
});

test("current drawing wins over removed components and stale answers", () => {
  const changed = {
    ...design,
    config: {
      drawing: {
        nodes: design.config.drawing!.nodes.filter((n) => n.id !== 2),
        edges: [[3, 1] as [number, number]],
      },
    },
  };
  const question = failureQuestion(
    changed,
    [said("I use Redis as a cache.")],
    "",
  );
  expect(question).not.toContain("Redis");
  expect(question).toContain("from Orders DB to API");
  const disconnected = failureQuestion(changed, [], "I use Kafka for events.");
  expect(disconnected).toContain("At Kafka");
  expect(disconnected).not.toContain("to Kafka");
  expect(disconnected).toContain("delivered again");
  expect(
    failureQuestion(
      design,
      [said("I retry Redis twice.")],
      "I no longer retry Redis.",
    ),
  ).not.toContain("retry policy");
});

test("verbal designs and empty boards avoid fabricated connections", () => {
  expect(
    failureQuestion(ctx, [said("I keep a standby replica in PostgreSQL.")], ""),
  ).toContain("replication falls");
  expect(failureQuestion(ctx, [], "")).toContain("Peak traffic");
  expect(failureQuestion(ctx, [ask("Would you use Redis?")], "")).not.toContain(
    "Redis",
  );
  expect(failureQuestion(design, [], "I write to Orders DB.")).toContain(
    "confirmation is lost",
  );
});

test("bounded probes keep the stage open and preserve the original incident across hints", async () => {
  const prior = [
    {
      ...said("We use Cache with a TTL of 90 seconds."),
      drawing: design.config.drawing,
    },
    ask("Explain this path?"),
  ];
  const first = await reviewDesign(design, prior, "No idea");
  expect(first.nextQuestionIndex).toBe(4);
  expect(first.meta.failureScenario).toBeUndefined();
  const turn = await reviewDesign(
    { ...design, config: { ...design.config, probes: 2 } },
    prior,
    "No idea",
  );
  expect(turn.nextQuestionIndex).toBe(5);
  expect(turn.meta.failureScenario).toBe(true);
  expect(turn.reply).toContain("TTL of 90 seconds");
  const incident = { ...ask(turn.reply), failureScenario: true };
  const follow = await reviewDesign(
    ctx,
    [incident, { ...ask("Consider the symptom."), action: "HINT" }],
    "No idea",
  );
  expect(follow.reply).toBe(turn.reply);
  expect(follow.nextQuestionIndex).toBe(5);
  const finish = await reviewDesign(
    { ...ctx, config: { probes: 2 } },
    [incident],
    "No idea",
  );
  expect(finish.nextQuestionIndex).toBe(6);
  expect(finish.reply).toContain("End");
});

test("skip reaches resilience and theory sessions keep their concept stress test", async () => {
  const skipped = await systemDesignAgent.generateTurn(
    design,
    [said("Redis has a TTL of 30 seconds.")],
    "SKIP",
  );
  expect(skipped.reply).toContain("expire together");
  expect(skipped.nextQuestionIndex).toBe(5);
  const concept = await reviewDesign(
    { ...design, config: { hld: { concepts: ["Caching"] }, probes: 2 } },
    [],
    "No idea",
  );
  expect(concept.meta.failureScenario).toBeUndefined();
});

test("follow-ups stress proposed mitigations and respect negative answers", () => {
  const review = {
    stage: 5,
    score: 4,
    verdict: "partial" as const,
    comment: "Limited",
    flow: "",
    missing: [],
  };
  const probe = (text: string) => recoveryProbe("incident", text, 0, review);
  expect(probe("Retry the call")).toContain("every caller");
  expect(probe("Do not retry the call")).toBeUndefined();
  expect(probe("Use a fallback")).toContain("alternate path");
  expect(probe("Promote a standby")).toContain("thirty seconds");
  expect(probe("Use idempotency")).toContain("two copies");
});

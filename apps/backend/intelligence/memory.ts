import { forecast } from "./forecast";
import { mastery, prerequisites, practiceConcept } from "./tracing";
import { prisma } from "../db";
import type { Interview, Message, Prisma } from "../generated/prisma/client";
import { readAnswerScores } from "../agents/answerScores";
import type { InterviewConfig, TurnMessage } from "../agents/types";
import { concepts } from "../agents/hld";
import { VERSION_REGISTRY } from "./versions";

// One primary skill per question. A single grade cannot establish competence
// across every concept mentioned in a design.
const topics: [string, RegExp][] = [
  ["Consistent hashing", /\bconsistent hash(?:ing)?\b/i],
  [
    "Observability",
    /\b(monitor\w*|metrics?|observability|telemetry|tracing|alerting)\b/i,
  ],
  [
    "Cache stampede",
    /stampede|expire together|simultaneous misses|thundering herd/i,
  ],
  ["Cache invalidation", /invalidat\w*|stale cache|cache consistency/i],
  ["Retries", /\bretr(y|ies|ying)\b|every caller makes another attempt/i],
  [
    "Idempotency",
    /idempoten|dedup|delivered again|second attempt|duplicat\w* (message|event)/i,
  ],
  ["Replication", /replica|failover|standby/i],
  ["Sharding", /shard|partitioning|hot key|one key suddenly/i],
  ["Load balancing", /load balanc|round robin|distribute traffic/i],
  [
    "Capacity estimation",
    /estimate|capacity|requests per second|peak traffic/i,
  ],
  ["Caching", /\b(cache|caches|caching|redis|ttl|memcached)\b/i],
  ["Database indexing", /\b(index|indexes|indices|indexing)\b/i],
  ["Transactions", /transaction|isolation level|acid\b/i],
  [
    "Messaging",
    /\b(kafka|broker|message queue|consumer|queue worker|pubsub)\b/i,
  ],
  ["Concurrency", /concurren|deadlock|mutex|thread|race condition/i],
  ["API design", /\b(api design|endpoints?|restful)\b/i],
  ["Networking", /\b(http|tcp|udp|dns|networking|websocket)\b/i],
  ["Complexity analysis", /complexity|big[ -]?o\b/i],
  ["Dynamic programming", /dynamic programming|memoization/i],
  ["Graphs", /\b(graphs?|bfs|dfs)\b/i],
  ["Arrays", /\barrays?\b/i],
  ["Testing", /test cases?|unit test|integration test|edge cases/i],
  ["Conflict resolution", /conflict|disagree/i],
  ["Leadership", /leadership|ownership|led a team/i],
  ["Collaboration", /teamwork|collaborat|teammate/i],
];
const catalog = [...concepts]
  .filter((c) => c.length >= 5)
  .sort((a, b) => b.length - a.length);

function skillFor(
  question: Message,
  config: InterviewConfig,
  category: string,
) {
  const meta = question.meta as {
    questionTopic?: string;
    failureScenario?: boolean;
  } | null;
  const target = (question.meta as { targetSkill?: string } | null)
    ?.targetSkill;
  if (target) return target;
  const text = question.message.replace(/You said “[^”]*”\. /g, "").trim();
  if (category === "DSA" && meta?.questionTopic && !/complexity/i.test(text))
    return meta.questionTopic;
  if (config.hld && !config.hld.problem && config.hld.concepts.length === 1)
    return config.hld.concepts[0]!;
  const focus = text.split(/[.!]\s+/).at(-1) ?? text;
  for (const part of [focus, text]) {
    const match = topics.find(([, pattern]) => pattern.test(part));
    if (match) return match[0];
  }
  if (category === "SYSTEM_DESIGN") {
    const lower = text.toLowerCase();
    const named = catalog.find((c) => lower.includes(c.toLowerCase()));
    if (named) return named;
    if (meta?.failureScenario) return "Resilience";
  }
  const selected = config.hld?.concepts ?? config.subjects ?? config.topics;
  if (
    Array.isArray(selected) &&
    selected.length === 1 &&
    typeof selected[0] === "string" &&
    !config.hld?.problem
  )
    return selected[0];
  return "General";
}

type Session = Interview & { conversations: Message[] };
export function attemptsFor(session: Session, historical: boolean) {
  const { conversations: messages } = session;
  const evaluation = session.evaluation as { answerScores?: unknown } | null;
  const grades = readAnswerScores(evaluation?.answerScores, messages);
  const config = (session.config ?? {}) as InterviewConfig;
  const rows: Prisma.PracticeAttemptCreateManyInput[] = [];
  let question: Message | undefined;
  let hints = 0;
  let skill = "General";
  let followUp = false;
  for (const [turn, m] of messages.entries()) {
    // Some older transcripts mark the assistant hint as an ordinary answer.
    if (
      m.action === "HINT" ||
      (m.type === "Assistant" && messages[turn - 1]?.action === "HINT")
    ) {
      if (m.type === "User") hints++;
      continue;
    }
    if (m.type === "Assistant") {
      question = m;
      followUp = !!(m.meta as { followUp?: boolean } | null)?.followUp;
      if (!followUp) {
        hints = 0;
        skill = skillFor(m, config, session.category);
      }
      continue;
    }
    if (!question || (m.action && m.action !== "ANSWER" && m.action !== "SKIP"))
      continue;
    const review = (m.meta as Pick<TurnMessage, "review"> | null)?.review;
    if (review?.verdict === "clarification") continue;
    const skipped = m.action === "SKIP";
    const grade = grades.find((g) => g.turn === turn);
    const kind = skipped
      ? "skip"
      : hints
        ? "hinted"
        : followUp
          ? "followUp"
          : "independent";
    rows.push({
      interviewId: session.id,
      messageId: m.id,
      questionId: question.id,
      submissionId: "original",
      kind,
      skill,
      hints,
      score: skipped ? null : review ? review.score : (grade?.score ?? null),
      feedback: review?.comment ?? grade?.comment,
      model: session.modelName,
      rubric: historical ? "legacy" : VERSION_REGISTRY.rubricVersion,
      createdAt: m.createdAt,
    });
  }
  return rows;
}

// Concurrent visits to Insights and replay can race. The claim and inserts
// share one transaction, so a failed write leaves the session eligible.
export async function recordSession(
  tx: Prisma.TransactionClient,
  session: Session,
  historical = false,
) {
  if (session.memoryVersion || session.status !== "Done") return;
  const claim = await tx.interview.updateMany({
    where: { id: session.id, memoryVersion: 0 },
    data: { memoryVersion: 1 },
  });
  if (claim.count)
    await tx.practiceAttempt.createMany({
      data: attemptsFor(session, historical),
      skipDuplicates: true,
    });
}
export async function ensureMemory(userId: string, interviewId?: string) {
  const pending = await prisma.interview.findMany({
    where: { userId, id: interviewId, status: "Done", memoryVersion: 0 },
    select: { id: true },
  });
  for (const { id } of pending) {
    const session = await prisma.interview.findFirst({
      where: { id, userId, memoryVersion: 0 },
      include: {
        conversations: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      },
    });
    if (session)
      await prisma.$transaction((tx) => recordSession(tx, session, true));
  }
}

export async function progress(userId: string) {
  return (await progressReport(userId)).skills;
}

export async function progressReport(userId: string) {
  await ensureMemory(userId);
  // Rank before joining message bodies. A long series of retries must never
  // crowd independent answers out of the trend.
  type Attempt = {
    skill: string;
    category: Interview["category"];
    difficulty: Interview["difficulty"];
    total: number;
    independent: number;
    position: number;
    kind: string;
    score: number | null;
    hints: number;
    feedback: string | null;
    createdAt: Date;
    messageId: string;
    interviewId: string;
    question: string;
  };
  const attempts = await prisma.$queryRaw<Attempt[]>`
   WITH ranked AS (
     SELECT a.id,a."questionId",a."interviewId",a."messageId",a.skill,a.kind,a.score,a.hints,a."createdAt",
       i.category,i.difficulty,
       count(*) OVER skill_group AS total,
       count(*) FILTER (WHERE a.kind='independent' AND a.score IS NOT NULL) OVER skill_group AS independent,
       row_number() OVER newest AS position,
       count(*) FILTER (WHERE a.kind='independent' AND a.score IS NOT NULL) OVER newest AS scored
     FROM "PracticeAttempt" a JOIN "Interview" i ON i.id=a."interviewId"
     WHERE i."userId"=${userId} AND i.status='Done'
     WINDOW skill_group AS (PARTITION BY i.category,i.difficulty,lower(a.skill)),
       newest AS (skill_group ORDER BY a."createdAt" DESC,a.id DESC)
   )
   SELECT r.skill,r.category,r.difficulty,r.total::int,r.independent::int,r.position::int,
     r.kind,r.score,r.hints,r."createdAt",r."messageId",r."interviewId",
     left(q.message,300) AS question,left(a.feedback,350) AS feedback
   FROM ranked r JOIN "Message" q ON q.id=r."questionId" JOIN "PracticeAttempt" a ON a.id=r.id
   WHERE r.position<=5 OR (r.kind='independent' AND r.score IS NOT NULL AND r.scored<=5)
   ORDER BY r."createdAt" DESC,r.id DESC
 `;
  const groups = new Map<string, Attempt[]>();
  for (const item of attempts) {
    const key = JSON.stringify([
      item.category,
      item.skill.toLowerCase(),
      item.difficulty,
    ]);
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const rows = await prisma.practiceAttempt.findMany({
    where: {
      interview: { userId, status: "Done" },
      kind: "independent",
      score: { not: null },
    },
    select: {
      skill: true,
      drillOpenedAt: true,
      createdAt: true,
      interviewId: true,
      question: { select: { message: true } },
      score: true,
      interview: { select: { category: true, difficulty: true } },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const history = new Map<string, number[]>();
  const observations = [];
  for (const row of rows) {
    const key = JSON.stringify([
      row.interview.category,
      row.skill.toLowerCase(),
      row.interview.difficulty,
    ]);
    if (row.skill !== "General")
      observations.push({
        key,
        score: row.score!,
        createdAt: row.createdAt,
        interviewId: row.interviewId,
        drillOpenedAt: row.drillOpenedAt,
        prompt: row.question.message
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim(),
      });
    const scores = history.get(key) ?? [];
    scores.push(row.score!);
    history.set(key, scores);
  }
  const { report, probabilities } = forecast(observations);
  const traces = [...groups.entries()].map(([key, group]) => {
    const { skill, category, difficulty, total, independent } = group[0]!;
    const source = group.find(
      (a) => a.kind === "independent" && a.score !== null,
    );
    return {
      chance: probabilities.get(key) ?? null,
      source: source && {
        messageId: source.messageId,
        interviewId: source.interviewId,
        feedback: source.feedback,
        createdAt: source.createdAt,
      },
      skill,
      category,
      difficulty,
      total,
      independent,
      mastery: skill === "General" ? null : mastery(history.get(key) ?? []),
      concept: practiceConcept(skill),
      scores: group
        .filter((a) => a.kind === "independent" && a.score !== null)
        .reverse()
        .map((a) => a.score),
      recent: group
        .filter((a) => a.position <= 5)
        .map(
          ({
            question,
            interviewId,
            messageId,
            kind,
            hints,
            score,
            feedback,
            createdAt,
          }) => ({
            question,
            interviewId,
            messageId,
            kind,
            hints,
            score,
            feedback,
            createdAt,
          }),
        ),
    };
  });
  return {
    forecast: report,
    skills: traces.map((trace) => ({
      ...trace,
      prerequisites: prerequisites(trace, traces),
    })),
  };
}

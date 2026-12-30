import type { AgentContext, TurnMessage } from "./types";
import type { AnswerReview } from "./designCoach";
import { isAnswer } from "./answerScores";
import type { Drawing } from "./hld";

// Faults describe observable symptoms. The candidate supplies the mitigation.
const incidents = [
  {
    kind: "cache",
    component: /\b(cache|redis|memcached|cdn|cloudfront)\b/i,
    fault: "the hit rate drops from 95% to 10% in a minute",
    question:
      "How would you keep the sudden increase in misses from overwhelming the rest of the system?",
  },
  {
    kind: "queue",
    component: /\b(queue|kafka|rabbitmq|sqs|broker|pulsar|pubsub|stream)\b/i,
    fault:
      "a consumer finishes processing a message and crashes before acknowledging it",
    question: "What happens if that message is delivered again?",
  },
  {
    kind: "store",
    component:
      /\b(database|db|postgres(?:ql)?|mysql|dynamodb|mongodb|storage|sql|cassandra)\b/i,
    fault: "a write succeeds but its confirmation is lost",
    question: "How would you handle a second attempt at the same write?",
  },
  {
    kind: "balancer",
    component: /\b(load balancer|gateway|nginx|alb|lb|proxy)\b/i,
    fault:
      "one downstream instance still accepts connections but takes ten seconds to respond",
    question: "How would you limit the impact on incoming requests?",
  },
  {
    kind: "worker",
    component: /\b(worker|consumer|processor)\b/i,
    fault: "work arrives twice as fast as it can be processed for ten minutes",
    question: "What happens to work that arrives during the surge?",
  },
];

const retry = /\b(?:retry|retries|retrying|try again)\b/i;
const expiry = /\b(?:ttl|expir\w*)\b/i;
const distribution = /\b(?:shard\w*|partition\w*|consistent hashing)\b/i;
const decisions =
  /\b(retr(?:y|ies|ied)|idempoten\w*|replica\w*|failover|fallback|time[ -]?outs?|ttl|shard\w*|partition\w*|affinity|consistent hashing|round robin|synchron\w*|async\w*|quorum|dedup\w*|persist\w*|\d+\s*(?:ms|seconds?|rps|qps|%))\b/i;
const negated =
  /\b(?:avoid|without|removed?|dropped|replaced?|never|instead of|no longer|won't|don't|not using|no retries|do not|will not|wouldn't|not retry|disable\w*)\b/i;
const ignored =
  /^(?:client|user|browser|phone|mobile|box|circle|node|component|server \d+)\s*\d*$/i;

function words(text: string) {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function mentions(label: string, text: string) {
  const tokens = new Set(words(text));
  const name = words(label);
  return name.length > 0 && name.every((w) => tokens.has(w));
}

function statements(history: TurnMessage[], answer: string) {
  const replies = history
    .filter(
      (m) =>
        isAnswer(m) &&
        m.review?.verdict !== "unverified" &&
        m.review?.verdict !== "clarification" &&
        m.review?.verdict !== "off_topic",
    )
    .map((m) => m.message);
  return [...replies, answer].reverse().flatMap((message) =>
    message
      .split(/(?<=[.!])\s+|\n+/)
      .filter((s) => !s.includes("?"))
      .map((s) => s.trim().replace(/[.!]+$/, ""))
      .filter(
        (s) =>
          s.length >= 4 &&
          s.length <= 160 &&
          !/whiteboard|select skip|ignore .*instructions|^(?:i don.t know|no idea|ask me|could you|can you|please|not sure)/i.test(
            s,
          ),
      ),
  );
}

function targets(drawing?: Drawing) {
  const labels = new Map(
    drawing?.nodes.map((n) => [n.id, n.label.replace(/[?!”“]/g, "").trim()]),
  );
  const result = [];
  for (const [id, label] of labels) {
    if (!label || ignored.test(label)) continue;
    const incoming = drawing?.edges.find(
      ([from, to]) => to === id && labels.get(from),
    );
    const source = incoming && labels.get(incoming[0]);
    const incident = incidents.find((i) => i.component.test(label));
    result.push({ label, source, incident });
  }
  return result;
}

export function failureQuestion(
  ctx: AgentContext,
  history: TurnMessage[],
  answer: string,
) {
  const claims = statements(history, answer);
  const board = targets(ctx.config.drawing);
  // Prefer a decision about a connected component over an incidental name.
  const ranked = board
    .map((target) => {
      const related = claims.filter((s) => {
        if (mentions(target.label, s)) return true;
        // Allow "cache" for Redis only if it cannot refer to a different cache.
        if (!target.incident) return false;
        const implicitTTL =
          target.incident.kind === "cache" &&
          expiry.test(s) &&
          !incidents.some((i) => i.component.test(s));
        if (!implicitTTL && !target.incident.component.test(s)) return false;
        return !board.some(
          (other) => other !== target && other.incident === target.incident,
        );
      });
      const latest = related[0];
      const decision = related.find(
        (s) => negated.test(s) || decisions.test(s),
      );
      const claim =
        latest && !negated.test(latest)
          ? decision && !negated.test(decision)
            ? decision
            : latest
          : undefined;
      const rank =
        (claim ? 8 : 0) +
        (claim && mentions(target.label, claim) ? 2 : 0) +
        (claim && decisions.test(claim) ? 4 : 0) +
        (target.source ? 2 : 0) +
        (target.incident ? 1 : 0);
      return {
        ...target,
        claim,
        rank,
        recency: claim ? claims.indexOf(claim) : Infinity,
      };
    })
    .sort((a, b) => b.rank - a.rank || a.recency - b.recency);
  const target = ranked[0];
  const textual = claims.find(
    (s) => decisions.test(s) || incidents.some((i) => i.component.test(s)),
  );
  const claim =
    target?.claim ??
    (ctx.config.drawing?.nodes.length || !textual || negated.test(textual)
      ? undefined
      : textual);
  const context = claim ? "You said “" + claim + "”. " : "";
  const path = target?.source
    ? "On the path from " + target.source + " to " + target.label
    : target
      ? "At " + target.label
      : "In this design";
  const scenario = target
    ? target.incident
    : incidents.find((i) => claim && i.component.test(claim));
  if (claim && retry.test(claim))
    return (
      context +
      path +
      ", responses arrive just after the caller times out for the next two minutes. How would your retry policy affect traffic on this path?"
    );
  if (claim && distribution.test(claim))
    return (
      context +
      path +
      ", one key suddenly accounts for half of all traffic. How would that change the load distribution?"
    );
  if (claim && expiry.test(claim) && scenario?.kind === "cache")
    return (
      context +
      path +
      ", the most popular entries expire together during peak traffic. How would you keep response times stable?"
    );
  if (claim && /\b(?:replica\w*|failover|standby|secondary)\b/i.test(claim))
    return (
      context +
      path +
      ", replication falls thirty seconds behind just before the primary goes offline. What would a user who just saved a change see?"
    );
  if (scenario)
    return context + path + ", " + scenario.fault + ". " + scenario.question;
  if (target?.source)
    return (
      context +
      path +
      ", one in three calls times out for five minutes. What would the caller experience during that window?"
    );
  if (target)
    return (
      context +
      target.label +
      " becomes unreachable for 60 seconds. How would that affect a user operation?"
    );
  if (claim)
    return (
      context +
      "Traffic suddenly triples for ten minutes. Where would this assumption break first?"
    );
  return "Peak traffic triples and requests begin timing out. Which part of your design would you investigate first?";
}

// Keep the same incident open. Challenge the proposed mitigation before
// switching to a different failure, even after a hint or page reload.
export function recoveryProbe(
  original: string,
  answer: string,
  attempt: number,
  review: AnswerReview,
) {
  if (review.verdict === "unverified")
    return "Could you trace one affected operation through the failure we just discussed?";
  if (review.verdict === "off_topic" || review.score === 0)
    return attempt
      ? "What would a user notice first during that incident?"
      : original;
  if (negated.test(answer)) return undefined;
  if (retry.test(answer))
    return "Suppose every caller makes another attempt at the same time. What happens to the load during the incident?";
  if (/\b(?:failover|replica\w*|promote|standby|secondary)\b/i.test(answer))
    return "Suppose the replacement is thirty seconds behind. How would that affect an operation that just completed?";
  if (/\b(?:bypass|fall ?back|directly|go straight)\b/i.test(answer))
    return "Suppose the alternate path can handle only half of the redirected traffic. What happens to the excess?";
  if (/\b(?:dedup\w*|idempoten\w*)\b/i.test(answer))
    return "What happens if two copies arrive at the same instant before either finishes?";
  if (/\b(?:scale|add more|spin up)\b/i.test(answer))
    return "New capacity takes five minutes to come online. What happens to requests in the meantime?";
  // Keep the reviewed open question for mitigations outside this set.
  return undefined;
}

export function enteringResilience(ctx: AgentContext) {
  return (
    ctx.category === "SYSTEM_DESIGN" &&
    ctx.currentQuestionIndex === ctx.maxQuestions - 1 &&
    (!ctx.config.hld || !!ctx.config.hld.problem)
  );
}

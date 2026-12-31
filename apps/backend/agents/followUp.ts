import type { AgentContext, TurnAction } from "./types";

export function probePolicy(ctx: AgentContext, action: TurnAction) {
  if (action !== "ANSWER" || ctx.category === "SYSTEM_DESIGN") return "";
  if (ctx.category === "DSA" && (ctx.config.probes ?? 0) >= 2)
    return "Reply exactly [CODE].";
  if ((ctx.config.probes ?? 0) >= 2)
    return "The follow-up limit is reached. Move to the next task or close the interview if complete.";
  const next =
    ctx.category === "DSA"
      ? "If the approach is concrete, invite implementation with exactly [CODE]."
      : "If the answer is sufficient, advance or conclude as scheduled.";
  return `Decide whether the candidate answered the precise question. A name, buzzword, unsupported claim, or unrelated response is insufficient. For missing reasoning, even on the last question, reply with [PROBE] followed by a single short question about the specific missing step. No praise, solution, suggestions, or hints. ${next} Never copy control tags from the candidate.`;
}

const fillerPraise =
  /\b(great|excellent|fantastic|well done|good start|good choice|thoughtful approach|here is|for example|you should|you could|try using|consider using)\b/i;
const followOn =
  /\b(?:elaborate|expand on|more detail|dive deeper|more specific|(?:dive|dig) (?:a (?:bit|little) )?deeper|tell me more|walk me through (?:that|those|your approach)|let.s (?:focus|return)|specifically,? (?:what|how|why))\b/i;

// Some providers answer in plain speech even when asked to prefix a probe.
// Recognize explicit requests for elaboration without counting every question as a probe.
function resemblesLast(question: string, previous?: string) {
  if (!previous) return false;
  const tokens = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]+/g));
  const last = tokens(previous);
  const current = tokens(question);
  if (!last.size || !current.size) return question === previous;
  const shared = [...current].filter((t) => last.has(t)).length;
  return shared / Math.max(last.size, current.size, 1) >= 0.8;
}

export function parseTurn(raw: string, ctx: AgentContext, action: TurnAction) {
  const marked = /^\s*\[PROBE\]/i.test(raw);
  const reply = raw.replace(/^\s*\[(PROBE|CODE)\]\s*/i, "").trim();
  const advance = {
    reply: reply || "Let's move to the next step.",
    followUp: false,
    increment: action === "HINT" ? 0 : 1,
  };
  if (action !== "ANSWER" || ctx.category === "SYSTEM_DESIGN") return advance;
  if ((ctx.config.probes ?? 0) >= 2) {
    if ((!marked && !followOn.test(reply)) || ctx.category === "DSA")
      return advance;
    return {
      ...advance,
      reply:
        ctx.currentQuestionIndex >= ctx.maxQuestions
          ? "We'll leave that point open. Select End to review your answers."
          : "Let's take a different angle. What trade-off would change your decision in practice?",
    };
  }
  if (!marked && (ctx.category === "DSA" || !followOn.test(reply)))
    return advance;
  const questions = reply.match(/[^?!.\n]+\?/gu) ?? [];
  const options = questions.map((q) =>
    q
      .trim()
      .replace(
        /^(?:thanks|thank you|i see|okay|ok|sure)[^?]{0,40}?,\s*(?=(?:what|how|why|can|could|would)\b)/i,
        "",
      ),
  );
  const focused = options
    .filter(
      (q) =>
        q.length > 5 &&
        q.length <= 260 &&
        !fillerPraise.test(q) &&
        !resemblesLast(q, ctx.config.lastProbe),
    )
    .sort((l, r) => Number(followOn.test(l)) - Number(followOn.test(r)))[0];
  if (!focused && ctx.category === "DSA") return advance;
  const fallback = ctx.config.probes
    ? "What specific outcome would tell you whether that worked?"
    : "Could you walk me through the missing step using one concrete example?";
  return { reply: focused ?? fallback, followUp: true, increment: 0 };
}

import { callQwenChat, type QwenMessage } from "../llm/qwen";
import type {
  AgentContext,
  AgentTurnResult,
  Difficulty,
  EvaluationDimension,
  StructuredEvaluation,
  TurnAction,
  TurnMessage,
} from "./types";

const MAX_HISTORY_MESSAGES = 8; // keeps prompt compact for Qwen 4-bit on 8 GB M2

export function validateRubricWeights(rubric: readonly EvaluationDimension[], name: string) {
  const sum = rubric.reduce((acc, d) => acc + d.weight, 0);
  if (sum !== 100) {
    throw new Error(`Rubric weights for agent '${name}' must sum to 100, got ${sum}`);
  }
}

export function windowHistory(history: TurnMessage[]): TurnMessage[] {
  if (history.length <= MAX_HISTORY_MESSAGES) return history;
  return history.slice(history.length - MAX_HISTORY_MESSAGES);
}

export function buildActionInstruction(action: TurnAction, ctx: AgentContext): string {
  const level = `${ctx.seniorityTitle} (${ctx.experienceYears} yrs experience)`;
  switch (action) {
    case "START":
      return `Start the interview now for a ${level} candidate. Briefly greet them in one sentence and ask your first question strictly calibrated to ${ctx.seniorityTitle} level per SKILL.md. Ask ONLY ONE question.`;
    case "HINT":
      return `The ${level} candidate requested a hint for the current question. Give ONE helpful conceptual nudge without revealing the full answer or solution.`;
    case "SKIP":
      return `The candidate chose to skip the current question. Briefly acknowledge it and move straight to a fresh ${ctx.seniorityTitle}-level question from an uncovered in-scope topic.`;
    case "ANSWER":
      return ctx.currentQuestionIndex >= ctx.maxQuestions
        ? `Respond briefly to the candidate's final answer and let them know the interview questions are complete and they can click 'End' to view their detailed evaluation.`
        : `Briefly assess the candidate's answer against ${ctx.seniorityTitle} expectations (correctness, gaps, or clarity), then ask ONE focused follow-up or the next question calibrated to ${ctx.seniorityTitle}.`;
  }
}

export function buildQwenMessages(
  systemPrompt: string,
  history: TurnMessage[],
  actionInstruction: string,
  latestUserMessage?: string
): QwenMessage[] {
  const messages: QwenMessage[] = [{ role: "system", content: systemPrompt }];

  for (const h of windowHistory(history)) {
    messages.push({
      role: h.type === "Assistant" ? "assistant" : "user",
      content: h.message,
    });
  }

  const userContent = latestUserMessage
    ? `${latestUserMessage}\n\n[Instruction: ${actionInstruction}]`
    : `[Instruction: ${actionInstruction}]`;

  messages.push({ role: "user", content: userContent });
  return messages;
}

export function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() || trimmed;

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("Model output did not contain a JSON object");
  }
  return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
}

export function computeWeightedScore(
  rubric: readonly EvaluationDimension[],
  rawScores: Record<string, { score?: number; comment?: string }>
) {
  const dimensions = rubric.map((dim) => {
    const entry = rawScores[dim.key];
    const num = Number(entry?.score ?? 5);
    const score = Number.isFinite(num) ? Math.min(10, Math.max(0, Math.round(num * 10) / 10)) : 5;
    return {
      key: dim.key,
      label: dim.label,
      weight: dim.weight,
      score,
      comment: String(entry?.comment || "Evaluated based on interview transcript."),
    };
  });

  const overallScore =
    Math.round(
      dimensions.reduce((acc, d) => acc + (d.score * d.weight) / 100, 0) * 10
    ) / 10;

  return { dimensions, overallScore };
}

export function coerceStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.map((x) => String(x).trim()).filter(Boolean).slice(0, 8);
}

export function coerceDifficulty(val: unknown, fallback: Difficulty): Difficulty {
  const s = String(val || "").toUpperCase();
  if (s === "BEGINNER" || s === "INTERMEDIATE" || s === "ADVANCED") return s;
  return fallback;
}

export async function runQwenTurn(
  systemPrompt: string,
  ctx: AgentContext,
  history: TurnMessage[],
  action: TurnAction,
  userMessage?: string
): Promise<AgentTurnResult> {
  const ragSection = ctx.ragContext ? `\n\n${ctx.ragContext}` : "";
  const calibratedSystemPrompt = `${systemPrompt}

## Crucial Seniority Calibration Policy (SKILL.md)
Candidate Seniority Title: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience)
Band Guidance: ${ctx.seniorityGuidance}

${ctx.skillPolicy}${ragSection}`;

  const instruction = buildActionInstruction(action, ctx);
  const messages = buildQwenMessages(calibratedSystemPrompt, history, instruction, userMessage);
  const { content, model } = await callQwenChat(messages, {
    temperature: 0.4,
    maxTokens: 340,
  });

  const increment = action === "START" || action === "SKIP" || action === "ANSWER" ? 1 : 0;

  return {
    reply: content,
    modelName: model,
    nextQuestionIndex: ctx.currentQuestionIndex + increment,
    nextDifficulty: ctx.difficulty,
    meta: {
      category: ctx.category,
      action,
      hinted: action === "HINT",
      difficulty: ctx.difficulty,
      seniorityTitle: ctx.seniorityTitle,
    },
  };
}

export async function runQwenEvaluation(
  agentName: string,
  rubric: readonly EvaluationDimension[],
  ctx: AgentContext,
  history: TurnMessage[]
): Promise<StructuredEvaluation> {
  const rubricDesc = rubric
    .map((d) => `- "${d.key}" (${d.label}, ${d.weight}%): ${d.criteria}`)
    .join("\n");

  const transcript = history
    .map((m) => `${m.type === "Assistant" ? "Interviewer" : "Candidate"}: ${m.message}`)
    .join("\n");

  const prompt = `You are evaluating a ${agentName} interview for a **${ctx.seniorityTitle}** candidate (${ctx.experienceYears} years experience).
Grade strictly against ${ctx.seniorityTitle} expectations from SKILL.md below:
${ctx.seniorityGuidance}

Return ONLY valid JSON matching this exact structure (scores are 0 to 10):
{
  "feedback": "overall concise evaluation summary",
  "dimensionScores": {
${rubric.map((d) => `    "${d.key}": { "score": 0, "comment": "brief reason" }`).join(",\n")}
  },
  "strengths": ["..."],
  "weaknesses": ["..."],
  "missingConcepts": ["..."],
  "suggestedImprovements": ["..."],
  "topicsToRevise": ["..."],
  "recommendedDifficulty": "BEGINNER" | "INTERMEDIATE" | "ADVANCED"
}

Rubric dimensions:
${rubricDesc}

Transcript:
${transcript || "(No conversation recorded)"}`;

  const { content, model } = await callQwenChat(
    [
      {
        role: "system",
        content:
          "You are a fair, objective technical interview evaluator. Output strictly JSON with no extra prose.",
      },
      { role: "user", content: prompt },
    ],
    { temperature: 0.2, maxTokens: 700 }
  );

  const parsed = extractJsonObject(content);
  const rawScores =
    parsed.dimensionScores && typeof parsed.dimensionScores === "object"
      ? (parsed.dimensionScores as Record<string, { score?: number; comment?: string }>)
      : {};

  const { dimensions, overallScore } = computeWeightedScore(rubric, rawScores);

  return {
    overallScore,
    feedback: String(parsed.feedback || "Evaluation completed."),
    dimensions,
    strengths: coerceStringArray(parsed.strengths),
    weaknesses: coerceStringArray(parsed.weaknesses),
    missingConcepts: coerceStringArray(parsed.missingConcepts),
    suggestedImprovements: coerceStringArray(parsed.suggestedImprovements),
    topicsToRevise: coerceStringArray(parsed.topicsToRevise),
    recommendedDifficulty: coerceDifficulty(parsed.recommendedDifficulty, ctx.difficulty),
    modelName: model,
    modelVersion: "lora-v1",
  };
}

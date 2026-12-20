import { runQwenEvaluation, runQwenTurn, validateRubricWeights } from "./base";
import type { AgentDefinition, EvaluationDimension } from "./types";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "communication_clarity", label: "Communication Clarity", weight: 25, criteria: "Clear, concise, coherent expression of ideas." },
  { key: "relevance", label: "Relevance", weight: 20, criteria: "Directly addresses the behavioural scenario asked." },
  { key: "structured_response", label: "Structured Response (STAR)", weight: 20, criteria: "Follows Situation, Task, Action, Result storytelling." },
  { key: "ownership_accountability", label: "Ownership & Accountability", weight: 20, criteria: "Highlights personal contribution, learning, and accountability." },
  { key: "professional_judgement", label: "Professional Judgement", weight: 15, criteria: "Constructive collaboration, ethics, empathy, and decision-making." },
];

validateRubricWeights(RUBRIC, "HR Agent");

export const hrAgent: AgentDefinition = {
  category: "HR",
  name: "HR & Behavioural Agent",
  description: "Behavioural, managerial, and soft-skill interviews evaluated with the STAR framework.",
  modelProvider: "qwen_mlx",
  evaluatorProvider: "qwen_mlx",
  allowedTopics: [
    "Self-introduction", "Strengths & weaknesses", "Career goals", "Motivation",
    "Leadership", "Teamwork", "Conflict resolution", "Handling pressure",
    "Failure & learning", "Ownership", "Adaptability", "Decision-making",
    "Time management", "Feedback acceptance", "Workplace ethics",
  ],
  guardrails: [
    "Focus strictly on behavioural, managerial, and soft-skill scenarios using the STAR framework.",
    "Never evaluate algorithmic time complexity or unrelated CS trivia.",
    "Never score candidates on accent, speech speed, or personality stereotypes—only substance and structure.",
  ],
  defaultQuestionCount: 5,
  difficultyRules: {
    BEGINNER: "Foundational self-introduction, motivation, teamwork, and strengths/weaknesses.",
    INTERMEDIATE: "Conflict resolution, handling pressure, mistakes, feedback, and prioritization.",
    ADVANCED: "Cross-team leadership, ambiguity, ethical tradeoffs, and high-stakes stakeholder influence.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => {
    const focus = ctx.config.focus ? `Focus area: ${ctx.config.focus}.` : "";
    return `You are an experienced HR & Behavioural interviewer.
Target Seniority Band: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience). ${focus}
Calibration Guidance: ${ctx.seniorityGuidance}
Use the STAR framework (Situation, Task, Action, Result) to guide follow-ups.
Rules:
${hrAgent.guardrails.map((g) => `- ${g}`).join("\n")}`;
  },
  generateTurn: (ctx, history, action, userMessage) =>
    runQwenTurn(hrAgent.systemPromptBuilder(ctx), ctx, history, action, userMessage),
  evaluate: (ctx, history) => runQwenEvaluation(hrAgent.name, RUBRIC, ctx, history),
};

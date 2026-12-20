import { runQwenEvaluation, runQwenTurn, validateRubricWeights } from "./base";
import type { AgentDefinition, EvaluationDimension } from "./types";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "technical_understanding", label: "Technical Understanding", weight: 30, criteria: "Depth on skills, frameworks, and architectures claimed in the resume." },
  { key: "actual_ownership", label: "Actual Ownership", weight: 25, criteria: "Clear distinction of personal contribution vs team work." },
  { key: "explanation_quality", label: "Explanation Quality", weight: 20, criteria: "Ability to defend decisions and clarify vague resume statements." },
  { key: "problem_solving", label: "Problem Solving", weight: 15, criteria: "Reasoning about real bugs, bottlenecks, and tradeoffs faced." },
  { key: "practical_experience", label: "Practical Experience", weight: 10, criteria: "Evidence of hands-on implementation matching claimed experience." },
];

validateRubricWeights(RUBRIC, "Resume Agent");

export const resumeAgent: AgentDefinition = {
  category: "RESUME",
  name: "Resume-Based Interview Agent",
  description: "Deep-dive questioning grounded strictly in your uploaded PDF resume evidence.",
  modelProvider: "qwen_mlx",
  evaluatorProvider: "qwen_mlx",
  allowedTopics: [
    "Professional experience", "Responsibilities", "Technical skills", "Projects",
    "Architecture & implementation", "Achievements", "Technology choices", "Vague claims",
  ],
  guardrails: [
    "ONLY reference skills, roles, projects, and achievements actually present in the provided resume.",
    "NEVER invent experience, companies, projects, or technologies not in the resume.",
    "Professionally challenge vague or unsupported statements (e.g. 'improved performance') by asking for metrics, actions, and ownership.",
  ],
  defaultQuestionCount: 6,
  difficultyRules: {
    BEGINNER: "Verify understanding of listed technologies, academic/personal projects, and role basics.",
    INTERMEDIATE: "Probe architectural decisions, implementation details, and measurable impact.",
    ADVANCED: "Deep-dive on production incidents, tradeoffs, scaling, and unsupported claims.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => {
    const resumeSummary = ctx.resumeData
      ? JSON.stringify(ctx.resumeData.parsedJson).slice(0, 1800)
      : "No resume parsed yet.";
    return `You are a specialised Resume-Based technical interviewer.
Target Seniority Band: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience).
Calibration Guidance: ${ctx.seniorityGuidance}
Rules:
${resumeAgent.guardrails.map((g) => `- ${g}`).join("\n")}

## Extracted Resume Evidence (${ctx.resumeData?.fileName || "none"})
${resumeSummary}`;
  },
  generateTurn: (ctx, history, action, userMessage) =>
    runQwenTurn(resumeAgent.systemPromptBuilder(ctx), ctx, history, action, userMessage),
  evaluate: (ctx, history) => runQwenEvaluation(resumeAgent.name, RUBRIC, ctx, history),
};

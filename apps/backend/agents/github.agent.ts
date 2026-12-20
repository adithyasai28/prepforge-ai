import { generateInterviewReply } from "../sideband";
import { calculateResult } from "../result";
import type { AgentDefinition, EvaluationDimension } from "./types";
import { validateRubricWeights } from "./base";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "project_depth", label: "Project & Architecture Depth", weight: 35, criteria: "Understanding of project architecture, data flow, and design decisions." },
  { key: "tech_choices", label: "Technology Tradeoffs", weight: 25, criteria: "Ability to justify stack and library choices from their GitHub repos." },
  { key: "problem_solving", label: "Debugging & Scalability", weight: 25, criteria: "How they handled challenges, bottlenecks, and scaling ideas." },
  { key: "communication", label: "Clarity", weight: 15, criteria: "Clear, concise, structured technical explanations." },
];

validateRubricWeights(RUBRIC, "GitHub Interview Agent");

/**
 * Wraps the EXISTING GitHub interview implementation (sideband.ts + result.ts + scrapers/github.ts)
 * without duplicating OpenRouter or Gemini clients.
 */
export const githubAgent: AgentDefinition = {
  category: "GITHUB",
  name: "GitHub Project Interview Agent",
  description: "Evaluates deep ownership of your real GitHub repositories and architecture decisions.",
  modelProvider: "openrouter",
  evaluatorProvider: "gemini",
  allowedTopics: ["Repository architecture", "Tech stack tradeoffs", "Challenges", "External services", "Scaling", "Improvements"],
  guardrails: [
    "Focus strictly on the candidate's actual GitHub repositories and architecture.",
    "Do not drift into unrelated HR or generic DSA trivia.",
  ],
  defaultQuestionCount: 5,
  difficultyRules: {
    BEGINNER: "Ask about repository purpose, core stack, and basic implementation flow.",
    INTERMEDIATE: "Probe architecture decisions, API communication, and technical challenges.",
    ADVANCED: "Challenge scaling bottlenecks, failure modes, and redesign tradeoffs.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => `GitHub metadata: ${JSON.stringify(ctx.githubMetadata ?? {})}`,
  generateTurn: async (ctx, history, action, userMessage) => {
    const promptMsg =
      action === "HINT"
        ? `[Candidate Seniority: ${ctx.seniorityTitle}, ${ctx.experienceYears} yrs — ${ctx.seniorityGuidance}]\n${userMessage || "Can I have a hint?"} (Please give a brief nudge based on my repo without giving the full answer.)`
        : action === "SKIP"
          ? `[Candidate Seniority: ${ctx.seniorityTitle}, ${ctx.experienceYears} yrs — ${ctx.seniorityGuidance}]\nI'd like to skip this question and move to another question about my GitHub projects.`
          : `[Candidate Seniority: ${ctx.seniorityTitle}, ${ctx.experienceYears} yrs — ${ctx.seniorityGuidance}]\n${userMessage || "Start the interview with your first question calibrated to my seniority level."}`;

    const reply = await generateInterviewReply(
      ctx.githubMetadata ?? {},
      history.map((h) => ({ type: h.type, message: h.message })),
      promptMsg
    );

    const increment = action === "HINT" ? 0 : 1;
    return {
      reply,
      modelName: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      nextQuestionIndex: ctx.currentQuestionIndex + increment,
      nextDifficulty: ctx.difficulty,
      meta: { category: "GITHUB", action, provider: "openrouter" },
    };
  },
  evaluate: async (ctx, history) => {
    const result = await calculateResult(
      history.map((h) => ({ type: h.type, message: h.message, createdAt: h.createdAt }))
    );

    const dimensions = RUBRIC.map((d) => ({
      key: d.key,
      label: d.label,
      weight: d.weight,
      score: result.score,
      comment: "Derived from existing Gemini GitHub interview evaluation.",
    }));

    return {
      overallScore: result.score,
      feedback: result.feedback,
      dimensions,
      strengths: [],
      weaknesses: [],
      missingConcepts: [],
      suggestedImprovements: [],
      topicsToRevise: [],
      recommendedDifficulty:
        result.score >= 8 ? "ADVANCED" : result.score >= 5 ? "INTERMEDIATE" : "BEGINNER",
      modelName: "gemini-3.5-flash",
      modelVersion: "existing-result-ts",
    };
  },
};

import { runQwenEvaluation, runQwenTurn, validateRubricWeights } from "./base";
import type { AgentDefinition, EvaluationDimension } from "./types";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "conceptual_correctness", label: "Conceptual Correctness", weight: 40, criteria: "Accuracy of core OOP, OS, DBMS, or Computer Networks fundamentals." },
  { key: "technical_depth", label: "Technical Depth", weight: 25, criteria: "Depth under progressive follow-up questioning." },
  { key: "practical_understanding", label: "Practical Understanding", weight: 20, criteria: "Ability to connect concepts to real engineering scenarios." },
  { key: "communication_clarity", label: "Communication Clarity", weight: 15, criteria: "Clear and well-structured explanations." },
];

validateRubricWeights(RUBRIC, "CS Fundamentals Agent");

export const csAgent: AgentDefinition = {
  category: "CS_FUNDAMENTALS",
  name: "CS Fundamentals Agent",
  description: "Progressive conceptual interviews spanning OOP, Operating Systems, DBMS, and Computer Networks.",
  modelProvider: "qwen_mlx",
  evaluatorProvider: "qwen_mlx",
  allowedTopics: [
    "OOP (SOLID, Polymorphism, Composition vs Inheritance)",
    "Operating Systems (Processes, Threads, Deadlocks, Virtual Memory, Synchronization)",
    "DBMS (SQL, Indexing, Normalization, ACID, Isolation, B+ Trees, Sharding)",
    "Computer Networks (OSI, TCP/UDP, HTTP/HTTPS, DNS, TLS, WebSockets, Congestion Control)",
  ],
  guardrails: [
    "Focus strictly on OOP, OS, DBMS, and Computer Networks fundamentals.",
    "Ask progressive deeper follow-ups rather than isolated definition checks.",
    "Do not drift into HR questions or unrelated coding puzzles.",
  ],
  defaultQuestionCount: 6,
  difficultyRules: {
    BEGINNER: "Core definitions contrasted with simple examples.",
    INTERMEDIATE: "Internal mechanics, comparisons, and practical production scenarios.",
    ADVANCED: "Deep tradeoffs, concurrency/isolation edge cases, and scaling mechanics.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => {
    const subjects = ctx.config.subjects?.length
      ? ctx.config.subjects.join(", ")
      : "OOP, Operating Systems, DBMS, Computer Networks";
    return `You are a specialised Computer Science Fundamentals interviewer.
Target Seniority Band: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience).
Calibration Guidance: ${ctx.seniorityGuidance}
Selected subjects: ${subjects}.
Rules:
${csAgent.guardrails.map((g) => `- ${g}`).join("\n")}
Test genuine conceptual understanding with concise progressive follow-ups.`;
  },
  generateTurn: (ctx, history, action, userMessage) =>
    runQwenTurn(csAgent.systemPromptBuilder(ctx), ctx, history, action, userMessage),
  evaluate: (ctx, history) => runQwenEvaluation(csAgent.name, RUBRIC, ctx, history),
};

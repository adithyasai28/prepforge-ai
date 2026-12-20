import { runQwenEvaluation, runQwenTurn, validateRubricWeights } from "./base";
import type { AgentDefinition, EvaluationDimension } from "./types";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "requirements_scoping", label: "Requirements & Capacity", weight: 15, criteria: "Clarifies functional/non-functional requirements, scale, SLAs, and back-of-the-envelope estimates." },
  { key: "architecture_components", label: "High-Level Architecture", weight: 25, criteria: "Clean component boundaries (API gateway, load balancer, services, caches, queues, storage)." },
  { key: "scalability_data", label: "Data Modeling & Scalability", weight: 25, criteria: "Appropriate SQL/NoSQL choice, partitioning, sharding, replication, and caching strategy." },
  { key: "reliability_tradeoffs", label: "Reliability & Tradeoffs", weight: 20, criteria: "Addresses failure modes, consistency, backpressure, idempotency, observability, and cost tradeoffs." },
  { key: "seniority_communication", label: "Leadership & Communication", weight: 15, criteria: "Structured reasoning calibrated to the candidate's experience band (Fresher through Principal)." },
];

validateRubricWeights(RUBRIC, "HLD System Design Agent");

export const systemDesignAgent: AgentDefinition = {
  category: "SYSTEM_DESIGN",
  name: "HLD System Design Agent",
  description: "High-level distributed architecture, scalability, caching, sharding, and reliability calibrated to your experience band.",
  modelProvider: "qwen_mlx",
  evaluatorProvider: "qwen_mlx",
  allowedTopics: [
    "URL Shortener / Pastebin",
    "Rate Limiter",
    "Chat / Messaging System",
    "News Feed / Timeline",
    "Notification System",
    "File Storage / CDN",
    "Search Autocomplete",
    "E-commerce / Payments",
    "Distributed Job Scheduler",
    "Metrics & Logging Pipeline",
  ],
  guardrails: [
    "Focus strictly on High-Level Design (HLD), architecture components, APIs, data modeling, scalability, reliability, and tradeoffs.",
    "Do not turn this into a pure coding/DSA puzzle or an HR behavioural round.",
    "Present one focused design prompt or follow-up at a time.",
    "Strictly match the depth to the candidate's Seniority Title from SKILL.md.",
  ],
  defaultQuestionCount: 6,
  difficultyRules: {
    BEGINNER: "Single-service API design, basic data model, read/write flow, simple caching, and core storage choices.",
    INTERMEDIATE: "Requirements, capacity estimates, load balancing, caching strategies, async queues, indexing, and read replicas.",
    ADVANCED: "Sharding, consistency models, multi-region active-active resilience, failure isolation, SLO/error budgets, and org-scale tradeoffs.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => {
    const topics = ctx.config.topics?.length
      ? ctx.config.topics.join(", ")
      : "Real-world distributed systems (chat, feed, rate limiter, payments, storage, search)";
    return `You are a specialised High-Level System Design (HLD) interviewer.
Target Seniority Band: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience).
Calibration Guidance: ${ctx.seniorityGuidance}
Focus systems/topics: ${topics}.
Rules:
${systemDesignAgent.guardrails.map((g) => `- ${g}`).join("\n")}`;
  },
  generateTurn: (ctx, history, action, userMessage) =>
    runQwenTurn(systemDesignAgent.systemPromptBuilder(ctx), ctx, history, action, userMessage),
  evaluate: (ctx, history) => runQwenEvaluation(systemDesignAgent.name, RUBRIC, ctx, history),
};

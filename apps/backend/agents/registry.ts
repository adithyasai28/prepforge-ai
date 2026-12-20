import { githubAgent } from "./github.agent";
import { dsaAgent } from "./dsa.agent";
import { csAgent } from "./cs.agent";
import { systemDesignAgent } from "./systemDesign.agent";
import { resumeAgent } from "./resume.agent";
import { hrAgent } from "./hr.agent";
import type { AgentDefinition, InterviewCategory } from "./types";

export const AGENT_REGISTRY: Record<InterviewCategory, AgentDefinition> = {
  GITHUB: githubAgent,
  DSA: dsaAgent,
  CS_FUNDAMENTALS: csAgent,
  SYSTEM_DESIGN: systemDesignAgent,
  RESUME: resumeAgent,
  HR: hrAgent,
};

export function getAgent(category: InterviewCategory): AgentDefinition {
  const agent = AGENT_REGISTRY[category];
  if (!agent) {
    throw new Error(`No specialist agent registered for category: ${category}`);
  }
  return agent;
}

export function listAgentSummaries() {
  return Object.values(AGENT_REGISTRY).map((a) => ({
    category: a.category,
    name: a.name,
    description: a.description,
    modelProvider: a.modelProvider,
    evaluatorProvider: a.evaluatorProvider,
    allowedTopics: a.allowedTopics,
    defaultQuestionCount: a.defaultQuestionCount,
    rubric: a.rubric.map((r) => ({ key: r.key, label: r.label, weight: r.weight })),
  }));
}

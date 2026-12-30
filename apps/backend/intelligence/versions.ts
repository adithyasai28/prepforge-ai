/**
 * Central Model, Embedding, Rubric & Prompt Version Registry.
 * Ensures stored vectors and historical evaluations remain identifiable
 * and never silently mix incompatible embedding versions.
 */
export const VERSION_REGISTRY = {
  neuralModel: "minilm-l6-v2-q8-751bff3-v1",
  embeddingModel: "local-hash-ngram-v1",
  embeddingDimensions: 256,
  rubricVersion: "rubric-v2.0",
  promptVersion: "skill-policy-v2.0",
  recommendationVersion: "deterministic-v1.0",
  defaultLlmModel: process.env.QWEN_OPENROUTER_MODEL || "qwen/qwen-2.5-72b-instruct",
  githubLlmModel: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
  githubEvaluatorModel: "gemini-3.5-flash",
} as const;

export function isEmbeddingVersionCompatible(storedVersion?: string | null): boolean {
  return storedVersion === VERSION_REGISTRY.embeddingModel;
}

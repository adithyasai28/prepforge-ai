import { z } from "zod";

export const InterviewCategorySchema = z.enum([
  "GITHUB",
  "DSA",
  "CS_FUNDAMENTALS",
  "SYSTEM_DESIGN",
  "RESUME",
  "HR",
]);
export type InterviewCategory = z.infer<typeof InterviewCategorySchema>;

export const DifficultySchema = z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED"]);
export type Difficulty = z.infer<typeof DifficultySchema>;

export const TurnActionSchema = z.enum(["START", "ANSWER", "HINT", "SKIP"]);
export type TurnAction = z.infer<typeof TurnActionSchema>;

export interface EvaluationDimension {
  key: string;
  label: string;
  weight: number; // percentage, must sum to 100
  criteria: string;
}

export interface DimensionScore {
  key: string;
  label: string;
  weight: number;
  score: number; // 0..10
  comment: string;
}

export interface StructuredEvaluation {
  unscored?: boolean;
  answerScores?: { turn: number; score: number; comment: string }[];
  overallScore: number; // 0..10
  feedback: string;
  dimensions: DimensionScore[];
  strengths: string[];
  weaknesses: string[];
  missingConcepts: string[];
  suggestedImprovements: string[];
  topicsToRevise: string[];
  recommendedDifficulty: Difficulty;
  modelName: string;
  modelVersion?: string;
}

// Optional client estimates for coaching only. Never pass timing data to the grader.
export const speechSchema = z.object({
  words: z.number().int().min(2).max(100000),
  durationMs: z.number().int().positive().max(14400000),
  pauses: z.number().int().nonnegative(),
  longestMs: z.number().int().nonnegative(),
  provisional: z.boolean(),
  delivery:z.object({
    fillers:z.number().int().nonnegative(),
    repeats:z.number().int().nonnegative(),
    longestRun:z.number().int().positive(),
  }).optional(),
}).refine(s => (!s.delivery || (s.delivery.fillers+s.delivery.repeats<=s.words && s.delivery.longestRun<=s.words)) && s.pauses < s.words && s.longestMs <= s.durationMs &&
  (s.pauses === 0 ? s.longestMs === 0 : s.longestMs >= 1500 && s.longestMs + (s.pauses-1)*1500 <= s.durationMs));

export interface TurnMessage {
  failureScenario?: boolean;
  speech?: z.infer<typeof speechSchema>;
  review?: import('./designCoach').AnswerReview;
  type: "Assistant" | "User";
  message: string;
  tests?: import("../judge/cases").TestReport;
  drawing?: import("./hld").Drawing;
  action?: TurnAction | null;
  createdAt: Date;
}

export const DsaStageSchema = z.enum([
  "CLARIFY_AND_APPROACH",
  "CODE",
  "WALKTHROUGH",
  "EDGE_CASES",
  "COMPLEXITY",
  "DONE",
]);
export type DsaStage = z.infer<typeof DsaStageSchema>;

export interface DsaQuestionRef {
  id: string;
  title: string;
  topic: string;
  difficulty: string;
  contract?: string;
  sourceUrl?: string;
}

export interface DsaState {
  questions: DsaQuestionRef[];
  currentQuestionIndex: number;
  currentStage: DsaStage;
  totalQuestions: number;
}

export interface InterviewConfig {
  gaps?: {skill:string;previous:string}[];
  probes?: number;
  lastProbe?: string;
  hld?: import("./hld").Focus;
  drawing?: import("./hld").Drawing;
  github?: string;
  topics?: string[];
  subjects?: string[];
  language?: "JavaScript" | "TypeScript" | "C++" | "Java" | "Python" | "Agnostic";
  maxQuestions?: number;
  focus?: string;
  seniorityTitle?: string;
  experienceYears?: number;
  dsaQuestions?: DsaQuestionRef[];
  dsaQuestionIndex?: number;
  dsaStage?: DsaStage;
}

export interface AgentContext {
  interviewId: string;
  category: InterviewCategory;
  difficulty: Difficulty;
  experienceYears: number;
  seniorityTitle: string;
  seniorityGuidance: string;
  skillPolicy: string;
  ragContext?: string;
  currentQuestionIndex: number;
  maxQuestions: number;
  config: InterviewConfig;
  githubMetadata?: unknown;
  resumeData?: {
    fileName: string;
    parsedJson: unknown;
    rawText: string;
  } | null;
}

export interface AgentTurnResult {
  review?: import('./designCoach').AnswerReview;
  reply: string;
  modelName: string;
  nextQuestionIndex: number;
  nextDifficulty: Difficulty;
  meta: Record<string, unknown>;
  nextDsaQuestionIndex?: number;
  nextDsaStage?: DsaStage;
}

export interface AgentDefinition {
  category: InterviewCategory;
  name: string;
  description: string;
  modelProvider: "openrouter" | "qwen_mlx";
  evaluatorProvider: "gemini" | "qwen_mlx";
  allowedTopics: readonly string[];
  guardrails: readonly string[];
  defaultQuestionCount: number;
  difficultyRules: Record<Difficulty, string>;
  rubric: readonly EvaluationDimension[];
  systemPromptBuilder: (ctx: AgentContext) => string;
  generateTurn: (
    ctx: AgentContext,
    history: TurnMessage[],
    action: TurnAction,
    userMessage?: string
  ) => Promise<AgentTurnResult>;
  evaluate: (ctx: AgentContext, history: TurnMessage[]) => Promise<StructuredEvaluation>;
}

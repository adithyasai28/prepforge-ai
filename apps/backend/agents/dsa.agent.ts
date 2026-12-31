import { parseTurn, probePolicy } from "./followUp";
import { callQwenChat, getQwenModelId } from "../llm/qwen";
import { computeWeightedScore, buildQwenMessages, runQwenEvaluation, validateRubricWeights } from "./base";
import type {
  AgentContext,
  AgentDefinition,
  DsaStage,
  EvaluationDimension,
  TurnAction,
  TurnMessage,
} from "./types";

const RUBRIC: readonly EvaluationDimension[] = [
  { key: "problem_understanding", label: "Problem Understanding & Clarification", weight: 15, criteria: "Asks smart clarifying questions and explains a clear initial approach before coding." },
  { key: "approach_correctness", label: "Approach & Walkthrough", weight: 25, criteria: "Logical correctness and clear step-by-step walkthrough of their solution." },
  { key: "code_correctness", label: "Code Correctness", weight: 30, criteria: "Clean, bug-free, well-structured code written in the editor." },
  { key: "edge_case_handling", label: "Edge-Case Handling", weight: 15, criteria: "Identifies and handles empty inputs, duplicates, bounds, overflows, and corner cases." },
  { key: "complexity_analysis", label: "Time & Space Complexity", weight: 15, criteria: "Accurate Big-O time and space complexity analysis and optimization insight." },
];

validateRubricWeights(RUBRIC, "DSA Agent");

export const DSA_STAGE_ORDER: readonly DsaStage[] = [
  "CLARIFY_AND_APPROACH",
  "CODE",
  "WALKTHROUGH",
  "EDGE_CASES",
  "COMPLEXITY",
];

function getStageInstruction(
  stage: DsaStage,
  question: { id: string; title: string; topic: string; difficulty: string },
  qNum: number,
  total: number,
  action: TurnAction,
  language: string
): string {
  const qLabel = `Question ${qNum}/${total} (DB id: ${question.id}): "${question.title}" [Topic: ${question.topic}, Difficulty: ${question.difficulty}]`;

  if (action === "HINT") {
    return `The candidate asked for a hint on ${qLabel} during stage ${stage}. Be warm and encouraging—validate anything good in their thinking so far, reassure them it's totally fine to pause and think, and offer ONE concise conceptual nudge without giving away the full answer or code. Use natural spoken language (no markdown asterisks).`;
  }

  switch (stage) {
    case "CLARIFY_AND_APPROACH":
      return `Present ONLY this exact database question naturally like a friendly senior engineer: ${qLabel}. Briefly describe the problem clearly in 2-3 spoken sentences, then warmly invite the candidate to ask any clarifying questions about constraints or inputs and share how they'd approach it first—mentioning casually that we'll jump into the code editor right after we align on the approach. Use plain conversational text (no markdown asterisks).`;
    case "CODE":
      return `React warmly to the candidate's clarifying questions and approach for ${qLabel}—if anything was slightly off, encourage them kindly and guide them smoothly, then invite them to go ahead and write their solution in ${language === "Agnostic" ? "their preferred language (C++, Java, or Python)" : language} in the code editor panel and submit it whenever they're ready. Keep it natural and concise (no markdown asterisks).`;
    case "WALKTHROUGH":
      return `Review the candidate's submitted code for ${qLabel} like a supportive pair-programming partner: start with what they did well, gently note any bugs or things to watch out for, and invite them to walk you through their code step by step on a small example. Keep it conversational and concise (no markdown asterisks).`;
    case "EDGE_CASES":
      return `Respond warmly to the candidate's walkthrough for ${qLabel}, encourage their thinking, and ask what tricky edge cases they'd want to test and whether their solution handles them. Keep it conversational and concise (no markdown asterisks).`;
    case "COMPLEXITY":
      return `Acknowledge their edge-case thinking for ${qLabel} naturally, and ask them to talk through the time and space complexity (Big-O) of their approach and whether there's any way to optimize it further. Keep it conversational and concise (no markdown asterisks).`;
    case "DONE":
      return `Validate their complexity answer for ${qLabel} warmly and congratulate them on working through both problems. Let them know they can click the End button whenever they're ready to see their detailed feedback. Keep it natural and encouraging (no markdown asterisks).`;
  }
}

function advanceDsaState(
  questions: { id: string }[],
  curIdx: number,
  curStage: DsaStage,
  action: TurnAction
): { nextIdx: number; nextStage: DsaStage; transitionNote: string } {
  if (action === "START") {
    return { nextIdx: 0, nextStage: "CLARIFY_AND_APPROACH", transitionNote: "" };
  }
  if (action === "HINT") {
    return { nextIdx: curIdx, nextStage: curStage, transitionNote: "" };
  }
  if (action === "SKIP") {
    if (curIdx + 1 < questions.length) {
      return {
        nextIdx: curIdx + 1,
        nextStage: "CLARIFY_AND_APPROACH",
        transitionNote: "The candidate skipped the previous question. Acknowledge briefly and immediately present the next database question below.",
      };
    }
    return {
      nextIdx: curIdx,
      nextStage: "DONE",
      transitionNote: "The candidate skipped the final question. Wrap up warmly and tell them to click End for evaluation.",
    };
  }

  // Normal ANSWER progression through all 5 stages per question
  switch (curStage) {
    case "CLARIFY_AND_APPROACH":
      return { nextIdx: curIdx, nextStage: "CODE", transitionNote: "" };
    case "CODE":
      return { nextIdx: curIdx, nextStage: "WALKTHROUGH", transitionNote: "" };
    case "WALKTHROUGH":
      return { nextIdx: curIdx, nextStage: "EDGE_CASES", transitionNote: "" };
    case "EDGE_CASES":
      return { nextIdx: curIdx, nextStage: "COMPLEXITY", transitionNote: "" };
    case "COMPLEXITY":
      if (curIdx + 1 < questions.length) {
        return {
          nextIdx: curIdx + 1,
          nextStage: "CLARIFY_AND_APPROACH",
          transitionNote: "Briefly validate the candidate's time and space complexity answer for the previous question, then immediately transition to the SECOND database question below.",
        };
      }
      return { nextIdx: curIdx, nextStage: "DONE", transitionNote: "" };
    default:
      return { nextIdx: curIdx, nextStage: "DONE", transitionNote: "" };
  }
}

export const dsaAgent: AgentDefinition = {
  category: "DSA",
  name: "DSA Specialist Agent",
  description: "2-question DB-backed coding interview (clarify & approach → code editor → walkthrough → edge cases → complexity).",
  modelProvider: "qwen_mlx",
  evaluatorProvider: "qwen_mlx",
  allowedTopics: [
    "Fundamentals", "Sorting", "Arrays", "Linked Lists", "Recursion",
    "Bit Manipulation", "Stacks and Queues", "Sliding Window", "Heaps",
    "Greedy", "Binary Trees", "Binary Search", "Graphs",
    "Dynamic Programming", "Tries", "Strings",
  ],
  guardrails: [
    "STRICTLY ask ONLY the assigned database question(s) provided in the prompt—NEVER invent a random unrelated question.",
    "Follow the exact stage order for each question: Clarify & Approach -> Code -> Walkthrough -> Edge Cases -> Time & Space Complexity.",
    "Never ask HR or behavioural questions.",
    "Do not require a specific language unless selected (support C++, Java, Python).",
    "Keep feedback concise, constructive, and calibrated to the candidate's Seniority Title from SKILL.md.",
  ],
  defaultQuestionCount: 2,
  difficultyRules: {
    BEGINNER: "Focus on clean reasoning, readable code, basic edge cases, and core Big-O.",
    INTERMEDIATE: "Expect optimal patterns, bug-free code, thorough edge cases, and sharp complexity tradeoffs.",
    ADVANCED: "Demand optimal time/space solutions, subtle corner cases, and crisp engineering justifications.",
  },
  rubric: RUBRIC,
  systemPromptBuilder: (ctx) => {
    const lang = ctx.config.language || "Agnostic";
    const assigned = (ctx.config.dsaQuestions || [])
      .map((q, i) => `  Q${i + 1}. [${q.id}] "${q.title}" (${q.topic}, ${q.difficulty}) ${q.contract || ""}`)
      .join("\n");

    return `You are a specialised DSA technical interviewer.
Target Seniority Band: ${ctx.seniorityTitle} (${ctx.experienceYears} years experience).
Calibration Guidance: ${ctx.seniorityGuidance}
Preferred language: ${lang}.

## Assigned Database Questions for This Interview (USE ONLY THESE)
${assigned || "None assigned"}

Rules:
${dsaAgent.guardrails.map((g) => `- ${g}`).join("\n")}`;
  },
  generateTurn: async (ctx, history, action, userMessage) => {
    const questions = ctx.config.dsaQuestions || [];
    const curIdx = Math.min(Math.max(0, ctx.config.dsaQuestionIndex ?? 0), Math.max(0, questions.length - 1));
    const curStage: DsaStage = (ctx.config.dsaStage as DsaStage) || "CLARIFY_AND_APPROACH";
    const { nextIdx, nextStage, transitionNote } = advanceDsaState(questions, curIdx, curStage, action);

    const activeQ = questions[nextIdx] ?? questions[0] ?? {
      id: "dsa_unknown",
      title: "Two Sum",
      topic: "Arrays",
      difficulty: "medium",
    };

    const assessApproach = action === "ANSWER" && curStage === "CLARIFY_AND_APPROACH";
    const instruction = assessApproach ? "Assess the approach for " + activeQ.title + " only. Never explain an algorithm, disclose missing steps or write code. " + probePolicy(ctx,action) : [
      transitionNote,
      getStageInstruction(
        nextStage,
        activeQ,
        nextIdx + 1,
        Math.max(1, questions.length),
        action,
        ctx.config.language || "Agnostic"
      ),
    ]
      .filter(Boolean)
      .join(" ");

    const ragSection = ctx.ragContext ? `\n\n${ctx.ragContext}` : "";
    const systemPrompt = `${dsaAgent.systemPromptBuilder(ctx)}\n\n## Crucial Seniority Policy (SKILL.md)\n${ctx.skillPolicy}${ragSection}`;
    const messages = buildQwenMessages(systemPrompt, history, instruction, userMessage);

    const {content, model} = assessApproach && (ctx.config.probes??0)>=2
      ? {content:"[CODE]",model:getQwenModelId()}
      : await callQwenChat(messages,{temperature:0.35,maxTokens:450});

    const decision = parseTurn(content, ctx, action);
    // Accept a plain editor invitation when a provider ignores the control tag.
    // Keep all model-generated implementation details out of the transition.
    const ready = /^\s*\[CODE\]\s*$/i.test(content) ||
      (!content.includes("?") && /\b(?:implement|submit your code|start coding|write your solution)\b/i.test(content) &&
        !/\b(?:excellent|great|good|fantastic|try using|you could|you should)\b/i.test(content));
    const followUp = assessApproach && (ctx.config.probes ?? 0) < 2 && !ready;
    const stage = followUp ? curStage : nextStage;
    let reply = decision.reply;
    if (assessApproach) {
      if (!followUp) {
        reply = "Please implement your approach in the editor and submit your code when ready.";
      } else if (!decision.followUp) {
        reply = ctx.config.probes
          ? "How would your approach handle one concrete input from start to finish?"
          : "What information do you need at each step, and how would you use it?";
      }
    }
    return {
      reply,
      modelName: model,
      nextQuestionIndex: nextIdx + 1,
      nextDifficulty: ctx.difficulty,
      nextDsaQuestionIndex: nextIdx,
      nextDsaStage: stage,
      meta: {
        category: "DSA",
        action,
        questionId: activeQ.id,
        questionTitle: activeQ.title,
        questionTopic: activeQ.topic,
        stage,
        followUp,
        dsaQuestionIndex: nextIdx,
        seniorityTitle: ctx.seniorityTitle,
      },
    };
  },
  evaluate: async (ctx, history) => {
    const evaluation = await runQwenEvaluation(dsaAgent.name, RUBRIC, ctx, history);
    const questions = ctx.config.dsaQuestions?.filter(q => q.contract);
    if (!questions?.length) return evaluation;
    const results = questions.map(q => {
      const report = [...history].reverse().find(m => m.tests?.questionId === q.id)?.tests;
      return {
        score: report ? 10 * report.passed / report.total : 0,
        detail: q.title + " — " + (report ? report.passed + "/" + report.total + " passed" : "no submission"),
      };
    });
    const scores = Object.fromEntries(evaluation.dimensions.map(d => [d.key, { score: d.score, comment: d.comment }]));
    scores.code_correctness = {
      score: results.reduce((sum, r) => sum + r.score, 0) / results.length,
      comment: results.map(r => r.detail).join(" · "),
    };
    return { ...evaluation, ...computeWeightedScore(RUBRIC, scores) };
  },
};

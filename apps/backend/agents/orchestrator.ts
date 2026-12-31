import { priorGaps,guidance } from "../intelligence/adaptive";
import { recordSession } from "../intelligence/memory";
import { designState, type Drawing } from "./hld";
import { runCases } from "../judge/run";
import { prisma } from "../db";
import { scrapeGithub } from "../scrapers/github";
import { getQwenModelId } from "../llm/qwen";
import { getAgent } from "./registry";
import { selectDsaQuestionsForInterview } from "./dsaSelector";
import { deriveSeniorityFromExperience, loadSkillPolicy } from "./seniority";
import { retrieveCandidateRagContext } from "../intelligence/rag";
import { enqueueInterviewIntelligence } from "../intelligence/service";
import type {
  AgentContext,
  Difficulty,
  InterviewCategory,
  InterviewConfig,
  StructuredEvaluation,
  TurnAction,
  TurnMessage,
} from "./types";

export class OrchestratorError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = "OrchestratorError";
  }
}

export async function createInterviewSession(params: {
  userId?: string | null;
  category: InterviewCategory;
  difficulty?: Difficulty;
  config?: InterviewConfig;
  resumeId?: string | null;
}) {
  const { userId, category, config = {}, resumeId } = params;
  const agent = getAgent(category);

  // Automatically derive seniority tier from the candidate's profile experienceYears
  let experienceYears = 0;
  if (userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { experienceYears: true },
    });
    experienceYears = user?.experienceYears ?? 0;
  }
  const seniority = deriveSeniorityFromExperience(experienceYears);
  const derivedDifficulty = seniority.tier;

  let githubMetadata: unknown = undefined;
  let validResumeId: string | undefined = undefined;

  if (category === "GITHUB") {
    const rawGithub = config.github?.trim();
    if (!rawGithub) {
      throw new OrchestratorError(400, "A GitHub profile URL or username is required.");
    }
    const clean = rawGithub.endsWith("/") ? rawGithub.slice(0, -1) : rawGithub;
    const username = clean.split("/").pop() || clean;
    githubMetadata = await scrapeGithub(username);
  }

  if (category === "RESUME") {
    if (!resumeId) {
      throw new OrchestratorError(400, "Please upload or select a resume for a Resume-Based interview.");
    }
    const resume = await prisma.resume.findFirst({
      where: { id: resumeId, ...(userId ? { userId } : {}) },
    });
    if (!resume) {
      throw new OrchestratorError(404, "Selected resume not found.");
    }
    validResumeId = resume.id;
  }

  let extraConfig: Partial<InterviewConfig> = {};
  if (category === "DSA") {
    const selected = await selectDsaQuestionsForInterview(
      config.topics ?? [],
      derivedDifficulty,
      (config.language === "JavaScript" || config.language === "TypeScript")
    );
    extraConfig = {
      dsaQuestions: selected.map(q => q.contract ? { ...q, contract: config.language + " · " + q.contract } : q),
      dsaQuestionIndex: 0,
      dsaStage: "CLARIFY_AND_APPROACH",
      maxQuestions: selected.length,
    };
  }

  if ((config.hld || config.drawing) && category !== "SYSTEM_DESIGN") {
    throw new OrchestratorError(400, "Whiteboards require a system design interview.");
  }
  if (config.hld) {
    extraConfig.topics = [...(config.hld.problem ? [config.hld.problem] : []), ...config.hld.concepts];
  }
  const maxQuestions = config.hld ? 5 :
    category === "DSA"
      ? extraConfig.maxQuestions ?? 2
      : Math.min(12, Math.max(2, Number(config.maxQuestions) || agent.defaultQuestionCount));

  const interview = await prisma.interview.create({
    data: {
      userId: userId ?? null,
      category,
      difficulty: derivedDifficulty,
      config: {
        ...config,
        ...extraConfig,
        maxQuestions,
        seniorityTitle: seniority.title,
        experienceYears,
      } as any,
      githubMetadata: githubMetadata !== undefined ? JSON.stringify(githubMetadata) : undefined,
      resumeId: validResumeId ?? null,
      status: "Pre",
      modelName:
        agent.modelProvider === "openrouter"
          ? process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini"
          : getQwenModelId(),
    },
  });

  return {
    ...interview,
    seniorityTitle: seniority.title,
    experienceYears,
    dsaState:
      category === "DSA" && extraConfig.dsaQuestions
        ? {
            questions: extraConfig.dsaQuestions,
            currentQuestionIndex: 0,
            currentStage: "CLARIFY_AND_APPROACH" as const,
            totalQuestions: extraConfig.dsaQuestions.length,
          }
        : null,
  };
}

async function loadScopedContext(interviewId: string, ownerUserId?: string, drawing?: Drawing) {
  const interview = await prisma.interview.findFirst({
    where: {
      id: interviewId,
      ...(ownerUserId ? { userId: ownerUserId } : {}),
    },
    include: {
      conversations: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      resume: true,
      user: { select: { experienceYears: true } },
    },
  });

  if (!interview) {
    throw new OrchestratorError(404, "Interview not found.");
  }

  const agent = getAgent(interview.category as InterviewCategory);
  const config = (interview.config ?? {}) as InterviewConfig;
  const experienceYears = interview.user?.experienceYears ?? 0;
  const seniority = deriveSeniorityFromExperience(experienceYears);
  const skillPolicy = loadSkillPolicy();

  if (drawing && interview.category === "SYSTEM_DESIGN") config.drawing = drawing;

  // Retrieve concise personalized RAG evidence for authenticated candidates
  let ragContext = "";
  if (interview.userId) {
    const querySeed = [
      // Category is already a SQL filter. Include the active problem and board
      // in the search, including diagram updates from the current request.
      ...(config.topics ?? []),
      ...(config.drawing?.nodes.map(node=>node.label) ?? []),
      ...(config.subjects ?? []),
      config.focus,
      config.dsaQuestions?.[config.dsaQuestionIndex ?? 0]?.title,
      interview.conversations[interview.conversations.length - 1]?.message || "",
    ]
      .filter(Boolean)
      .join(" ");

    const rag = await retrieveCandidateRagContext({
      userId: interview.userId,
      category: interview.category,
      competency: interview.category,
      queryText: querySeed || interview.category,
      topK: 3,
    }).catch(() => null);
    ragContext = rag?.contextBlock || "";
  }

  // Strictly scope context per agent (no cross-agent data contamination)
  const ctx: AgentContext = {
    interviewId: interview.id,
    category: interview.category as InterviewCategory,
    difficulty: seniority.tier,
    experienceYears,
    seniorityTitle: seniority.title,
    seniorityGuidance: seniority.guidance,
    skillPolicy,
    ragContext,
    currentQuestionIndex: interview.currentQuestionIndex,
    maxQuestions: config.maxQuestions ?? agent.defaultQuestionCount,
    config,
    ...(interview.category === "GITHUB" ? { githubMetadata: interview.githubMetadata } : {}),
    ...(interview.category === "RESUME" && interview.resume
      ? {
          resumeData: {
            fileName: interview.resume.fileName,
            parsedJson: interview.resume.parsedJson,
            rawText: interview.resume.rawText,
          },
        }
      : {}),
  };

  const history: TurnMessage[] = interview.conversations.map((m) => ({
    type: m.type,
    message: m.message,
    action: m.action as TurnAction | null,
    failureScenario: (m.meta as Pick<TurnMessage, "failureScenario"> | null)?.failureScenario,
    review: (m.meta as Pick<TurnMessage, "review"> | null)?.review,
    tests: (m.meta as Pick<TurnMessage, "tests"> | null)?.tests,
    drawing: (m.meta as Pick<TurnMessage, "drawing"> | null)?.drawing,
    createdAt: m.createdAt,
  }));

  if(interview.userId && !history.length && interview.status==="Pre"){
    config.gaps=await priorGaps(interview.userId,ctx);
  }
  ctx.ragContext=[guidance(config),ragContext].filter(Boolean).join("\n");
  return { interview, agent, ctx, history };
}

export async function startInterviewTurn(interviewId: string, ownerUserId?: string) {
  const { interview, agent, ctx, history } = await loadScopedContext(interviewId, ownerUserId);
  const config = (interview.config ?? {}) as InterviewConfig;

  const dsaState =
    interview.category === "DSA" && Array.isArray(config.dsaQuestions)
      ? {
          questions: config.dsaQuestions,
          currentQuestionIndex: config.dsaQuestionIndex ?? 0,
          currentStage: config.dsaStage ?? "CLARIFY_AND_APPROACH",
          totalQuestions: config.dsaQuestions.length,
        }
      : null;

  // If already started (e.g. browser refresh), return existing state cleanly without duplicating question 1
  if (history.length > 0) {
    const lastAssistant = [...interview.conversations].reverse().find((m) => m.type === "Assistant");
    return {
      interviewId: interview.id,
      category: interview.category,
      difficulty: ctx.difficulty,
      seniorityTitle: ctx.seniorityTitle,
      experienceYears: ctx.experienceYears,
      status: interview.status,
      currentQuestionIndex: interview.currentQuestionIndex,
      maxQuestions: ctx.maxQuestions,
      messageId: lastAssistant?.id ?? null,
      reply: lastAssistant?.message ?? "",
      dsaState,
      transcript: interview.conversations.map((c) => ({
        id: c.id,
        type: c.type,
        content: c.message,
        action: c.action,
        createdAt: c.createdAt,
      })),
      design: interview.category === "SYSTEM_DESIGN" ? designState(config) : undefined,
      followUp: !!config.probes,
      resumed: true,
    };
  }

  const turn = await agent.generateTurn(ctx, [], "START");

  const assistantMsg = await prisma.message.create({
    data: {
      interviewId: interview.id,
      type: "Assistant",
      action: "START",
      message: turn.reply,
      meta: turn.meta as any,
    },
  });

  const updatedConfig =
    interview.category === "DSA" && turn.nextDsaStage
      ? {
          ...config,
          dsaQuestionIndex: turn.nextDsaQuestionIndex ?? 0,
          dsaStage: turn.nextDsaStage,
        }
      : config;

  await prisma.interview.update({
    where: { id: interview.id },
    data: {
      status: "InProgress",
      startedAt: interview.startedAt ?? new Date(),
      currentQuestionIndex: turn.nextQuestionIndex,
      modelName: turn.modelName,
      config: updatedConfig as any,
    },
  });

  return {
    interviewId: interview.id,
    category: interview.category,
    difficulty: ctx.difficulty,
    seniorityTitle: ctx.seniorityTitle,
    experienceYears: ctx.experienceYears,
    status: "InProgress",
    currentQuestionIndex: turn.nextQuestionIndex,
    maxQuestions: ctx.maxQuestions,
    messageId: assistantMsg.id,
    reply: turn.reply,
    dsaState:
      interview.category === "DSA" && Array.isArray(updatedConfig.dsaQuestions)
        ? {
            questions: updatedConfig.dsaQuestions,
            currentQuestionIndex: updatedConfig.dsaQuestionIndex ?? 0,
            currentStage: updatedConfig.dsaStage ?? "CLARIFY_AND_APPROACH",
            totalQuestions: updatedConfig.dsaQuestions.length,
          }
        : null,
    design: interview.category === "SYSTEM_DESIGN" ? designState(config) : undefined,
    resumed: false,
  };
}

export async function handleInterviewTurn(params: {
  interviewId: string;
  ownerUserId?: string;
  action: TurnAction;
  message?: string;
  code?: string;
  drawing?: Drawing;
  speech?: TurnMessage["speech"];
  clientTurnId?: string;
}) {
  const { interviewId, ownerUserId, action, message, code, clientTurnId } = params;
  const { interview, agent, ctx, history } = await loadScopedContext(interviewId, ownerUserId, params.drawing);
  const config = ctx.config;

  if (interview.status === "Evaluating") throw new OrchestratorError(409, "Evaluation in progress.");
  if (interview.status === "Done") {
    throw new OrchestratorError(409, "This interview has already been completed.");
  }


  const trimmedMsg = message?.trim() || "";
  const trimmedCode = code?.trim() || "";
  const combinedAnswer =
    trimmedCode && trimmedMsg
      ? `${trimmedMsg}\n\n\`\`\`\n${trimmedCode}\n\`\`\``
      : trimmedCode
        ? `\`\`\`\n${trimmedCode}\n\`\`\``
        : trimmedMsg;

  if (action === "ANSWER" && !combinedAnswer) {
    throw new OrchestratorError(400, "Answer or code submission cannot be empty.");
  }

  // Idempotency guard for retries
  if (clientTurnId) {
    const existing = await prisma.message.findFirst({
      where: { interviewId: interview.id, clientTurnId },
    });
    if (existing) {
      const lastAssistant = await prisma.message.findFirst({
        where: { interviewId: interview.id, type: "Assistant" },
        orderBy: { createdAt: "desc" },
      });
      return {
        interviewId: interview.id,
        messageId: lastAssistant?.id ?? null,
        reply: lastAssistant?.message ?? "",
        currentQuestionIndex: interview.currentQuestionIndex,
        maxQuestions: ctx.maxQuestions,
        difficulty: interview.difficulty,
        followUp: !!config.probes,
        duplicate: true,
      };
    }
  }

  if (action === "START" || interview.status !== "InProgress") {
    throw new OrchestratorError(409, "Start the interview before submitting an answer.");
  }
  if (ctx.category === "SYSTEM_DESIGN" && ctx.currentQuestionIndex > ctx.maxQuestions) {
    throw new OrchestratorError(409, "All questions completed. Select End to get feedback.");
  }
  let tests: TurnMessage["tests"];
  if (interview.category === "DSA" && (config.language === "JavaScript" || config.language === "TypeScript") && action === "ANSWER") {
    const q = config.dsaQuestions?.[config.dsaQuestionIndex ?? 0];
    if (config.dsaStage === "CODE" && !trimmedCode) {
      throw new OrchestratorError(400, "Use Submit Code to run the tests.");
    }
    if (trimmedCode && q?.contract && config.dsaStage !== "CLARIFY_AND_APPROACH") {
      if (trimmedCode.length > 16000) throw new OrchestratorError(400, "Limit solutions to 16,000 characters.");
      try {
        tests = await runCases(q.id, trimmedCode, config.language);
      } catch {
        throw new OrchestratorError(503, "Local test runner unavailable. Retry in a moment.");
      }
    }
  }

  const displayUserMsg =
    action === "HINT"
      ? trimmedMsg || "Could I get a hint for this question?"
      : action === "SKIP"
        ? "Skipped this question."
        : combinedAnswer;

  const agentInput = tests
    ? displayUserMsg + "\n[Local tests: " + tests.passed + "/" + tests.total + " passed, " + tests.errors + " errors.]"
    : displayUserMsg;
  const turn = await agent.generateTurn(ctx, history, action, agentInput);

  if (action !== "HINT") {
    if (turn.meta.followUp) {
      config.probes = (config.probes ?? 0) + 1;
      config.lastProbe = turn.reply;
    } else {
      delete config.probes;
      delete config.lastProbe;
    }
  }

  const updatedConfig =
    interview.category === "DSA" && turn.nextDsaStage
      ? {
          ...config,
          dsaQuestionIndex: turn.nextDsaQuestionIndex ?? config.dsaQuestionIndex ?? 0,
          dsaStage: turn.nextDsaStage,
        }
      : config;

  // Keep model calls outside the transaction. Reject stale turns and save the pair together.
  const assistantMsg = await prisma.$transaction(async tx => {
    const claim = await tx.interview.updateMany({
      where: { id: interview.id, updatedAt: interview.updatedAt, status: "InProgress" },
      data: {
        currentQuestionIndex: turn.nextQuestionIndex,
        difficulty: turn.nextDifficulty,
        modelName: turn.modelName,
        config: updatedConfig as any,
      },
    });
    if (!claim.count) throw new OrchestratorError(409, "Interview changed. Refresh before trying again.");
    const time = Math.max(Date.now(), (history.at(-1)?.createdAt.getTime() ?? 0) + 1);
    await tx.message.create({
      data: {
        interviewId, type: "User", action, message: displayUserMsg,
        clientTurnId: clientTurnId || null, createdAt: new Date(time),
        meta: {
          ...(config.drawing && { drawing: config.drawing }),
          ...(trimmedCode && { hasCode: true, codeLength: trimmedCode.length, tests }),
          ...(turn.review && { review: turn.review }),
          ...(action === "ANSWER" && params.speech && { speech: params.speech }),
        },
      },
    });
    return tx.message.create({
      data: { interviewId, type: "Assistant", action, message: turn.reply,
        createdAt: new Date(time + 1), meta: turn.meta as any },
    });
  });

  return {
    interviewId: interview.id,
    followUp: !!updatedConfig.probes,
    messageId: assistantMsg.id,
    reply: turn.reply,
    currentQuestionIndex: turn.nextQuestionIndex,
    maxQuestions: ctx.maxQuestions,
    difficulty: turn.nextDifficulty,
    dsaState:
      interview.category === "DSA" && Array.isArray(updatedConfig.dsaQuestions)
        ? {
            questions: updatedConfig.dsaQuestions,
            currentQuestionIndex: updatedConfig.dsaQuestionIndex ?? 0,
            currentStage: updatedConfig.dsaStage ?? "CLARIFY_AND_APPROACH",
            totalQuestions: updatedConfig.dsaQuestions.length,
          }
        : null,
    tests,
    duplicate: false,
  };
}

/**
 * Atomically transitions status -> Evaluating so concurrent requests never double-evaluate.
 */
export async function completeAndEvaluateInterview(interviewId: string, ownerUserId?: string, drawing?: Drawing) {
  const { interview, agent, ctx, history } = await loadScopedContext(interviewId, ownerUserId);

  if (interview.status === "Done") {
    return {
      status: "Done" as const,
      score: interview.score,
      overallScore: interview.overallScore ?? interview.score,
      feedback: interview.feedback,
      evaluation: interview.evaluation as StructuredEvaluation | null,
    };
  }

  if (drawing && interview.category === "SYSTEM_DESIGN") ctx.config.drawing = drawing;
  const claimed = await prisma.interview.updateMany({
    where: {
      id: interview.id,
      updatedAt: interview.updatedAt,
      status: { notIn: ["Evaluating", "Done"] },
    },
    data: { status: "Evaluating", ...(ctx.config.drawing && {config: ctx.config as any}) },
  });

  if (claimed.count === 0) {
    const current = await prisma.interview.findUnique({ where: { id: interview.id }, select: { status: true } });
    if (current?.status === "InProgress") throw new OrchestratorError(409, "An answer just arrived. Select End again to include it.");
    return {
      status: "Evaluating" as const,
      score: interview.score,
      overallScore: interview.overallScore ?? interview.score,
      feedback: interview.feedback,
      evaluation: interview.evaluation as StructuredEvaluation | null,
    };
  }

  try {
    const evalResult = await agent.evaluate(ctx, history);
    await prisma.$transaction(async tx => {
      const completed = await tx.interview.update({
        where: { id: interview.id },
        data: {
          status: "Done",
          score: Math.round(evalResult.overallScore),
          overallScore: evalResult.unscored ? null : evalResult.overallScore,
          feedback: evalResult.feedback,
          evaluation: evalResult as any,
          modelName: evalResult.modelName,
          modelVersion: evalResult.modelVersion ?? null,
          completedAt: new Date(),
        },
      });

      if (interview.userId) await recordSession(tx, {...completed, conversations: interview.conversations});

      // Persist the job atomically with the result.
      if (interview.userId && !evalResult.unscored) {
        await enqueueInterviewIntelligence(tx, {
          interviewId: interview.id,
          userId: interview.userId,
          category: interview.category as InterviewCategory,
          overallScore: evalResult.overallScore,
        });
      }
    });

    return {
      status: "Done" as const,
      score: Math.round(evalResult.overallScore),
      overallScore: evalResult.overallScore,
      feedback: evalResult.feedback,
      evaluation: evalResult,
    };
  } catch (err) {
    // Release lock so the user can retry evaluation
    await prisma.interview.update({
      where: { id: interview.id },
      data: { status: "InProgress" },
    }).catch(() => {});
    throw err;
  }
}

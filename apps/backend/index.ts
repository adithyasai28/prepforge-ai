import "dotenv/config";
import http from "http";
import path from "path";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { PreInterviewBody } from "./types";
import { prisma } from "./db";
import { attachUser } from "./auth/middleware";
import { authRouter } from "./auth/routes";
import { resumesRouter } from "./routes/resumes";
import { interviewsRouter } from "./routes/interviews";
import { dashboardRouter } from "./routes/dashboard";
import { intelligenceRouter } from "./routes/intelligence";
import { initializeIntelligenceEngine } from "./intelligence/service";
import { jobQueue } from "./infra/jobQueue";
import { attachDeepgramSttProxy, synthesizeSpeech } from "./voice";
import { checkQwenHealth } from "./llm/qwen";
import {
  completeAndEvaluateInterview,
  createInterviewSession,
  handleInterviewTurn,
  OrchestratorError,
  startInterviewTurn,
} from "./agents/orchestrator";
const app = express();

const frontendDist = path.resolve(
  process.cwd(),
  "../frontend/dist"
);

// Serve React frontend static assets
app.use(express.static(frontendDist));

app.use(express.static(frontendDist));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow local dev origins and curl/non-browser requests with credentials
      if (!origin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        callback(null, true);
      } else {
        callback(null, true);
      }
    },
    credentials: true,
  })
);
app.use(express.text({ type: ["application/sdp", "text/plain"] }));
app.use(attachUser);

app.get("/health", async (req, res) => {
  if (!req.user?.isAdmin) return res.json({ status: "ok" });
  const qwen = await checkQwenHealth();
  res.json({
    status: "ok",
    env: {
      DATABASE_URL: Boolean(process.env.DATABASE_URL),
      OPENROUTER_API_KEY: Boolean(process.env.OPENROUTER_API_KEY),
      OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || "openai/gpt-4o-mini",
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
      DEEPGRAM_API_KEY: Boolean(process.env.DEEPGRAM_API_KEY),
      DEEPGRAM_TTS_MODEL: process.env.DEEPGRAM_TTS_MODEL || "aura-2-thalia-en",
      DEEPGRAM_STT_MODEL: process.env.DEEPGRAM_STT_MODEL || "nova-3",
      PROXY_URL: Boolean(process.env.PROXY_URL),
    },
    qwenMlx: qwen,
  });
});

// New Multi-Agent Platform Routes
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/resumes", resumesRouter);
app.use("/api/v1/interviews", interviewsRouter);
app.use("/api/v1/dashboard", dashboardRouter);
app.use("/api/v1/intelligence", intelligenceRouter);

// Preserved Shared Deepgram Aura-2 TTS Endpoint
app.post("/api/v1/voice/tts", async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const model = typeof req.body?.model === "string" ? req.body.model.trim() : undefined;

  if (!text) {
    res.status(400).json({ error: "Request body must include a non-empty 'text' string" });
    return;
  }

  if (!process.env.DEEPGRAM_API_KEY) {
    res.status(503).json({ error: "DEEPGRAM_API_KEY is not configured" });
    return;
  }

  try {
    const result = await synthesizeSpeech(text, model);
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("X-Deepgram-Model", result.model);
    res.send(Buffer.from(result.audio));
  } catch (error) {
    console.error("Deepgram TTS error:", error);
    res.status(502).json({ error: "Failed to synthesize speech with Deepgram" });
  }
});

// Preserved Legacy GitHub Interview Routes (routed cleanly through the Orchestrator)
app.post("/api/v1/pre-interview", async (req, res) => {
  const { success, data } = PreInterviewBody.safeParse(req.body);
  if (!success) {
    res.status(411).json({ message: "Incorrect body" });
    return;
  }

  try {
    const interview = await createInterviewSession({
      userId: req.user?.id ?? null,
      category: "GITHUB",
      difficulty: "INTERMEDIATE",
      config: { github: data.github },
    });
    res.json({ id: interview.id });
  } catch (err) {
    if (err instanceof OrchestratorError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    console.error("pre-interview error:", err);
    res.status(500).json({ error: "Failed to analyze GitHub profile" });
  }
});

app.post("/api/v1/session/:interviewId", async (req, res) => {
  if (!process.env.OPENROUTER_API_KEY) {
    res.status(503).json({ error: "OPENROUTER_API_KEY is not configured" });
    return;
  }

  if (
    req.is("application/sdp") ||
    (typeof req.body === "string" && req.body.trimStart().startsWith("v=0"))
  ) {
    res.status(501).json({
      error:
        "OpenRouter does not support WebRTC Realtime SDP sessions. Use JSON POST /api/v1/session/:interviewId and /message instead.",
    });
    return;
  }

  try {
    const result = await startInterviewTurn(req.params.interviewId, req.user?.id);
    res.json(result);
  } catch (error) {
    if (error instanceof OrchestratorError) {
      res.status(error.statusCode).json({ message: error.message });
      return;
    }
    console.error("OpenRouter session start error:", error);
    res.status(500).json({ error: "Failed to start OpenRouter interview session" });
  }
});

app.post("/api/v1/session/:interviewId/message", async (req, res) => {
  if (!process.env.OPENROUTER_API_KEY) {
    res.status(503).json({ error: "OPENROUTER_API_KEY is not configured" });
    return;
  }

  try {
    const result = await handleInterviewTurn({
      interviewId: req.params.interviewId,
      ownerUserId: req.user?.id,
      action: "ANSWER",
      message: req.body?.message,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof OrchestratorError) {
      res.status(error.statusCode).json({ error: error.message });
      return;
    }
    console.error("OpenRouter chat error:", error);
    res.status(500).json({ error: "Failed to generate interviewer response" });
  }
});

app.post("/api/v1/session/user/response/:interviewId", async (req, res) => {
  const { message } = req.body;
  await prisma.message.create({
    data: {
      interviewId: req.params.interviewId!,
      type: "User",
      message: String(message || ""),
    },
  });
  res.json({ message: "Message saved" });
});

app.get("/api/v1/result/:interviewId", async (req, res) => {
  const interview = await prisma.interview.findFirst({
    where: { id: req.params.interviewId },
    include: { conversations: { orderBy: { createdAt: "asc" } } },
  });

  if (!interview) {
    res.status(411).json({ message: "Interview not found" });
    return;
  }

  res.json({
    score: interview.score,
    overallScore: interview.overallScore ?? interview.score,
    feedback: interview.feedback,
    evaluation: interview.evaluation,
    transcript: interview.conversations.map((c) => ({
      type: c.type,
      content: c.message,
      createdAt: c.createdAt,
    })),
    status: interview.status,
  });

  if (interview.status !== "Done" && interview.status !== "Evaluating") {
    completeAndEvaluateInterview(interview.id).catch((error) => {
      console.error("Result calculation error:", error);
    });
  }
});

// Serve React frontend for all non-API routes
app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/")) {
    return next();
  }

  res.sendFile(path.join(frontendDist, "index.html"), (err) => {
    if (err) {
      next(err);
    }
  });
});

const PORT = Number(process.env.PORT) || 3001;
const missingEnvVars = [
  "DATABASE_URL",
  "OPENROUTER_API_KEY",
  "GEMINI_API_KEY",
  "DEEPGRAM_API_KEY",
].filter((key) => !process.env[key]);

const server = http.createServer(app);
attachDeepgramSttProxy(server);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend server running on http://localhost:${PORT}`);
  console.log(`Deepgram STT WebSocket proxy ready at ws://localhost:${PORT}/api/v1/voice/stt`);
  if (missingEnvVars.length > 0) {
    console.warn(
      `Warning: Missing environment variables in apps/backend/.env: ${missingEnvVars.join(", ")}`
    );
  }
  initializeIntelligenceEngine().catch((err) => {
    console.error("[IntelligenceEngine] Initialization failed:", err);
  });
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.log(`[Server] Received ${signal}, shutting down worker gracefully...`);
    jobQueue
      .stop()
      .catch(() => {})
      .finally(() => {
        server.close(() => process.exit(0));
      });
  });
}

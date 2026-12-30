# PrepForge AI — Technical Documentation

> Dense, source-verified engineering reference for extending PrepForge AI with minimal context scanning.  
> Companion machine-parseable graph: [`docs/KNOWLEDGE_GRAPH.json`](./KNOWLEDGE_GRAPH.json) | Agentic handoff guide: [`read.md`](../read.md)

---

## 1. System Architecture

```mermaid
flowchart TB
  subgraph FE["Frontend — apps/frontend (Bun + React 19 + Router 7 + Tailwind v4)"]
    Pages["Pages: Login, Register, Dashboard, Setup, LiveInterview, Result, Intelligence, History, Resumes, Profile"]
    ApiClient["lib/api.ts (Axios withCredentials) + lib/config.ts"]
  end

  subgraph BE["Backend — apps/backend (Bun + Express 5 + TS)"]
    Entry["index.ts (:3001)"]
    Auth["auth/ (Argon2id + SHA-256 cookie sessions)"]
    Voice["voice.ts (Aura-2 TTS + Nova-3 WS STT proxy)"]
    Routes["routes/ (interviews, resumes, dashboard, intelligence)"]
    Orch["agents/orchestrator.ts"]
    Seniority["agents/seniority.ts <- SKILL.md (10s TTL)"]
    Reg["agents/registry.ts (6 isolated agents)"]
    DsaSel["agents/dsaSelector.ts"]
    Qwen["llm/qwen.ts (openrouter | mlx)"]
    Infra["infra/ (BinaryHeap, LruTtlCache, Idempotency, EventBus, JobQueue)"]
    Intel["intelligence/ (Embeddings, VectorStore, RAG, Recommender, Versions)"]
  end

  subgraph DB["PostgreSQL 16 (Prisma 7 + @prisma/adapter-pg)"]
    Tables["User, Session, Resume, Interview, Message, DsaQuestion, BackgroundJob, DomainEvent, IdempotencyRecord, CandidateSkillProfile, SkillEvidence, Recommendation"]
  end

  subgraph EXT["External APIs & Optional Local ML"]
    OR["OpenRouter (gpt-4o-mini / qwen-2.5-72b-instruct)"]
    GM["Google Gemini (gemini-3.5-flash)"]
    DG["Deepgram (Aura-2 / Nova-3)"]
    GH["GitHub REST API"]
    MLX["ml/server.py (:8001 Qwen2.5-3B 4-bit + LoRA)"]
  end

  Pages --> ApiClient --> Entry
  Pages <--> Voice <--> DG
  Entry --> Auth --> Routes
  Routes --> Orch
  Orch --> Seniority
  Orch --> Reg
  Orch --> DsaSel --> Tables
  Orch --> Intel
  Orch --> Infra
  Orch --> GH
  Reg -->|GITHUB| OR
  Reg -->|GITHUB eval| GM
  Reg -->|5 Qwen agents| Qwen
  Qwen -->|openrouter| OR
  Qwen -.->|mlx| MLX
  Orch <--> Tables
  Infra <--> Tables
  Intel <--> Tables
```

---

## 2. Monorepo & Build Layout

- **Tooling:** Turborepo (`turbo.json`), Bun `1.4.5` (`workspaces: ["apps/*", "packages/*"]`).
- **Apps:**
  - `apps/backend` — Express 5 API + WebSocket voice proxy + Prisma 7 PostgreSQL client (`apps/backend/generated/prisma`).
  - `apps/frontend` — Bun-bundled React 19 SPA (`src/index.ts`, `src/build.ts`, `src/App.tsx`).
- **Shared Packages:** `packages/ui`, `packages/eslint-config`, `packages/typescript-config`.
- **ML Pipeline:** `ml/` (standalone Python FastAPI + MLX-LM LoRA pipeline, optional).
- **Authoritative Runtime Policy:** `SKILL.md` (loaded by `apps/backend/agents/seniority.ts` with 10s cache).

---

## 3. Complete HTTP & WebSocket API Contract

### Core & Voice (`apps/backend/index.ts`)
| Method / Proto | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Env presence flags + `checkQwenHealth()` |
| `POST` | `/api/v1/voice/tts` | Public | Body `{ text, model? }` -> streams `audio/mpeg` from Deepgram Aura-2 |
| `WS` | `/api/v1/voice/stt` | Public | Proxies binary Opus chunks to Deepgram Nova-3 (`endpointing=700`, `utterance_end_ms=1500`); accepts `{"type":"Finalize"}` / `{"type":"CloseStream"}` |

### Auth (`apps/backend/auth/routes.ts` — `/api/v1/auth`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/register` | Public | Zod-validated signup; Argon2id hash via `Bun.password`; sets `ai_interview_session` cookie |
| `POST` | `/login` | Public | Verifies Argon2id password; creates DB session |
| `POST` | `/logout` | Public | Deletes session row and clears cookie |
| `GET` | `/me` | `requireAuth` | Returns `{ user: PublicUser }` |
| `PATCH` | `/me` | `requireAuth` | Updates `username` and/or `experienceYears` |
| `DELETE` | `/me` | `requireAuth` | Cascade deletes user and clears cookie |

### Interviews (`apps/backend/routes/interviews.ts` — `/api/v1/interviews`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/agents` | Public | Lists summaries + rubric weights for all 6 agents |
| `GET` | `/dsa-topics` | Public | Active `DsaQuestion` topic counts from Postgres |
| `POST` | `/` | `requireAuth` | Creates interview; auto-derives seniority from `user.experienceYears`; scrapes GitHub or selects 2 DSA questions |
| `GET` | `/` | `requireAuth` | Lists user's interviews (optional `?category=&status=`) |
| `GET` | `/:id` | `requireAuth` | Full interview + ordered transcript |
| `POST` | `/:id/start` | `requireAuth` | Idempotent start; if messages already exist returns `resumed: true` |
| `POST` | `/:id/message` | `requireAuth` | Body `{ action: START\|ANSWER\|HINT\|SKIP, message?, code?, clientTurnId? }` |
| `POST` | `/:id/complete` | `requireAuth` | Atomic evaluation lock -> rubric scoring -> enqueues intelligence job |
| `GET` | `/:id/result` | `requireAuth` | Evaluation JSON, overall score, transcript |

### Resumes (`apps/backend/routes/resumes.ts` — `/api/v1/resumes`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/upload` | `requireAuth` | Multipart field `resume` (PDF, max 8 MB) -> `pdf-parse` + `parseResumeEvidence` |
| `GET` | `/` | `requireAuth` | Lists user's resumes (excludes `rawText`) |
| `GET` | `/:id` | `requireAuth` | Single resume metadata + `parsedJson` |
| `DELETE` | `/:id` | `requireAuth` | Deletes resume scoped by `userId` |

### Dashboard & Intelligence
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/dashboard/` | `requireAuth` | 6 category cards, avg scores, weakTopics, seniority, resumeCount, model status |
| `GET` | `/api/v1/intelligence/overview` | `requireAuth` | Skill profiles, recommendations, recent evidence |
| `POST` | `/api/v1/intelligence/search` | `requireAuth` | Hybrid semantic search `{ query, category?, topK? }` (max `topK=15`) |
| `GET` | `/api/v1/intelligence/infra` | `requireAuth` | JobQueue stats, counts by status, dead-letter jobs, recent events, LRU cache stats, `VERSION_REGISTRY`, memory |
| `POST` | `/api/v1/intelligence/jobs/:id/retry` | `requireAuth` | Requeues a `DEAD_LETTER` or `FAILED` background job |

### Legacy GitHub Routes (`apps/backend/index.ts`)
- `POST /api/v1/pre-interview` -> `createInterviewSession({ category: "GITHUB" })`
- `POST /api/v1/session/:interviewId` -> `startInterviewTurn` (returns 501 for SDP WebRTC payloads)
- `POST /api/v1/session/:interviewId/message` -> `handleInterviewTurn`
- `POST /api/v1/session/user/response/:interviewId` -> raw message insert
- `GET /api/v1/result/:interviewId` -> triggers async `completeAndEvaluateInterview` if not Done/Evaluating

---

## 4. Interview Lifecycle & DSA State Machine

```mermaid
stateDiagram-v2
  [*] --> Pre: POST /api/v1/interviews
  Pre --> InProgress: POST /:id/start
  InProgress --> InProgress: POST /:id/message (START|ANSWER|HINT|SKIP)
  InProgress --> Evaluating: POST /:id/complete (atomic updateMany lock)
  Evaluating --> Done: agent.evaluate() succeeds + enqueue intelligence job
  Evaluating --> InProgress: agent.evaluate() throws (lock released)
  Done --> [*]
```

### DSA 5-Stage Sub-Machine (`apps/backend/agents/dsa.agent.ts`)
Per assigned `DsaQuestion` (always 2 active DB questions; guaranteed 2 distinct topics when `>=2` topics selected):
1. `CLARIFY_AND_APPROACH` -> presents DB question; asks clarifications + approach (no code yet).
2. `CODE` -> validates approach; prompts candidate to submit code in editor.
3. `WALKTHROUGH` -> evaluates submitted code; asks step-by-step walkthrough.
4. `EDGE_CASES` -> asks for corner/edge cases.
5. `COMPLEXITY` -> asks Big-O time & space complexity -> advances to Question 2 `CLARIFY_AND_APPROACH` or `DONE`.
- `HINT` keeps `(questionIndex, stage)` unchanged.
- `SKIP` advances immediately to next question's `CLARIFY_AND_APPROACH` or `DONE`.

---

## 5. Multi-Agent Architecture & Seniority Calibration

All agents implement `AgentDefinition` (`apps/backend/agents/types.ts`) and are registered in `AGENT_REGISTRY` (`apps/backend/agents/registry.ts`). **Agents never import or call each other.**

| Category | Agent File | Turn Model | Evaluator Model |
|---|---|---|---|
| `GITHUB` | `agents/github.agent.ts` | OpenRouter (`sideband.ts`) | Gemini `gemini-3.5-flash` (`result.ts`) |
| `DSA` | `agents/dsa.agent.ts` | `llm/qwen.ts` | `llm/qwen.ts` (`runQwenEvaluation`) |
| `CS_FUNDAMENTALS` | `agents/cs.agent.ts` | `llm/qwen.ts` | `llm/qwen.ts` (`runQwenEvaluation`) |
| `SYSTEM_DESIGN` | `agents/systemDesign.agent.ts` | `llm/qwen.ts` | `llm/qwen.ts` (`runQwenEvaluation`) |
| `RESUME` | `agents/resume.agent.ts` | `llm/qwen.ts` | `llm/qwen.ts` (`runQwenEvaluation`) |
| `HR` | `agents/hr.agent.ts` | `llm/qwen.ts` | `llm/qwen.ts` (`runQwenEvaluation`) |

`orchestrator.ts` enforces:
- **Scoped context projection:** only `GITHUB` receives `githubMetadata`; only `RESUME` receives `resumeData`.
- **Idempotency:** `clientTurnId` unique per `(interviewId, clientTurnId)` prevents duplicate turn writes on retry.
- **History window:** `base.ts` keeps the last `8` messages (`MAX_HISTORY_MESSAGES = 8`) to fit compact context windows.
- **Rubric invariant:** `validateRubricWeights()` throws on load if weights do not sum to `100`.

### Seniority Mapping (`SKILL.md` & `agents/seniority.ts`)
- `<= 1` yr: **Fresher** (`BEGINNER`)
- `<= 3` yrs: **SDE 1** (`BEGINNER`)
- `<= 5` yrs: **SDE 2** (`INTERMEDIATE`)
- `<= 8` yrs: **SDE 3 / Senior Software Engineer** (`ADVANCED`)
- `<= 12` yrs: **Manager** (`ADVANCED`)
- `<= 15` yrs: **Senior Manager** (`ADVANCED`)
- `> 15` yrs: **Principal Software Engineer** (`ADVANCED`)

---

## 6. Database Schema Summary (`apps/backend/prisma/schema.prisma`)

- **Prisma 7** generates client to `apps/backend/generated/prisma` (import from `./generated/prisma/client`).
- **Core tables:** `User`, `Session`, `Resume`, `Interview`, `Message`, `DsaQuestion`.
- **Infra tables:** `BackgroundJob`, `DomainEvent`, `IdempotencyRecord`.
- **Intelligence tables:** `CandidateSkillProfile` (`@@unique([userId, competency])`), `SkillEvidence` (stores 256-dim embedding JSON + version tags), `Recommendation` (`@@unique([userId, competency, topic])`).
- **Enums:** `MessageType`, `InterviewStatus`, `InterviewCategory`, `Difficulty`, `TurnAction`, `JobStatus`, `EventStatus`, `FailureKind`.
- **Cascade rules:** deleting a `User` cascades to `Session`, `Resume`, `Interview`, `CandidateSkillProfile`, `SkillEvidence`, `Recommendation`. Deleting `Resume` sets `Interview.resumeId = NULL`.

---

## 7. Intelligence Engine & Zero-Cost Infra

```mermaid
flowchart LR
  Done["Interview -> Done"] --> Enq["enqueueInterviewIntelligence()"]
  Enq --> JQ["BackgroundJobQueue (BinaryHeap, concurrency=2)"]
  JQ --> EB["eventBus.publish('InterviewCompleted')"]
  EB --> H1["handleEvidenceExtraction (runIdempotent)"]
  EB --> H2["handleProfileUpdate (EMA 0.6/0.4 + invalidateUserCaches)"]
  EB --> H3["recommendation refresh (generateRecommendations)"]
  H1 --> Embed["generateLocalEmbedding (256-dim FNV-1a Float32Array)"]
  Embed --> SE[("SkillEvidence")]
```

- **Local Embeddings (`intelligence/embeddings.ts`):** deterministic 256-dim L2-normalized signed feature hashing with unigrams, bigrams, char 4-grams, and CS synonym expansion (`CONCEPT_GROUPS`).
- **VectorStore (`intelligence/vectorStore.ts`):** exact cosine similarity + bounded Min-Heap Top-K + strict `userId` filter + `isEmbeddingVersionCompatible()` check + hybrid signal ranking (semantic, keyword, topicMatch, categoryMatch, recency, quality).
- **RAG (`intelligence/rag.ts`):** loads up to `150` compatible `SkillEvidence` rows for the user, caches in `retrievalCache` (`capacity=300, ttl=45s`), emits `contextBlock` capped at `900` chars.
- **Version Registry (`intelligence/versions.ts`):**
  - `embeddingModel`: `"local-hash-ngram-v1"`
  - `embeddingDimensions`: `256`
  - `rubricVersion`: `"rubric-v1.0"`
  - `promptVersion`: `"skill-policy-v1.0"`
  - `recommendationVersion`: `"deterministic-v1.0"`

---

## 8. Environment Variables (`apps/backend/.env.example`)

| Variable | Required | Default | Used By |
|---|---|---|---|
| `DATABASE_URL` | Yes | — | `db.ts`, Prisma CLI |
| `OPENROUTER_API_KEY` | Yes (default mode) | — | `sideband.ts`, `llm/qwen.ts` |
| `OPENROUTER_MODEL` | No | `openai/gpt-4o-mini` | `sideband.ts`, `orchestrator.ts` |
| `QWEN_PROVIDER` | No | `openrouter` | `llm/qwen.ts` (`openrouter` \| `mlx`) |
| `QWEN_OPENROUTER_MODEL` | No | `qwen/qwen-2.5-72b-instruct` | `llm/qwen.ts` |
| `QWEN_MLX_URL` | Only for `mlx` | `http://127.0.0.1:8001` | `llm/qwen.ts` |
| `GEMINI_API_KEY` | Yes (for GitHub eval) | — | `result.ts` |
| `DEEPGRAM_API_KEY` | Yes (for voice) | — | `voice.ts` |
| `DEEPGRAM_TTS_MODEL` | No | `aura-2-thalia-en` | `voice.ts` |
| `DEEPGRAM_STT_MODEL` | No | `nova-3` | `voice.ts` |
| `PROXY_URL` | No | blank | `scrapers/github.ts` |
| `PORT` | No | `3001` | `index.ts` |

---

## 9. Extension Playbooks (Minimal-Edit Recipes)

### A. Add a New Specialist Interview Agent
1. Add enum value to `InterviewCategory` in `apps/backend/prisma/schema.prisma`, create migration (`bunx prisma migrate dev` / deploy), run `bunx prisma generate`.
2. Add value to `InterviewCategorySchema` in `apps/backend/agents/types.ts`.
3. Create `apps/backend/agents/<name>.agent.ts` implementing `AgentDefinition`; call `validateRubricWeights(RUBRIC, "<Name>")` and reuse `runQwenTurn` / `runQwenEvaluation` from `base.ts`.
4. Register it in `AGENT_REGISTRY` (`apps/backend/agents/registry.ts`).
5. Add category metadata to `IMPORTANCE_BY_CATEGORY` (`apps/backend/intelligence/recommendations.ts`).
6. Mirror enum value + UI metadata in `apps/frontend/src/lib/api.ts` (`InterviewCategory`, `CATEGORY_META`).
7. Update `SetupPage.tsx` / `LiveInterviewPage.tsx` only if the new agent needs custom setup fields or split-screen UI.

### B. Add a New Background Job or Event Handler
1. Define job type or event constant in `apps/backend/intelligence/service.ts` (or a new domain service).
2. Register handler via `jobQueue.registerHandler(...)` or `eventBus.subscribe(eventName, uniqueHandlerName, fn)` inside `initializeIntelligenceEngine()`.
3. Wrap side effects in `runIdempotent(key, operation, fn)` from `infra/idempotency.ts`.
4. Throw `PermanentJobError` for non-retryable validation errors so jobs don't burn retries before hitting `DEAD_LETTER`.

### C. Add a New API Route + Frontend Page
1. Create or extend an Express router in `apps/backend/routes/`, apply `requireAuth`, validate input with `zod`, scope all DB queries by `userId: req.user!.id`.
2. Mount router in `apps/backend/index.ts`.
3. Add page under `apps/frontend/src/pages/` and register `<Route>` (wrapped in `<ProtectedRoute>`) in `apps/frontend/src/App.tsx`.
4. Call backend via `api` from `apps/frontend/src/lib/api.ts`.

### D. Switch Qwen Inference Between OpenRouter and Local MLX
- OpenRouter (default): `QWEN_PROVIDER=openrouter` + `OPENROUTER_API_KEY`.
- Local MLX (Apple Silicon): start `python3 ml/server.py` (port `8001`), set `QWEN_PROVIDER=mlx` and `QWEN_MLX_URL=http://127.0.0.1:8001`.

# PrepForge AI — Technical Documentation

[Local workers, cache coherence, admin setup and JavaScript grading](LOCAL_SYSTEM_DESIGN.md)

> Dense, source-verified engineering reference for extending PrepForge AI with minimal context scanning.  
> Canonical folder: `agent-docs/` — [`KNOWLEDGE_GRAPH.json`](./KNOWLEDGE_GRAPH.json) | [`read.md`](./read.md)

---

## 1. System Architecture

```mermaid
flowchart TB
  subgraph FE["Frontend — apps/frontend (Bun + React 19 + Router 7 + Tailwind v4)"]
    Pages["Pages: Login, Register, Dashboard, Setup, LiveInterview, Result, Insights (/intelligence), History, Resumes, Profile"]
    ApiClient["lib/api.ts (Axios withCredentials + isAdminUser) + lib/config.ts"]
  end

  subgraph BE["Backend — apps/backend (Bun --watch + Express 5 + TS)"]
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

  subgraph DB["PostgreSQL 16 (Prisma 7 + @prisma/adapter-pg + globalThis singleton)"]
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

## 2. Monorepo & Runtime Notes

- **Tooling:** Turborepo (`turbo.json`), Bun `1.4.5` (`workspaces: ["apps/*", "packages/*"]`).
- **Apps:**
  - `apps/backend` — Express 5 API + WebSocket voice proxy + Prisma 7 PostgreSQL client (`apps/backend/generated/prisma`).
    - **`dev` script uses `bun --watch index.ts`** (clean process restart on save). Do **not** use `bun --hot` on the backend: in-place HMR corrupts `PrismaPg` pools, Express servers, WebSocket proxies, and `jobQueue` timers, causing 500 errors on `/api/v1/auth/*`.
    - `apps/backend/db.ts` imports `"dotenv/config"` and caches `PrismaClient` on `globalThis`.
  - `apps/frontend` — Bun-bundled React 19 SPA (`src/index.ts`, `src/build.ts`, `src/App.tsx`).
- **Shared Packages:** `packages/ui`, `packages/eslint-config`, `packages/typescript-config`.
- **ML Pipeline:** `ml/` (standalone Python FastAPI + MLX-LM LoRA pipeline, optional).
- **Authoritative Runtime Policy:** `SKILL.md` (loaded by `apps/backend/agents/seniority.ts` with 10s cache) — defines seniority bands AND human conversational tone & voice delivery rules.

---

## 3. Complete HTTP & WebSocket API Contract

### Core & Voice (`apps/backend/index.ts`)
| Method / Proto | Path | Auth | Purpose |
|---|---|---|---|
| `GET` | `/health` | Public | Public status, administrator-only environment and provider details |
| `POST` | `/api/v1/voice/tts` | Public | Body `{ text, model? }` -> streams `audio/mpeg` from Deepgram Aura-2 |
| `WS` | `/api/v1/voice/stt` | Public | Proxies binary Opus chunks to Deepgram Nova-3 (`endpointing=700`, `utterance_end_ms=1500`); accepts `{"type":"Finalize"}` / `{"type":"CloseStream"}` |

### Auth (`apps/backend/auth/routes.ts` — `/api/v1/auth`)
| Method | Path | Auth | Purpose |
|---|---|---|---|
| `POST` | `/register` | Public | Zod-validated signup (`password`: min 8, 1 letter, 1 number); Argon2id hash via `Bun.password`; sets `ai_interview_session` HttpOnly cookie |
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
- `POST /upload` (PDF, max 8 MB), `GET /`, `GET /:id`, `DELETE /:id` (all `requireAuth`, scoped by `userId`).

### Dashboard & Intelligence
- `GET /api/v1/dashboard/` — 6 category cards, avg scores, weakTopics, seniority, resumeCount, model status.
- `GET /api/v1/intelligence/overview` — skill profiles, recommendations, recent evidence, infra stats.
- `POST /api/v1/intelligence/search` — hybrid semantic search `{ query, category?, topK? }` (max `topK=15`).
- `GET /api/v1/intelligence/infra` — Admin only. JobQueue stats, dead-letter jobs, recent events, LRU cache stats, `VERSION_REGISTRY`, memory.
- `POST /api/v1/intelligence/jobs/:id/retry` — Admin only. Requeues `DEAD_LETTER` or `FAILED` job.

### Legacy GitHub Routes (`apps/backend/index.ts`)
- `POST /api/v1/pre-interview`, `POST /api/v1/session/:interviewId`, `POST /api/v1/session/:interviewId/message`, `POST /api/v1/session/user/response/:interviewId`, `GET /api/v1/result/:interviewId`.

---

## 4. Live Interview UX Architecture (`apps/frontend/src/pages/LiveInterviewPage.tsx`)

1. **Category Initialization:** `category` starts as `null` (populated immediately from `location.state.category` passed by `SetupPage.tsx` and `HistoryPage.tsx`), preventing false `"Initializing GitHub Project Interview…"` flashes.
2. **Reload / Leave / Back Protection:**
   - Unsaved `draft` and `code` persist in `localStorage` (`prepforge:interview-draft:<interviewId>`), restored on reload and cleared on end.
   - `beforeunload` warning + `popstate` interception + header **Back** button open a modal (**Stay** / **Leave & Resume Later** / **End & Evaluate**).
   - If `/start` returns `status === "Done"` or `"Evaluating"`, immediately redirects to `/result/:interviewId` (`HistoryPage` also routes `Evaluating` sessions to results).
3. **DSA Code Editor Gating:**
   - Assigned DB problem card stays visible throughout.
   - Plain-text code editor is **hidden** during `CLARIFY_AND_APPROACH` (replaced by a *“Discussion Stage — No Code Yet”* prompt) and unlocks automatically in `CODE`, `WALKTHROUGH`, `EDGE_CASES`, `COMPLEXITY`, and `DONE` (resets on Question 2).
4. **No Mid-Speech Cutoffs + 20s Contextual Human Check-In:**
   - Auto-submission on `UtteranceEnd` and short silence timers is **removed**.
   - While listening, a live banner offers **Pause** (keeps draft for editing) and **Done Speaking — Send**.
   - After 20s of complete silence (no speech, typing, or code edits; never while AI speaks; max once per turn), speaks a warm category/stage-aware check-in (`buildHumanCheckIn`) with **Repeat Question** and **Give me a Hint** buttons — zero DB/question-index side effects.
5. **Parallel Sentence-Streamed Word-by-Word Subtitles:**
   - `cleanForSpeech()` strips markdown (`**`, `*`, `` ` ``, headers) from TTS input.
   - `splitIntoSpeechChunks()` splits replies into short sentence chunks; chunk `i+1` is prefetched in parallel while chunk `i` plays for low latency and tight per-chunk `audio.duration` sync.
   - `requestAnimationFrame` reveals words strictly in parallel with audio progress (weighted punctuation pauses + small lead/trail trim); `speechSynthesis.onboundary` (with timer fallback) handles browser voice fallback.
   - Monotonic `speechSessionRef` prevents aborted/superseded audio from hijacking subtitles; `"Show text"` allows skipping ahead during voice prep.

---

## 5. Admin-Only UI Gating (`apps/frontend/src/lib/api.ts`)

- Central helper: `isAdminUser(user)` reads the server-issued flag based on `ADMIN_USER_ID`. The API enforces administrator access for infrastructure and job retries.
- **Hidden for regular users (visible only to admin):**
  - `DashboardPage`: model status pills (`Deepgram Voice`, `OpenRouter + Gemini`, `Qwen MLX/API`) and card `modelLabel` badges.
  - `SetupPage`: `modelLabel` badge.
  - `LiveInterviewPage`: `Deepgram Aura-2 + Nova-3` header badge, `Mic on (Nova-3)` sublabel.
  - `HistoryPage` & `ResultPage`: raw `modelName` strings.
  - `IntelligencePage`: technical subtitle, cache/DB indicator, embedding/rubric versions card, vector scan/rank scores, and **Self-Built Backend Infrastructure Telemetry** (Binary Heap + LRU Caches).
- **Clean product copy for everyone:** `AppShell` (`interview studio`, nav label `Insights`), `RegisterPage` (`Prepare for real technical & behavioural interviews`, password hint `8+ chars, letter & number`), `LiveInterviewPage` (`Listening…` / `Speech recognition error`), and legacy `Interview.tsx`.

---

## 6. Multi-Agent Architecture & Seniority Calibration

All 6 isolated agents implement `AgentDefinition` (`apps/backend/agents/types.ts`) and live in `AGENT_REGISTRY` (`apps/backend/agents/registry.ts`). Agents never call each other.
- `GITHUB`: OpenRouter (`sideband.ts`) + Gemini `gemini-3.5-flash` (`result.ts`).
- `DSA` (5-stage state machine), `CS_FUNDAMENTALS`, `SYSTEM_DESIGN`, `RESUME`, `HR`: `llm/qwen.ts` + `agents/base.ts`.
- `SKILL.md` Section 4 enforces warm, encouraging, concise (2–4 sentence), plain-spoken voice replies without robotic templates or markdown asterisks.

Seniority bands (`SKILL.md` & `agents/seniority.ts`, mirrored in `apps/frontend/src/lib/api.ts`):
`<=1` Fresher (`BEGINNER`) · `<=3` SDE 1 (`BEGINNER`) · `<=5` SDE 2 (`INTERMEDIATE`) · `<=8` SDE 3 (`ADVANCED`) · `<=12` Manager (`ADVANCED`) · `<=15` Senior Manager (`ADVANCED`) · `>15` Principal (`ADVANCED`).

---

## 7. Database Schema & Zero-Cost Intelligence Engine

- **Prisma 7** outputs to `apps/backend/generated/prisma`.
- **Core:** `User`, `Session`, `Resume`, `Interview`, `Message`, `DsaQuestion` (474 seeded).
- **Infra:** `BackgroundJob` (`BinaryHeap`, concurrency=2, backoff, `DEAD_LETTER`), `DomainEvent`, `IdempotencyRecord`.
- **Intelligence:** `CandidateSkillProfile`, `SkillEvidence` (256-dim FNV-1a signed-hash embedding + version tags), `Recommendation`.
- **Caches (`infra/lruCache.ts`):** `profileCache` (200/60s), `retrievalCache` (300/45s), `metadataCache` (100/300s).
- **Version Registry (`intelligence/versions.ts`):** `embeddingModel="local-hash-ngram-v1"`, `embeddingDimensions=256`, `rubricVersion="rubric-v2.0"`, `promptVersion="skill-policy-v2.0"`, `recommendationVersion="deterministic-v1.0"`.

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
| `GEMINI_API_KEY` | Yes (GitHub eval) | — | `result.ts` |
| `DEEPGRAM_API_KEY` | Yes (voice) | — | `voice.ts` |
| `DEEPGRAM_TTS_MODEL` | No | `aura-2-thalia-en` | `voice.ts` |
| `DEEPGRAM_STT_MODEL` | No | `nova-3` | `voice.ts` |
| `PROXY_URL` | No | blank | `scrapers/github.ts` |
| `PORT` | No | `3001` | `index.ts` |

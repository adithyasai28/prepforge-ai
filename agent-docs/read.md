# read.md — Agentic Coding Editor Handoff Guide (PrepForge AI)

[Feature branch order and browser verification](PHASES.md)

[Local workers, cache coherence, admin setup and JavaScript grading](LOCAL_SYSTEM_DESIGN.md)

> **Purpose:** Give this file to any agentic coding editor (Cursor, Claude Code, Antigravity, Codex, etc.) at the start of a task to understand and extend **PrepForge AI** with minimal token/credit usage.  
> **Do NOT scan the whole repository first.** Use the index and read order below.

## 1. Fast Context (30-Second Summary)
- **What it is:** Multi-agent AI technical interview platform with 6 isolated specialist agents (`GITHUB`, `DSA`, `CS_FUNDAMENTALS`, `SYSTEM_DESIGN`, `RESUME`, `HR`), Deepgram voice proxy (Aura-2 TTS + Nova-3 WS STT), DB-backed 474-question DSA bank with 5-stage coding workflow, runtime-loaded `SKILL.md` seniority calibration & human voice tone policy, zero-cost Candidate Intelligence Engine (custom BinaryHeap JobQueue, EventBus, LRU+TTL Cache, local 256-dim embeddings, VectorStore, RAG, Recommender), admin-gated technical telemetry UI, and optional local Apple Silicon MLX LoRA server (`ml/server.py`).
- **Stack:** Turborepo + Bun (`1.4.5`) | Backend: Express 5 + TypeScript + Prisma 7 (`@prisma/adapter-pg`) + PostgreSQL 16 (`:3001`, `bun --watch index.ts`) | Frontend: React 19 + React Router 7 + Tailwind v4 (`:3000`, `bun --hot src/index.ts`) | Optional ML: Python FastAPI + `mlx-lm` (`:8001`).
- **Canonical Agent Docs Folder (`agent-docs/`):**
  - Machine-parseable dependency & symbol graph: [`KNOWLEDGE_GRAPH.json`](KNOWLEDGE_GRAPH.json)
  - Full architecture, API contracts, state machines, playbooks: [`TECHNICAL_DOCUMENTATION.md`](TECHNICAL_DOCUMENTATION.md)
  - Runtime seniority & conversational tone policy: [`../SKILL.md`](../SKILL.md)
  - Human-facing setup & overview: [`../README.md`](../README.md)

## 2. Low-Credit Read Order (Open Only What Your Task Needs)
| Task You Are Extending | Read ONLY These Files First |
|---|---|
| Map module relationships / exports | `agent-docs/KNOWLEDGE_GRAPH.json` |
| Add/modify an interview agent | `apps/backend/agents/types.ts`, `registry.ts`, `base.ts`, plus the 1 target `*.agent.ts` |
| Change interview lifecycle / evaluation | `apps/backend/agents/orchestrator.ts`, `apps/backend/routes/interviews.ts` |
| Change DSA selection or 5-stage flow | `apps/backend/agents/dsaSelector.ts`, `apps/backend/agents/dsa.agent.ts` |
| Change live voice, subtitles, pause check-in, or reload/back guard | `apps/frontend/src/pages/LiveInterviewPage.tsx` |
| Change seniority bands or human voice tone | `SKILL.md`, `apps/backend/agents/seniority.ts`, `apps/backend/agents/base.ts`, `apps/frontend/src/lib/api.ts` |
| Change DB schema / client / migrations | `apps/backend/prisma/schema.prisma`, `apps/backend/db.ts` |
| Change auth / sessions | `apps/backend/auth/service.ts`, `middleware.ts`, `routes.ts`, `apps/frontend/src/contexts/AuthContext.tsx` |
| Change admin-gated UI visibility | `apps/frontend/src/lib/api.ts` (`isAdminUser`) and `apps/backend/auth/service.ts` + target page |
| Change voice proxy (TTS/STT) | `apps/backend/voice.ts`, `apps/backend/index.ts` |
| Change job queue / events / cache | `apps/backend/infra/jobQueue.ts`, `eventBus.ts`, `lruCache.ts`, `idempotency.ts` |
| Change embeddings / RAG / recs | `apps/backend/intelligence/versions.ts`, `embeddings.ts`, `vectorStore.ts`, `rag.ts`, `recommendations.ts`, `service.ts` |
| Change Qwen LLM provider / local MLX | `apps/backend/llm/qwen.ts`, `ml/server.py`, `ml/configs/lora_m2_8gb.yaml` |
| Change frontend routing / API client | `apps/frontend/src/App.tsx`, `apps/frontend/src/lib/api.ts`, `apps/frontend/src/lib/config.ts` |
| Change a specific UI page | Only that file under `apps/frontend/src/pages/` |

## 3. Critical Invariants & Gotchas (Do Not Violate)
1. **No client-side AI keys:** `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, and `DEEPGRAM_API_KEY` stay strictly in `apps/backend`. Proxy everything through backend routes/WS.
2. **Backend dev script uses `--watch`, NOT `--hot`:** `apps/backend/package.json` uses `bun --watch index.ts` and `apps/backend/db.ts` caches `prisma` on `globalThis` (with `import "dotenv/config"`). Never revert to `bun --hot` for backend — in-place HMR corrupts `pg.Pool`/Express/WebSocket/`jobQueue` state and causes 500s on auth routes.
3. **Agent isolation:** Specialist agents in `apps/backend/agents/*.agent.ts` must never import or call each other. All orchestration and scoped context projection live in `orchestrator.ts`.
4. **Rubric weights must sum to 100:** `validateRubricWeights()` in `base.ts` throws at load time if a rubric's weights != 100.
5. **Prisma generated path:** Client outputs to `apps/backend/generated/prisma` (import from `./generated/prisma/client`, not `@prisma/client`).
6. **User isolation everywhere:** Every DB query on user-owned models (`Resume`, `Interview`, `CandidateSkillProfile`, `SkillEvidence`, `Recommendation`) and `VectorStore.search` must filter by `userId`.
7. **Admin-only technical UI:** Server-derived `isAdmin` from `ADMIN_USER_ID` via `isAdminUser(user)` in `apps/frontend/src/lib/api.ts` gates all model/vendor/infra telemetry (`OpenRouter`, `Gemini`, `Qwen`, `Deepgram`, `modelName`, `Binary Heap`, `LRU Cache`, `embedding/rubric versions`). Never expose internal jargon to regular candidates.
8. **Embedding versioning:** Changing `apps/backend/intelligence/embeddings.ts` requires bumping `VERSION_REGISTRY.embeddingModel` in `versions.ts`.
9. **Mirrored seniority helper:** `deriveSeniorityFromExperience()` exists in both `apps/backend/agents/seniority.ts` and `apps/frontend/src/lib/api.ts` — keep them in sync.
10. **Atomic evaluation lock:** `completeAndEvaluateInterview()` uses `updateMany` with `status: { notIn: ["Evaluating", "Done"] }`. Preserve this to prevent double scoring.
11. **Idempotency keys:** Keep `clientTurnId` on `/message`, and wrap background event handlers in `runIdempotent()` (`infra/idempotency.ts`).
12. **LiveInterviewPage UX invariants:**
    - Never default `category` to `"GITHUB"`; read `location.state.category` (passed by `SetupPage` and `HistoryPage`) with `null` fallback.
    - Never auto-submit user speech on `UtteranceEnd` or short pauses — use explicit **Done Speaking — Send** / **Pause** buttons and the single 20s human check-in per turn.
    - Gate the DSA code editor on `dsaState.currentStage !== "CLARIFY_AND_APPROACH"`.
    - Keep `subtitleState` driven by parallel sentence-chunked TTS playback (`cleanForSpeech` + `splitIntoSpeechChunks` + `speechSessionRef` race guard).
    - Keep `localStorage` draft/code recovery, `beforeunload`, `popstate`/Back modal, and `Done`/`Evaluating` redirect to `/result/:interviewId`.
13. **Do not commit `.env` files.**

## 4. Key Entry Points & Route Prefixes
- **Backend entry:** `apps/backend/index.ts` (port `3001`)
  - `GET /health`
  - `POST /api/v1/voice/tts` | `WS /api/v1/voice/stt`
  - `/api/v1/auth` -> `auth/routes.ts` (`register`, `login`, `logout`, `me`)
  - `/api/v1/interviews` -> `routes/interviews.ts` (`agents`, `dsa-topics`, CRUD, `start`, `message`, `complete`, `result`)
  - `/api/v1/resumes` -> `routes/resumes.ts` (`upload`, list, get, delete)
  - `/api/v1/dashboard` -> `routes/dashboard.ts` (`GET /`)
  - `/api/v1/intelligence` -> `routes/intelligence.ts` (`overview`, `search`, `infra`, `jobs/:id/retry`)
  - Legacy GitHub routes preserved in `index.ts`: `/api/v1/pre-interview`, `/api/v1/session/:interviewId`, `/api/v1/result/:interviewId`
- **Frontend entry:** `apps/frontend/src/App.tsx` (port `3000`)
  - Public: `/login`, `/register`
  - Protected: `/`, `/setup/:category`, `/interview/:interviewId`, `/result/:interviewId`, `/intelligence` (nav label: **Insights**), `/history`, `/resumes`, `/profile`

## 5. Minimal Extension Checklists
- **New Agent:** (1) `InterviewCategory` in `schema.prisma` + migrate + generate → (2) `InterviewCategorySchema` in `agents/types.ts` → (3) `agents/<name>.agent.ts` → (4) register in `agents/registry.ts` → (5) add weight in `intelligence/recommendations.ts` → (6) add metadata in `apps/frontend/src/lib/api.ts`.
- **New Background Job/Event:** Register in `intelligence/service.ts` (`initializeIntelligenceEngine()`), guard with `runIdempotent()`, throw `PermanentJobError` for non-retryable errors.
- **New API Route:** Add router under `apps/backend/routes/` with `requireAuth` + `zod` validation + `userId` scoping, mount in `apps/backend/index.ts`.
- **Local MLX Mode:** Run `python3 ml/server.py` (`:8001`), set `QWEN_PROVIDER=mlx` and `QWEN_MLX_URL=http://127.0.0.1:8001` in `apps/backend/.env`.

## 6. Verification Commands
```bash
# Backend unit tests
cd apps/backend && bun test

# Backend TypeScript check
cd apps/backend && bunx tsc --noEmit

# Frontend TypeScript check (note: includes build.ts)
cd apps/frontend && bunx tsc --noEmit

# Prisma client & migrations
cd apps/backend && bunx prisma generate && bunx prisma migrate deploy

# Seed 474 DSA questions (idempotent)
cd apps/backend && bun run prisma/seed-dsa.ts

# Dev servers (separate terminals)
cd apps/backend && bun run dev       # runs bun --watch index.ts
cd apps/frontend && bun run dev      # runs bun --hot src/index.ts

# Optional ML dataset integrity check
python3 ml/datasets/validate_dataset.py ml/datasets/v1
```

## System design interviews and Insights

[System design interview guide](HLD_INTERVIEWS.md) · [Proposed progress and personalization redesign](INSIGHTS_PROPOSAL.md)

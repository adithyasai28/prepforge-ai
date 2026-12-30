# read.md — Agentic Coding Editor Handoff Guide (PrepForge AI)

> **Purpose:** Give this file to any agentic coding editor (Cursor, Claude Code, Antigravity, Codex, etc.) at the start of a task to understand and extend **PrepForge AI** with minimal token/credit usage.  
> **Do NOT scan the whole repository first.** Use the index and read order below.

## 1. Fast Context (30-Second Summary)
- **What it is:** Multi-agent AI technical interview platform with 6 isolated specialist agents (`GITHUB`, `DSA`, `CS_FUNDAMENTALS`, `SYSTEM_DESIGN`, `RESUME`, `HR`), Deepgram voice proxy (Aura-2 TTS + Nova-3 WS STT), DB-backed 474-question DSA bank with 5-stage coding workflow, runtime-loaded `SKILL.md` seniority calibration, zero-cost Candidate Intelligence Engine (custom BinaryHeap JobQueue, EventBus, LRU+TTL Cache, local 256-dim embeddings, VectorStore, RAG, Recommender), and optional local Apple Silicon MLX LoRA server (`ml/server.py`).
- **Stack:** Turborepo + Bun (`1.4.5`) | Backend: Express 5 + TypeScript + Prisma 7 (`@prisma/adapter-pg`) + PostgreSQL 16 (`:3001`) | Frontend: React 19 + React Router 7 + Tailwind v4 (`:3000`) | Optional ML: Python FastAPI + `mlx-lm` (`:8001`).
- **Deep Docs (read only on demand):**
  - Machine-parseable dependency & symbol graph: [`docs/KNOWLEDGE_GRAPH.json`](docs/KNOWLEDGE_GRAPH.json)
  - Full architecture, API contracts, state machines, playbooks: [`docs/TECHNICAL_DOCUMENTATION.md`](docs/TECHNICAL_DOCUMENTATION.md)
  - Seniority calibration policy (loaded at runtime): [`SKILL.md`](SKILL.md)
  - Human-facing setup & overview: [`README.md`](README.md)

## 2. Low-Credit Read Order (Open Only What Your Task Needs)
| Task You Are Extending | Read ONLY These Files First |
|---|---|
| Map module relationships / exports | `docs/KNOWLEDGE_GRAPH.json` |
| Add/modify an interview agent | `apps/backend/agents/types.ts`, `registry.ts`, `base.ts`, plus the 1 target `*.agent.ts` |
| Change interview lifecycle / evaluation | `apps/backend/agents/orchestrator.ts`, `apps/backend/routes/interviews.ts` |
| Change DSA selection or 5-stage flow | `apps/backend/agents/dsaSelector.ts`, `apps/backend/agents/dsa.agent.ts` |
| Change seniority bands | `SKILL.md`, `apps/backend/agents/seniority.ts`, `apps/frontend/src/lib/api.ts` |
| Change DB schema / migrations | `apps/backend/prisma/schema.prisma`, `apps/backend/db.ts` |
| Change auth / sessions | `apps/backend/auth/service.ts`, `middleware.ts`, `routes.ts` |
| Change voice (TTS/STT) | `apps/backend/voice.ts`, `apps/backend/index.ts` |
| Change job queue / events / cache | `apps/backend/infra/jobQueue.ts`, `eventBus.ts`, `lruCache.ts`, `idempotency.ts` |
| Change embeddings / RAG / recs | `apps/backend/intelligence/versions.ts`, `embeddings.ts`, `vectorStore.ts`, `rag.ts`, `recommendations.ts`, `service.ts` |
| Change Qwen LLM provider / local MLX | `apps/backend/llm/qwen.ts`, `ml/server.py`, `ml/configs/lora_m2_8gb.yaml` |
| Change frontend routing / API client | `apps/frontend/src/App.tsx`, `apps/frontend/src/lib/api.ts`, `apps/frontend/src/lib/config.ts` |
| Change a specific UI page | Only that file under `apps/frontend/src/pages/` |

## 3. Critical Invariants & Gotchas (Do Not Violate)
1. **No client-side AI keys:** `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, and `DEEPGRAM_API_KEY` stay strictly in `apps/backend`. Proxy everything through backend routes/WS.
2. **Agent isolation:** Specialist agents in `apps/backend/agents/*.agent.ts` must never import or call each other. All orchestration and scoped context projection live in `orchestrator.ts`.
3. **Rubric weights must sum to 100:** `validateRubricWeights()` in `base.ts` throws at load time if a rubric's weights != 100.
4. **Prisma generated path:** Client outputs to `apps/backend/generated/prisma` (import from `./generated/prisma/client`, not `@prisma/client`).
5. **User isolation everywhere:** Every DB query on user-owned models (`Resume`, `Interview`, `CandidateSkillProfile`, `SkillEvidence`, `Recommendation`) and `VectorStore.search` must filter by `userId`.
6. **Embedding versioning:** Changing `apps/backend/intelligence/embeddings.ts` requires bumping `VERSION_REGISTRY.embeddingModel` in `versions.ts` so old and new vectors are never mixed.
7. **Mirrored seniority helper:** `deriveSeniorityFromExperience()` exists in both `apps/backend/agents/seniority.ts` and `apps/frontend/src/lib/api.ts` — update both if bands change.
8. **Atomic evaluation lock:** `completeAndEvaluateInterview()` uses `updateMany` with `status: { notIn: ["Evaluating", "Done"] }`. Preserve this to prevent double scoring.
9. **Idempotency keys:** Keep `clientTurnId` on `/message`, and wrap background event handlers in `runIdempotent()` (`infra/idempotency.ts`).
10. **DSA state machine:** Always selects 2 active `DsaQuestion` rows and steps `CLARIFY_AND_APPROACH -> CODE -> WALKTHROUGH -> EDGE_CASES -> COMPLEXITY -> DONE`.
11. **Do not commit `.env` files** or `apps/backend/generated/` artifacts if gitignored; check `.gitignore` before staging.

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
  - Protected: `/`, `/setup/:category`, `/interview/:interviewId`, `/result/:interviewId`, `/intelligence`, `/history`, `/resumes`, `/profile`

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

# Prisma client & migrations
cd apps/backend && bunx prisma generate && bunx prisma migrate deploy

# Seed 474 DSA questions (idempotent)
cd apps/backend && bun run prisma/seed-dsa.ts

# Dev servers (separate terminals)
cd apps/backend && bun run dev
cd apps/frontend && bun run dev

# Optional ML dataset integrity check
python3 ml/datasets/validate_dataset.py ml/datasets/v1
```

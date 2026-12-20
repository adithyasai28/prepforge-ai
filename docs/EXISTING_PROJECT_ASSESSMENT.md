# Existing Project Assessment

Date: 2026-12-20  
Repository: `ai-interviewer-main` (Turborepo / Bun monorepo)

## 1. Repository Layout

- `apps/backend/` — Express 5 + Bun + TypeScript + Prisma 7 (`@prisma/adapter-pg`) + PostgreSQL 16 (Homebrew)
  - `index.ts` — HTTP server + Deepgram WebSocket STT proxy on port `3001`
  - `db.ts` — Prisma client initialized against `DATABASE_URL`
  - `prisma/schema.prisma` — Models: `Interview`, `Message`; Enums: `MessageType`, `InterviewStatus`
  - `scrapers/github.ts` — GitHub REST API repository scraper (`https://api.github.com/users/:username/repos`, optional `PROXY_URL`)
  - `sideband.ts` — OpenRouter chat-completions client (`generateInterviewReply`)
  - `result.ts` — Gemini (`@google/genai`, `gemini-3.5-flash`) structured-output interview evaluator
  - `voice.ts` — Deepgram Aura-2 TTS synthesis (`POST /api/v1/voice/tts`) and Nova-3 STT WebSocket proxy (`ws://localhost:3001/api/v1/voice/stt`)
  - `types.ts` — Zod validation schema (`PreInterviewBody`)
- `apps/frontend/` — Bun dev server + React 19 + React Router 7 + Tailwind CSS v4 + Radix UI + Sonner
  - `src/index.ts` — Bun HTML server on port `3000`
  - `src/App.tsx` — Routes: `/` (`Form`), `/interview/:interviewId` (`Interview`), `/result/:interviewId` (`Result`)
  - `src/lib/config.ts` — `BACKEND_URL` (`http://localhost:3001`) and `WS_BACKEND_URL`
  - `src/components/Form.tsx` — GitHub URL intake
  - `src/components/Interview.tsx` — Live interview UI (Deepgram Aura-2 TTS playback, Deepgram Nova-3 STT mic streaming, live transcript bubbles, text input fallback, silence auto-send, mute/end controls)
  - `src/components/VoiceOrb.tsx` — Reactive animated audio level orb
  - `src/components/Result.tsx` — Polling results page with score, feedback, and transcript
- `packages/` — Shared monorepo packages (`ui`, `eslint-config`, `typescript-config`)

## 2. Working Capabilities (Preserve)

| Capability | Location | Status |
|---|---|---|
| GitHub username/URL intake | `apps/frontend/src/components/Form.tsx` | Working |
| GitHub repository metadata scraping | `apps/backend/scrapers/github.ts` | Working (direct HTTPS; `PROXY_URL` optional) |
| Project-specific interview questions | `apps/backend/sideband.ts` + `index.ts` | Working via OpenRouter (`openai/gpt-4o-mini`) |
| Interview evaluation & scoring | `apps/backend/result.ts` | Working via Gemini (`gemini-3.5-flash`, structured JSON) |
| High-clarity TTS voice output | `apps/backend/voice.ts` + `Interview.tsx` | Working via Deepgram Aura-2 (`aura-2-thalia-en`), browser fallback |
| Live STT voice input & transcript | `apps/backend/voice.ts` + `Interview.tsx` | Working via Deepgram Nova-3 WS proxy (`ws://localhost:3001/api/v1/voice/stt`) |
| PostgreSQL persistence | `apps/backend/prisma/schema.prisma` + `db.ts` | Working (Homebrew `postgresql@16`, 3 migrations applied) |

## 3. Environment & Hardware Baseline

- Machine: Apple M2 (`arm64`), **8 GB unified memory**
- Runtime: Bun `1.5.0`, Node `v22.24.0`, Python `3.11.9`
- ML Stack: `mlx_lm` **not yet installed** (to be set up in an isolated Python venv in Phase 2)
- Database: Local PostgreSQL 16 (`ai_interviewer` database)
- Active Backend Keys (in gitignored `apps/backend/.env`): `DATABASE_URL`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `DEEPGRAM_API_KEY`

## 4. Gaps to Address in Upcoming Phases

1. **No authentication / user isolation** — `Interview` rows have no `userId`; no `User` or session tables; no login/register/profile pages.
2. **Single interview category only** — Only GitHub project interviews exist. Missing DSA, CS Fundamentals, Resume-Based, and HR/Behavioural modules.
3. **No multi-agent orchestration** — `sideband.ts` uses one hardcoded system prompt. No agent registry, orchestrator, specialist rubrics, or domain isolation.
4. **No Qwen2.5-3B-Instruct / MLX-LM runtime** — No training dataset, LoRA training pipeline, evaluation harness, or local inference server.
5. **No resume parsing** — No PDF upload/storage or structured extraction pipeline.
6. **Basic evaluation only** — `result.ts` outputs only `{ score: int, feedback: string }`, with no dimension breakdown, no evaluation lock (race condition noted in `TODO`), and no comparison history.
7. **Limited UI & history** — No five-card dashboard, no interview history browser, no configuration screen, no dark developer design system, no skip/difficulty/progress indicators, and no interrupted-session recovery view.
8. **Minor pre-existing issues** — `apps/frontend/build.ts` has 7 TypeScript errors (unrelated to `src/`); `apps/backend/index.ts` result route lacks a lock/atomic status transition; `POST /api/v1/pre-interview` lacks explicit error handling for invalid GitHub usernames/rate limits.

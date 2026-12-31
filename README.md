# PrepForge AI — Multi-Agent AI Interview Preparation Platform

Start with the [interview handbook](agent-docs/PREPFORGE_INTERVIEW_GUIDE.md) or [download the printable PDF](agent-docs/PrepForge-Interview-Guide.pdf). It follows a candidate from registration to skill-specific retesting, with worked examples, database diagrams and interview questions. The [LaTeX résumé entry](agent-docs/PrepForge-Resume.tex) fits two bullets.

[Local workers, cache coherence, admin setup and JavaScript grading](agent-docs/LOCAL_SYSTEM_DESIGN.md)

PrepForge is a voice and text interview coach for GitHub projects, coding, CS fundamentals, system design, résumés and HR. It saves answers, code and feedback in PostgreSQL. Later sessions can revisit weak skills and ask about failures in a candidate’s design.

The hosted app runs on **Render** with **Neon PostgreSQL** and **Prisma 7**. Deepgram handles speech. OpenRouter and optional local Qwen handle interview turns. The GitHub path also uses Gemini. Background jobs, caching and optional MiniLM inference run locally in the application environment.

---

## Table of Contents

1. [Project Overview & Features](#1-project-overview--features)
2. [System Architecture](#2-system-architecture)
3. [Multi-Agent Orchestration & `SKILL.md` Seniority Calibration](#3-multi-agent-orchestration--skillmd-seniority-calibration)
4. [DB-Backed DSA Interview & 5-Stage Coding Workflow](#4-db-backed-dsa-interview--5-stage-coding-workflow)
5. [Database Architecture (PostgreSQL + Prisma 7)](#5-database-architecture-postgresql--prisma-7)
6. [Self-Built Candidate Intelligence Engine](#6-self-built-candidate-intelligence-engine)
7. [ML & Fine-Tuning Pipeline (Qwen2.5-3B-Instruct + Apple MLX)](#7-ml--fine-tuning-pipeline-qwen25-3b-instruct--apple-mlx)
8. [Voice Architecture (Deepgram Aura-2 TTS + Nova-3 STT)](#8-voice-architecture-deepgram-aura-2-tts--nova-3-stt)
9. [Repository Structure](#9-repository-structure)
10. [Local Setup & Run Guide (Step-by-Step)](#10-local-setup--run-guide-step-by-step)
11. [Deploying to Render](#11-deploying-to-render)
12. [Testing & Verification](#12-testing--verification)
13. [Security & Open-Source Notes](#13-security--open-source-notes)

---

## 1. Project Overview & Features

PrepForge AI simulates real software engineering interviews through **6 isolated specialist agents** instead of one generic chatbot:

| # | Card / Category | Engine | What It Does |
|---|---|---|---|
| 1 | **GitHub Project Interview** | OpenRouter (`openai/gpt-4o-mini`) + Gemini (`gemini-3.5-flash`) | Uses public repository names, descriptions and star counts to ask about decisions, trade-offs and ownership. |
| 2 | **DSA Interview** | Qwen 2.5 (OpenRouter API or local MLX) + PostgreSQL Bank | Selects **two distinct questions, preferring different selected topics when available** and guides you through: *Clarify & Approach → Code Editor → Walkthrough → Edge Cases → Time & Space Complexity*. |
| 3 | **CS Fundamentals** | Qwen 2.5 | Progressive conceptual rounds across **OOP, Operating Systems, DBMS, and Computer Networks**. |
| 4 | **HLD System Design** | Qwen 2.5 | Distributed architecture, capacity estimation, caching, sharding, queues, reliability, and tradeoffs calibrated to your seniority. |
| 5 | **Resume-Based Interview** | Qwen 2.5 + PDF Parser | Extracts skills, projects, experience, and flags vague/unquantified claims from uploaded PDF resumes. Never invents unverified experience. |
| 6 | **HR & Behavioural** | Qwen 2.5 | Leadership, conflict resolution, ownership, pressure handling, and **STAR-framework** coaching. |

### Key Platform Capabilities
- **Authentication & Isolation:** Registration (`username`, `email`, `password`, decimal `experienceYears`), login, logout, profile updates, and cascade account deletion using **Argon2id** (`Bun.password`) + **SHA-256 hashed PostgreSQL sessions** in HttpOnly `SameSite=Lax` cookies.
- **Automatic Seniority Calibration (`SKILL.md`):** No manual *Beginner / Intermediate / Advanced* dropdowns — every agent dynamically calibrates question rigor and rubric grading from your `experienceYears`.
- **Natural Voice Interaction:** High-clarity **Deepgram Aura-2 TTS** (`aura-2-thalia-en`) for interviewer speech and **Deepgram Nova-3 STT** (`nova-3`) live microphone transcription via a backend WebSocket proxy (keeps API keys strictly server-side).
- **Persistent History & Crash Recovery:** Every message, code submission, stage transition, and evaluation is persisted in PostgreSQL. Refreshing the browser restores your exact session without duplicating questions.
- **Performance Insights** — Inspect the original question, compare assisted and independent attempts, open a targeted drill and review recent progress by skill. Retrieval uses PostgreSQL full-text search and optional local MiniLM embeddings.
- **Complete Dark Developer UI:** Linear-inspired dark theme (`#08090D` / `#101218` / `#8B7CFF` / `#43D9E8`) with **Inter** & **JetBrains Mono**.

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend (apps/frontend — Bun + React 19 + Tailwind v4)"]
        UI["Auth / 6-Card Dashboard / Setup / Live Interview + Code Editor / Results / History / Intelligence"]
    end

    subgraph Backend["Backend (apps/backend — Express 5 + Bun + TypeScript)"]
        Auth["Auth Middleware (HttpOnly Cookie + Argon2id)"]
        Voice["Voice Proxy (voice.ts — Aura-2 TTS + Nova-3 WS STT)"]
        Orch["Orchestrator (agents/orchestrator.ts)"]
        Skill["SKILL.md Seniority Engine (agents/seniority.ts)"]
        Reg["Agent Registry (6 Isolated Specialist Agents)"]
        Infra["Self-Built Infra: BinaryHeap JobQueue + EventBus + LRU/TTL Cache + Idempotency"]
        Intel["Intelligence Engine: Local Embeddings + VectorStore + RAG + Recommender"]
        ResumeParser["PDF Resume Parser (pdf-parse)"]
    end

    subgraph External["External APIs (Server-Side Keys Only)"]
        GH["GitHub REST API"]
        OR["OpenRouter API (openai/gpt-4o-mini & qwen/qwen-2.5-72b-instruct)"]
        GM["Google Gemini API (gemini-3.5-flash)"]
        DG["Deepgram API (Aura-2 + Nova-3)"]
    end

    subgraph OptionalML["Optional Local MLX Runtime (ml/server.py — Port 8001)"]
        QwenLocal["Qwen2.5-3B-Instruct (4-bit) + LoRA Adapter"]
    end

    DB[("Neon PostgreSQL + pgvector (Prisma 7)")]

    UI <--> Auth
    UI <--> Voice <--> DG
    Auth --> Orch
    Orch --> Skill
    Orch --> Reg
    Orch --> Intel
    Orch --> Infra
    Reg -->|"GITHUB"| OR
    Reg -->|"GITHUB eval"| GM
    Orch -->|"GITHUB scrape"| GH
    Reg -->|"DSA / CS / HLD / RESUME / HR"| OR
    Reg -.->|"QWEN_PROVIDER=mlx"| QwenLocal
    ResumeParser --> DB
    Orch <--> DB
    Infra <--> DB
    Intel <--> DB
```

---

## 3. Multi-Agent Orchestration & `SKILL.md` Seniority Calibration

### Agent Isolation & Orchestrator
The **Orchestrator** (`apps/backend/agents/orchestrator.ts`) owns routing, lifecycle, scoped context projection, state transitions, persistence, and atomic evaluation locks (`Evaluating` status prevents duplicate scoring on concurrent polls). Agents never import or call each other.

Each agent defines its own:
- System prompt builder & anti-drift guardrails
- Allowed domain topics
- Weighted **0–10 evaluation rubric** (validated in code to sum to `100%`)
- Turn generation & structured JSON evaluation logic

### Authoritative `SKILL.md` Seniority Bands
Root [SKILL.md](SKILL.md) is loaded at runtime by `apps/backend/agents/seniority.ts` (auto-reloaded every 10 seconds so edits take effect without restarting):

| `experienceYears` | Seniority Title | Internal Tier | Calibration Focus |
|---|---|---|---|
| `0 – 1` yr | **Fresher** | `BEGINNER` | Core fundamentals, textbook DS, simple OOP/OS/DBMS/HTTP, basic STAR. |
| `1 – 3` yrs | **SDE 1** | `BEGINNER` | Clean coding execution, standard patterns, debugging, basic caching/indexing. |
| `3 – 5` yrs | **SDE 2** | `INTERMEDIATE` | Autonomous ownership, optimization tradeoffs, multi-component HLD, query tuning. |
| `5 – 8` yrs | **SDE 3 / Senior Software Engineer** | `ADVANCED` | End-to-end architecture, failure modes, sharding, consistency, observability. |
| `8 – 12` yrs | **Manager** | `ADVANCED` | Leadership, team scaling, delivery under ambiguity, architecture reviews, SLOs. |
| `12 – 15` yrs | **Senior Manager** | `ADVANCED` | Multi-team strategy, multi-year vision, build-vs-buy, executive prioritization. |
| `> 15` yrs | **Principal Software Engineer** | `ADVANCED` | Global multi-region active-active systems, consensus/storage internals, org-wide standards. |

### Weighted Evaluation Rubrics (All Sum to 100%)
- **GitHub Project:** Project Depth (35%), Tech Tradeoffs (25%), Debugging & Scalability (25%), Clarity (15%)
- **DSA:** Problem Understanding & Clarification (15%), Approach & Walkthrough (25%), Code Correctness (30%), Edge-Case Handling (15%), Time & Space Complexity (15%)
- **CS Fundamentals:** Conceptual Correctness (40%), Technical Depth (25%), Practical Understanding (20%), Communication Clarity (15%)
- **HLD System Design:** Requirements & Capacity (15%), High-Level Architecture (25%), Data Modeling & Scalability (25%), Reliability & Tradeoffs (20%), Leadership & Communication (15%)
- **Resume-Based:** Technical Understanding (30%), Actual Ownership (25%), Explanation Quality (20%), Problem Solving (15%), Practical Experience (10%)
- **HR & Behavioural (STAR):** Communication Clarity (25%), Relevance (20%), Structured Response / STAR (20%), Ownership & Accountability (20%), Professional Judgement (15%)

---

## 4. DB-Backed DSA Interview & 5-Stage Coding Workflow

Instead of generating random DSA questions, the platform seeds **474 curated DSA questions** (450 active across 16 topics: *Arrays, Binary Search, Binary Trees, Bit Manipulation, Dynamic Programming, Fundamentals, Graphs, Greedy, Heaps, Linked Lists, Recursion, Sliding Window, Sorting, Stacks and Queues, Strings, Tries*) into the PostgreSQL `DsaQuestion` table.

### How Selection Works (`apps/backend/agents/dsaSelector.ts`)
- Picks **exactly 2 active questions** from the database per interview.
- When the user selects **2 or more topics**, the 2 questions are guaranteed to come from **2 different selected topics**.
- Difficulty preference automatically follows the candidate's `SKILL.md` tier (`easy` / `medium` / `hard` with graceful fallback).

### Strict 5-Stage State Machine (Per Question)
```text
1. CLARIFY_AND_APPROACH  →  Present DB question; ask for clarifications & approach (no code yet)
2. CODE                  →  Validate approach; prompt candidate to write code in the editor
3. WALKTHROUGH           →  Evaluate submitted code; ask candidate to walk through step by step
4. EDGE_CASES            →  Validate walkthrough; ask for edge cases & corner cases
5. COMPLEXITY            →  Validate edge cases; ask for Big-O time & space complexity
   └─► Automatically transitions to Question 2 (or DONE → End for rubric evaluation)
```

In the live interview UI, DSA sessions open a **split-screen workspace**: voice + transcript on the left, and the assigned **DB question card + plain-text monospace code editor** (with `Tab` indentation, line counter, and **Submit Code** button) on the right.

---

## 5. Database Architecture (PostgreSQL + Prisma 7)

All models live in [apps/backend/prisma/schema.prisma](apps/backend/prisma/schema.prisma) and use additive Prisma migrations.

```mermaid
erDiagram
    User ||--o{ Session : has
    User ||--o{ Resume : uploads
    User ||--o{ Interview : takes
    User ||--o{ CandidateSkillProfile : tracks
    User ||--o{ SkillEvidence : records
    User ||--o{ Recommendation : receives
    Interview ||--o{ PracticeAttempt : measures
    User ||--o{ ReviewSchedule : schedules
    Resume ||--o{ Interview : grounds
    Interview ||--o{ Message : contains

    User {
        string id PK
        string username UK
        string email UK
        string passwordHash
        float experienceYears
    }
    Session {
        string id PK
        string userId FK
        string tokenHash UK
        datetime expiresAt
    }
    Resume {
        string id PK
        string userId FK
        string fileName
        string rawText
        json parsedJson
    }
    Interview {
        string id PK
        string userId FK
        enum category
        enum difficulty
        enum status
        json config
        json evaluation
        float overallScore
        string modelName
    }
    Message {
        string id PK
        string interviewId FK
        enum type
        enum action
        string clientTurnId
        string message
    }
    DsaQuestion {
        string id PK
        string title
        string topic
        string difficulty
        string sourceUrl
        string[] tags
        string status
    }
    BackgroundJob {
        string id PK
        string type
        int priority
        enum status
        string idempotencyKey UK
        int attempts
        int maxRetries
        enum failureKind
    }
    DomainEvent {
        string id PK
        string eventName
        enum status
        string idempotencyKey UK
        json handlerResults
    }
    CandidateSkillProfile {
        string id PK
        string userId FK
        string competency
        enum category
        float score
        int attempts
        float confidence
    }
    SkillEvidence {
        string id PK
        string userId FK
        string interviewId
        string competency
        json embedding
        string embeddingModelVersion
        string rubricVersion
    }
    Recommendation {
        string id PK
        string userId FK
        string competency
        string topic
        float priority
        string reason
    }
```

### Additional Reliability Table
- `IdempotencyRecord` — tracks persistent completion keys for background handlers so retries across crashes never double-update profiles or duplicate evidence.

---

## 6. Self-Built Candidate Intelligence Engine

PostgreSQL persists jobs and evidence. A process-local heap orders ready jobs and bounded caches speed up repeat reads. Provider usage and hosting costs depend on configuration.

| Component | File | Data Structure / Algorithm |
|---|---|---|
| **Priority Queue** | `apps/backend/infra/priorityQueue.ts` | Generic Binary Min-Heap (`O(log n)` push/pop) |
| **LRU + TTL Cache** | `apps/backend/infra/lruCache.ts` | `Map` + Doubly Linked List (`O(1)` lookup/eviction), TTL pruning, hit/miss stats |
| **Idempotency Guard** | `apps/backend/infra/idempotency.ts` | PostgreSQL `IdempotencyRecord` check-and-complete |
| **Event Bus** | `apps/backend/infra/eventBus.ts` | Internal async `EventDispatcher` with per-handler isolation & restart recovery |
| **Background Job Queue** | `apps/backend/infra/jobQueue.ts` | Persistent `BackgroundJob` + Min-Heap, concurrency `2`, exponential backoff, `TEMPORARY`/`PERMANENT` classification, `DEAD_LETTER` state, graceful shutdown |
| **Local Embeddings** | `apps/backend/intelligence/embeddings.ts` | Deterministic 256-dim L2-normalized `Float32Array` signed feature hashing (unigrams + bigrams + char 4-grams + CS concept expansion) |
| **Vector Store** | `apps/backend/intelligence/vectorStore.ts` | Exact cosine similarity + bounded Min-Heap Top-K + strict `userId` isolation + embedding version check + hybrid ranking (semantic + keyword + topic + category + recency + quality) |
| **RAG Pipeline** | `apps/backend/intelligence/rag.ts` | Retrieves concise top-K past evidence into agent prompts (cached in `retrievalCache`) |
| **Recommender** | `apps/backend/intelligence/recommendations.ts` | Deterministic, explainable priority scoring across score deficit, failed attempts, staleness, trend, and multi-observation confidence |
| **Version Registry** | `apps/backend/intelligence/versions.ts` | Tracks embedding, rubric, prompt, and LLM versions |

---

## 7. ML & Fine-Tuning Pipeline (`Qwen2.5-3B-Instruct` + Apple MLX)

By default, the backend uses **`QWEN_PROVIDER=openrouter`** (`qwen/qwen-2.5-72b-instruct`) so anyone can run all 6 agents immediately with zero GPU/RAM overhead.

For **free local fine-tuning & inference on Apple Silicon (M1/M2/M3, 8 GB RAM)**, the repository includes the complete MLX-LM pipeline under `ml/`:

- `ml/configs/lora_m2_8gb.yaml` — 4-bit quantized LoRA (`rank=4`, `alpha=8`, `batch_size=1`, `max_seq_length=512`, `lr=1e-4`, `grad_checkpoint=true`).
- `ml/datasets/build_dataset.py` & `validate_dataset.py` — generates topic-split `train.jsonl` / `valid.jsonl` / `test.jsonl` with duplicate & leakage checks.
- `ml/train_lora.py` — runs `mlx_lm.lora` offline.
- `ml/evaluate.py` — compares base `Qwen2.5-3B-Instruct` vs fine-tuned adapter per domain.
- `ml/server.py` — single-instance FastAPI server (`127.0.0.1:8001`) exposing `/health` and `/v1/chat/completions`.

To switch the backend to your local MLX server, set in `apps/backend/.env`:
```env
QWEN_PROVIDER=mlx
QWEN_MLX_URL=http://127.0.0.1:8001
```

---

## 8. Voice Architecture (Deepgram Aura-2 TTS + Nova-3 STT)

All voice traffic flows through the backend so your `DEEPGRAM_API_KEY` is never exposed to the browser:
- **TTS:** `POST /api/v1/voice/tts` → calls Deepgram `aura-2-thalia-en` and streams `audio/mpeg` back to the client (with browser `speechSynthesis` fallback only on error).
- **STT:** `WS /api/v1/voice/stt` → proxies browser `MediaRecorder` Opus audio chunks to `wss://api.deepgram.com/v1/listen?model=nova-3&interim_results=true`, returning live interim/final transcripts with automatic pause-based submission.

---

## 9. Repository Structure

```text
ai-interviewer-main/
├── SKILL.md                          # Authoritative seniority calibration policy (loaded at runtime)
├── render.yaml                       # Render deployment blueprint
├── docs/
│   └── EXISTING_PROJECT_ASSESSMENT.md
├── apps/
│   ├── backend/
│   │   ├── index.ts                  # Express 5 server + Deepgram WS proxy + graceful shutdown
│   │   ├── voice.ts                  # Deepgram Aura-2 TTS & Nova-3 STT proxy
│   │   ├── sideband.ts               # OpenRouter client (GitHub Interview Agent)
│   │   ├── result.ts                 # Gemini 3.5 Flash evaluator (GitHub Interview Agent)
│   │   ├── scrapers/github.ts        # GitHub REST API repository scraper
│   │   ├── auth/                     # Argon2id hashing, HttpOnly cookie sessions, routes
│   │   ├── agents/                   # Orchestrator, registry, seniority, dsaSelector, 6 specialists
│   │   ├── infra/                    # BinaryHeap, LruTtlCache, Idempotency, EventBus, JobQueue
│   │   ├── intelligence/             # Local embeddings, VectorStore, RAG, Recommender, Versions
│   │   ├── llm/qwen.ts               # Dual-mode Qwen client (OpenRouter API / local MLX)
│   │   ├── resumes/parser.ts         # PDF text & evidence extractor
│   │   ├── routes/                   # interviews, resumes, dashboard, intelligence
│   │   ├── prisma/
│   │   │   ├── schema.prisma         # Full PostgreSQL schema
│   │   │   ├── migrations/           # Additive SQL migrations
│   │   │   ├── seed-dsa.ts           # Seeds all 474 DSA questions idempotently
│   │   │   └── seed-data/dsa-questions.json
│   │   └── tests/intelligence.test.ts
│   └── frontend/
│       ├── styles/globals.css        # Dark design tokens (#08090D / #8B7CFF / #43D9E8)
│       └── src/
│           ├── App.tsx               # Protected routes
│           ├── lib/api.ts            # Axios client, category metadata, seniority helper
│           ├── contexts/AuthContext.tsx
│           ├── components/           # AppShell, VoiceOrb, UI primitives
│           └── pages/                # Login, Register, Dashboard, Setup, LiveInterview, Result, History, Resumes, Profile, Intelligence
└── ml/                               # Optional Qwen2.5-3B-Instruct MLX-LM LoRA pipeline
```

---

## 10. Local Setup & Run Guide (Step-by-Step)

### Prerequisites
- **Bun** `>= 1.3` ([install](https://bun.sh))
- **PostgreSQL 16** (local Homebrew/Docker or hosted Neon/Supabase/Render Postgres)
- API keys (free tiers available):
  - **OpenRouter API Key** — https://openrouter.ai/keys
  - **Google Gemini API Key** — https://aistudio.google.com/apikey
  - **Deepgram API Key** — https://console.deepgram.com/

### Step 1: Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd ai-interviewer-main
bun install
```

### Step 2: Start PostgreSQL & Create Database
**macOS (Homebrew):**
```bash
brew install postgresql@16 pgvector
brew services start postgresql@16
/opt/homebrew/opt/postgresql@16/bin/createdb ai_interviewer
```

**Or Docker:**
```bash
docker run -d --name ai-interviewer-db \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=ai_interviewer \
  -p 5432:5432 pgvector/pgvector:pg16
```

### Step 3: Configure Environment Variables
Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in your values:
```bash
cp apps/backend/.env.example apps/backend/.env
```
```env
DATABASE_URL=postgresql://<your-db-user>@localhost:5432/ai_interviewer
OPENROUTER_API_KEY=sk-or-v1-...
OPENROUTER_MODEL=openai/gpt-4o-mini
QWEN_PROVIDER=openrouter
QWEN_OPENROUTER_MODEL=qwen/qwen-2.5-72b-instruct
GEMINI_API_KEY=...
DEEPGRAM_API_KEY=...
DEEPGRAM_TTS_MODEL=aura-2-thalia-en
DEEPGRAM_STT_MODEL=nova-3
PROXY_URL=
PORT=3001
```

### Step 4: Run Migrations & Seed the 474 DSA Questions
```bash
cd apps/backend
bunx prisma migrate deploy
bunx prisma generate
bun run prisma/seed-dsa.ts
```

### Step 5: Start Backend & Frontend
In **Terminal 1 (Backend — port 3001):**
```bash
cd apps/backend
bun run dev
```

In **Terminal 2 (Frontend — port 3000):**
```bash
cd apps/frontend
bun run dev
```

Open **http://localhost:3000**, register an account with your years of experience, and start practicing across all 6 cards!

### Step 6: Inspect the Database (Optional)
```bash
cd apps/backend
bunx prisma studio
```

---

## 11. Deploying to Render

The hosted app uses a single Render web service, `prepforge-ai`, and a dedicated `prepforge` database on Neon. The backend serves the React build and the API on the same origin. The [Blueprint](render.yaml) describes a **new** service. Manage the existing service through its Render environment settings.

1. Create a PostgreSQL database on Neon with permission to enable `vector`. For an existing app, pause writes and workers, copy the schema and rows including `_prisma_migrations`, then compare per-table counts and checksums before switching.
2. Set `DATABASE_URL` in Render using the Neon TLS connection string. The deployed service uses a direct URL. If using a pooled URL for traffic, set `DIRECT_URL` to the unpooled URL for the same database and branch. Prisma CLI falls back to `DATABASE_URL` when `DIRECT_URL` is empty.
3. Set `OPENROUTER_API_KEY`, `GEMINI_API_KEY` and `DEEPGRAM_API_KEY` as service secrets. Keep development and test connections separate from production.
4. Build from the repository root with `bun install --frozen-lockfile`, `bun run --filter backend db:generate` and `bun run build`. The Blueprint runs migrations and the DSA seed before startup. For a manually configured service, run `bunx prisma migrate deploy` from `apps/backend` before starting a version with schema changes.
5. Verify [health](https://prepforge-ai-21cg.onrender.com/health) and the [database-backed topic list](https://prepforge-ai-21cg.onrender.com/api/v1/interviews/dsa-topics). If reverting after users have resumed practice, reconcile new writes before changing the connection back.

---

## 12. Testing & Verification

```bash
# Backend checks. Run integration tests in a seeded disposable database.
(cd apps/backend && bun test)

# Backend TypeScript check
(cd apps/backend && bunx tsc --noEmit)

# Optional ML dataset integrity check (duplicates & topic leakage)
python3 ml/datasets/validate_dataset.py ml/datasets/v1
```

---

### Live interview regression

The opt-in [provider check](apps/backend/tests/live-provider.ts) uses real model calls and can incur charges. Run it from `apps/backend` after generating Prisma, deploying migrations and seeding the question bank in an isolated local database. Set `DATABASE_URL` to the loopback database `prepforge_test` and clear `DIRECT_URL` before migrating. Keep provider keys in the ignored backend environment file.

```sh
ALLOW_LIVE_INTERVIEWS=yes bun tests/live-provider.ts
```

The check creates synthetic accounts, replays message IDs, resumes an open question, checks the coding stage, completes a design session and compares a later capacity drill with a fresh account. The Chrome test uses a controlled model and simulated recognizer data. Run that separately for repeatable UI checks.

## 13. Security & Open-Source Notes

- **Never commit `.env` files.** All secrets (`DATABASE_URL`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `DEEPGRAM_API_KEY`) are strictly gitignored.
- **No browser-exposed AI keys.** Deepgram TTS/STT, OpenRouter, and Gemini calls are all proxied through `apps/backend`.
- **Per-user data isolation.** Every interview, resume, skill profile, recommendation, and vector search query enforces `userId === req.user.id`.
- If you ever paste an API key into a log or chat while debugging, rotate it before going public.

### Local hybrid retrieval

Install pgvector on the PostgreSQL server matching your server major version before deploying migrations. The local verification used PostgreSQL 16 and pgvector 0.8.1. The database migration enables the extension, so use a role with extension privileges or have the administrator enable it first.

Run `sh ml/setup-encoder.sh` from the repository root with Python 3.11 and curl. This downloads the pinned Xenova all-MiniLM-L6-v2 tokenizer and quantized ONNX model into an ignored virtual environment. From apps/backend run `bunx prisma migrate deploy`, `bunx prisma generate`, and `bun intelligence/neural.ts` to index existing answers. Restart the backend. Repeat the indexing command after installing the model on an existing deployment.

The local worker embeds new interview evidence in batches. Retrieval filters by account and optional category, combines cosine similarity and PostgreSQL full-text rank, and deduplicates questions. Full-text search remains available while vectors are pending or the encoder is offline. Each uncached query starts a local process. Measure process startup and search latency on your hardware before scaling.

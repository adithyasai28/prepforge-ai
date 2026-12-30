# Local system design and demo guide

## Setup

Use Bun from the repository root to install dependencies. Generate the Prisma client and deploy migrations from apps/backend. Existing installations need migration 20261230143000_local_coordination. Restart all backend instances together when upgrading so older workers cannot reset live jobs.

Set ADMIN_USER_ID in apps/backend/.env to the User.id of a trusted existing account and restart the API. The signed-in account can see its own ID in GET /api/v1/auth/me. Keep the variable unset to disable administration. The server derives isAdmin from the session and checks it on the infrastructure and job retry routes. The UI uses the same flag. Registering an email address cannot grant access.

## Follow one interview through the system

1. Select DSA and JavaScript or TypeScript. The selector limits the database query to the 24 suites in apps/backend/judge/cases.ts. Each problem shows the required solve function. Submit code through the editor. Python, Java, C++ and language-agnostic sessions retain AI review.
2. A local Bun worker creates a fresh QuickJS WebAssembly context per case. Inputs go to the guest and numeric results are compared in the host. Each context has 8 MiB of guest memory, a 256 KiB stack and an 80 ms interrupt deadline. The outer worker has a 2.5 second deadline. Two submissions may run concurrently per API process. These limits bound practice workloads. For public deployment add per-account rate limits and isolate execution in a dedicated restricted OS process.
3. The backend stores pass counts on the corresponding message. The last tested submission for each assigned question contributes equally to the 30% code dimension. Missing submissions earn zero. Small test suites per problem provide a practice signal and cannot establish correctness on every input.
4. The evaluator receives numbered turns. Answer grades appear in the results transcript. Hints and skips are excluded. Missing grades stay null. GitHub dimensions are validated individually and weighted on the server. Existing historical scores remain unchanged.
5. The final evaluation and pending job commit in one PostgreSQL transaction. The API can return immediately after commit. Background processing continues locally even if the API process restarts.

## Explain the tradeoffs in an interview

- **Local priority queue.** Each process polls for due work every second and fills a bounded min-heap. A conditional database update claims a pending row and assigns a random lease token. Only the owner can finish or retry it. Every 15 seconds the worker refreshes its heartbeat. After 60 seconds without a heartbeat another worker can recover the job. Delayed retries stay in PostgreSQL until due. Each instance has two workers. Ordering is local and approximate across processes.
- **Delivery and replay.** A worker can crash after writing evidence but before acknowledging the job. Each handler locks the candidate row and commits its changes, completion marker and revision increment in one transaction. Replaying the event skips completed handlers. Partial failures retry with backoff. This provides at-least-once delivery with idempotent database effects. Network calls outside these transactions would need their own safeguards.
- **Local cache coherence.** Profiles and retrieval results live in each process's LRU cache. A small indexed read fetches the candidate revision before lookup. A committed update changes the key seen by every instance. Old keys expire via TTL or eviction. This costs a database lookup on hits and avoids a separate cache server. A request already in flight may still return its earlier snapshot.
- **Cost and scope.** No external cache, broker, code execution service or embedding API is required. The configured interview, voice and GitHub providers are separate dependencies.

## Reproduce the checks

From apps/backend run bun test for the unit suite. Integration tests require a dedicated empty local PostgreSQL database named prepforge_test. Use a separate database because the workers process pending jobs. With DATABASE_URL pointing at that database run the following commands.

```sh
bunx prisma migrate deploy
bun run prisma/seed-dsa.ts
LOCAL_INTEGRATION=1 bun test
```

The integration suite uses a local model stub, real sessions and PostgreSQL. It covers competing queues, stale and live leases, handler replay, cache invalidation, answer evidence, admin restrictions and JavaScript submission through final scoring.

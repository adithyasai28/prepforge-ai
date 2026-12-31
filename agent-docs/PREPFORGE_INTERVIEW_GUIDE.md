# PrepForge AI interview handbook

Use the [PDF edition](PrepForge-Interview-Guide.pdf) for offline review or keep this Markdown open beside the source. From section 3 onward, short backend paths are relative to `apps/backend`. The PDF footer shows the chapter number.

Start with the [beginner’s dictionary](#a-beginners-dictionary) and [source tour](#the-questions-id-ask-a-new-contributor) when studying from scratch.

**Choose a starting point**

- **First day** — Read sections 01–06, then trace a session with the network tab open.
- **Technical round** — Rehearse sections 07–15 using the worked URL shortener and worker-crash examples.
- **Ten minutes left** — Review sections 01, 18 and 22. Practise answering the questions in sections 20 and 21 aloud.

- 01 · [A two-minute interview review](#a-two-minute-interview-review)
- 02 · [Start with one candidate](#start-with-one-candidate)
- 03 · [How the pieces fit together](#how-the-pieces-fit-together)
- 04 · [Follow one answer through the API](#follow-one-answer-through-the-api)
- 05 · [Six modes and the model choices](#six-modes-and-the-model-choices)
- 06 · [Voice from microphone to playback](#voice-from-microphone-to-playback)
- 07 · [Why the interviewer asks for more](#why-the-interviewer-asks-for-more)
- 08 · [A system design interview you can demo](#a-system-design-interview-you-can-demo)
- 09 · [The coding round, step by step](#the-coding-round-step-by-step)
- 10 · [How a score becomes feedback](#how-a-score-becomes-feedback)
- 11 · [Candidate memory and the next question](#candidate-memory-and-the-next-question)
- 12 · [Retrieval and embeddings explained](#retrieval-and-embeddings-explained)
- 13 · [Progress, review and forecasting](#progress-review-and-forecasting)
- 14 · [Data model, concurrency and recovery](#data-model-concurrency-and-recovery)
- 15 · [What happens after End](#what-happens-after-end)
- 16 · [Personal data, reliability and safety](#personal-data-reliability-and-safety)
- 17 · [Deployment, migration and local setup](#deployment-migration-and-local-setup)
- 18 · [How I tested the interview loop](#how-i-tested-the-interview-loop)
- 19 · [How I would scale and debug it](#how-i-would-scale-and-debug-it)
- 20 · [Interview questions with defensible answers](#interview-questions-with-defensible-answers)
- 21 · [Whiteboard questions and answers](#whiteboard-questions-and-answers)
- 22 · [A five-minute demo and your résumé](#a-five-minute-demo-and-your-rsum)
- 23 · [A beginner’s dictionary](#a-beginners-dictionary)
- 24 · [The questions I’d ask a new contributor](#the-questions-id-ask-a-new-contributor)
## A two-minute interview review

### What did you build?

I built a voice and text mock interviewer for six kinds of interviews. A candidate can explain a project, submit code or draw a system. The backend asks for the missing reasoning, grades the work and saves the evidence behind each score. On the next visit it can test the same skill with a different question.

### Tell the story in 60 seconds

A candidate designing a URL shortener replied “I would just guess” when asked to estimate peak traffic. The coach asked for an assumption and stayed on the same question. When the session finished, the app recorded a weak independent attempt at capacity estimation. In the next design interview it asked the candidate to turn a daily request count into peak requests per second. A fresh account got the ordinary estimate prompt.

I used React and TypeScript for the interview room, Express on Bun for the API, and Prisma with Neon PostgreSQL for storage. Deepgram handles speech over WebSockets and HTTP. The language models propose questions and grades. Server code controls stages, validates evidence and calculates scores. A local worker updates practice suggestions after the result is saved.

### Draw this from memory

```text
Candidate  -> React editor, microphone, diagram and transcript
                 |  HTTPS for turns        |  WebSocket for speech
                 v                         v
            Express + Bun  <---------->  Deepgram
                 |
            Orchestrator  <----------->  LLM providers
                 |                         or local Qwen
                 v
            Prisma + Neon Postgres  ->  Job worker
                 ^                         |
                 +--- skill evidence <-----+
```

**Five facts to remember**   Six interview modes. Two coding problems. Two bounded probes in supported flows. A 7/10 skill threshold. One database holding the transcript, evidence and pending work.

**Next**   If you are new to the project, start with the dictionary on page 23 and the screens on page 2. If you have ten minutes, jump to the test results on page 18 and the rehearsal on page 22.

## Start with one candidate

### What problem does PrepForge solve?

A candidate can memorize “use a cache” and still struggle when asked what happens after a stale read. A score for the entire session hides which answer needs work. PrepForge keeps the original prompt, answer, feedback and type of assistance together. The candidate can return to the exact point where the explanation broke down.

### Walk through the screens

1. **Register and set experience.** The candidate enters years of experience. The backend selects an interview level. Four years maps to an intermediate engineering interview.
2. **Choose practice.** Select a mode and a focus. In system design, choose a concrete problem or a small set of concepts. In coding, choose a language and topics. The résumé path accepts a PDF.
3. **Start and answer.** The candidate can type or talk. They can ask for a hint, skip, draw or submit code when the mode supports it. The frontend sends a turn when the candidate submits.
4. **Finish.** The result page explains the evaluation, dimensions and answer-level evidence. The candidate can inspect an earlier message and try it again.
5. **Return.** The intelligence page shows skill history and a recommended next drill. Review cards schedule later recall. A role plan can compare a job description with résumé evidence and prioritize gaps.

### Learn the vocabulary

An **agent** is a category-specific implementation with instructions, a turn generator and a grading rubric. A **rubric** is a set of criteria with weights. A **turn** includes a candidate action and the interviewer’s response. A **probe** requests a missing detail. A **hint** gives assistance. Those distinctions affect what the platform counts as independent evidence.

**Demo tip**   Open a saved result first. Show the exact question and its next drill before making a live model call. This gives the interviewer a concrete outcome to follow.

`apps/frontend/src/pages/LiveInterviewPage.tsx` · `ResultPage.tsx` · `IntelligencePage.tsx`

## How the pieces fit together

### What runs in the browser?

React renders the interview room, transcript, coding editor and whiteboard. TypeScript describes the shape of turns, stages and results. Tailwind provides styling. The browser captures speech and sends diagram changes with answers. Refreshing the page reconstructs the session from the server. A local draft can help recover unsent work.

### What runs on the server?

Express maps requests to TypeScript handlers running on Bun. Middleware attaches the signed-in user. Zod checks the structure of incoming interview data. The orchestrator looks up an agent, assembles the candidate context and decides which operation to invoke. Prisma handles relational queries and transactions. PostgreSQL executes ranking queries that need database-specific operators.

### Why these choices?

**React and TypeScript.** Audio, transcript, evaluation and editor state can change independently. Typed responses help the UI distinguish a code submission from a design probe. The server still validates every boundary because the browser can send arbitrary JSON.

**Bun and Express.** Bun supplies the runtime, package management, tests and bundling. Express supplies routers, middleware and familiar HTTP conventions. The combination keeps one implementation language across the UI and server. The cost is checking runtime compatibility for libraries, native modules and workers.

**PostgreSQL and Prisma.** An interview belongs to a user and has many messages. Related writes need transactions, uniqueness constraints and indexes. Prisma makes routine access typed and versions the schema. PostgreSQL adds full-text search, JSON and vector distance. Specialized SQL needs its own integration tests.

**Render and Neon.** Render runs the web service. Neon provides managed PostgreSQL. Separating the database lifecycle from the web process lets the service restart while keeping transcripts and jobs. A sleeping service, database wake-up or distant region can add latency.

**Where to look**   `apps/backend/index.ts` mounts routes and starts workers. `db.ts` creates the Prisma adapter. `apps/backend/prisma/schema.prisma` defines persistence. `render.yaml` describes the deployment template.

## Follow one answer through the API

### A small HTTP example

All paths below use the prefix `/api/v1/interviews`. Register or sign in first. The client sends its session cookie on subsequent requests.

```text
POST /                 -> create an interview and receive its ID
POST /{id}/start       -> ask the first question or restore history
POST /{id}/message     -> apply one candidate action
POST /{id}/complete    -> evaluate the saved interview
GET  /{id}/result      -> read the stored result and evidence
POST /{id}/practice    -> retry an answer from a finished session
```

For the third call, the client might send this JSON.

```json
{
  "action": "ANSWER",
  "message": "I would use consistent hashing.",
  "clientTurnId": "example-turn-02"
}
```

1. The route validates the request. The orchestrator looks up the interview by ID and owner. A candidate cannot load someone else’s transcript by guessing its ID.
2. The backend loads ordered messages, the agent, current stage and selected topics. It adds relevant evidence for this candidate. It checks whether that client turn was already handled.
3. The agent generates a question or reviews the answer. For a short strategy name, a design rule can respond directly. A more complex answer goes to the selected model.
4. The server checks that the interview is still in progress and its update timestamp matches the version it read. It writes the candidate answer, assistant response and updated state together.
5. React shows the reply. A follow-up can leave the question index unchanged. A hint preserves the open question. A skip moves the conversation forward.

**Why keep the network call outside the transaction?** A slow provider could hold a database connection and locks for seconds. Optimistic concurrency keeps the transaction short. Racing requests may still spend two model calls. The version check protects the saved conversation.

`apps/backend/routes/interviews.ts` · `apps/backend/agents/orchestrator.ts`

## Six modes and the model choices

### Who actually conducts the interview?

The registry selects one specialist for a session. Each specialist supplies instructions, scope, a rubric, turn logic and an evaluator. Express handles the same interview lifecycle for all six.

- **GitHub.** The server requests public repositories and passes names, descriptions, identifiers and star counts to the interviewer. Ask which trade-off the candidate personally made. Metadata alone cannot establish authorship or prove implementation details.
- **Coding.** PostgreSQL selects the questions. The agent interviews the candidate through stages. For supported submissions the judge supplies measured test evidence.
- **CS fundamentals.** Selected subjects narrow the questions. An answer like “use an index” should lead to a question about the actual query, schema or read path.
- **System design.** The current question, stage, transcript, diagram and failure scenario shape the next turn. Design answers receive evidence checks.
- **Résumé.** The server checks ownership, parses the PDF and supplies extracted experience. In the live check, a synthetic payment-service résumé led to a question about request IDs and batch processing.
- **HR.** The candidate describes a situation, their task, their action and the result. A vague “we fixed it” invites a request for personal actions or specific outcomes.

### Who generates and grades?

OpenRouter routes the default Qwen conversations and evaluations for five categories. The GitHub path uses an OpenRouter-hosted chat model and Gemini for grading. An optional MLX server supports local Qwen inference on suitable hardware. Model choices can change through configuration.

**Why use separate rubrics?** A coding answer should defend its complexity. An HR response needs ownership and evidence of impact. Keeping dimensions in code makes them reviewable. Reusing providers keeps deployment simple while retaining different evaluation criteria.

**Interview trap**   Explain the actual provider paths. The app uses a server-side speech proxy and HTTP model calls. A model offered by OpenAI through OpenRouter is a different integration from the OpenAI Realtime API.

`apps/backend/agents/registry.ts` · `llm/qwen.ts` · `scrapers/github.ts` · `result.ts`

## Voice from microphone to playback

### How does speech become a saved answer?

1. The browser asks for microphone permission. MediaRecorder collects compressed audio chunks. A WebSocket opens at `/api/v1/voice/stt`.
2. The backend opens its own authenticated connection to Deepgram Nova. It forwards audio and recognition events. The provider API key stays on the server.
3. An interim transcript is a draft. The browser replaces provisional words when a revised chunk arrives. Final segments accumulate. This prevents a phrase like “read the cache” from appearing several times.
4. The candidate submits the answer. It uses the same interview message endpoint as typed text. The agent sees words and current evidence.
5. The frontend requests synthesized audio from `POST /api/v1/voice/tts`. The backend calls Deepgram Aura and returns audio for playback.

### Why WebSockets for recognition and HTTP for synthesis?

Speech recognition needs to receive audio while returning recognition updates. A persistent bidirectional connection fits that exchange. Once a reply is ready, the app can send one text request and receive an audio response. The microphone uses browser media capture. The audio transport is a WebSocket proxy.

### What does communication coaching measure?

Word timestamps support pause counts and longest gaps. Client-side analysis also counts fillers and repetition. A 1.5-second gap can count as a pause when timing evidence is usable. A microphone restart can invalidate continuity. Provisional observations require care because speech recognition can revise words.

**Fairness boundary**   Speaking feedback is separate from technical grades. A pause could reflect thinking, a connection problem or the speaker’s natural style. The text grader can comment on reasoning order and evidence. The coach should avoid making a confidence or personality judgment from timing.

**If the voice fails**   Check microphone permission, the WebSocket ready event, final chunks, the TTS HTTP response and browser autoplay. A text answer still exercises the same reasoning path.

`apps/backend/voice.ts` · `apps/frontend/src/lib/speech.ts` · `LiveInterviewPage.tsx`

## Why the interviewer asks for more

### The mistake to recognize

Interviewer asks “How would you monitor health during peak traffic?” Candidate replies “The request goes from the load balancer to the cache, then to the database.” The candidate explained a path. The question asks how to detect a problem. Those are different skills.

A focused probe would be “What would you measure to detect a slowdown during peak traffic?” A strong candidate might answer “For each route I’d track p95 latency, error fraction and request rate. If latency rises while traffic is steady, I’d compare cache misses with database pool wait time and trace the slowest hop.”

### How does the application control this?

**Design interviews.** Local checks catch obvious mismatches and unsupported strategy names. A model reviews harder answers using the original question, the latest probe, the candidate’s reasoning and any changed diagram. Its response must fit a schema. The server checks quoted evidence against the submitted answer, bounds credit by verdict and filters praise or solution-filled questions. Unverified evidence gets one repair attempt. A second failure leaves the answer ungraded.

**Other conversational modes.** The app asks for a follow-up marker and also recognizes common elaboration phrases. It selects one question, removes control text and checks for repetition. The counter stays on the same question while the recognized probe is open. The two-probe budget prevents a long loop. Provider phrasing can still fool these checks.

**What happens to the score?** A design answer that only names a strategy can earn at most 4/10. An unrelated answer can earn at most 2/10. A relevant, incomplete explanation can reach 6/10. The original and the correction remain separate evidence.

**Answer this yourself**   “What happens if the load balancer uses consistent hashing?” Explain the routing key, hash ring, server assignment and node change. Then discuss a hot key. Ask whether connection affinity or even distribution matters for this workload.

`agents/followUp.ts` · `agents/designCoach.ts` · `agents/orchestrator.ts`

## A system design interview you can demo

### Design a URL shortener

**Scope.** Agree on create, redirect, expiry, and a latency target. State whether users can change the destination and whether expired links can be reused. These choices affect the cache and database semantics.

**Estimate.** Assume 86.4 million redirects per day. Divide by 86,400 seconds to get 1,000 requests per second on average. A tenfold peak means 10,000 requests per second. If each entry occupies 500 bytes and users add a million links daily, raw growth is about 500 MB/day before replicas and indexes. Label every value as an assumption.

**Architecture.** Draw four boxes and directed arrows. In the drawing, labels are the candidate’s words. Each edge links two existing node IDs. The API validates coordinates, unique IDs, edge directions and graph size. The model receives an outline of components and paths.

```text
Client  -->  Gateway  -->  Redis Cache
                |
                +------->  Postgres DB
```

Describe GET /abc. The gateway checks the cache and returns a redirect on a hit. On a miss it reads the indexed code from PostgreSQL, caches a valid result and redirects. Explain who writes and who invalidates. If each request would perform one read, a 95% hit rate at 10,000 requests/s gives about 500 database reads/s.

**Deep dive.** Suppose a candidate once struggled with cache invalidation. A matching cache on the board can trigger a drill about a delayed read repopulating an old value. A changed answer or board becomes new evidence. Earlier snapshots allow replay.

**Resilience.** Let the hit rate fall from 95% to 10%. At the same traffic the store now receives 9,000 reads/s, an 18-fold increase. Discuss bounded concurrency, serving tolerable stale data, coalescing requests and what to measure. The interviewer can ask what happens if every caller retries together.

**Distinction to explain**   Redis appears in this candidate’s drawing. PrepForge itself uses process-local caches and a PostgreSQL-backed queue.

`agents/hld.ts` · `agents/failureScenario.ts` · `agents/designCoach.ts`

## The coding round, step by step

### How are questions chosen?

The seed contains 474 questions. At the deployment check, 450 were active across 16 topics. The selector checks topic availability, difficulty and previously chosen IDs. It tries to use different selected topics when possible. If one topic has too few problems, it can fall back to another. The selection is saved in the interview configuration so a refresh keeps the assignment.

### What does the candidate experience?

1. **Clarify and propose.** “Use a map” does not tell the interviewer what the keys represent. A probe can ask what information each step needs. An implementation invitation is generated by server logic so the transition cannot leak the model’s proposed algorithm.
2. **Code.** The editor accepts the candidate’s solution. The worker has 24 mapped test suites. A question with a compatible test contract can run local checks for JavaScript or TypeScript. Other languages and problems can still receive discussion and rubric feedback.
3. **Walkthrough.** Trace the submitted code on one input. State how variables change and when the function returns.
4. **Edge cases.** Ask about duplicates, boundaries and invalid inputs where the contract defines them.
5. **Complexity.** Explain average and worst-case time, auxiliary space and the trade-off. Advance to problem two and repeat.

### How does code execution work?

A worker starts a QuickJS runtime with an 8 MiB memory limit per guest and an interrupt deadline. TypeScript submissions are transpiled before execution. Each test gets a fresh context. The host controls expected outputs. Time and memory limits constrain a submission. The server includes the report with the answer and restores it on reload. An infinite-loop regression checks the deadline.

**Worked score**   For two tested problems, the latest submission passes 5/5 and 4/4. Each question earns 10. Their average contributes 10 out of 10 to the code correctness dimension, worth 30% of the overall coding rubric. The live run received 8.4 overall. Reasoning, clarity, edge cases and complexity still mattered.

**Limit**   A finite suite can miss bugs. Before offering arbitrary code execution to a large public audience, isolate runners by operating-system boundary and measure resource use.

`agents/dsa.agent.ts` · `agents/dsaSelector.ts` · `judge/run.ts` · `judge/worker.ts`

## How a score becomes feedback

### What stops the model from inventing a grade?

For the Qwen path the evaluator receives a transcript with turn numbers, roles, answer flags and applicable evidence. It returns a JSON object with dimension scores, per-answer grades and written feedback. Parsing and validation discard duplicate, invalid or out-of-range answer references. A transcript entry marked as a hint or a skip cannot become a regular graded answer.

The server defines rubric weights and checks the sum. For a full system design, consider this example.

```text
Dimension                         Grade    Weight     Contribution
Requirements and capacity            8       15%           1.20
Architecture                         7       25%           1.75
Data model and scaling               6       25%           1.50
Reliability and trade-offs           5       20%           1.00
Leadership and clarity               8       15%           1.20
Weighted total                                             6.65
```

The displayed weighted result rounds to 6.7 before any applicable reconciliation. The model evaluates a dimension. The server owns the arithmetic. A theory-only design interview switches to a concept rubric.

### How do you handle corrections?

Suppose turn 1 earns 3 for naming a routing strategy. The candidate then explains the mechanism and earns 8 on turn 3. Both grades remain on the transcript. The corrected stage can clear the unresolved gap in final feedback. The 8 belongs to a follow-up, so it cannot independently establish mastery on a new question.

**Where reliability still depends on the model**   A valid quote can be relevant and still contain an incorrect technical claim. For the shared Qwen evaluator, a missing dimension can fall back to 5. I would track that frequency and require complete rubric evidence before relying on scores for high-stakes decisions. GitHub’s structured parser rejects missing required dimensions.

**Score calibration question**   Sample answers by mode and experience band. Have two engineers grade them independently, resolve disagreements, then compare model-human score differences and off-topic false positives on a held-out set. The live test demonstrates behavior on examples. It does not establish population accuracy.

`agents/base.ts` · `agents/answerScores.ts` · `agents/designCoach.ts` · `result.ts`

## Candidate memory and the next question

### What exactly is remembered?

A session has a transcript. A practice attempt links a specific question to a specific candidate answer and its feedback. Skill evidence supplies searchable examples. A category profile summarizes several sessions. They answer different questions about what happened, why a skill needs practice and how recent performance is changing.

### Follow the same candidate twice

1. The candidate answers a capacity question with “I would just guess.” The design judge asks what assumption they could defend. For the original question, the score is below 7/10.
2. Completion saves the evaluation. The memory code pairs each submitted answer with the appropriate interviewer question. It records the skill and labels the assistance level. A recorded target skill can override a text match. A later request can backfill an older completed interview.
3. A new session loads completed independent attempts for the signed-in user, category and difficulty. It considers the most recent scored independent result per skill. Up to six weak areas can enter the selection logic. A later successful independent answer retires the earlier gap.
4. For an architecture problem, the estimate stage can ask for a calculation from daily requests. A different candidate gets the general estimate. A board-specific drill can revisit a weak skill such as idempotency when the candidate draws a suitable component.
5. Hints, retries and follow-ups remain visible. A fresh independent answer in another session is stronger evidence of transfer. Same-session corrections should still improve the written feedback.

### What did the live comparison show?

The returning synthetic candidate received “For URL Shortener, how would you turn a daily request count into a peak requests-per-second estimate, and what assumptions would you make?” The same-level control received the ordinary peak-traffic question. Replaying the request returned the saved reply. Reloading resumed the open stage.

**Why repeat the topic with new numbers?** A candidate might remember 1,000 requests per second from yesterday. Asking how they handle half the day’s volume in two hours tests their reasoning under a changed assumption.

`intelligence/memory.ts` · `intelligence/adaptive.ts` · `agents/orchestrator.ts`

## Retrieval and embeddings explained

### What does RAG mean here?

Retrieval-augmented generation means finding relevant records and passing a short selection to the language model before it writes the next question. The platform does this with evidence from the signed-in candidate’s own practice. It changes the context supplied at inference time. The model weights stay fixed during an interview.

### Two ways to find a related answer

**Words.** PostgreSQL converts question and answer text into searchable tokens. A GIN index supports text queries. Exact terms such as a specific database name can be informative. A long query with too many required words can miss the relevant past answer.

**Meaning.** A local quantized MiniLM encoder turns a text into a 384-number vector. A vector is a list of numbers that locates an item in a learned space. Two phrases can be close in that space even with different words. “Machine fails” and “server crashes” have similar meaning. PostgreSQL stores the vector with its model version. The cosine distance operator is `<=>`. Similarity is one minus that distance.

### Which records get into the prompt?

The SQL restricts evidence by account and, when supplied, interview category. The search checks the embedding version and combines semantic similarity with twice the full-text rank. A keyword hit or a semantic similarity of at least 0.32 qualifies. The query deduplicates repeated questions. The orchestrator asks for three results. A short block supplies previous questions, scores and gaps for selection.

**Why both?** Keyword ranking can find an exact identifier. Semantic matching helps with paraphrases. When local inference is missing or still indexing, text search can continue. The vector extension is still part of the schema.

**What did you verify?** In a disposable cluster with the encoder installed, 28 evidence records had vectors at the check. A query about peak traffic returned two related items. Repeating it hit the cache. The same query on an empty account returned zero. This demonstrates the retrieval path and ownership check on these accounts.

`intelligence/neural.ts` · `intelligence/rag.ts` · `ml/encode.py`

## Progress, review and forecasting

### Why do the numbers differ across screens?

**Session score.** A weighted evaluation of the completed transcript. A candidate can recover after a bad opening and still have useful feedback about the opening.

**Category trend.** The first scored interview sets the profile. Later observations blend 60% of the previous value and 40% of the new value. If the earlier score was 5 and today’s is 8, the updated profile is 6.2. This reduces the effect of one unusual session. A broad category can hide a specific weakness.

**Skill mastery.** Bayesian knowledge tracing tracks a hidden state, the probability that the learner has mastered a skill. A 7/10 result counts as success. The fixed starting prior is 0.30, guess probability 0.25, slip probability 0.18 and learning transition 0.10. Bayes’ rule updates the belief after each success or miss, then applies the learning transition. The UI waits for two observations. These parameters are starting assumptions.

**Review timing.** FSRS is a spaced-repetition scheduler. A poor recall brings the card back sooner. The frontend calculates the next interval and the API stores review state. The schedule is day-based and capped at 90 days.

### What can the platform predict?

The candidate’s logistic regression estimates the chance of scoring at least 7/10 on a new independent attempt. Features use earlier scores, number of attempts and elapsed time. The latest fifth of the chronological sample tests the earlier training data. At least 25 examples and at least five outcomes of each kind in training are required.

**How do you evaluate it?** The Brier score is the mean squared difference between predicted probabilities and binary outcomes. Predicting 0.8 on a success incurs 0.04. A miss incurs 0.64. The app withholds predictions unless loss beats the training success-rate baseline. Even an active forecast is a practice estimate. Opening a drill is an observation of interest. A later grade can show improvement without proving its cause.

`intelligence/tracing.ts` · `intelligence/forecast.ts` · `apps/frontend/src/lib/reviews.ts`

## Data model, concurrency and recovery

### Draw the database in 30 seconds

```text
User ───< Session                User ───< Resume
  │                                          │
  ├─────< Interview >────────────────────────┘
  │           ├──< Message (actions, text, diagram, test report)
  │           └──< PracticeAttempt (question ID, answer ID, skill)
  ├─────< SkillEvidence          ├──< CandidateSkillProfile
  └─────< ReviewSchedule         └──< Recommendation

BackgroundJob  -> DomainEvent -> IdempotencyRecord
```

An arrow ending in < means one row can have many children. Evidence and recommendations are scoped to the account. The bottom line describes processing order. It does not declare foreign keys. JSON holds changing category details such as the current coding stage or board snapshot. Relational columns handle joins, ownership, lifecycle and indexes.

### How do you prevent duplicate work?

**Retry during an answer.** The UI assigns a client turn ID. The backend checks for an existing turn, and the transaction checks the interview’s current version. Refresh calls start again and returns saved messages. A stale write can return a conflict. Refetch the authoritative state before submitting a new answer.

**Two End clicks.** A conditional update claims evaluation. The winner marks the interview Evaluating. Another request sees an in-flight result or an already completed assessment. A successful transaction saves the evaluation, attempts and eligible job. A provider exception releases the claim for retry. A process crash during evaluation needs separate stale-state recovery.

**What would you improve?** For an old turn retried after additional messages, the latest assistant reply can differ from the original reply. Persist an immutable response keyed by interview and turn ID. Add an expiring evaluation lease to recover after abrupt failure. Test both sequences under concurrency.

**When would you add an index?** Inspect slow queries with a representative dataset and EXPLAIN ANALYZE. Owner, category and recency are common filters. Each additional index costs storage and write maintenance.

`prisma/schema.prisma` · `agents/orchestrator.ts` · `infra/idempotency.ts`

## What happens after End

### Why a queue and a cache?

A user wants their report quickly. Updating recommendations, indexing answers and recalculating a profile can take longer. The report transaction inserts a durable job. A backend worker picks it up. The HTTP response can finish before all insights are refreshed.

### Explain the worker like a system designer

- PostgreSQL holds pending work, attempts, lease tokens, retry times and failure details. The in-process binary heap orders ready work. Insertion and removal cost O(log n). Reading the head costs O(1).
- A conditional update claims work. The winner gets a lease token. A heartbeat keeps it fresh. If a worker dies, stale work can be recovered. A late worker must still own its lease to mark a job complete.
- An interview-completed event invokes evidence extraction, profile updates and recommendations. Handlers use idempotency keys. A transaction locks the relevant user row, checks the completion marker, applies the update and increments a cache revision.
- Temporary failures retry with exponential delays. Permanent or exhausted jobs enter a dead-letter state for inspection. A replay should preserve the original key so a profile cannot count the same session twice.

**Can you promise exactly once?** A provider can process a request before a worker crashes. Delivery can repeat. Database markers and transactions make covered writes safe to replay. External effects need their own idempotency strategy.

### How does the cache work?

A hash map locates a node and a doubly linked list tracks recency. Lookup, promotion and single-item eviction are O(1) on average. TTL limits age. Capacity limits size. Prefix invalidation scans entries. Keys include account and revision so a worker’s committed update can invalidate future requests in another process.

**Trade-off**   This keeps infrastructure small. Each backend has its own heap and memory budget. A restart loses warm entries. PostgreSQL remains responsible for recovery and ownership.

`infra/jobQueue.ts` · `infra/lruCache.ts` · `intelligence/service.ts`

## Personal data, reliability and safety

### How do you identify a candidate?

Registration validates input and hashes passwords with Argon2id. This deliberately expensive operation makes guessing a stolen password database more costly. Login creates a random 32-byte session token. The database stores its SHA-256 digest and an expiry. The raw token travels in an HttpOnly cookie or through the supported bearer-token path. A random high-entropy token and a human-selected password need different storage strategies.

Middleware hashes the token, loads its session and checks expiry. Protected routes use the resulting user ID. Accessing an interview, result or résumé must include the owner ID. The administrative identity is checked on the backend for worker inspection and dead-letter retries.

### What crosses the provider boundary?

Spoken audio reaches Deepgram. Interview prompts can contain transcript excerpts, résumé evidence, project data and diagram labels. The backend keeps API credentials in environment variables. Candidates should use anonymized examples and avoid proprietary code or documents. Do a separate retention and consent review before handling sensitive hiring records.

**How would you handle malicious prompt text?** Treat résumé text, repository descriptions, past answers and diagram labels as untrusted input. Scope the data, validate structured outputs, check exact evidence and keep account selection, writes and grading arithmetic in the API. A candidate can still influence generated language. I would test adversarial examples against every model upgrade.

**What else would you harden?** Verify the origin and session on each chargeable voice connection. Add per-account quotas and request size limits. Scan logs for sensitive provider response fields, minimize stored text and define deletion coverage for backups, derived evidence and caches. Test a second account against every resource endpoint. HttpOnly limits JavaScript access to the cookie. It cannot prevent every malicious action in a compromised browser.

**What if the candidate uses someone else’s GitHub username?** Public project metadata is a basis for practice. For verified repository ownership I would use OAuth consent and compare authenticated identity with the selected repositories.

`auth/routes.ts` · `auth/service.ts` · `routes/intelligence.ts` · `routes/interviews.ts`

## Deployment, migration and local setup

### What changed when the database moved?

Prisma is the application’s database client and migration tool. PostgreSQL is the database engine. Neon hosts the database called `prepforge`. Render serves the built React assets and Express API. The existing service uses a direct TLS connection. For pooled traffic, use a pooled runtime URL and an unpooled migration URL for the same branch and database.

**Migration story.** Render’s expiring database contained seven applied migrations. The team checked the migration checksums, copied the live schema and data, and verified the original 581 rows across 13 tables. Five newer migrations added two tables and enabled the vector extension. The original-column checksums still matched. After the switch, the topic endpoint returned 16 groups and 450 active questions. Those are migration-time observations. Current counts can change.

**Recovery.** Before switching, pause writes and workers, compare source and target snapshots, then switch the secret, deploy and check a real database read. If a cutover fails before new writes, restore the original connection. After writes resume, first reconcile new rows or replay the difference. Expiring source storage puts a time limit on rollback.

### How would I run it from a clean checkout?

Install Bun and PostgreSQL with pgvector, then follow the README’s environment setup. Store local keys in the backend’s ignored environment file. Check both database URLs. Use an empty local database.

```sh
bun install --frozen-lockfile
cd apps/backend
bunx prisma generate
bunx prisma migrate deploy
bun prisma/seed-dsa.ts
bun run dev
```

In a second terminal, run `bun run dev` from `apps/frontend`. Load localhost on port 3000. The backend normally uses 3001. Enable the optional encoder with `sh ml/setup-encoder.sh` at the repository root, then run `bun intelligence/neural.ts` in the backend to index existing evidence.

**Why might search quality differ in production?** A deployed machine needs the encoder artifacts and Python dependencies for semantic retrieval. The database extension supplies storage and distance operations. The live vector checks ran on an isolated local installation.

## How I tested the interview loop

### Separate the evidence

**Real providers, local data.** I used synthetic accounts, a synthetic résumé and a public GitHub example. I exercised registration, creation, start, answer, completion and reading the result across six categories. I also tested resume and duplicate submissions. The model provider can generate different questions the next time.

**A real speech round trip.** The server synthesized a sentence about a load balancer and request latency. Sending audio chunks through the backend WebSocket produced a final 12-word recognition result. This test covered synthetic audio. Room noise, a physical microphone and speaker feedback would require device tests.

**Deterministic checks.** The backend suite includes grading, design reviews, adaptive retests, jobs, isolation and the coding sandbox. The frontend suite covers review intervals, topology and speech timing. The Chrome walkthrough uses controlled provider responses for repeatable UI checks. The two kinds of tests answer different questions.

### Three failures I can discuss

**The interviewer helped too much.** A DSA response named a map. The model praised it and suggested the core algorithm. The new path can hold the approach stage for clarification, then uses a fixed editor invitation. A later run exercised two programming problems and passed all nine submitted cases.

**Valid evidence was lost.** A detailed design reply initially had an unverified review. The app asked for a shorter verbatim quote and validated one repair. In a repeat run the scoped answer earned 8. A vague estimate earned 1. The live tests exercise examples. A broader benchmark would measure consistency.

**A skip broke personalization.** The model asked about architecture during the estimate stage. The first retest failed. Both an answer that advances and a skip now use the capacity selection rule in the relevant architecture flow. A returning account received a different quantitative prompt.

### How to rerun

Inside `apps/backend`, run `bun test` and `bunx tsc --noEmit`. For the opt-in check, use a disposable loopback database named `prepforge_test` with migrations, seed data and valid provider credentials. The script consumes provider credits and adds synthetic accounts. Run `ALLOW_LIVE_INTERVIEWS=yes bun tests/live-provider.ts`. Preserve failures to inspect model drift.

## How I would scale and debug it

### Where does time go?

An answer waits for request validation, session lookup, scoped history, retrieval, model inference, a database commit and optional speech synthesis. Interview completion waits for grading. Extracting additional evidence and refreshing recommendations happen asynchronously. One unverified design review can cause a second provider call.

**What should you measure?** Capture time to the final speech segment, model duration, database query time, time to first audible response, evaluation failures, queue age, expired leases, retrieval hit rate and cost per completed interview. Define a percentile and time window. Averages hide the slowest users.

### Do a capacity calculation on the spot

Assume 120 active candidates each submit once every 30 seconds. The arrival rate is 4 turns per second. At five seconds per model call, Little’s law predicts about 20 model requests in flight. With 10% of turns requiring an additional five-second repair, expected in-flight calls rise to 22. These are hypothetical planning inputs. Production load testing would need provider limits, concurrent sockets and database pool headroom.

At two workers and four seconds per background job, the approximate sustained rate is half a job per second. If arrivals average one per second, the backlog grows by around 30 jobs per minute. More CPU helps when encoding dominates. More workers can worsen an upstream rate limit.

### How would I diagnose a slow retest?

1. Identify the affected interview and action. Check saved question index, probe count, timestamps and recent errors.
2. Check candidate-specific evidence and category filters. Confirm the embedding model version, keyword ranking and whether the retrieval was a cache hit.
3. Measure local Python startup and provider latency separately. An uncached vector query can launch a process. A warm inference worker could remove repeated initialization cost.
4. Check job age, heartbeat, retry status and revision keys. A completed interview may have a saved report while indexing is pending.
5. Add a regression reproducing the failure with a controlled model, then rerun with the live provider.

**First scaling change**   Measure which step is saturated. If indexing dominates, give the encoder a persistent bounded worker pool. If the filtered vector scan dominates, benchmark an approximate index such as HNSW against exact retrieval and ownership-filter recall.

## Interview questions with defensible answers

### Why use an LLM when code knows the stages?

The backend knows which task comes next, who owns the interview and whether a coding submission passed. A model is good at interpreting an unfamiliar explanation and asking a natural follow-up. Keeping the stage transition in code lets me test it with known inputs.

### Can you give a concrete failure example?

A candidate says “retry” after a queue consumer crashes. If a payment already committed, a duplicate delivery can charge the customer twice. I would ask what observable event distinguishes a second operation from another attempt. For a good answer I’d expect a durable identifier, transaction boundaries and behavior during a retry race. Prompting must leave room for alternative solutions.

### How does it know the user improved?

The original answer can remain weak after a successful assisted correction. I compare a future independent question at the same level, inspect the exact prompt and look for better evidence. The drill report compares later answers with earlier attempts. Candidates choose which drills to open, so motivation is a possible confounder.

### Is the project using machine learning?

Yes. Hosted models generate and evaluate turns. Optional MiniLM creates embeddings. The per-user forecast fits logistic regression locally when there is enough history. Knowledge tracing uses fixed priors. The practice scheduler uses FSRS. Each answers a different question. I would reserve a fine-tuning claim for a training run with saved artifacts and a reproducible evaluation.

### How do you handle LLM hallucinations?

Limit the evidence, include the exact question, ground a design grade in an answer excerpt, enforce the schema and cap weak verdicts. Use sandbox outputs for code correctness where available. A quote establishes attribution. Technical correctness still requires review and evaluation against human labels.

### What is one honest limitation?

Some follow-ups depend on recognizing natural-language elaboration. A provider can phrase a new question like a clarification. I added explicit tags, bounded follow-ups and a reply parser. I would measure precision and recall on a labelled transcript set across all six modes before claiming reliable classification in general.

## Whiteboard questions and answers

### Why do you need PostgreSQL when you already cache?

The cache speeds up repeated reads. The database must survive a restart, preserve ownership and coordinate writes across instances. If a cached response disappears, another request should be able to reconstruct it from durable state.

### Why pgvector instead of a dedicated vector service?

The user, question, evaluation and embedding can share a database. That simplifies account filtering and operational overhead for a small corpus. A separate vector service adds synchronization and deletion work. I would reconsider it after measuring query latency, index size and indexing throughput at larger scale.

### Could two users share the same retrieval result?

The SQL filters by owner before ranking. The cache uses the account, revision, category, query hash and model-related settings. My live check found two results for the original user and zero for the control. I would also test identical answers from two populated accounts and concurrent deletion.

### Can the model secretly raise its score?

It can propose an unjustified grade. The design path restricts verdicts, requires evidence and applies score ceilings. The judge supplies tested code results. The general rubric still depends on model judgment. I would compare versions with a blind human-labelled set and track disagreement by skill.

### What happens if OpenRouter or Deepgram fails?

A failed turn can be retried from persisted history. An unavailable evaluation can release the evaluation state for retry. An audio failure leaves the text entry path available. A failed queued task can retry even if the candidate has already closed the tab. These failures have different recovery paths.

### What would you show a skeptical engineer?

I’d put a vague answer and a detailed answer side by side, inspect the stage counter and per-turn grades, then show the follow-up as a separate attempt. I’d reload, reuse the same client ID, inspect the completed record and start a new same-level interview. I’d repeat the exercise with a control account.

**Before claiming better outcomes**   Compare the adaptive policy against a fixed sequence on unseen prompts. Measure delayed independent performance, dropout and grading reliability separately.

## A five-minute demo and your résumé

### Demonstrate one complete learning cycle

**0–1 minute.** Sign in to a synthetic demo account. Choose URL shortening and show the stored problem focus. Explain how experience determines difficulty.

**1–2 minutes.** Give a weak answer such as “I’ll use consistent hashing” when asked about load distribution. Show the follow-up and unchanged stage. Explain how a key maps to a node. Mention a hot key. Look for whether the coach tests the remaining uncertainty.

**2–3 minutes.** Draw Gateway, Cache and Database and link them. Describe a cache miss. Ask for a hint or move to a failure. Explain why the diagram changes what the interviewer can ask.

**3–4 minutes.** End and open the result. Compare the original answer to its correction. Locate the exact evidence, the independent grade and the next practice link.

**4–5 minutes.** Start a fresh interview with the same category and level. Revisit a demonstrated weakness. Explain how you would verify it using a control account, the skill row and the actual next prompt.

### What did you personally build?

Only claim work you can demonstrate. Pick one backend decision, one model failure and one product decision. For each, explain the symptom, show the file, describe the fix and state the evidence. Use the numbers in this guide as test observations. Avoid converting a single run into a performance or accuracy percentage.

### Two résumé bullets

**PrepForge AI | Personalized Voice Interview Platform**

- Built a React and TypeScript interview coach across **six modes**, integrating Deepgram, OpenRouter and Gemini for live voice interviews, adaptive follow-ups and rubric-based feedback.
- Implemented **candidate memory** with Prisma and pgvector on Neon PostgreSQL to retest weak skills across sessions. Added a system design whiteboard and sandboxed code checks for **24 problems**.

**Final rehearsal**   Explain one answer from microphone to saved report. Then describe how a second account receives different practice and how you would diagnose the opposite result. If either answer feels vague, revisit pages 4, 6, 10 and 11.
## A beginner’s dictionary

### Terms in plain English

**Client, server and API.** The client is the browser. The server performs trusted work and holds credentials. An application programming interface is their agreement about what to send and what comes back. An endpoint is one specific operation, such as posting a message.

**HTTP and WebSocket.** HTTP pairs a request with a response. A WebSocket keeps a connection open so either side can send more data. A candidate can keep speaking as interim text comes back.

**Relational database, table and row.** A database organizes information into linked tables. One interview row stores session-level information. Its message rows store individual actions. A primary key identifies one row. A foreign key links it to another.

**Transaction, index and migration.** A transaction commits related writes together. An index helps locate matching records without reading every row. A migration is a versioned change to the database structure. An applied migration can create an empty table. Moving old data requires a copy and verification.

**Model, prompt and token.** A large language model predicts text based on its inputs. The prompt combines interviewer rules, the question and selected context. A token is a small piece of text. Longer prompts can raise cost and response time.

**Embedding, retrieval and personalization.** An embedding represents meaning with numbers. Retrieval selects earlier evidence. Personalization uses that evidence or a stored skill gap to choose the next task. A useful test checks whether two candidates with different histories actually receive different treatment.

**Cache, job and idempotency.** A cache keeps a reusable answer briefly. A job describes work to do later. Idempotency means attempting the same operation again has the same intended effect. It protects a candidate from a doubled attempt count after a retry.

**Recall check**   Explain how a question, a WebSocket, a session and a job participate in one spoken answer. Draw a box around each place where data leaves the browser.
## The questions I’d ask a new contributor

### What is the smallest tour through the code?

Open the repository in two panes. Keep a browser session visible. Start with system design and then repeat using coding. Trace one action before exploring each folder.

1. In `apps/frontend/src/pages/LiveInterviewPage.tsx`, search for `clientTurnId`. Find the message, speech, diagram and code fields. Compare them with the request in the Network panel.
2. In `apps/backend/routes/interviews.ts`, locate the message endpoint and its schema. Find where the authenticated owner enters the call. Explain what changes when the candidate selects Hint instead of Answer.
3. In `agents/orchestrator.ts`, locate the scoped query and agent registry. Follow the context to `systemDesign.agent.ts`, then inspect the answer check in `designCoach.ts`. Find where the backend chooses the next stage.
4. Open `intelligence/memory.ts`. Trace the question ID back to its assistant message. Check whether the user received help and which turn has a grade. Next open `intelligence/adaptive.ts` to find the later question.
5. Pick a completed question and identify how it reaches `intelligence/rag.ts`. Explain the effect of the owner filter, embedding version and keyword match. Then close the editor and reproduce the sequence from memory.

### What would you change first?

I would build a labelled set of transcripts containing weak but relevant answers, convincing distractions, corrections and straight answers. I would measure inappropriate praise, solution disclosure, repeated questions and recognition of recovered skills. I would record the model and prompt revision used for each trial. A second pass would compare results across experience bands and interview modes.

**Closing answer**   “My hardest bug was a skipped question. The skill gap existed in the database but the next stage had moved. I traced the turn, fixed the transition, and repeated the same interview with two candidates to check the difference.”

# Performance Insights proposal

This is a design proposal. The current Insights screen and scoring model remain in place.

## Lead with the next useful practice session

The first screen should answer three questions. What should I practise today? Why this topic? How will I know I improved?

1. Offer one focused drill with a time estimate and a clear goal. For example, “Practise cache stampedes. Explain how to stop simultaneous misses from overloading the database.” Open a concept interview with that topic preselected.
2. Show why the drill was selected. Link to the exact answer, rubric comment and diagram snapshot. Let the user retry, postpone or flag an incorrect assessment.
3. Show a short list of recent changes by skill with dates, comparable attempts and evidence counts. Label sparse evidence “Needs another attempt”. Show untested topics separately. Keep the category heatmap and search behind a history view.
4. For a new user, offer a short diagnostic or a role plan before showing any estimate. Let returning users filter by target role, difficulty and time period. Separate independent answers from assisted retries.

## Store progress before training a model

Today intelligence/service.ts blends prior and recent interview scores at 60/40 by category. The overview averages category profiles. A retry in the practice route does not persist its grade. The review page stores intervals locally. An aggregate alone cannot answer whether a candidate can now solve a specific problem independently.

Use the existing PostgreSQL database and local workers. Proposed additions follow.

- **Skill and SkillAlias** give topics stable IDs. Connect an ID to multiple roadmap areas, so consistent hashing can appear under load balancing, storage and databases. Preserve distinct meanings for similar terms. Keep a taxonomy version.
- **PracticeAttempt** stores user, interview, question message, answer message, type, timestamp, difficulty, hints, prior attempt ID and rubric/model versions. Reference existing messages and board snapshots. Persist a retry separately. Enforce a unique candidate plus client submission ID for idempotent retries.
- **AttemptSkill** records evidence for a specific skill, its source, score if available, and a short grading reason. Track requested topics separately from assessed ones. A candidate drawing a box named Cache does not establish knowledge of invalidation. Require supporting transcript or diagram evidence.
- **UserSkillState** is a rebuildable per-user and per-skill summary. Track last independent result, assisted result, distinct interview count, recent trend, uncertainty and last practice date. Avoid converting absent evidence to zero.
- **ReviewSchedule** stores the due date, time zone, interval, last rating and revision per candidate and question. Sync to PostgreSQL after each rating. Use browser storage for offline edits only. Migrate existing schedules once per account with conflict checks.
- Reuse the transactional job queue and candidate revision for updates. Scope every read and write to the authenticated owner. Cascade deletion to attempts, embeddings, schedules and cached views. Retain only needed content and offer correction, export and reset.

## Personalization and retrieval

1. Start with interpretable rules. Choose among due reviews, role-relevant gaps and untested topics. Give extra weight to recent independent failures. Require repeated comparable attempts before displaying a trend. Decay stale failures after demonstrated recovery. Expire outdated recommendations when recomputing.
2. The current RAG search loads the latest 150 compatible rows per candidate, then ranks hashed vectors and keyword matches. Category is a ranking boost. For a targeted drill, filter by candidate, relevant skill and compatible grading versions before applying a recency cap. Include older matching evidence. Keep broader cross-topic search available when explicitly requested.
3. Retrieve a relevant mistake, a later independent improvement and one unresolved gap when available. Deduplicate by question and avoid showing a model answer before an independent attempt. Supply the interviewer with concise observations, source message IDs and diagram changes. Abstain when relevance is low.
4. Benchmark PostgreSQL full-text search plus existing hash vectors against a small local sentence encoder. Store separate versioned vectors during migration. Compare top-three retrieval relevance, repeated-question rate and latency with held-out examples. Adopt a new encoder only if measured gains justify the compute.
5. After enough repeated observations, evaluate a per-skill recall model against the current fixed intervals. Use time-ordered evaluation with users held out. Compare predicted recall with actual later unaided answers, grouped by experience and topic. Keep hints, self-ratings, automated test outcomes and model assessments distinct. Avoid turning practice scores into hiring probabilities.

## Suggested release order

First capture attempts, skill links and cross-device reviews. Then add the action-first screen with source links. Next evaluate retrieval changes. Only after those measurements consider training a scheduler. Track later independent success on a different question testing the same skill, along with recommendation acceptance, rating corrections and time to the first useful drill.

# Performance Insights proposal

Phase 10 adds Skill progress to Performance Insights. The remaining sections describe the longer-term design. Category readiness uses the existing scoring model.

## Phase 17 personal forecasts and drill outcomes

Performance Insights fits a small logistic regression locally for the signed-in candidate. The target is an independent score of at least 7/10. Each example uses only prior scores, attempt count and elapsed time for the same category, skill and difficulty. General, hints, retries and follow-ups are excluded. Only one fresh prompt per interview and skill counts. Normalized wording catches exact repeats but can miss paraphrases.

After 25 eligible retests, the oldest 80% of the latest 1,000 examples train the model. Training needs at least five successes and five misses. The remaining 20% test the mean squared probability error (Brier score) against the training pass rate. Only a lower error enables refitting on the full window and showing estimates for skills with at least two observations. Small test sets are noisy. Use these forecasts for practice guidance only.

The first focused drill click is stored on its source attempt. A later fresh question at the same difficulty counts once for the latest pending click on that skill. The dashboard counts score increases and scores reaching 7/10 separately. These are observed outcomes. Opening a drill does not prove it was completed or caused improvement. Deleting the interview removes its tracking data.

## Candidate memory in Phase 10

After deploying the candidate memory migration, regenerate the Prisma client and restart the backend. Each completed interview commits its per-question attempts alongside the result. The first progress visit also imports older completed transcripts for that account. Opening practice for an older question imports that interview. The import uses stored grades, and missing grades stay unscored. Historical retries that were never saved cannot be recovered.

Open a skill to see its five most recent attempts and jump directly to the question, diagram and retry history. Trends show the last five independently scored answers for that category, difficulty and skill. Hints, follow-ups, skips and practice retries stay visible as separate attempts. The delta compares the two latest independent scores. The topic classifier uses question text, the HLD catalog and interview metadata to assign one primary skill. General covers unmatched questions and has no delta.

Interview replay keeps the latest five saved retries available for each question. The original grade is preserved. Daily review syncs existing browser schedules to the signed-in account on the next visit. Self-ratings affect the review date only. The first synced rating wins for a given card and day.

## Lead with the next useful practice session

The first screen should answer three questions. What should I practise today? Why this topic? How will I know I improved?

1. Offer one focused drill with a time estimate and a clear goal. For example, “Practise cache stampedes. Explain how to stop simultaneous misses from overloading the database.” Open a concept interview with that topic preselected.
2. Show why the drill was selected. Link to the exact answer, rubric comment and diagram snapshot. Let the user retry, postpone or flag an incorrect assessment.
3. Show a short list of recent changes by skill with dates, comparable attempts and evidence counts. Label sparse evidence “Needs another attempt”. Show untested topics separately. Keep the category heatmap and search behind a history view.
4. For a new user, offer a short diagnostic or a role plan before showing any estimate. Let returning users filter by target role, difficulty and time period. Separate independent answers from assisted retries.

## Store progress before training a model

Today intelligence/service.ts blends prior and recent interview scores at 60/40 by category. The overview averages category profiles. Retries and review intervals are stored in PostgreSQL as of Phase 10. An aggregate alone cannot answer whether a candidate can now solve a specific problem independently.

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

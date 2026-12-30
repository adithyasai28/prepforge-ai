# System design interviews

Open /setup/SYSTEM_DESIGN or follow the interview link from the failure lab. The setup page searches GET /api/v1/interviews/hld. The catalog contains 20 areas, 463 entries including repeats across areas, and 26 design problems. Database Design includes relational databases, NoSQL databases and database scaling. Editors can update apps/backend/agents/hld.json.

Select one problem and optionally up to five concepts. Problems move through scope, estimation, architecture, deep dive and resilience. Select concepts alone for explanation, application, a worked example, comparison and a stress test. Hints stay on the current stage. Skips advance. Older interviews, role plans and failure-lab sessions keep their configured topics and question count.

## Whiteboard

- Drag a box or circle onto the canvas or tap its toolbar button. Select the shape and type its name. Drag the shape to move it.
- Drag the blue handle to another shape to connect it. Select a line or shape to delete it. Undo, redo and expand are available in the toolbar. Use the board and transcript switch on smaller screens.
- Each response includes the current diagram. Submit design sends it for review. A follow-up can keep the same stage open. End includes the last changes even when they have not been sent earlier.
- Unsubmitted edits stay on this browser under the candidate and interview IDs. Submitted snapshots are stored in Message.meta and the latest board in Interview.config. Results show the final diagram. Expand Original answer in replay to see the corresponding board.
- Limit each board to 36 nodes, 72 directed connections and 48 characters per label. The model receives a structured representation of node IDs, shape types, labels and arrows. Coordinates are for display. Labels go to the configured interview model, so keep sensitive infrastructure details out of diagrams.

## Adaptive failures

When a design interview reaches Resilience, the interviewer checks the current board and the candidate’s answers. It prioritizes a named decision and a directed connection. For example, a client connected to a cache and an earlier answer about expiration can lead to a question about popular entries expiring together. If the candidate proposes retrying, the interviewer can ask what happens when every caller retries at once.

The server chooses a fault locally using component names, arrows and phrases in the transcript. It uses the current board when a candidate redraws the system. With a verbal design alone it can use a stated decision. With neither source it asks about a traffic surge. The original incident stays in the transcript through hints and reloads. The interviewer checks the impact and recovery against the same incident during follow-ups.

## Answer review

The interviewer checks the latest answer against the active question. It tracks the original question, prior gaps and diagram changes during follow-ups. The review uses rules for common cases and the configured Qwen model for semantic evaluation. Without a new diagram, a model grade requires a matching excerpt from the answer. A matching excerpt checks attribution only. The model can still misjudge technical correctness.

| Review | Score out of 10 | Response |
| --- | --- | --- |
| Off topic | 0–2 | Redirect to the question |
| Unsupported | 0–4 | Ask for the mechanism |
| Partial | 0–6 | Probe a missing step |
| Explained | 7–10 | Advance or finish |
| Clarification or unverifiable | Unscored | Request clarification or redirect |

Each stage allows up to two additional attempts, including the final stage. Skip advances immediately. The review stays with the original answer in replay. A stronger follow-up can close a gap. If every assessed answer fell short and the final board has no new evidence, rubric scores are capped at the highest verified answer score.

The server generates the reply before saving the answer and reply together in one transaction. A concurrent change to the interview invalidates the pending turn. Refresh to load the latest accepted pair.

## Speaking flow

The browser uses word timestamps from the existing speech recognizer. A pause is a gap of at least 1.5 seconds between words within one microphone session. Only segments with at least two timed words count. Rates use the combined first-to-last word durations, including internal gaps, and appear after 15 seconds. Interim recognition can revise timestamps, so estimates based on interim words are marked.

Only the summary is saved with an answer. This feature stores no audio or individual word timestamps. Timing is excluded from grading. Typed answers and earlier transcripts without timing have no pause estimate.

## Tests

Follow PHASES.md to run the isolated database and browser checks. The browser flow searches for Twitter/X and Cache Stampede, draws a client and cache, connects them, tests undo and redo, reloads, asks for a hint, edits on mobile and checks the final and earlier snapshots. The model is stubbed to test data flow. Live model responses need separate quality evaluation.

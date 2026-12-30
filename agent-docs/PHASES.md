# PrepForge feature branches

Each branch includes all previous phases. Compare each branch against the row above it, starting with main. For a single combined review compare main with prepforge/06-daily-practice. Avoid merging a mixture of squashed and unsquashed copies of the same changes.

| Branch | What to try |
|---|---|
| prepforge/01-local-foundation | Follow [the setup and coordination guide](LOCAL_SYSTEM_DESIGN.md). Configure ADMIN_USER_ID and migrate before starting the new backend. |
| prepforge/02-replay | Select an attempt in Insights. Filter the result replay to skipped or weak answers and submit a practice response. |
| prepforge/03-role-planner | Open /plan, paste a role description and optionally select an uploaded résumé. Choose a practice style. Start a session from any day. |
| prepforge/04-sandbox | Choose JavaScript or TypeScript in DSA setup. Define solve using the displayed arguments. TypeScript is transpiled without type checking. |
| prepforge/05-design-lab | Open /design. Drag nodes, select a source, choose Toggle link and select a destination. Simulate an outage and start a system design interview. |
| prepforge/06-daily-practice | Open /reviews. Reveal a previous answer or a starter card. Rate recall to schedule a review. Use the skill graph to filter the queue. |

## Data and limitations

- Replay is text-based. The practice endpoint uses the configured Qwen provider for feedback and leaves historical scores unchanged. Retried code receives qualitative coaching.
- The planner matches the existing résumé parser vocabulary. It sends recognized terms and practice themes into interview configuration. Company themes are simulated. The submitted job description is processed in memory.
- The board uses directed maximum flow with fixed component capacities. Failures and demand changes affect the estimate. The interviewer receives the graph and scenario as text. No live infrastructure is modified.
- Review cards use up to 120 recent evidence records for the signed-in user. The graph uses question keywords and mean scores. Starters rotate by local date. Self-ratings schedule reviews after 1, 2, 3 or 5 days initially. Successful recall grows intervals up to 90 days.
- Browser storage is scoped by account ID and origin. Role plans, completion marks, board layouts and review intervals remain on that device. Clearing site data removes them. Practice drafts are temporary.

## Verify the combined branch

Use the separate seeded prepforge_test database from the local design guide. Run backend tests with LOCAL_INTEGRATION=1. Run bun test src/lib from apps/frontend. Run bunx tsc --noEmit separately in both apps.

For the browser smoke test, build the frontend to a fresh temporary directory and pass its absolute path as TEST_FRONTEND_DIR. From apps/backend run CHROME_CHANNEL=chrome bun tests/browser-smoke.ts with DATABASE_URL set to the test database. The script uses a temporary account, the real Express routes and a local stub for model feedback. It requires Chrome or a Playwright Chromium installation.

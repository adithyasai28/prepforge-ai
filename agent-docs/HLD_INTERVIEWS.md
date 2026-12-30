# System design interviews

Open /setup/SYSTEM_DESIGN or follow the interview link from the failure lab. The setup page searches GET /api/v1/interviews/hld. The catalog contains 20 areas, 463 entries including repeats across areas, and 26 design problems. Database Design includes relational databases, NoSQL databases and database scaling. Editors can update apps/backend/agents/hld.json.

Select one problem and optionally up to five concepts. Problems move through scope, estimation, architecture, deep dive and resilience. Select concepts alone for explanation, application, a worked example, comparison and a stress test. Hints stay on the current stage. Skips advance. Older interviews, role plans and failure-lab sessions keep their configured topics and question count.

## Whiteboard

- Drag a box or circle onto the canvas or tap its toolbar button. Select the shape and type its name. Drag the shape to move it.
- Drag the blue handle to another shape to connect it. Select a line or shape to delete it. Undo, redo and expand are available in the toolbar. Use the board and transcript switch on smaller screens.
- Each response includes the current diagram. Submit design sends it as an answer and advances the interview. End includes the last changes even when they have not been sent earlier.
- Unsubmitted edits stay on this browser under the candidate and interview IDs. Submitted snapshots are stored in Message.meta and the latest board in Interview.config. Results show the final diagram. Expand Original answer in replay to see the corresponding board.
- Limit each board to 36 nodes, 72 directed connections and 48 characters per label. The model receives a structured representation of node IDs, shape types, labels and arrows. Coordinates are for display. Labels go to the configured interview model, so keep sensitive infrastructure details out of diagrams.

## Tests

Follow PHASES.md to run the isolated database and browser checks. The browser flow searches for Twitter/X and Cache Stampede, draws a client and cache, connects them, tests undo and redo, reloads, asks for a hint, edits on mobile and checks the final and earlier snapshots. The model is stubbed to test data flow. Live model responses need separate quality evaluation.

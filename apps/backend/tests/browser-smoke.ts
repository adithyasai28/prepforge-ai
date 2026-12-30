// Prebuild the frontend and use a disposable seeded PostgreSQL database.
import { chromium } from "playwright";
import express from "express";
import { prisma } from "../db";
import { intelligenceRouter } from "../routes/intelligence";
import { interviewsRouter } from "../routes/interviews";
import { createSession } from "../auth/service";
import { authRouter } from "../auth/routes";
import { resumesRouter } from "../routes/resumes";
import { attachUser } from "../auth/middleware";
import path from "node:path";
import assert from "node:assert/strict";

const db = new URL(process.env.DATABASE_URL!);
assert(
  ["localhost", "127.0.0.1"].includes(db.hostname) &&
    db.pathname === "/prepforge_test",
);
const dist = path.resolve(process.env.TEST_FRONTEND_DIR!);
const id = crypto.randomUUID();
const app = express();
app.use(express.json());
app.use(attachUser);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/intelligence", intelligenceRouter);
app.use("/api/v1/interviews", interviewsRouter);
app.use("/api/v1/resumes", resumesRouter);
app.use(express.static(dist));
app.get("/{*splat}", (_req, res) =>
  res.sendFile(path.join(dist, "index.html")),
);
const model = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: () =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              score: 8,
              feedback: "Specific retry feedback",
              example: "Use a lease.",
            }),
          },
        },
      ],
    }),
});
process.env.QWEN_PROVIDER = "mlx";
process.env.QWEN_MLX_URL = model.url.origin;
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const origin =
  "http://127.0.0.1:" + (server.address() as { port: number }).port;
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL,
  headless: true,
});
try {
  await prisma.user.create({
    data: {
      id,
      email: id + "@example.test",
      username: id,
      passwordHash: "unused",
    },
  });
  const { token } = await createSession(id);
  await prisma.interview.create({
    data: {
      userId: id,
      id,
      category: "SYSTEM_DESIGN",
      status: "Done",
      score: 4,
      completedAt: new Date(),
      evaluation: {
        answerScores: [{ turn: 1, score: 4, comment: "Explain recovery." }],
      },
      conversations: {
        create: [
          {
            type: "Assistant",
            message: "Recover a queue worker?",
            createdAt: new Date(1000),
          },
          {
            type: "User",
            message: "Retry",
            action: "ANSWER",
            createdAt: new Date(2000),
          },
        ],
      },
    },
  });
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === "http://localhost:3001" &&
      url.pathname.startsWith("/api/v1/")
    ) {
      const response = await route.fetch({
        url: origin + url.pathname + url.search,
        headers: {
          ...route.request().headers(),
          authorization: "Bearer " + token,
        },
      });
      return route.fulfill({
        response,
        headers: {
          ...response.headers(),
          "access-control-allow-origin": origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "POST, GET, OPTIONS",
          "access-control-allow-headers": "content-type",
        },
      });
    }
    return url.origin === origin ? route.continue() : route.abort();
  });
  await page.goto(origin + "/plan");
  await page
    .getByLabel("Job description")
    .fill("Looking for a TypeScript and Python engineer");
  await page.getByText("Build my plan").click();
  await page.getByText(/Day 30 ·/).waitFor();
  await page.getByRole("checkbox").first().check();
  await page.reload();
  await page.getByText(/1 \/ 30 days complete/).waitFor();
  console.log("Role plan and persistence OK");
  await page.goto(origin + "/design");
  await page.getByLabel("Simulate outage").selectOption("5");
  await page.getByText("0 / 600 req/s served", { exact: true }).waitFor();
  await page.getByText("+ Database", { exact: true }).click();
  await page
    .getByRole("button", { name: /Database 6/ })
    .first()
    .waitFor();
  console.log("Design lab OK");
  await page.goto(origin + "/reviews");
  await page.getByText("Reveal and compare").click();
  await page.getByRole("button", { name: /Good ·/ }).click();
  await page.getByText(/1 reviewed today/).waitFor();
  console.log("Daily review OK");
  await page.goto(origin + "/intelligence");
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByText("Below 6 or skipped").click();
  await page
    .getByPlaceholder("Try a stronger answer…")
    .fill("Monitor a worker lease and retry after expiry.");
  await page.getByText("Review retry").click();
  await page.getByText("Specific retry feedback").waitFor();
  console.log("Heatmap, replay and retry OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  model.stop(true);
  await prisma.user.deleteMany({ where: { id } });
  await prisma.$disconnect();
}

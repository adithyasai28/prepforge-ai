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
const prompts: string[] = [];
let designId = "";
const model = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch: async (req) => {
    prompts.push(
      JSON.stringify(((await req.json()) as { messages: unknown }).messages),
    );
    return Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify(prompts.at(-1)?.includes("Review the CURRENT ANSWER") ? {
              ...(prompts.at(-1)?.includes("I retry the call") ?
                {verdict:"partial",score:5,quote:"I retry the call"} :
                {verdict:"explained", score:8, quote: prompts.at(-1)?.includes("TTL of 60 seconds") ? "TTL of 60 seconds" : ""}), comment: "The board shows a request path.",
              missing: [], flow: "You started with the client.", probe: "", next: "How would you estimate peak traffic?"
            } : {
              score: 8,
              feedback: "Specific retry feedback",
              example: "Use a lease.",
            }),
          },
        },
      ],
    });
  },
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
      difficulty:"BEGINNER",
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
            message: "How would you handle a cache stampede?",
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
      // Synthetic recognizer summary exercises the real API, persistence and result UI.
      const data = url.pathname.endsWith("/message") ? route.request().postDataJSON() : undefined;
      const response = await route.fetch({
        ...(data?.message === "I don't know" && {postData:{...data,speech:{
          words:32,durationMs:20000,pauses:2,longestMs:2100,provisional:false,delivery:{fillers:2,repeats:1,longestRun:15}
        }}}),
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
          "access-control-allow-methods": "POST, GET, PUT, OPTIONS",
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
  const synced = page.waitForResponse(
    (r) =>
      r.url().endsWith("/intelligence/reviews") &&
      r.request().method() === "PUT",
  );
  await page.getByRole("button", { name: /Good ·/ }).click();
  assert.equal((await synced).status(), 204);
  const stored=await prisma.reviewSchedule.findFirstOrThrow({where:{userId:id}});
  assert.equal((stored.fsrs as {reps:number}).reps,1);
  await page.evaluate(
    (key) => localStorage.removeItem(key),
    "prepforge:reviews:v1:" + id,
  );
  await page.reload();
  await page.getByText(/1 reviewed today/).waitFor();
  console.log("Daily review OK");
  await page.goto(origin + "/intelligence");
  await page.getByText("Cache stampede", { exact: true }).first().waitFor();
  await page.getByText(/Personal forecast/).waitFor();
  const tracked = page.waitForResponse(r=>r.url().endsWith("/intelligence/drills") && r.status()===204 && r.request().method()==="POST");
  await page.getByRole("link",{name:"Start focused drill"}).click();
  await tracked;
  assert.equal(await prisma.practiceAttempt.count({where:{interview:{userId:id},drillOpenedAt:{not:null}}}),1);
  await page.getByRole("button",{name:/Start .* Interview/}).waitFor();
  assert.equal(new URL(page.url()).searchParams.get("concept"),"Cache Stampede");
  await page.goto(origin+"/intelligence");
  await page.getByRole("button",{name:"History & search"}).click();
  await page.getByRole("button", { name: "4", exact: true }).click();
  await page.getByText("Below 6 or skipped").click();
  await page
    .getByPlaceholder("Try a stronger answer…")
    .fill("Monitor a worker lease and retry after expiry.");
  const submitted = page.waitForRequest(
    (req) => req.url().endsWith("/practice") && req.method() === "POST",
  );
  await page.getByText("Review retry").click();
  await page
    .getByText("Specific retry feedback", { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor();
  const request = await submitted;
  const replay = (data: Record<string, string>) =>
    page.request.post(origin + new URL(request.url()).pathname, {
      headers: { authorization: "Bearer " + token },
      data,
    });
  const payload = request.postDataJSON();
  const count = prompts.length;
  assert.equal((await replay(payload)).status(), 200);
  assert.equal((await replay({ ...payload, answer: "Changed" })).status(), 409);
  assert.equal(prompts.length, count);
  await page.goto(origin + "/intelligence");
  await page.getByLabel("Find a skill").fill("stampede");
  await page.getByText(/1 independently scored · 2 total/).click();
  await page.getByText(/Practice retry · 8/).waitFor();
  await page.getByText("Review answer →").first().click();
  await page.getByText(/Recent practice retries/).click();
  await page
    .getByText("Monitor a worker lease and retry after expiry.", {
      exact: true,
    })
    .waitFor();
  console.log("Skill progress, saved retry and source question OK");
  console.log("Heatmap, replay and retry OK");
  await page.goto(origin + "/setup/SYSTEM_DESIGN");
  const search = page.getByLabel("Search problems and concepts");
  await search.fill("twitter");
  await page.getByRole("button", { name: "Twitter/X", exact: true }).click();
  await search.fill("cache stampede");
  await page
    .getByRole("button", { name: "Cache Stampede", exact: true })
    .click();
  await page.getByRole("button", { name: /Start .* Interview/ }).click();
  await page.getByText("Design Twitter/X").waitFor();
  designId = page.url().split("/").at(-1)!;
  assert(prompts.at(-1)?.includes("Cache Stampede"));
  const board = page.getByLabel("Architecture whiteboard");
  await page
    .getByRole("button", { name: "Box", exact: true })
    .dragTo(board, { targetPosition: { x: 155, y: 190 } });
  await page.getByLabel("Shape label").fill("Client");
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await page.getByLabel("Shape label").fill("Cache");
  const cache = page.getByLabel("Shape 2 Cache", { exact: true });
  await cache.dragTo(board, { targetPosition: { x: 420, y: 220 } });
  const handle = page.getByLabel("Connect from Client");
  const start = await handle.boundingBox(),
    end = await cache.boundingBox();
  assert(start && end);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, {
    steps: 10,
  });
  await page.mouse.up();
  await page.getByLabel("Client to Cache").waitFor();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await page.getByLabel("Client to Cache").count(), 0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await page.getByText("Submit design").click();
  await page
    .locator('[aria-current="step"]')
    .filter({ hasText: "Estimate" })
    .waitFor();
  assert(
    prompts.at(-1)?.includes("Client") && prompts.at(-1)?.includes("[[1,2]]"),
  );
  await page.reload();
  await page.getByLabel("Client to Cache").waitFor();
  await page.getByText("Hint", { exact: true }).click();
  await page.getByText("Send", { exact: true }).waitFor();
  await page
    .locator('[aria-current="step"]')
    .filter({ hasText: "Estimate" })
    .waitFor();
  await page.getByPlaceholder(/Type your answer/).fill("I don't know");
  await page.getByText("Send", {exact:true}).click();
  await page.getByText(/Follow-up/).first().waitFor();
  await page.reload();
  await page.getByText(/Follow-up/).first().waitFor();
  await page.getByText(/Which part of the question/).first().waitFor();
  await page.locator('[aria-current="step"]').filter({hasText:"Estimate"}).waitFor();
  const skipStage = async (stage: string) => {
    await page.getByRole("button", {name:"Skip",exact:true}).click();
    await page.locator('[aria-current="step"]').filter({hasText:stage}).waitFor();
  };
  await skipStage("Architecture");
  await page.getByPlaceholder(/Type your answer/).fill("The client reads from Cache with a TTL of 60 seconds.");
  await page.getByText("Send",{exact:true}).click();
  await page.locator('[aria-current="step"]').filter({hasText:"Deep dive"}).waitFor();
  await page.reload();
  await page.getByText(/A popular entry expires at Cache/).first().waitFor();
  await skipStage("Resilience");
  await page.reload();
  await page.getByText(/from Client to Cache.*expire together/).first().waitFor();
  await page.getByText(/You said .*TTL of 60 seconds/).first().waitFor();
  await page.getByPlaceholder(/Type your answer/).fill("No idea");
  await page.getByText("Send",{exact:true}).click();
  await page.getByText(/Follow-up/).first().waitFor();
  await page.reload();
  await page.getByText(/expire together/).first().waitFor();
  const retryTurn=page.waitForResponse(r=>r.url().endsWith("/message") && r.request().method()==="POST");
  await page.getByPlaceholder(/Type your answer/).fill("I retry the call.");
  await page.getByText("Send",{exact:true}).click();
  assert.match((await (await retryTurn).json()).reply,/every caller/);
  assert(prompts.at(-1)?.includes("failureScenario"));
  await page.reload();
  await page.getByText(/every caller/).first().waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByText("Whiteboard", { exact: true }).click();
  await page.getByLabel("Client to Cache").waitFor();
  await page.getByRole("button", { name: "Box", exact: true }).click();
  await page.getByLabel("Shape label").fill("Replica");
  await page.getByRole("button", { name: "End", exact: true }).click();
  await page.getByText("Your final design").waitFor();
  await page.getByText(/Answer score 0\/10/).first().waitFor();
  await page.getByText("Missing here").first().waitFor();
  await page.getByText("Speaking flow").waitFor();
  await page.getByText(/Recognized fillers/).first().waitFor();
  assert(!prompts.at(-1)?.includes("longestRun"));
  await page.getByText(/6.0 pauses.min.*96 words.min/).first().waitFor();
  assert(!prompts.at(-1)?.includes("longestMs"));
  await page.getByLabel("Shape 3 Replica").waitFor();
  assert(prompts.at(-1)?.includes("Replica"));
  assert(prompts.at(-1)?.includes("diagramUpdate"));
  await page.getByText(/Original answer/).first().click();
  await page.locator("#replay").getByLabel("Client to Cache").waitFor();
  console.log("HLD search, arrows, resume, hints, adaptive incident, mobile and evaluation OK");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.close();
  model.stop(true);
  if (designId)
    await prisma.backgroundJob.deleteMany({
      where: { idempotencyKey: "job:intelligence:" + designId },
    });
  await prisma.user.deleteMany({ where: { id } });
  await prisma.$disconnect();
}

// Opt in manually. This exercises paid providers with synthetic text and creates
// test accounts in the disposable test cluster. CI runs the deterministic tests.
import assert from "node:assert/strict";

const db = new URL(process.env.DATABASE_URL || "postgres://localhost/");
assert(
  process.env.ALLOW_LIVE_INTERVIEWS === "yes" &&
    ["localhost", "127.0.0.1"].includes(db.hostname) &&
    db.pathname === "/prepforge_test",
  "Use a disposable local prepforge_test database and opt in with ALLOW_LIVE_INTERVIEWS=yes.",
);
// Mount the actual interview routes on a random loopback port. The test
// never sends provider credentials or cookie values to another app.
const { default: express } = await import("express");
const { default: cookieParser } = await import("cookie-parser");
const { attachUser } = await import("../auth/middleware");
const { authRouter } = await import("../auth/routes");
const { interviewsRouter } = await import("../routes/interviews");
const { prisma } = await import("../db");
const app = express();
app.use(express.json(), cookieParser(), attachUser);
app.use("/api/v1/auth", authRouter);
app.use("/api/v1/interviews", interviewsRouter);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address !== "string");
const origin = "http://127.0.0.1:" + address.port;

async function register() {
  const name = "live" + crypto.randomUUID().replaceAll("-", "").slice(0, 15);
  const password = crypto.randomUUID() + "1A";
  let cookie = "";
  async function request(path: string, body?: unknown) {
    const response = await fetch(origin + "/api/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(120000),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    assert(response.ok, path + " failed with " + response.status);
    return response.json() as Promise<any>;
  }
  await request("auth/register", {
    username: name,
    email: name + "@example.invalid",
    experienceYears: 4,
    password,
    confirmPassword: password,
  });
  return request;
}

type Api = Awaited<ReturnType<typeof register>>;
async function begin(api: Api, category: string, config: object) {
  const session = await api("interviews/", { category, config });
  const path = "interviews/" + session.id + "/";
  const opening = await api(path + "start", {});
  assert(opening.reply.length > 5);
  assert.equal((await api(path + "start", {})).resumed, true);
  return {
    async send(message: string, action = "ANSWER") {
      const body = { action, message, clientTurnId: crypto.randomUUID() };
      const turn = await api(path + "message", body);
      assert(turn.reply.trim() && !turn.reply.includes("[PROBE]"));
      const replay = await api(path + "message", body);
      assert(replay.duplicate);
      assert.equal(replay.reply, turn.reply);
      const resumed = await api(path + "start", {});
      assert.equal(resumed.currentQuestionIndex, turn.currentQuestionIndex);
      assert.equal(!!resumed.followUp, !!turn.followUp);
      console.log(
        category,
        turn.currentQuestionIndex,
        turn.followUp,
        turn.reply,
      );
      return turn;
    },
    async finish() {
      const result = await api(path + "complete", {});
      assert.equal(result.status, "Done");
      const saved = await api(path + "result");
      assert.equal(saved.status, "Done");
      return result.evaluation;
    },
  };
}

async function verify() {
  const api = await register();
  const cs = await begin(api, "CS_FUNDAMENTALS", { subjects: ["DBMS"] });
  const probe = await cs.send("I would just use an index.");
  assert(probe.followUp && probe.currentQuestionIndex === 1);
  assert(!/good start|great choice|excellent|perfect/i.test(probe.reply));
  await cs.finish();

  const coding = await begin(api, "DSA", {
    topics: ["Arrays"],
    language: "JavaScript",
  });
  const approach = await coding.send("I would use a map.");
  assert.equal(approach.dsaState.currentStage, "CLARIFY_AND_APPROACH");
  assert(
    approach.followUp &&
      !/prefix sum|sliding window|binary search|here.s the solution/i.test(
        approach.reply,
      ),
  );
  await coding.finish();

  const setup = { hld: { problem: "URL Shortener", concepts: [] } };
  const design = await begin(api, "SYSTEM_DESIGN", setup);
  await design.send("", "SKIP");
  assert((await design.send("I do not know.")).followUp);
  await design.send("I would just guess.");
  await design.send("No idea.");
  const report = await design.finish();
  assert(report.answerScores.some((row: { score: number }) => row.score < 7));
  const again = await begin(api, "SYSTEM_DESIGN", setup);
  const drill = await again.send("", "SKIP");
  assert.match(drill.reply, /daily request count|half the daily requests/i);
  const control = await begin(await register(), "SYSTEM_DESIGN", setup);
  const other = await control.send("", "SKIP");
  assert.notEqual(other.reply, drill.reply);
  console.log(
    "Live probes, resume, duplicate requests, assessment and same-account retest passed.",
  );
}

try {
  await verify();
} finally {
  server.close();
  await prisma.$disconnect();
}
